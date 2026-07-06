"""Cloud Tasks push handlers for analysis jobs.

Cloud Tasks POSTs here with an OIDC token (see services/analysis_dispatch.py).
Handlers run the same process functions the daemon pollers used; Cloud Tasks
owns retries: 200 = done/don't retry, 500 = retry (up to queue max-attempts).
"""
import logging
import os

import sqlalchemy
from flask import Blueprint, jsonify, request

jobs_bp = Blueprint('jobs', __name__, url_prefix='/jobs')
logger = logging.getLogger(__name__)


def _verify_oidc(req) -> bool:
    """Verify the Cloud Tasks OIDC token: audience + expected service account."""
    auth = req.headers.get('Authorization', '')
    if not auth.startswith('Bearer '):
        return False
    try:
        from google.oauth2 import id_token
        from google.auth.transport import requests as gauth_requests
        claims = id_token.verify_oauth2_token(
            auth.split(' ', 1)[1],
            gauth_requests.Request(),
            audience=os.environ.get('TASKS_TARGET_BASE_URL', ''),
        )
        return (claims.get('email') == os.environ.get('TASKS_SERVICE_ACCOUNT', '')
                and claims.get('email_verified', False))
    except Exception as e:
        logger.warning(f"/jobs OIDC verification failed: {e}")
        return False


def _verify_engine_oidc(req) -> bool:
    """Verify the engine's OIDC token for the completion callback.

    Same shape as `_verify_oidc` (audience = the backend's own URL), but the
    expected caller is the Cloud Run Jobs engine identity, not Cloud Tasks —
    so it checks ENGINE_SERVICE_ACCOUNT instead of TASKS_SERVICE_ACCOUNT.
    """
    auth = req.headers.get('Authorization', '')
    if not auth.startswith('Bearer '):
        return False
    try:
        from google.oauth2 import id_token
        from google.auth.transport import requests as gauth_requests
        claims = id_token.verify_oauth2_token(
            auth.split(' ', 1)[1],
            gauth_requests.Request(),
            audience=os.environ.get('TASKS_TARGET_BASE_URL', ''),
        )
        return (claims.get('email') == os.environ.get('ENGINE_SERVICE_ACCOUNT', '')
                and claims.get('email_verified', False))
    except Exception as e:
        logger.warning(f"/jobs completion OIDC verification failed: {e}")
        return False


def _load_and_mark_processing(select_sql, update_sql, result_id):
    """Fetch the job row and flip it to 'processing'. Returns row or None."""
    from toms_gym.db import get_db_connection
    session = get_db_connection()
    try:
        row = session.execute(sqlalchemy.text(select_sql), {"id": result_id}).fetchone()
        if not row or row.processing_status == 'completed':
            return row, False
        session.execute(sqlalchemy.text(update_sql), {"id": result_id})
        session.commit()
        return row, True
    finally:
        session.close()


def _final_status(table, result_id):
    from toms_gym.db import get_db_connection
    session = get_db_connection()
    try:
        return session.execute(
            sqlalchemy.text(f'SELECT processing_status FROM "{table}" WHERE id = :id'),
            {"id": result_id},
        ).scalar()
    finally:
        session.close()


@jobs_bp.route('/lifting/<string:result_id>', methods=['POST'])
def run_lifting_job(result_id):
    if not _verify_oidc(request):
        return jsonify({"error": "unauthorized"}), 403
    row, should_run = _load_and_mark_processing(
        """
        SELECT lr.id, lr.attempt_id, lr.processing_status, a.video_url, a.lift_type
        FROM "LiftingResult" lr JOIN "Attempt" a ON a.id = lr.attempt_id
        WHERE lr.id = :id
        """,
        'UPDATE "LiftingResult" SET processing_status = \'processing\', updated_at = now() WHERE id = :id',
        result_id,
    )
    if row is None:
        return jsonify({"status": "gone"}), 200  # deleted row: don't retry
    if not should_run:
        return jsonify({"status": "already completed"}), 200

    from toms_gym.db import get_db_connection
    from toms_gym.integrations import lifting_processor
    lifting_processor._process_job(get_db_connection, row.id, row.attempt_id,
                                   row.video_url, row.lift_type)

    status = _final_status("LiftingResult", result_id)
    if status == 'completed':
        return jsonify({"status": "completed"}), 200
    return jsonify({"status": status}), 500  # Cloud Tasks retries


@jobs_bp.route('/bowling/<string:result_id>', methods=['POST'])
def run_bowling_job(result_id):
    if not _verify_oidc(request):
        return jsonify({"error": "unauthorized"}), 403
    row, should_run = _load_and_mark_processing(
        """
        SELECT br.id, br.attempt_id, br.processing_status, a.video_url, br.lane_edges_manual
        FROM "BowlingResult" br JOIN "Attempt" a ON a.id = br.attempt_id
        WHERE br.id = :id
        """,
        'UPDATE "BowlingResult" SET processing_status = \'processing\', updated_at = now() WHERE id = :id',
        result_id,
    )
    if row is None:
        return jsonify({"status": "gone"}), 200
    if not should_run:
        return jsonify({"status": "already completed"}), 200

    from toms_gym.integrations import bowling_processor
    bowling_processor.process_bowling_video(str(row.id), str(row.attempt_id),
                                            row.video_url, row.lane_edges_manual)

    status = _final_status("BowlingResult", result_id)
    if status == 'completed':
        return jsonify({"status": "completed"}), 200
    return jsonify({"status": status}), 500


_CALLBACK_KINDS = ("lifting", "bowling")


@jobs_bp.route('/<string:kind>/<string:result_id>/complete', methods=['POST'])
def complete_job(kind, result_id):
    """Result callback from a Cloud Run Jobs analysis execution (jobs mode).

    The engine has no DB access, so it POSTs its result here and this route
    stores it through the SAME store_* implementations the sync path uses.
    Auth is verified BEFORE any DB access. Enforces an explicit state
    machine over (current row status x callback status); see task 3.3 brief.
    """
    if not _verify_engine_oidc(request):
        return jsonify({"error": "unauthorized"}), 403
    if kind not in _CALLBACK_KINDS:
        return jsonify({"error": "unknown kind"}), 404

    body = request.get_json(silent=True) or {}
    callback_status = body.get("status")
    if callback_status not in ("completed", "failed"):
        return jsonify({"error": "invalid status"}), 400

    if kind == "lifting":
        return _complete_lifting(result_id, callback_status, body)
    return _complete_bowling(result_id, callback_status, body)


def _complete_lifting(result_id, callback_status, body):
    from toms_gym.db import get_db_connection
    from toms_gym.integrations import lifting_processor

    session = get_db_connection()
    try:
        row = session.execute(sqlalchemy.text(
            'SELECT attempt_id, processing_status FROM "LiftingResult" WHERE id = :id'
        ), {"id": result_id}).fetchone()
        if row is None:
            return jsonify({"error": "not found"}), 404
        current = row.processing_status

        # Terminal 'completed' is a forbidden transition — never re-write.
        if current == 'completed':
            return jsonify({"status": "already completed"}), 200
        if current == 'failed' and callback_status == 'failed':
            return jsonify({"status": "already failed"}), 200

        if callback_status == 'completed':
            # Late success wins over a swept-to-failed row: clear the stale error.
            if current == 'failed':
                session.execute(sqlalchemy.text(
                    'UPDATE "LiftingResult" SET error_message = NULL WHERE id = :id'
                ), {"id": result_id})
            # store_lifting_success owns the open session and commits (incl. the
            # error_message clear above) plus flips the Attempt to completed.
            lifting_processor.store_lifting_success(session, result_id, row.attempt_id, body)
            return jsonify({"status": "completed"}), 200

        lifting_processor.store_lifting_failure(
            session, result_id, body.get("error_message") or "analysis failed")
        return jsonify({"status": "failed"}), 200
    finally:
        session.close()


def _complete_bowling(result_id, callback_status, body):
    from toms_gym.db import get_db_connection
    from toms_gym.integrations import bowling_processor

    session = get_db_connection()
    try:
        row = session.execute(sqlalchemy.text(
            'SELECT processing_status FROM "BowlingResult" WHERE id = :id'
        ), {"id": result_id}).fetchone()
    finally:
        session.close()
    if row is None:
        return jsonify({"error": "not found"}), 404
    current = row.processing_status

    if current == 'completed':
        return jsonify({"status": "already completed"}), 200
    if current == 'failed' and callback_status == 'failed':
        return jsonify({"status": "already failed"}), 200

    processing_time = body.get("processing_time_s") or 0

    if callback_status == 'completed':
        # store_bowling_success opens its own session, so the late-success
        # error_message clear needs its own short transaction first.
        if current == 'failed':
            conn = get_db_connection()
            try:
                conn.execute(sqlalchemy.text(
                    'UPDATE "BowlingResult" SET error_message = NULL WHERE id = :id'
                ), {"id": result_id})
                conn.commit()
            finally:
                conn.close()
        bowling_processor.store_bowling_success(
            get_db_connection, result_id, body, processing_time)
        return jsonify({"status": "completed"}), 200

    bowling_processor.store_bowling_failure(
        get_db_connection, result_id, body.get("error_message") or "analysis failed",
        processing_time)
    return jsonify({"status": "failed"}), 200

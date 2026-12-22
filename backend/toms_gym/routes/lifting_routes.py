"""Lifting analysis routes — trigger analysis and poll for results."""

import logging
import uuid
import sqlalchemy
from flask import Blueprint, jsonify, request
from toms_gym.db import get_db_connection
from toms_gym.services.analysis_dispatch import enqueue_analysis_job
from toms_gym.services.lift_type_auto import needs_lift_type
from toms_gym.services.recount import recount_lock_status
from toms_gym.services.video_retention import mask_deleted_video
from toms_gym.services.video_rotation import INVALID_ROTATION_ERROR, parse_video_rotation

VIDEO_DELETED_ERROR = {"error": "Video was deleted after analysis", "video_deleted": True}
STUCK_AFTER_MIN = 30

lifting_bp = Blueprint('lifting', __name__, url_prefix='/lifting')
logger = logging.getLogger(__name__)


def queue_lifting_analysis(session, attempt_id):
    """Create or re-queue the attempt's LiftingResult and enqueue the job.

    A queued/processing row untouched for STUCK_AFTER_MIN is treated as dead and requeued.
    Returns (result_id, processing_status, outcome), outcome one of
    'created' | 'requeued' | 'in_progress' | 'video_deleted' | 'recount_locked'. Commits the caller's
    session, except on 'video_deleted' and 'recount_locked', where the caller must roll back. On
    'recount_locked' the second slot is the locking recount's status ('open' | 'accepted').
    """
    # Same lock as video retention: a deletion either finishes first (and is seen here) or waits for this requeue.
    locked = session.execute(
        sqlalchemy.text('SELECT video_deleted_at FROM "Attempt" WHERE id = :attempt_id FOR UPDATE'),
        {"attempt_id": attempt_id}
    ).fetchone()
    if locked is not None and locked.video_deleted_at is not None:
        return None, None, "video_deleted"
    locked_by = recount_lock_status(session, attempt_id)
    if locked_by:
        return None, locked_by, "recount_locked"

    existing = session.execute(
        sqlalchemy.text("""
            SELECT id, processing_status, updated_at < now() - make_interval(mins => :stuck_after_min) AS stale
            FROM "LiftingResult" WHERE attempt_id = :attempt_id
        """),
        {"attempt_id": attempt_id, "stuck_after_min": STUCK_AFTER_MIN}
    ).fetchone()

    if existing:
        if existing.processing_status not in ('completed', 'failed') and not existing.stale:
            return str(existing.id), existing.processing_status, "in_progress"
        session.execute(
            sqlalchemy.text("""
                UPDATE "LiftingResult"
                SET processing_status = 'queued',
                    annotated_video_url = NULL,
                    summary_url = NULL,
                    report = NULL,
                    processing_time_s = NULL,
                    error_message = NULL,
                    updated_at = now()
                WHERE id = :id
            """),
            {"id": existing.id}
        )
        session.commit()
        enqueue_analysis_job('lifting', str(existing.id))
        return str(existing.id), "queued", "requeued"

    result_id = str(uuid.uuid4())
    session.execute(
        sqlalchemy.text("""
            INSERT INTO "LiftingResult" (id, attempt_id, processing_status)
            VALUES (:id, :attempt_id, 'queued')
        """),
        {"id": result_id, "attempt_id": attempt_id}
    )
    session.commit()
    enqueue_analysis_job('lifting', result_id)
    return result_id, "queued", "created"


@lifting_bp.route('/analyze/<string:attempt_id>', methods=['POST'])
def trigger_analysis(attempt_id):
    """Trigger lifting analysis for an attempt. Creates LiftingResult if not exists.

    Admin only: body {"video_rotation": 0|90|180|270} stores that turn on the attempt before the requeue.
    """
    body = request.get_json(silent=True)
    override = isinstance(body, dict) and "video_rotation" in body
    video_rotation = None
    if override:
        from toms_gym.routes.ticket_routes import _require_admin
        denied = _require_admin()
        if denied:
            return denied
        video_rotation = parse_video_rotation(body["video_rotation"])
        if video_rotation is None:
            return jsonify({"error": INVALID_ROTATION_ERROR}), 400

    session = None
    try:
        session = get_db_connection()

        # Verify attempt exists and has a video
        attempt = session.execute(
            sqlalchemy.text("""
                SELECT id, video_url, video_deleted_at FROM "Attempt" WHERE id = :attempt_id
            """),
            {"attempt_id": attempt_id}
        ).fetchone()

        if not attempt:
            return jsonify({"error": "Attempt not found"}), 404

        if attempt.video_deleted_at is not None:
            return jsonify(VIDEO_DELETED_ERROR), 409

        if not attempt.video_url:
            return jsonify({"error": "Attempt has no video"}), 400

        if override:
            session.execute(
                sqlalchemy.text('UPDATE "Attempt" SET video_rotation = :video_rotation WHERE id = :attempt_id'),
                {"attempt_id": attempt_id, "video_rotation": video_rotation}
            )
            logger.info(f"VIDEO_ROTATION_OVERRIDE attempt={attempt_id} cw={video_rotation}")

        result_id, status, outcome = queue_lifting_analysis(session, attempt_id)
        if outcome == "video_deleted":
            session.rollback()
            return jsonify(VIDEO_DELETED_ERROR), 409
        if outcome == "recount_locked":
            session.rollback()
            return jsonify({"error": "recount", "recount_status": status}), 409
        if override and outcome == "in_progress":
            session.rollback()
            return jsonify({"lifting_result_id": result_id, "status": status,
                            "error": "Analysis in progress; video_rotation not stored, retry when it ends"}), 409
        if outcome == "requeued":
            return jsonify({
                "lifting_result_id": result_id,
                "status": "queued",
                "message": "Re-queued for analysis"
            })
        if outcome == "in_progress":
            return jsonify({
                "lifting_result_id": result_id,
                "status": status,
                "message": "Analysis already in progress"
            })
        return jsonify({
            "lifting_result_id": result_id,
            "status": "queued"
        }), 201

    except Exception as e:
        if session:
            session.rollback()
        logger.error(f"Error triggering lifting analysis: {e}")
        return jsonify({"error": str(e)}), 500
    finally:
        if session:
            session.close()


_LIVE_RECOUNT_SQL = """
    SELECT r.id, r.attempt_id, r.claimant_is_admin, r.metric, r.machine_value, r.claimed_value, r.note,
           r.reviewer_value, r.final_value, r.status, r.decide_by, r.created_at, r.decided_at, r.decided_by,
           r.reader_status, r.reader_value, r.reader_annotated_video_url, r.void_reason, cu.name AS claimant_name
    FROM "Recount" r
    LEFT JOIN "User" cu ON cu.id = r.claimant_user_id
    WHERE r.attempt_id = :attempt_id
    ORDER BY (r.status <> 'void') DESC, r.created_at DESC
    LIMIT 1
"""


def live_recount(session, attempt_id):
    """(row dict or None, table_present): the live request, else the newest void one (the owner may see why it
    closed). A missing Recount table (023 not applied) reads as no recount."""
    try:
        with session.begin_nested():
            row = session.execute(sqlalchemy.text(_LIVE_RECOUNT_SQL),
                                  {"attempt_id": attempt_id}).mappings().fetchone()
    except sqlalchemy.exc.DBAPIError as e:
        if "42P01" not in str(e) and 'relation "Recount" does not exist' not in str(e):
            raise
        logger.warning(f"RECOUNT_TABLE_MISSING result_get attempt={attempt_id}")
        return None, False
    return (dict(row) if row is not None else None), True


@lifting_bp.route('/result/<string:attempt_id>', methods=['GET'])
def get_lifting_result(attempt_id):
    """Get lifting analysis result for an attempt. ?user_id=<owner> adds the owner's recount view."""
    import datetime as dt
    from toms_gym.services import recount as rc
    session = None
    try:
        session = get_db_connection()
        row = session.execute(
            sqlalchemy.text("""
                SELECT lr.id, lr.attempt_id, lr.processing_status,
                       lr.annotated_video_url, lr.summary_url,
                       lr.report, lr.processing_time_s,
                       lr.error_message, lr.created_at, lr.updated_at,
                       a.created_at AS attempt_created_at,
                       a.lift_type, a.lift_type_source, a.lift_type_confidence,
                       a.video_deleted_at, a.delete_video_after_analysis,
                       uc.user_id, uc.competition_id,
                       (a.created_at >= now() - make_interval(days => :ask_days)) AS within_ask_window,
                       (c.end_date IS NOT NULL AND c.end_date < now()) AS challenge_ended,
                       a.video_url
                FROM "LiftingResult" lr
                LEFT JOIN "Attempt" a ON a.id = lr.attempt_id
                LEFT JOIN "UserCompetition" uc ON uc.id = a.user_competition_id
                LEFT JOIN "Competition" c ON c.id = uc.competition_id
                WHERE lr.attempt_id = :attempt_id
            """),
            {"attempt_id": attempt_id, "ask_days": rc.ASK_WINDOW_DAYS}
        ).fetchone()

        if not row:
            return jsonify({"error": "No lifting result found"}), 404

        viewer = request.args.get("user_id")
        owner_view = bool(viewer) and rc.same_id(viewer, row.user_id)
        closed = rc.close_timed_out(session, attempt_id)
        session.commit()
        rc.email_closed(get_db_connection, closed)
        live, table_present = live_recount(session, attempt_id)
        has_live_row = live is not None and live.get("status") != "void"
        video_deleted = row.video_deleted_at is not None
        recount = rc.recount_view(live, now=dt.datetime.now(dt.timezone.utc),
                                  view="owner" if owner_view else "public", video_deleted=video_deleted,
                                  claimant_name=live.get("claimant_name") if live else None)
        body = {
            "id": str(row.id),
            "attempt_id": str(row.attempt_id),
            "processing_status": row.processing_status,
            "annotated_video_url": row.annotated_video_url,
            "summary_url": row.summary_url,
            "report": row.report,
            "processing_time_s": float(row.processing_time_s) if row.processing_time_s else None,
            "error_message": row.error_message,
            "created_at": row.created_at.isoformat() if row.created_at else None,
            "updated_at": row.updated_at.isoformat() if row.updated_at else None,
            "attempt_created_at": row.attempt_created_at.isoformat() if row.attempt_created_at else None,
            "user_id": str(row.user_id) if row.user_id else None,
            "competition_id": str(row.competition_id) if row.competition_id else None,
            "lift_type": row.lift_type,
            "lift_type_source": row.lift_type_source,
            "lift_type_confidence": row.lift_type_confidence,
            "needs_lift_type": needs_lift_type(row.lift_type, row.processing_status),
            "delete_video_after_analysis": bool(row.delete_video_after_analysis),
            "video_deleted_at": row.video_deleted_at,
            "recount": recount,
        }
        if owner_view:
            body["recount_eligible"] = bool(rc.admin_email()) and table_present and rc.recount_eligible(
                processing_status=row.processing_status, lift_type=row.lift_type, report=row.report,
                video_deleted=video_deleted, delete_flag=bool(row.delete_video_after_analysis),
                within_window=row.within_ask_window is True, challenge_ended=row.challenge_ended is True,
                has_live_row=has_live_row, video_present=bool(row.video_url))
            from toms_gym.services.analysis_dispatch import dispatch_enabled
            video_available = bool(row.video_url) and not video_deleted and not row.delete_video_after_analysis
            offer, _ = rc.reader_offer(lift_type=row.lift_type, video_available=video_available)
            body["recount_engine"] = offer == "queued" and dispatch_enabled()
            body["recount_unverifiable"] = rc.answered_unverifiable(
                lift_type=row.lift_type, video_available=video_available)
        return jsonify(mask_deleted_video(body))

    except Exception as e:
        logger.error(f"Error getting lifting result: {e}")
        return jsonify({"error": "server_error"}), 500
    finally:
        if session:
            session.close()

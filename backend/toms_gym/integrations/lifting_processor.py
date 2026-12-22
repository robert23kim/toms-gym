"""
Background processor for lifting video analysis.

Polls the LiftingResult table for queued jobs and sends them
to the bowling-service's /analyze-lift endpoint for processing.

Config via environment variables:
    LIFTING_PROCESSOR_ENABLED: 'true' to enable (default: 'false')
    ANALYSIS_SERVICE_URL: URL of the processing service
    LIFTING_POLL_INTERVAL: seconds between polls (default: 5)
"""

import json
import logging
import math
import os
import threading
import time

import requests
import sqlalchemy

from toms_gym.services import lift_type_auto


def _sanitize_for_json(value):
    """Recursively replace NaN/Infinity floats with None.

    Postgres rejects NaN/Infinity in JSON columns (error 22P02), but Python's
    json module emits them by default. Analysis pipelines surface NaN whenever
    a joint angle can't be measured (e.g., elbow on a forearm plank), so we
    have to scrub before persisting.
    """
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, dict):
        return {k: _sanitize_for_json(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_sanitize_for_json(v) for v in value]
    return value

logger = logging.getLogger(__name__)

LIFTING_PROCESSOR_ENABLED = os.environ.get('LIFTING_PROCESSOR_ENABLED', 'false').lower() == 'true'
ANALYSIS_SERVICE_URL = os.environ.get('ANALYSIS_SERVICE_URL', '')
LIFTING_POLL_INTERVAL = int(os.environ.get('LIFTING_POLL_INTERVAL', '5'))


def _get_id_token():
    """Get Google identity token for service-to-service auth."""
    from google.auth.transport.requests import Request as AuthRequest
    from google.oauth2 import id_token
    return id_token.fetch_id_token(AuthRequest(), ANALYSIS_SERVICE_URL)


def start_lifting_processor():
    """Start the lifting processor as a background daemon thread."""
    if os.environ.get('ANALYSIS_DISPATCH_MODE', 'poller') == 'tasks':
        logger.info("Lifting processor disabled: Cloud Tasks dispatch mode is active")
        return

    if not LIFTING_PROCESSOR_ENABLED:
        logger.info("Lifting processor is disabled")
        return

    if not ANALYSIS_SERVICE_URL:
        logger.warning("ANALYSIS_SERVICE_URL not configured, lifting processor cannot start")
        return

    thread = threading.Thread(target=_run_processor, daemon=True)
    thread.start()
    logger.info("Lifting processor started as background thread")


def _run_processor():
    """Main processor loop."""
    from toms_gym.db import get_db_connection
    while True:
        try:
            _poll_and_process(get_db_connection)
        except Exception as e:
            logger.error(f"Lifting processor error: {e}")
        time.sleep(LIFTING_POLL_INTERVAL)


def _poll_and_process(get_connection):
    """Poll for one queued job and process it."""
    session = get_connection()
    try:
        # Reset stuck jobs (processing > 15 minutes). Must exceed the longest real
        # analysis (heavy pose model on a multi-minute plank runs several minutes on
        # Cloud Run CPU); a shorter window re-queues a still-running job and causes
        # duplicate processing.
        session.execute(sqlalchemy.text("""
            UPDATE "LiftingResult"
            SET processing_status = 'queued', updated_at = now()
            WHERE processing_status = 'processing'
              AND updated_at < now() - interval '15 minutes'
        """))
        session.commit()

        # Grab one queued job with row-level lock
        row = session.execute(sqlalchemy.text("""
            SELECT lr.id, lr.attempt_id, a.video_url, a.lift_type
            FROM "LiftingResult" lr
            JOIN "Attempt" a ON a.id = lr.attempt_id
            WHERE lr.processing_status = 'queued'
            ORDER BY lr.created_at ASC
            LIMIT 1
            FOR UPDATE OF lr SKIP LOCKED
        """)).fetchone()

        if not row:
            return

        result_id = row.id
        attempt_id = row.attempt_id
        video_url = row.video_url
        lift_type = row.lift_type

        logger.info(f"Processing lifting job: result={result_id}, attempt={attempt_id}, lift_type={lift_type}")

        # Mark as processing
        session.execute(sqlalchemy.text("""
            UPDATE "LiftingResult"
            SET processing_status = 'processing', updated_at = now()
            WHERE id = :id
        """), {"id": result_id})
        session.commit()

    except Exception as e:
        session.rollback()
        logger.error(f"Poll error: {e}")
        return
    finally:
        session.close()

    # Process with a fresh session (don't hold poll session open during HTTP call)
    _process_job(get_connection, result_id, attempt_id, video_url, lift_type)


def _normalize_lift_type(db_lift_type):
    """Map DB lift_type enum values to analysis engine format.

    DB uses mixed-case enum ('Bicep Curl', 'Deadlift', 'Bench Press', etc.)
    Analysis engine expects lowercase underscore ('bicep_curl', 'deadlift', etc.)
    """
    mapping = {
        'Bicep Curl': 'bicep_curl',
        'Deadlift': 'deadlift',
        'Squat': 'squat',
        'Bench Press': 'bench_press',
        'Plank': 'plank',
        'Pushup': 'pushup',
        'Situp': 'situp',
    }
    return mapping.get(db_lift_type, 'bicep_curl')


def _competition_lifttypes(session, attempt_id):
    """Declared lift types of the attempt's competition ([] when none)."""
    from toms_gym.routes.competition_routes import _parse_lifttypes
    row = session.execute(sqlalchemy.text("""
        SELECT c.description
        FROM "Attempt" a
        JOIN "UserCompetition" uc ON a.user_competition_id = uc.id
        JOIN "Competition" c ON uc.competition_id = c.id
        WHERE a.id = :attempt_id
    """), {"attempt_id": attempt_id}).fetchone()
    return _parse_lifttypes(row[0]) if row else []


def _retention_bucket():
    from toms_gym.storage import bucket
    return bucket


def _retain(get_connection, bucket, attempt_id):
    from toms_gym.services.video_retention import delete_attempt_video
    from toms_gym.integrations import analysis_notify
    outcome = delete_attempt_video(get_connection, bucket, str(attempt_id))
    if outcome.get("deleted") or outcome.get("reason") == "already_deleted":
        analysis_notify.notify_video_deleted(get_connection, str(attempt_id))
    return outcome


def _apply_video_retention(get_connection, attempt_id):
    """Delete the footage if the uploader asked, email them, and retry earlier misses. Never raises."""
    try:
        bucket = _retention_bucket()
        _retain(get_connection, bucket, attempt_id)
        from toms_gym.services.video_retention import pending_attempt_ids
        for pending in pending_attempt_ids(get_connection, exclude=str(attempt_id)):
            _retain(get_connection, bucket, pending)
    except Exception as e:
        logger.warning(f"VIDEO_DELETE_FAILED attempt={attempt_id} hook_error={type(e).__name__}: {e}")


def _stored_video_rotation(session, attempt_id):
    """Attempt.video_rotation for the engine, or None (also when the 022 column is missing)."""
    from toms_gym.services.video_rotation import engine_video_rotation
    try:
        row = session.execute(
            sqlalchemy.text('SELECT video_rotation FROM "Attempt" WHERE id = :attempt_id'),
            {"attempt_id": attempt_id},
        ).fetchone()
    except Exception as e:
        session.rollback()
        logger.warning(f"VIDEO_ROTATION_READ_FAILED attempt={attempt_id} {type(e).__name__}: {e}")
        return None
    return engine_video_rotation(row.video_rotation) if row is not None else None


def _video_deleted_locked(session, attempt_id):
    """Locks the Attempt row (the order every writer uses) and reports whether its video is gone."""
    row = session.execute(
        sqlalchemy.text('SELECT video_deleted_at FROM "Attempt" WHERE id = :attempt_id FOR UPDATE'),
        {"attempt_id": attempt_id},
    ).fetchone()
    return row is not None and row.video_deleted_at is not None


def _recount_locked(session, attempt_id):
    """True when an open (not lapsed) or accepted recount holds this attempt's result."""
    from toms_gym.services.recount import recount_lock_status
    return recount_lock_status(session, attempt_id) is not None


def _process_job(get_connection, result_id, attempt_id, video_url, lift_type=None):
    """Call the analysis service and store results."""
    from toms_gym.services.analysis_timing import (
        StageTimer, format_timing_line, queue_wait_seconds,
    )
    timer = StageTimer()
    status = 'failed'
    engine_reported = None
    engine_stages = {}
    queue_wait = None
    session = get_connection()
    try:
        created_at = session.execute(
            sqlalchemy.text('SELECT created_at FROM "LiftingResult" WHERE id = :id'),
            {"id": result_id},
        ).scalar()
        queue_wait = queue_wait_seconds(created_at)
        url = f"{ANALYSIS_SERVICE_URL}/analyze-lift"
        logger.info(f"Calling analysis service at: {url}")
        timer.stage("token")
        id_token = _get_id_token()

        payload = {
            "video_url": video_url,
            "attempt_id": str(attempt_id),
        }
        auto = lift_type_auto.is_auto(lift_type)
        declared = []
        if auto:
            declared = _competition_lifttypes(session, attempt_id)
            payload["lift_type"] = "auto"
            payload["candidates"] = lift_type_auto.engine_candidates(declared)
        elif lift_type:
            payload["lift_type"] = _normalize_lift_type(lift_type)
        video_rotation = _stored_video_rotation(session, attempt_id)
        if video_rotation is not None:
            payload["video_rotation"] = video_rotation
            logger.info(f"VIDEO_ROTATION attempt={attempt_id} cw={video_rotation}")
        # Release the read locks before the engine call (up to 890 s) so a startup ALTER never waits on it.
        session.commit()

        timer.stage("engine")
        response = requests.post(
            url,
            json=payload,
            headers={"Authorization": f"Bearer {id_token}"},
            # Must exceed bowling-service's own timeouts (Cloud Run 880s / gunicorn 870s)
            # so the poller waits for long plank analyses instead of giving up early.
            timeout=890,
        )

        if response.status_code != 200:
            raise RuntimeError(f"Service at {url} returned {response.status_code}: {response.text[:500]}")

        result = response.json()
        engine_reported = result.get("processing_time_s")
        engine_stages = result.get("stages") or {}

        timer.stage("store")
        if _video_deleted_locked(session, attempt_id):
            # A duplicate run finished after the video was deleted: keep the stored result, sweep any re-upload.
            session.commit()
            status = 'skipped_video_deleted'
            logger.warning(f"Lifting result not stored: result={result_id} attempt={attempt_id} video deleted")
            _apply_video_retention(get_connection, attempt_id)
            return
        if _recount_locked(session, attempt_id):
            session.commit()
            status = 'skipped_recount_locked'
            logger.warning(f"RECOUNT_LOCKED_SKIP result={result_id} attempt={attempt_id}")
            return
        session.execute(sqlalchemy.text("""
            UPDATE "LiftingResult"
            SET processing_status = 'completed',
                annotated_video_url = :annotated_video_url,
                summary_url = :summary_url,
                report = :report,
                processing_time_s = :processing_time_s,
                updated_at = now()
            WHERE id = :id
        """), {
            "id": result_id,
            "annotated_video_url": result.get("annotated_video_url"),
            "summary_url": result.get("summary_url"),
            "report": json.dumps(_sanitize_for_json(result.get("report", {}))),
            "processing_time_s": result.get("processing_time_s"),
        })
        # Auto-judge: once analysis finishes successfully, the Attempt is "completed".
        # Without this the UI badge stays on "Pending" forever for non-judged flows
        # (e.g., plank uploads where there is no human judge step).
        session.execute(
            sqlalchemy.text(
                'UPDATE "Attempt" SET status = \'completed\' WHERE id = :attempt_id'
            ),
            {"attempt_id": attempt_id},
        )
        detected = None
        if auto:
            detected, confidence = lift_type_auto.detection(result, declared)
            if detected:
                session.execute(sqlalchemy.text("""
                    UPDATE "Attempt"
                    SET lift_type = :lift_type, lift_type_source = 'auto',
                        lift_type_confidence = :confidence
                    WHERE id = :attempt_id AND lift_type = 'Auto'
                """), {"attempt_id": attempt_id, "lift_type": detected,
                       "confidence": confidence})
                logger.info(f"Detected lift type {detected} ({confidence}) for attempt {attempt_id}")
            else:
                logger.info(f"No lift type detected for attempt {attempt_id}; stays Auto")
        session.commit()
        status = 'completed'
        from toms_gym.routes.competition_routes import invalidate_champions_cache
        invalidate_champions_cache()
        logger.info(f"Lifting analysis completed: result={result_id}")

        timer.stage("retention")
        _apply_video_retention(get_connection, attempt_id)

        # Best-effort: email the uploader a short link. Never blocks/fails
        # completion — notify_analysis_complete swallows all errors (T9).
        timer.stage("notify")
        try:
            from toms_gym.integrations.analysis_notify import notify_analysis_complete
            notify_analysis_complete(get_connection, 'lifting', str(attempt_id))
        except Exception as notify_err:
            logger.warning(f"Analysis-ready email hook failed: {notify_err}")

    except Exception as e:
        error_msg = str(e)[:1000]
        logger.error(f"Lifting analysis failed: result={result_id}: {error_msg}")
        try:
            session.rollback()
            if _video_deleted_locked(session, attempt_id):
                session.commit()
                logger.warning(f"Lifting failure not stored: result={result_id} attempt={attempt_id} video deleted")
                _apply_video_retention(get_connection, attempt_id)
                return
            if _recount_locked(session, attempt_id):
                session.commit()
                logger.warning(f"RECOUNT_LOCKED_SKIP result={result_id} attempt={attempt_id} failure not stored")
                return
            session.execute(sqlalchemy.text("""
                UPDATE "LiftingResult"
                SET processing_status = 'failed',
                    error_message = :error_message,
                    updated_at = now()
                WHERE id = :id
            """), {"id": result_id, "error_message": error_msg})
            session.commit()
        except Exception:
            session.rollback()
    finally:
        session.close()
        logger.info(format_timing_line(
            'lifting', result_id, attempt_id, status, timer.stages, timer.total(),
            lift_type=lift_type, queue_wait_s=queue_wait,
            engine_reported_s=engine_reported,
            **{f'engine_{k}_s': v for k, v in engine_stages.items()},
        ))

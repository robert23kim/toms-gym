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
    from toms_gym.services.analysis_dispatch import dispatch_enabled
    if dispatch_enabled():
        logger.info("Lifting processor disabled: out-of-request dispatch mode is active")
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
    }
    return mapping.get(db_lift_type, 'bicep_curl')


def store_lifting_success(session, result_id, attempt_id, result):
    """Persist a completed analysis result and auto-complete its Attempt.

    Shared by the synchronous poller (`_process_job`) and the future Cloud
    Run Jobs callback route — both must store results through this exact
    logic. Caller owns the session lifecycle (commit already happens here
    to match prior inline behavior; caller closes the session).
    """
    session.execute(sqlalchemy.text("""
        UPDATE "LiftingResult"
        SET processing_status = 'completed',
            annotated_video_url = :annotated_video_url,
            summary_url = :summary_url,
            report = :report,
            processing_time_s = :processing_time_s,
            normalized_video_url = :normalized_video_url,
            updated_at = now()
        WHERE id = :id
    """), {
        "id": result_id,
        "annotated_video_url": result.get("annotated_video_url"),
        "summary_url": result.get("summary_url"),
        "report": json.dumps(_sanitize_for_json(result.get("report", {}))),
        "processing_time_s": result.get("processing_time_s"),
        "normalized_video_url": result.get("normalized_video_url"),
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
    session.commit()


def store_lifting_failure(session, result_id, error_message):
    """Persist a failed analysis result, truncated to fit the error_message column.

    Returns the truncated message so the caller can log the value actually
    stored. Swallows its own DB errors (rollback) exactly as the inline
    try/except did before extraction.
    """
    error_message = error_message[:1000]
    try:
        session.execute(sqlalchemy.text("""
            UPDATE "LiftingResult"
            SET processing_status = 'failed',
                error_message = :error_message,
                updated_at = now()
            WHERE id = :id
        """), {"id": result_id, "error_message": error_message})
        session.commit()
    except Exception:
        session.rollback()
    return error_message


def _process_job(get_connection, result_id, attempt_id, video_url, lift_type=None):
    """Call the analysis service and store results."""
    session = get_connection()
    try:
        url = f"{ANALYSIS_SERVICE_URL}/analyze-lift"
        logger.info(f"Calling analysis service at: {url}")
        id_token = _get_id_token()

        payload = {
            "video_url": video_url,
            "attempt_id": str(attempt_id),
        }
        if lift_type:
            payload["lift_type"] = _normalize_lift_type(lift_type)

        response = requests.post(
            url,
            json=payload,
            headers={"Authorization": f"Bearer {id_token}"},
            # Must exceed bowling-service's own timeouts (gunicorn 600s / analyze 540s)
            # so the poller waits for long plank analyses instead of giving up early.
            timeout=620,
        )

        if response.status_code != 200:
            raise RuntimeError(f"Service at {url} returned {response.status_code}: {response.text[:500]}")

        result = response.json()

        store_lifting_success(session, result_id, attempt_id, result)
        logger.info(f"Lifting analysis completed: result={result_id}")

    except Exception as e:
        error_msg = store_lifting_failure(session, result_id, str(e))
        logger.error(f"Lifting analysis failed: result={result_id}: {error_msg}")
    finally:
        session.close()

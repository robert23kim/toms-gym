"""Enqueue analysis jobs onto Cloud Tasks or launch them as Cloud Run Jobs.

Replaces the in-process daemon pollers (integrations/lifting_processor.py,
integrations/bowling_processor.py). Two out-of-request launch modes:

- ANALYSIS_DISPATCH_MODE=tasks: enqueues an OIDC-authenticated HTTP task
  that POSTs back to this backend's /jobs/<kind>/<result_id> handler
  (see routes/jobs_routes.py). Still holds a request open while it runs.
- ANALYSIS_DISPATCH_MODE=jobs: launches a Cloud Run Jobs execution directly
  with the analysis inputs as container-arg overrides, so the analysis runs
  with no request clock at all. The result callback route is a separate,
  later task; this only covers the launch.

ANALYSIS_DISPATCH_MODE=poller (default, or any other value) is a no-op
here; the daemon pollers pick up 'queued' rows themselves.
"""
import logging
import os

logger = logging.getLogger(__name__)

# All env reads happen at call time (not import) so tests and Cloud Run
# revisions can flip modes without module reloads.

# Not a secret; matches deploy.py's DeploymentConfig default project_id.
_JOBS_PROJECT_ID = "toms-gym"


def dispatch_enabled() -> bool:
    """True when analysis launch is out-of-request (tasks or jobs mode)."""
    return os.environ.get('ANALYSIS_DISPATCH_MODE', 'poller') in ('tasks', 'jobs')


def _tasks_client():
    from google.cloud import tasks_v2
    return tasks_v2.CloudTasksClient()


def _jobs_client():
    from google.cloud import run_v2
    return run_v2.JobsClient()


def _fetch_dispatch_row(kind: str, result_id: str):
    """Load the video_url (+ lift_type for lifting) a jobs-mode launch needs
    as container-arg overrides. Mirrors the join jobs_routes.py already does
    when a Cloud Tasks push handler picks the row back up."""
    import sqlalchemy
    from toms_gym.db import get_db_connection
    session = get_db_connection()
    try:
        if kind == 'lifting':
            return session.execute(sqlalchemy.text(
                """
                SELECT a.id AS attempt_id, a.video_url, a.lift_type
                FROM "LiftingResult" lr JOIN "Attempt" a ON a.id = lr.attempt_id
                WHERE lr.id = :id
                """
            ), {"id": result_id}).fetchone()
        return session.execute(sqlalchemy.text(
            """
            SELECT a.id AS attempt_id, a.video_url, br.lane_edges_manual
            FROM "BowlingResult" br JOIN "Attempt" a ON a.id = br.attempt_id
            WHERE br.id = :id
            """
        ), {"id": result_id}).fetchone()
    finally:
        session.close()


def _mark_processing(kind: str, result_id: str) -> None:
    import sqlalchemy
    from toms_gym.db import get_db_connection
    table = "LiftingResult" if kind == 'lifting' else "BowlingResult"
    session = get_db_connection()
    try:
        session.execute(sqlalchemy.text(
            f'UPDATE "{table}" SET processing_status = \'processing\', updated_at = now() WHERE id = :id'
        ), {"id": result_id})
        session.commit()
    finally:
        session.close()


def enqueue_analysis_job(kind: str, result_id: str) -> None:
    """kind: 'lifting' | 'bowling'. No-op unless ANALYSIS_DISPATCH_MODE is
    'tasks' or 'jobs'.

    Never raises: an enqueue/launch failure must not fail the user-facing
    request that created the job row; the row stays 'queued' for manual
    re-trigger (or the sweeper).
    """
    mode = os.environ.get('ANALYSIS_DISPATCH_MODE', 'poller')
    if mode not in ('tasks', 'jobs'):
        return
    if kind not in ('lifting', 'bowling'):
        logger.error(f"enqueue_analysis_job: unknown kind {kind!r}")
        return
    if mode == 'tasks':
        _enqueue_via_tasks(kind, result_id)
    else:
        _launch_via_jobs(kind, result_id)


def _enqueue_via_tasks(kind: str, result_id: str) -> None:
    try:
        from google.cloud import tasks_v2
        queue = os.environ['ANALYSIS_TASKS_QUEUE']
        base_url = os.environ['TASKS_TARGET_BASE_URL'].rstrip('/')
        sa_email = os.environ['TASKS_SERVICE_ACCOUNT']
        task = {
            "http_request": {
                "http_method": tasks_v2.HttpMethod.POST,
                "url": f"{base_url}/jobs/{kind}/{result_id}",
                "oidc_token": {
                    "service_account_email": sa_email,
                    "audience": base_url,
                },
            },
            # Must exceed the longest analysis hold (~620s poller timeout today).
            "dispatch_deadline": {"seconds": 900},
        }
        _tasks_client().create_task(parent=queue, task=task)
        logger.info(f"Enqueued {kind} analysis job {result_id}")
    except Exception as e:
        logger.error(f"Failed to enqueue {kind} job {result_id}: {e}")


def _launch_via_jobs(kind: str, result_id: str) -> None:
    try:
        row = _fetch_dispatch_row(kind, result_id)
        if row is None:
            logger.error(f"Failed to launch {kind} job {result_id}: row not found")
            return

        job_short_name = os.environ[f'ANALYSIS_JOB_NAME_{kind.upper()}']
        region = os.environ['ANALYSIS_JOBS_REGION']
        # Reuse the backend's own public URL: already used as the Cloud
        # Tasks OIDC audience above, and it's this backend's callback target
        # either way, so a jobs-mode callback has no reason to differ.
        callback_base = os.environ['TASKS_TARGET_BASE_URL'].rstrip('/')
        job_name = f"projects/{_JOBS_PROJECT_ID}/locations/{region}/jobs/{job_short_name}"

        # attempt_id keys the engine's GCS output paths (lifting/<attempt>/...)
        # so jobs-mode outputs land exactly where the tasks-mode flow puts them.
        args = ["--kind", kind, "--result-id", result_id,
                "--attempt-id", str(row.attempt_id), "--video-url", row.video_url]
        if kind == 'lifting':
            # Same DB-enum -> engine mapping the sync path applies.
            from toms_gym.integrations.lifting_processor import _normalize_lift_type
            args += ["--lift-type", _normalize_lift_type(row.lift_type)]
        elif row.lane_edges_manual:
            import json
            args += ["--lane-edges", json.dumps(row.lane_edges_manual)]
        args += ["--callback", callback_base]

        from google.cloud import run_v2
        request = run_v2.RunJobRequest(
            name=job_name,
            overrides=run_v2.RunJobRequest.Overrides(
                container_overrides=[
                    run_v2.RunJobRequest.Overrides.ContainerOverride(args=args)
                ]
            ),
        )
        _jobs_client().run_job(request=request)
        logger.info(f"Launched {kind} analysis job {result_id}")

        # The execution is already running at this point — a failure here is
        # not a launch failure. Report it distinctly so it isn't mistaken
        # for one, and don't let it look like the row is still un-launched.
        try:
            _mark_processing(kind, result_id)
        except Exception as e:
            logger.error(
                f"Launched {kind} job for {result_id} but failed to mark "
                f"processing — row remains queued; sweeper/manual "
                f"reconciliation needed: {e}"
            )
    except Exception as e:
        logger.error(f"Failed to launch {kind} job {result_id}: {e}")

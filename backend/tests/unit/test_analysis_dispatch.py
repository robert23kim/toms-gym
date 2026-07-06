"""enqueue_analysis_job builds an OIDC HTTP task targeting /jobs/<kind>/<id>."""
import pytest

from toms_gym.services import analysis_dispatch


class FakeTasksClient:
    created = []
    def create_task(self, parent=None, task=None):
        FakeTasksClient.created.append((parent, task))


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
    monkeypatch.setenv("ANALYSIS_TASKS_QUEUE",
                       "projects/toms-gym/locations/us-east1/queues/analysis-jobs")
    monkeypatch.setenv("TASKS_TARGET_BASE_URL",
                       "https://my-python-backend-quyiiugyoq-ue.a.run.app")
    monkeypatch.setenv("TASKS_SERVICE_ACCOUNT",
                       "toms-gym-service@toms-gym.iam.gserviceaccount.com")
    FakeTasksClient.created = []


def test_noop_when_mode_is_poller(monkeypatch):
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "poller")
    monkeypatch.setattr(analysis_dispatch, "_tasks_client", lambda: FakeTasksClient())
    analysis_dispatch.enqueue_analysis_job("lifting", "r-1")
    assert FakeTasksClient.created == []


def test_enqueues_oidc_http_task(monkeypatch):
    monkeypatch.setattr(analysis_dispatch, "_tasks_client", lambda: FakeTasksClient())
    analysis_dispatch.enqueue_analysis_job("lifting", "r-1")
    (parent, task), = FakeTasksClient.created
    assert parent.endswith("queues/analysis-jobs")
    http = task["http_request"]
    assert http["url"] == ("https://my-python-backend-quyiiugyoq-ue.a.run.app/jobs/lifting/r-1")
    assert http["oidc_token"]["service_account_email"].startswith("toms-gym-service@")
    assert task["dispatch_deadline"]["seconds"] == 900


def test_enqueue_errors_are_swallowed(monkeypatch):
    class Boom:
        def create_task(self, **kwargs):
            raise RuntimeError("tasks API down")
    monkeypatch.setattr(analysis_dispatch, "_tasks_client", lambda: Boom())
    analysis_dispatch.enqueue_analysis_job("bowling", "r-2")  # must not raise


def test_noop_when_mode_is_unknown(monkeypatch):
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "bogus")
    monkeypatch.setattr(analysis_dispatch, "_tasks_client", lambda: FakeTasksClient())
    jobs_calls = []
    monkeypatch.setattr(analysis_dispatch, "_jobs_client",
                        lambda: jobs_calls.append("called"))
    analysis_dispatch.enqueue_analysis_job("lifting", "r-1")
    assert FakeTasksClient.created == []
    assert jobs_calls == []


# --- jobs mode: launch a Cloud Run Jobs execution directly ---

class FakeRow:
    def __init__(self, video_url, lift_type=None, attempt_id="att-1",
                 lane_edges_manual=None):
        self.video_url = video_url
        self.lift_type = lift_type
        self.attempt_id = attempt_id
        self.lane_edges_manual = lane_edges_manual


class FakeJobsClient:
    calls = []
    def run_job(self, request=None):
        FakeJobsClient.calls.append(request)


def _set_jobs_env(monkeypatch):
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "jobs")
    monkeypatch.setenv("ANALYSIS_JOB_NAME_LIFTING", "lifting-analysis")
    monkeypatch.setenv("ANALYSIS_JOB_NAME_BOWLING", "bowling-analysis")
    monkeypatch.setenv("ANALYSIS_JOBS_REGION", "us-east1")
    FakeJobsClient.calls = []


def test_jobs_mode_noop_when_mode_is_poller(monkeypatch):
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "poller")
    monkeypatch.setattr(analysis_dispatch, "_jobs_client", lambda: FakeJobsClient())
    analysis_dispatch.enqueue_analysis_job("lifting", "r-1")
    assert FakeJobsClient.calls == []


def test_jobs_mode_unknown_kind_is_noop(monkeypatch):
    _set_jobs_env(monkeypatch)
    monkeypatch.setattr(analysis_dispatch, "_jobs_client", lambda: FakeJobsClient())
    analysis_dispatch.enqueue_analysis_job("golf", "r-1")
    assert FakeJobsClient.calls == []


def test_jobs_mode_lifting_launches_with_exact_overrides(monkeypatch):
    _set_jobs_env(monkeypatch)
    monkeypatch.setattr(analysis_dispatch, "_jobs_client", lambda: FakeJobsClient())
    monkeypatch.setattr(analysis_dispatch, "_fetch_dispatch_row",
                        lambda kind, rid: FakeRow("https://vid/lifting.mp4", "Squat",
                                                  attempt_id="att-10"))
    marked = []
    monkeypatch.setattr(analysis_dispatch, "_mark_processing",
                        lambda kind, rid: marked.append((kind, rid)))

    analysis_dispatch.enqueue_analysis_job("lifting", "r-10")

    (request,) = FakeJobsClient.calls
    assert request.name == "projects/toms-gym/locations/us-east1/jobs/lifting-analysis"
    args = list(request.overrides.container_overrides[0].args)
    assert args == [
        "--kind", "lifting",
        "--result-id", "r-10",
        "--attempt-id", "att-10",
        "--video-url", "https://vid/lifting.mp4",
        "--lift-type", "squat",  # DB enum 'Squat' normalized for the engine
        "--callback", "https://my-python-backend-quyiiugyoq-ue.a.run.app",
    ]
    assert marked == [("lifting", "r-10")]


def test_jobs_mode_bowling_launches_without_lift_type(monkeypatch):
    _set_jobs_env(monkeypatch)
    monkeypatch.setattr(analysis_dispatch, "_jobs_client", lambda: FakeJobsClient())
    monkeypatch.setattr(analysis_dispatch, "_fetch_dispatch_row",
                        lambda kind, rid: FakeRow("https://vid/bowling.mp4",
                                                  attempt_id="att-11"))
    marked = []
    monkeypatch.setattr(analysis_dispatch, "_mark_processing",
                        lambda kind, rid: marked.append((kind, rid)))

    analysis_dispatch.enqueue_analysis_job("bowling", "r-11")

    (request,) = FakeJobsClient.calls
    assert request.name == "projects/toms-gym/locations/us-east1/jobs/bowling-analysis"
    args = list(request.overrides.container_overrides[0].args)
    assert args == [
        "--kind", "bowling",
        "--result-id", "r-11",
        "--attempt-id", "att-11",
        "--video-url", "https://vid/bowling.mp4",
        "--callback", "https://my-python-backend-quyiiugyoq-ue.a.run.app",
    ]
    assert marked == [("bowling", "r-11")]


def test_jobs_mode_bowling_passes_manual_lane_edges_as_json(monkeypatch):
    """Manual lane-edge annotations must survive the jobs-mode hop — the tasks
    path passes them via the push handler; jobs mode carries them as a CLI arg."""
    import json
    _set_jobs_env(monkeypatch)
    monkeypatch.setattr(analysis_dispatch, "_jobs_client", lambda: FakeJobsClient())
    edges = {"left": [[0, 0], [1, 1]], "right": [[5, 0], [6, 1]]}
    monkeypatch.setattr(analysis_dispatch, "_fetch_dispatch_row",
                        lambda kind, rid: FakeRow("https://vid/bowling.mp4",
                                                  attempt_id="att-17",
                                                  lane_edges_manual=edges))
    monkeypatch.setattr(analysis_dispatch, "_mark_processing", lambda kind, rid: None)

    analysis_dispatch.enqueue_analysis_job("bowling", "r-17")

    (request,) = FakeJobsClient.calls
    args = list(request.overrides.container_overrides[0].args)
    idx = args.index("--lane-edges")
    assert json.loads(args[idx + 1]) == edges
    assert args[-2:] == ["--callback", "https://my-python-backend-quyiiugyoq-ue.a.run.app"]


def test_jobs_mode_lifting_normalizes_db_enum_lift_type(monkeypatch):
    """DB stores 'Bicep Curl'; the engine expects 'bicep_curl' — same mapping
    the sync path applies in lifting_processor."""
    _set_jobs_env(monkeypatch)
    monkeypatch.setattr(analysis_dispatch, "_jobs_client", lambda: FakeJobsClient())
    monkeypatch.setattr(analysis_dispatch, "_fetch_dispatch_row",
                        lambda kind, rid: FakeRow("https://vid/l.mp4", "Bicep Curl"))
    monkeypatch.setattr(analysis_dispatch, "_mark_processing", lambda kind, rid: None)

    analysis_dispatch.enqueue_analysis_job("lifting", "r-18")

    (request,) = FakeJobsClient.calls
    args = list(request.overrides.container_overrides[0].args)
    assert args[args.index("--lift-type") + 1] == "bicep_curl"


def test_jobs_mode_failed_launch_leaves_row_queued(monkeypatch):
    _set_jobs_env(monkeypatch)

    class Boom:
        def run_job(self, request=None):
            raise RuntimeError("Cloud Run Jobs API down")

    monkeypatch.setattr(analysis_dispatch, "_jobs_client", lambda: Boom())
    monkeypatch.setattr(analysis_dispatch, "_fetch_dispatch_row",
                        lambda kind, rid: FakeRow("https://vid/b.mp4"))
    marked = []
    monkeypatch.setattr(analysis_dispatch, "_mark_processing",
                        lambda kind, rid: marked.append((kind, rid)))

    analysis_dispatch.enqueue_analysis_job("bowling", "r-12")  # must not raise
    assert marked == []


def test_jobs_mode_mark_processing_failure_after_successful_launch_is_distinct(
        monkeypatch, caplog):
    """run_job already launched the execution — a failure marking the row
    'processing' afterward is not a launch failure and must be logged and
    swallowed distinctly, not folded into the "Failed to launch" message."""
    _set_jobs_env(monkeypatch)
    monkeypatch.setattr(analysis_dispatch, "_jobs_client", lambda: FakeJobsClient())
    monkeypatch.setattr(analysis_dispatch, "_fetch_dispatch_row",
                        lambda kind, rid: FakeRow("https://vid/e.mp4", "squat"))

    def boom_mark(kind, rid):
        raise RuntimeError("db connection reset")

    monkeypatch.setattr(analysis_dispatch, "_mark_processing", boom_mark)

    with caplog.at_level("ERROR"):
        analysis_dispatch.enqueue_analysis_job("lifting", "r-16")  # must not raise

    (request,) = FakeJobsClient.calls  # the execution really was launched
    assert request.name == "projects/toms-gym/locations/us-east1/jobs/lifting-analysis"
    assert not any("Failed to launch" in r.message for r in caplog.records)
    assert any(
        "Launched lifting job for r-16 but failed to mark processing" in r.message
        and "row remains queued" in r.message
        for r in caplog.records
    )


def test_jobs_mode_client_constructor_failure_is_swallowed(monkeypatch):
    _set_jobs_env(monkeypatch)

    def boom_client():
        raise RuntimeError("no credentials in this environment")

    monkeypatch.setattr(analysis_dispatch, "_jobs_client", boom_client)
    monkeypatch.setattr(analysis_dispatch, "_fetch_dispatch_row",
                        lambda kind, rid: FakeRow("https://vid/c.mp4"))
    marked = []
    monkeypatch.setattr(analysis_dispatch, "_mark_processing",
                        lambda kind, rid: marked.append((kind, rid)))

    analysis_dispatch.enqueue_analysis_job("lifting", "r-13")  # must not raise
    assert marked == []


def test_jobs_mode_missing_job_name_env_var_is_swallowed(monkeypatch):
    _set_jobs_env(monkeypatch)
    monkeypatch.delenv("ANALYSIS_JOB_NAME_LIFTING", raising=False)
    monkeypatch.setattr(analysis_dispatch, "_jobs_client", lambda: FakeJobsClient())
    monkeypatch.setattr(analysis_dispatch, "_fetch_dispatch_row",
                        lambda kind, rid: FakeRow("https://vid/d.mp4"))
    marked = []
    monkeypatch.setattr(analysis_dispatch, "_mark_processing",
                        lambda kind, rid: marked.append((kind, rid)))

    analysis_dispatch.enqueue_analysis_job("lifting", "r-14")  # must not raise
    assert FakeJobsClient.calls == []
    assert marked == []


def test_jobs_mode_row_not_found_is_swallowed(monkeypatch):
    _set_jobs_env(monkeypatch)
    monkeypatch.setattr(analysis_dispatch, "_jobs_client", lambda: FakeJobsClient())
    monkeypatch.setattr(analysis_dispatch, "_fetch_dispatch_row",
                        lambda kind, rid: None)
    marked = []
    monkeypatch.setattr(analysis_dispatch, "_mark_processing",
                        lambda kind, rid: marked.append((kind, rid)))

    analysis_dispatch.enqueue_analysis_job("lifting", "r-15")  # must not raise
    assert FakeJobsClient.calls == []
    assert marked == []

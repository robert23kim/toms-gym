from datetime import datetime
from unittest.mock import MagicMock, patch

import pytest
from flask import Flask

from toms_gym.routes.lifting_routes import lifting_bp


@pytest.fixture
def client():
    app = Flask(__name__)
    app.config["TESTING"] = True
    app.register_blueprint(lifting_bp)
    return app.test_client()


def _result_row(**overrides):
    row = MagicMock()
    row.id = "r1"
    row.attempt_id = "a1"
    row.processing_status = "completed"
    row.annotated_video_url = "https://cdn/annotated.mp4"
    row.summary_url = None
    row.report = {"total_reps": 12}
    row.processing_time_s = 42.5
    row.error_message = None
    row.created_at = datetime(2026, 8, 29, 1, 0, 0)
    row.updated_at = datetime(2026, 8, 29, 1, 5, 0)
    row.attempt_created_at = datetime(2026, 8, 29, 0, 58, 0)
    row.user_id = "u1"
    row.competition_id = "c1"
    row.lift_type = "Pushup"
    row.lift_type_source = "user"
    row.lift_type_confidence = None
    row.video_deleted_at = None
    row.delete_video_after_analysis = False
    row.within_ask_window = True
    row.challenge_ended = False
    row.reviewer_name = None
    for key in ("id", "attempt_id", "claimant_is_admin", "metric", "machine_value", "claimed_value", "note",
                "reviewer_value", "final_value", "status", "decide_by", "created_at", "decided_at",
                "reader_status", "reader_value", "reader_annotated_video_url", "claimant_name"):
        setattr(row, f"r_{key}", None)
    for k, v in overrides.items():
        setattr(row, k, v)
    return row


def _session(row):
    session = MagicMock()
    session.execute.return_value.fetchone.return_value = row
    session.execute.return_value.mappings.return_value.fetchone.return_value = None
    return session


def test_result_carries_ids_needed_to_deep_link(client):
    session = _session(_result_row())
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session):
        resp = client.get("/lifting/result/a1")

    assert resp.status_code == 200
    body = resp.get_json()
    assert body["attempt_id"] == "a1"
    assert body["processing_status"] == "completed"
    assert body["user_id"] == "u1"
    assert body["competition_id"] == "c1"
    sql = str(session.execute.call_args_list[0][0][0])
    assert '"UserCompetition"' in sql and "LEFT JOIN" in sql


def test_result_without_linked_competition_still_returns(client):
    session = _session(_result_row(user_id=None, competition_id=None))
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session):
        resp = client.get("/lifting/result/a1")

    assert resp.status_code == 200
    body = resp.get_json()
    assert body["user_id"] is None
    assert body["competition_id"] is None


def test_missing_result_is_404(client):
    session = _session(None)
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session):
        resp = client.get("/lifting/result/nope")

    assert resp.status_code == 404


def test_result_carries_the_attempt_upload_time(client):
    session = _session(_result_row())
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session):
        body = client.get("/lifting/result/a1").get_json()

    assert body["attempt_created_at"] == "2026-08-29T00:58:00"
    assert "a.created_at AS attempt_created_at" in str(session.execute.call_args_list[0][0][0])


def test_result_without_attempt_time_returns_null(client):
    session = _session(_result_row(attempt_created_at=None))
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session):
        body = client.get("/lifting/result/a1").get_json()

    assert body["attempt_created_at"] is None


# --- delete my video after analysis ------------------------------------------

def test_result_of_a_deleted_video_hides_every_footage_link(client):
    report = {"total_reps": 12, "rep_metrics": [{"metrics": [{"name": "depth", "clip_url": "https://c/1.mp4"}]}]}
    session = _session(_result_row(video_deleted_at=datetime(2026, 11, 28, 20, 0),
                                   delete_video_after_analysis=True,
                                   summary_url="https://cdn/summary.json", report=report))
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session):
        body = client.get("/lifting/result/a1").get_json()
    assert body["video_deleted"] is True
    assert body["delete_video_after_analysis"] is True
    assert body["annotated_video_url"] is None and body["summary_url"] is None
    assert body["report"]["total_reps"] == 12
    assert body["report"]["rep_metrics"][0]["metrics"][0]["clip_url"] is None
    assert "video_deleted_at" not in body
    sql = str(session.execute.call_args_list[0][0][0])
    assert "a.video_deleted_at" in sql and "a.delete_video_after_analysis" in sql


def test_result_of_a_kept_video_is_unchanged(client):
    session = _session(_result_row())
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session):
        body = client.get("/lifting/result/a1").get_json()
    assert body["video_deleted"] is False
    assert body["delete_video_after_analysis"] is False
    assert body["annotated_video_url"] == "https://cdn/annotated.mp4"


def _analyze_session(deleted_at, deleted_under_lock=None):
    """deleted_under_lock: what the requeue's locked re-read sees (a deletion that committed meanwhile)."""
    from types import SimpleNamespace
    session = MagicMock()
    locked = deleted_at if deleted_under_lock is None else deleted_under_lock

    def execute(statement, params=None):
        sql = str(statement)
        r = MagicMock()
        if "FOR UPDATE" in sql and 'FROM "Attempt"' in sql:
            r.fetchone.return_value = SimpleNamespace(video_deleted_at=locked)
        elif 'FROM "Attempt" WHERE id' in sql:
            r.fetchone.return_value = SimpleNamespace(id="a1", video_url="v", video_deleted_at=deleted_at)
        elif 'FROM "LiftingResult"' in sql:
            r.fetchone.return_value = SimpleNamespace(id="r1", processing_status="completed")
        return r
    session.execute.side_effect = execute
    return session


def test_reanalysis_of_a_deleted_video_is_409_and_queues_nothing(client):
    session = _analyze_session(datetime(2026, 11, 28, 20, 0))
    enqueued = []
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session), \
         patch("toms_gym.routes.lifting_routes.enqueue_analysis_job",
               side_effect=lambda *a: enqueued.append(a)):
        resp = client.post("/lifting/analyze/a1")
    assert resp.status_code == 409
    assert resp.get_json() == {"error": "Video was deleted after analysis", "video_deleted": True}
    assert enqueued == []
    assert not [c for c in session.execute.call_args_list if "UPDATE" in str(c.args[0])]


def test_reanalysis_racing_a_deletion_is_409_and_keeps_the_report(client):
    session = _analyze_session(None, deleted_under_lock=datetime(2026, 11, 28, 20, 0))
    enqueued = []
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session), \
         patch("toms_gym.routes.lifting_routes.enqueue_analysis_job",
               side_effect=lambda *a: enqueued.append(a)):
        resp = client.post("/lifting/analyze/a1")
    assert resp.status_code == 409
    assert resp.get_json()["video_deleted"] is True
    assert enqueued == []
    assert not [c for c in session.execute.call_args_list if 'UPDATE "LiftingResult"' in str(c.args[0])]
    session.rollback.assert_called()


def test_reanalysis_of_a_kept_video_still_queues(client):
    session = _analyze_session(None)
    enqueued = []
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session), \
         patch("toms_gym.routes.lifting_routes.enqueue_analysis_job",
               side_effect=lambda *a: enqueued.append(a)):
        resp = client.post("/lifting/analyze/a1")
    assert resp.status_code == 200
    assert enqueued == [("lifting", "r1")]


def _requeue_session(status, stale):
    from types import SimpleNamespace
    session = MagicMock()

    def execute(statement, params=None):
        sql = str(statement)
        r = MagicMock()
        if "FOR UPDATE" in sql:
            r.fetchone.return_value = SimpleNamespace(video_deleted_at=None)
        elif 'FROM "Attempt" WHERE id' in sql:
            r.fetchone.return_value = SimpleNamespace(id="a1", video_url="v", video_deleted_at=None)
        elif 'FROM "LiftingResult"' in sql:
            r.fetchone.return_value = SimpleNamespace(id="r1", processing_status=status, stale=stale)
        return r
    session.execute.side_effect = execute
    return session


@pytest.mark.parametrize("status", ["queued", "processing"])
def test_reanalysis_requeues_a_stuck_job(client, status):
    session = _requeue_session(status, stale=True)
    enqueued = []
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session), \
         patch("toms_gym.routes.lifting_routes.enqueue_analysis_job",
               side_effect=lambda *a: enqueued.append(a)):
        resp = client.post("/lifting/analyze/a1")
    assert resp.status_code == 200
    assert resp.get_json()["status"] == "queued"
    assert enqueued == [("lifting", "r1")]
    select = next(str(c.args[0]) for c in session.execute.call_args_list if 'FROM "LiftingResult"' in str(c.args[0]))
    assert "updated_at" in select and "make_interval" in select


def test_reanalysis_leaves_a_recent_job_alone(client):
    session = _requeue_session("processing", stale=False)
    enqueued = []
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session), \
         patch("toms_gym.routes.lifting_routes.enqueue_analysis_job",
               side_effect=lambda *a: enqueued.append(a)):
        resp = client.post("/lifting/analyze/a1")
    assert resp.status_code == 200
    assert resp.get_json()["message"] == "Analysis already in progress"
    assert enqueued == []


def _locked_session(recount_status):
    from types import SimpleNamespace
    session = MagicMock()

    def execute(statement, params=None):
        sql = str(statement)
        r = MagicMock()
        if 'FROM "Recount"' in sql:
            r.scalar.return_value = recount_status
        elif "FOR UPDATE" in sql:
            r.fetchone.return_value = SimpleNamespace(video_deleted_at=None)
        elif 'FROM "Attempt" WHERE id' in sql:
            r.fetchone.return_value = SimpleNamespace(id="a1", video_url="v", video_deleted_at=None)
        elif 'FROM "LiftingResult"' in sql:
            r.fetchone.return_value = SimpleNamespace(id="r1", processing_status="completed", stale=False)
        return r
    session.execute.side_effect = execute
    return session


@pytest.mark.parametrize("recount_status", ["open", "accepted"])
def test_reanalysis_under_a_recount_is_409_and_rolls_back_the_rotation(client, recount_status):
    session = _locked_session(recount_status)
    enqueued = []
    with patch("toms_gym.routes.lifting_routes.get_db_connection", return_value=session), \
         patch("toms_gym.routes.lifting_routes.enqueue_analysis_job", side_effect=lambda *a: enqueued.append(a)), \
         patch.dict("os.environ", {"ADMIN_TOKEN": "t"}):
        resp = client.post("/lifting/analyze/a1", json={"video_rotation": 90}, headers={"X-Admin-Token": "t"})
    assert resp.status_code == 409
    assert resp.get_json() == {"error": "recount", "recount_status": recount_status}
    assert enqueued == []
    session.rollback.assert_called()
    session.commit.assert_not_called()
    assert not [c for c in session.execute.call_args_list if 'UPDATE "LiftingResult"' in str(c.args[0])]


def test_lift_type_change_under_a_recount_is_409_and_rolls_back():
    from flask import Flask
    from types import SimpleNamespace
    from toms_gym.routes.attempt_routes import attempt_bp
    app = Flask(__name__)
    app.register_blueprint(attempt_bp)
    session = _locked_session("open")
    base = session.execute.side_effect

    def execute(statement, params=None):
        if 'LEFT JOIN "LiftingResult" lr ON lr.attempt_id = a.id' in str(statement):
            r = MagicMock()
            r.fetchone.return_value = SimpleNamespace(
                id="a1", lift_type="Situp", weight_kg=0, video_url="v", video_deleted_at=None, user_id="u1",
                competition_id="c1", description='Club - {"lifttypes": ["Situp", "Pushup"]}',
                processing_status="completed")
            return r
        return base(statement, params)
    session.execute.side_effect = execute
    with patch("toms_gym.routes.attempt_routes.get_db_connection", return_value=session), \
         patch("toms_gym.routes.lifting_routes.enqueue_analysis_job"), \
         patch.dict("os.environ", {"AUTO_LIFT_TYPE": "1"}):
        resp = app.test_client().post("/attempts/11111111-1111-1111-1111-111111111111/lift-type",
                                      json={"user_id": "u1", "lift_type": "Pushup"})
    assert resp.status_code == 409 and resp.get_json() == {"error": "recount", "recount_status": "open"}
    session.rollback.assert_called()
    session.commit.assert_not_called()

"""DB-free mapping tests: frontend label -> DB enum -> engine lift_type.

The three-hop mapping (frontend id -> Postgres lift_type enum -> analysis
engine name) lives in two modules that are easy to let drift apart, so pin
both hops here.
"""
from toms_gym.integrations.lifting_processor import _normalize_lift_type
from toms_gym.routes.upload_routes import LIFT_TYPE_MAPPING


def test_pushup_frontend_label_maps_to_db_enum():
    assert LIFT_TYPE_MAPPING["Pushup"] == "Pushup"


def test_pushup_db_enum_maps_to_engine_name():
    assert _normalize_lift_type("Pushup") == "pushup"


def test_plank_mapping_is_unchanged():
    assert LIFT_TYPE_MAPPING["Plank"] == "Plank"
    assert _normalize_lift_type("Plank") == "plank"


def test_unknown_still_falls_back_to_bicep_curl():
    assert _normalize_lift_type("Zumba") == "bicep_curl"


def test_situp_frontend_label_maps_to_db_enum():
    assert LIFT_TYPE_MAPPING["Situp"] == "Situp"


def test_situp_db_enum_maps_to_engine_name():
    assert _normalize_lift_type("Situp") == "situp"


# --- delete my video after analysis: the completion hook ---------------------

import datetime as _dt
from types import SimpleNamespace as _NS
from unittest.mock import MagicMock as _MM

import pytest

from toms_gym.integrations import lifting_processor as _lp
import toms_gym.integrations.analysis_notify as _notify

_ATTEMPT = "33333333-3333-4333-8333-333333333333"
_RESULT = "66666666-6666-4666-8666-666666666666"
_BUCKET = "jtr-lift-u-4ever-cool-bucket"
_ORIGINAL = "videos/20261128_lift.mp4"


class _Blob:
    def __init__(self, bucket, name):
        self.bucket, self.name = bucket, name

    def exists(self):
        return self.name in self.bucket.objects

    def delete(self):
        if self.bucket.broken:
            raise RuntimeError("GCS down")
        self.bucket.objects.discard(self.name)


class _Bucket:
    name = _BUCKET

    def __init__(self, objects, broken=False):
        self.objects, self.broken = set(objects), broken

    def blob(self, name):
        return _Blob(self, name)

    def list_blobs(self, prefix=None):
        return [_Blob(self, n) for n in sorted(self.objects) if n.startswith(prefix)]


def _job_session(flag=True, deleted_at=None, pending=()):
    """Answers the processor's and the retention step's SQL; records statements."""
    state = {"deleted_at": deleted_at, "status": "processing"}
    session = _MM()

    def execute(statement, params=None):
        sql = str(statement)
        r = _MM()
        if "SELECT created_at" in sql:
            r.scalar.return_value = None
        elif 'SELECT video_deleted_at FROM "Attempt"' in sql and "FOR UPDATE" in sql:
            r.fetchone.return_value = _NS(video_deleted_at=state["deleted_at"])
        elif "SELECT delete_video_after_analysis" in sql:
            r.fetchone.return_value = _NS(
                delete_video_after_analysis=flag, video_deleted_at=state["deleted_at"],
                lift_type="Plank",
                video_url=f"https://storage.googleapis.com/{_BUCKET}/{_ORIGINAL}")
        elif "SELECT processing_status, annotated_video_url" in sql:
            r.fetchone.return_value = _NS(
                processing_status=state["status"],
                annotated_video_url=f"https://storage.googleapis.com/{_BUCKET}/lifting/{_ATTEMPT}/annotated.mp4",
                summary_url=f"https://storage.googleapis.com/{_BUCKET}/lifting/{_ATTEMPT}/summary.json",
                normalized_video_url=None)
        elif "SET processing_status = 'completed'" in sql:
            state["status"] = "completed"
        elif "SET processing_status = 'failed'" in sql:
            state["status"] = "failed"
        elif 'SELECT COUNT(*) FROM "Attempt"' in sql:
            r.scalar.return_value = 0
        elif "SET video_deleted_at = now()" in sql:
            state["deleted_at"] = _dt.datetime(2026, 11, 28, tzinfo=_dt.timezone.utc)
            r.fetchone.return_value = (state["deleted_at"],)
        elif "delete_video_after_analysis" in sql and "LIMIT :limit" in sql:
            r.fetchall.return_value = [(p,) for p in pending]
        return r

    session.execute.side_effect = execute
    return session, state


def _statuses(session):
    return [str(c.args[0]) for c in session.execute.call_args_list
            if "processing_status = 'failed'" in str(c.args[0])]


def _run(monkeypatch, session, bucket, calls):
    body = {"annotated_video_url": "a", "summary_url": "s", "processing_time_s": 1.0,
            "report": {"total_in_plank_s": 30.0}}
    monkeypatch.setattr(_lp, "_get_id_token", lambda: "tok")
    monkeypatch.setattr(_lp.requests, "post",
                        lambda *a, **k: _NS(status_code=200, json=lambda: body, text=""))
    monkeypatch.setattr(_lp, "_retention_bucket", lambda: bucket)
    monkeypatch.setattr(_notify, "notify_analysis_complete",
                        lambda *a, **k: calls.append(("ready", a[1], a[2])))
    _lp._process_job(lambda: session, _RESULT, _ATTEMPT,
                     f"https://storage.googleapis.com/{_BUCKET}/{_ORIGINAL}", "Plank")


def _prod_objects():
    return {_ORIGINAL, f"lifting/{_ATTEMPT}/annotated.mp4", f"lifting/{_ATTEMPT}/summary.json",
            f"lifting/{_ATTEMPT}/clips/rep1.mp4"}


def test_flag_on_deletes_then_emails_and_still_sends_ready(monkeypatch):
    calls = []
    session, state = _job_session(flag=True)
    bucket = _Bucket(_prod_objects())
    monkeypatch.setattr(_notify, "notify_video_deleted",
                        lambda gc, aid: calls.append(("deleted", aid, bucket.objects.copy())))
    _run(monkeypatch, session, bucket, calls)
    assert bucket.objects == set()
    assert state["deleted_at"] is not None
    assert calls == [("deleted", _ATTEMPT, set()), ("ready", "lifting", _ATTEMPT)]
    assert _statuses(session) == []


def test_flag_off_keeps_everything_and_sends_no_deleted_email(monkeypatch):
    calls = []
    session, state = _job_session(flag=False)
    bucket = _Bucket(_prod_objects())
    monkeypatch.setattr(_notify, "notify_video_deleted", lambda gc, aid: calls.append("deleted"))
    _run(monkeypatch, session, bucket, calls)
    assert bucket.objects == _prod_objects()
    assert state["deleted_at"] is None
    assert calls == [("ready", "lifting", _ATTEMPT)]


def test_failed_delete_keeps_completion_and_sends_no_deleted_email(monkeypatch):
    calls = []
    session, state = _job_session(flag=True)
    bucket = _Bucket(_prod_objects(), broken=True)
    monkeypatch.setattr(_notify, "notify_video_deleted", lambda gc, aid: calls.append("deleted"))
    _run(monkeypatch, session, bucket, calls)
    assert state["deleted_at"] is None
    assert calls == [("ready", "lifting", _ATTEMPT)]
    assert _statuses(session) == []


def test_a_raising_retention_step_keeps_completion(monkeypatch):
    calls = []
    session, _ = _job_session(flag=True)

    def boom():
        raise RuntimeError("no bucket")
    monkeypatch.setattr(_notify, "notify_video_deleted", lambda gc, aid: calls.append("deleted"))
    _run(monkeypatch, session, None, calls)
    monkeypatch.setattr(_lp, "_retention_bucket", boom)
    _lp._process_job(lambda: session, _RESULT, _ATTEMPT, "v", "Plank")
    assert _statuses(session) == []
    assert ("ready", "lifting", _ATTEMPT) in calls


def test_a_raising_deleted_email_keeps_completion(monkeypatch):
    calls = []
    session, _ = _job_session(flag=True)

    def boom(gc, aid):
        raise RuntimeError("smtp exploded outside the guard")
    monkeypatch.setattr(_notify, "notify_video_deleted", boom)
    _run(monkeypatch, session, _Bucket(_prod_objects()), calls)
    assert _statuses(session) == []
    assert calls == [("ready", "lifting", _ATTEMPT)]


def _stored(session):
    return [str(c.args[0]) for c in session.execute.call_args_list
            if "SET processing_status = 'completed'" in str(c.args[0])]


def test_a_duplicate_run_after_deletion_stores_nothing_and_resweeps(monkeypatch):
    calls = []
    marked = _dt.datetime(2026, 11, 28, tzinfo=_dt.timezone.utc)
    session, state = _job_session(flag=True, deleted_at=marked)
    state["status"] = "completed"
    reupload = {f"lifting/{_ATTEMPT}/annotated.mp4", f"lifting/{_ATTEMPT}/clips/rep1.mp4"}
    bucket = _Bucket(reupload | {"videos/other.mp4"})
    monkeypatch.setattr(_notify, "notify_video_deleted", lambda gc, aid: calls.append(("deleted", aid)))
    _run(monkeypatch, session, bucket, calls)
    assert _stored(session) == [] and _statuses(session) == []
    assert state["status"] == "completed" and state["deleted_at"] == marked
    assert bucket.objects == {"videos/other.mp4"}
    assert ("ready", "lifting", _ATTEMPT) not in calls


def test_a_duplicate_run_whose_engine_fails_after_deletion_never_marks_failed(monkeypatch):
    calls = []
    session, state = _job_session(flag=True, deleted_at=_dt.datetime(2026, 11, 28, tzinfo=_dt.timezone.utc))
    state["status"] = "completed"
    monkeypatch.setattr(_lp, "_get_id_token", lambda: "tok")
    monkeypatch.setattr(_lp.requests, "post",
                        lambda *a, **k: _NS(status_code=500, json=lambda: {}, text="original 404"))
    monkeypatch.setattr(_lp, "_retention_bucket", lambda: _Bucket(set()))
    monkeypatch.setattr(_notify, "notify_video_deleted", lambda gc, aid: calls.append(("deleted", aid)))
    _lp._process_job(lambda: session, _RESULT, _ATTEMPT, "v", "Plank")
    assert _statuses(session) == []
    assert state["status"] == "completed"


def test_completion_retries_earlier_pending_deletions(monkeypatch):
    calls = []
    earlier = "88888888-8888-4888-8888-888888888888"
    session, _ = _job_session(flag=True, pending=[earlier])
    bucket = _Bucket(_prod_objects())
    seen = []
    from toms_gym.services import video_retention as _vr
    real = _vr.delete_attempt_video
    monkeypatch.setattr(_vr, "delete_attempt_video",
                        lambda gc, b, aid: seen.append(aid) or real(gc, b, aid))
    monkeypatch.setattr(_notify, "notify_video_deleted", lambda gc, aid: calls.append(("deleted", aid)))
    _run(monkeypatch, session, bucket, calls)
    assert seen == [_ATTEMPT, earlier]
    pending_sql = [str(c.args[0]) for c in session.execute.call_args_list if "LIMIT :limit" in str(c.args[0])]
    assert len(pending_sql) == 1 and "video_deleted_at IS NULL" in pending_sql[0]

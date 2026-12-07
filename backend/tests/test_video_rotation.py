"""video_rotation from the Android recorder (docs/sessions/2026-12-06-tom-jess-uploads/judge.md section 7), DB-free.

Upload stores it, dispatch sends it to the engine only for 90/180/270, and an admin
override on POST /lifting/analyze/<id> repairs stored clips.
"""
import re
from io import BytesIO
from types import SimpleNamespace

import pytest

from toms_gym.integrations import lifting_processor
from toms_gym.services.video_rotation import engine_video_rotation, parse_video_rotation
from tests.test_lift_type_auto import (
    ATTEMPT_ID, COMP_ID, RESULT_ID, USER_ID, _ATTEMPT_LOCK, _Engine, _dispatch_session, _kept,
    _report, _sqls, _use, _writes, bucket, client, fresh_champions_cache, _upload_session,
)

SINGLE_DESC = 'Gym - {"lifttypes": ["Pushup"], "weightclasses": [], "gender": ""}'
ROTATION_READ = 'SELECT video_rotation FROM "Attempt"'
TOKEN = "s3cret"


# --------------------------------------------------------------------------- #
# parse_video_rotation / engine_video_rotation
# --------------------------------------------------------------------------- #

@pytest.mark.parametrize("value,expected", [
    (0, 0), (90, 90), (180, 180), (270, 270),
    ("0", 0), ("90", 90), (" 270 ", 270),
    (None, None), ("", None), (45, None), (360, None), (-90, None), ("90deg", None),
    (90.0, None), (True, None), (False, None), ([90], None), ({"v": 90}, None),
])
def test_parse_video_rotation(value, expected):
    assert parse_video_rotation(value) == expected


@pytest.mark.parametrize("value,expected", [
    (90, 90), (180, 180), (270, 270), (0, None), (None, None), (45, None), (True, None), ("90", None),
])
def test_engine_video_rotation_only_for_a_real_turn(value, expected):
    assert engine_video_rotation(value) == expected


# --------------------------------------------------------------------------- #
# Upload paths store it; without it the INSERT is today's
# --------------------------------------------------------------------------- #

def _finalize(client, **extra):
    return client.post("/upload/finalize", json={
        "object_name": "videos/x.mp4",
        "public_url": "https://storage.googleapis.com/test-bucket/videos/x.mp4",
        "competition_id": COMP_ID, "user_id": USER_ID,
        "lift_type": "Pushup", "weight": "0", **extra,
    })


def _multipart(client, **extra):
    return client.post("/upload", data={
        "video": (BytesIO(b"bytes"), "recording-1.mp4"),
        "competition_id": COMP_ID, "user_id": USER_ID,
        "lift_type": "Pushup", "weight": "0", **extra,
    }, content_type="multipart/form-data")


def _attempt_inserts(session):
    return [(str(c.args[0]), c.args[1]) for c in session.execute.call_args_list
            if 'INSERT INTO "Attempt"' in str(c.args[0])]


TODAYS_COLUMNS = ["id", "user_competition_id", "lift_type", "weight_kg", "status", "video_url",
                  "delete_video_after_analysis"]


def _columns_and_values(sql):
    match = re.search(r'INSERT INTO "Attempt"\s*\(([^)]*)\)\s*VALUES\s*\(([^)]*)\)', sql)
    assert match, sql
    return ([c.strip() for c in match.group(1).split(",")],
            [v.strip() for v in match.group(2).split(",")])


@pytest.mark.parametrize("post", [_finalize, _multipart])
@pytest.mark.parametrize("sent,stored", [(90, 90), ("270", 270), (0, 0)])
def test_upload_stores_the_rotation(client, bucket, monkeypatch, post, sent, stored):
    session = _upload_session(SINGLE_DESC)
    _use(monkeypatch, session)
    assert post(client, video_rotation=sent).status_code == 200
    [(sql, params)] = _attempt_inserts(session)
    columns, values = _columns_and_values(sql)
    assert columns == TODAYS_COLUMNS + ["video_rotation"]
    assert values == [f":{c}" for c in columns]
    assert params["video_rotation"] == stored


@pytest.mark.parametrize("post", [_finalize, _multipart])
@pytest.mark.parametrize("extra", [{}, {"video_rotation": 45}, {"video_rotation": "sideways"}])
def test_upload_without_a_valid_rotation_runs_todays_insert(client, bucket, monkeypatch, post, extra):
    session = _upload_session(SINGLE_DESC)
    _use(monkeypatch, session)
    assert post(client, **extra).status_code == 200
    [(sql, params)] = _attempt_inserts(session)
    columns, values = _columns_and_values(sql)
    assert columns == TODAYS_COLUMNS
    assert values == [f":{c}" for c in columns]
    assert "video_rotation" not in sql
    assert "video_rotation" not in params


# --------------------------------------------------------------------------- #
# Dispatch: the engine payload
# --------------------------------------------------------------------------- #

def _rotation_job(monkeypatch, stored, lift_type="Pushup", read_error=None):
    def rotation(r):
        if read_error is not None:
            r.fetchone.side_effect = read_error
        else:
            r.fetchone.return_value = SimpleNamespace(video_rotation=stored)

    def created(r):
        r.scalar.return_value = None
    session = _dispatch_session([(_ATTEMPT_LOCK, _kept), (ROTATION_READ, rotation), ("SELECT created_at", created)])
    engine = _Engine(_report())
    monkeypatch.setattr(lifting_processor, "_get_id_token", lambda: "tok")
    monkeypatch.setattr(lifting_processor.requests, "post", engine)
    import toms_gym.integrations.analysis_notify as notify
    monkeypatch.setattr(notify, "notify_analysis_complete", lambda *a, **k: None)
    lifting_processor._process_job(lambda: session, RESULT_ID, ATTEMPT_ID, "https://x/v.mp4", lift_type)
    return session, engine


TODAY = {"video_url": "https://x/v.mp4", "attempt_id": ATTEMPT_ID, "lift_type": "pushup"}


@pytest.mark.parametrize("stored", [90, 180, 270])
def test_dispatch_sends_a_stored_turn(monkeypatch, stored):
    session, engine = _rotation_job(monkeypatch, stored)
    assert engine.calls == [{**TODAY, "video_rotation": stored}]
    assert _sqls(session, ROTATION_READ) == ['SELECT video_rotation FROM "Attempt" WHERE id = :attempt_id']


@pytest.mark.parametrize("stored", [None, 0])
def test_dispatch_payload_is_todays_for_null_and_zero(monkeypatch, stored):
    session, engine = _rotation_job(monkeypatch, stored)
    assert engine.calls == [TODAY]
    assert len(_sqls(session, ROTATION_READ)) == 1
    assert _writes(session, 'UPDATE "LiftingResult"')[0]["id"] == RESULT_ID


def test_dispatch_without_the_column_still_analyses_as_today(monkeypatch):
    session, engine = _rotation_job(monkeypatch, None, read_error=RuntimeError("column does not exist"))
    assert engine.calls == [TODAY]
    steps = []
    for name, args, _ in session.mock_calls:
        if name == "execute":
            steps.append("rotation read" if ROTATION_READ in str(args[0]) else "execute")
        elif name in ("rollback", "commit"):
            steps.append(name)
    after_read = steps[steps.index("rotation read") + 1:]
    assert after_read and after_read[0] == "rollback", steps
    assert _writes(session, 'UPDATE "LiftingResult"')[0]["id"] == RESULT_ID


# --------------------------------------------------------------------------- #
# POST /lifting/analyze/<id> with the admin override
# --------------------------------------------------------------------------- #

@pytest.fixture
def enqueued(monkeypatch):
    from toms_gym.routes import lifting_routes
    calls = []
    monkeypatch.setattr(lifting_routes, "enqueue_analysis_job", lambda kind, rid: calls.append((kind, rid)))
    return calls


def _analyze_session(processing_status="completed", stale=False):
    return _dispatch_session([
        (_ATTEMPT_LOCK, _kept),
        ('FROM "Attempt" WHERE id', lambda r: setattr(r.fetchone, "return_value",
                                                      SimpleNamespace(id=ATTEMPT_ID, video_url="v",
                                                                      video_deleted_at=None))),
        ('AS stale', lambda r: setattr(r.fetchone, "return_value",
                                       SimpleNamespace(id=RESULT_ID, processing_status=processing_status,
                                                       stale=stale))),
    ])


def _analyze(client, monkeypatch, session, body=None, token=None, admin_env=TOKEN):
    if admin_env is None:
        monkeypatch.delenv("ADMIN_TOKEN", raising=False)
    else:
        monkeypatch.setenv("ADMIN_TOKEN", admin_env)
    _use(monkeypatch, session)
    headers = {"X-Admin-Token": token} if token is not None else {}
    if body is None:
        return client.post(f"/lifting/analyze/{ATTEMPT_ID}", headers=headers)
    return client.post(f"/lifting/analyze/{ATTEMPT_ID}", json=body, headers=headers)


def _rotation_writes(session):
    return _writes(session, 'UPDATE "Attempt" SET video_rotation')


@pytest.mark.parametrize("token", [None, "wrong"])
def test_override_without_the_admin_token_is_401_and_touches_nothing(client, monkeypatch, enqueued, token):
    session = _analyze_session()
    resp = _analyze(client, monkeypatch, session, {"video_rotation": 90}, token=token)
    assert resp.status_code == 401
    assert session.execute.call_count == 0
    assert enqueued == []


def test_override_is_503_when_admin_is_not_configured(client, monkeypatch, enqueued):
    session = _analyze_session()
    resp = _analyze(client, monkeypatch, session, {"video_rotation": 90}, token=TOKEN, admin_env=None)
    assert resp.status_code == 503
    assert session.execute.call_count == 0
    assert enqueued == []


@pytest.mark.parametrize("bad", [None, 45, "sideways", True, False, 90.5])
def test_override_with_a_bad_value_is_400(client, monkeypatch, enqueued, bad):
    session = _analyze_session()
    resp = _analyze(client, monkeypatch, session, {"video_rotation": bad}, token=TOKEN)
    assert resp.status_code == 400
    assert resp.get_json() == {"error": "video_rotation must be 0, 90, 180 or 270"}
    assert session.execute.call_count == 0
    assert enqueued == []


@pytest.mark.parametrize("value", [90, 0, 270])
def test_override_stores_the_turn_and_requeues_in_one_commit(client, monkeypatch, enqueued, value):
    session = _analyze_session()
    order = []
    session.commit.side_effect = lambda: order.append("commit")
    real_execute = session.execute.side_effect

    def execute(statement, params=None):
        order.append(str(statement).split()[0] + (" rotation" if "video_rotation" in str(statement) else ""))
        return real_execute(statement, params)
    session.execute.side_effect = execute
    resp = _analyze(client, monkeypatch, session, {"video_rotation": value}, token=TOKEN)
    assert resp.status_code == 200
    assert resp.get_json()["status"] == "queued"
    assert _rotation_writes(session) == [{"attempt_id": ATTEMPT_ID, "video_rotation": value}]
    assert _sqls(session, 'UPDATE "Attempt"') == [
        'UPDATE "Attempt" SET video_rotation = :video_rotation WHERE id = :attempt_id']
    assert enqueued == [("lifting", RESULT_ID)]
    assert order.index("UPDATE rotation") < order.index("commit")
    assert order.count("commit") == 1


def test_override_while_analysis_runs_is_409_and_rolled_back(client, monkeypatch, enqueued):
    session = _analyze_session(processing_status="processing")
    resp = _analyze(client, monkeypatch, session, {"video_rotation": 90}, token=TOKEN)
    assert resp.status_code == 409
    assert session.rollback.called
    assert not session.commit.called
    assert enqueued == []


@pytest.mark.parametrize("body", [None, {}, {"lift_type": "Pushup"}])
def test_analyze_without_the_key_needs_no_token_and_is_todays(client, monkeypatch, enqueued, body):
    session = _analyze_session()
    resp = _analyze(client, monkeypatch, session, body, token=None, admin_env=None)
    assert resp.status_code == 200
    assert resp.get_json() == {"lifting_result_id": RESULT_ID, "status": "queued",
                               "message": "Re-queued for analysis"}
    assert _sqls(session, "video_rotation") == []
    assert enqueued == [("lifting", RESULT_ID)]


# --------------------------------------------------------------------------- #
# Migration 022
# --------------------------------------------------------------------------- #

def _migrate(monkeypatch, rotation_present):
    import toms_gym.db as db
    from toms_gym.app import run_startup_migrations

    def probe(r):
        r.scalar.return_value = 2

    def rotation_probe(r):
        r.scalar.return_value = rotation_present
    session = _dispatch_session([("column_name = 'video_rotation'", rotation_probe),
                                 ("information_schema.columns", probe)])
    monkeypatch.setattr(db, "get_db_connection", lambda: session)
    run_startup_migrations()
    return [str(c.args[0]) for c in session.execute.call_args_list]


def test_migration_022_adds_a_nullable_smallint_behind_a_lock_timeout(monkeypatch):
    calls = _migrate(monkeypatch, 0)
    alters = [s for s in calls if "video_rotation" in s and "ALTER TABLE" in s]
    assert len(alters) == 1
    assert 'ALTER TABLE "Attempt"' in alters[0]
    assert "ADD COLUMN IF NOT EXISTS video_rotation SMALLINT" in alters[0]
    assert "NOT NULL" not in alters[0] and "DEFAULT" not in alters[0]
    assert "lock_timeout" in calls[calls.index(alters[0]) - 1]


def test_migration_022_skips_the_alter_once_the_column_exists(monkeypatch):
    calls = _migrate(monkeypatch, 1)
    assert any("column_name = 'video_rotation'" in s for s in calls)
    assert [s for s in calls if "video_rotation" in s and "ALTER TABLE" in s] == []


@pytest.mark.parametrize("post", [_finalize, _multipart])
def test_upload_logs_a_stored_turn_including_zero(client, bucket, monkeypatch, caplog, post):
    session = _upload_session(SINGLE_DESC)
    _use(monkeypatch, session)
    with caplog.at_level("INFO", logger="toms_gym.routes.upload_routes"):
        assert post(client, video_rotation=0).status_code == 200
    stored = [r.getMessage() for r in caplog.records if "VIDEO_ROTATION_STORED" in r.getMessage()]
    assert len(stored) == 1 and stored[0].endswith(" cw=0")


@pytest.mark.parametrize("post", [_finalize, _multipart])
def test_upload_without_a_turn_logs_nothing_new(client, bucket, monkeypatch, caplog, post):
    session = _upload_session(SINGLE_DESC)
    _use(monkeypatch, session)
    with caplog.at_level("INFO", logger="toms_gym.routes.upload_routes"):
        assert post(client).status_code == 200
    assert not [r for r in caplog.records if "VIDEO_ROTATION" in r.getMessage()]

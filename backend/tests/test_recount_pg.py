"""Recount SQL against a real, throwaway Postgres (migration 023, locks, apply guards, store-step guard).

Skipped unless RECOUNT_PG_URL names a local database, e.g.
  docker run --rm -d -p 5447:5432 -e POSTGRES_PASSWORD=test -e POSTGRES_DB=recount_test postgres:15
  RECOUNT_PG_URL=postgresql+pg8000://postgres:test@127.0.0.1:5447/recount_test
The schema is dropped and recreated on every test, so the URL must never point at a shared database.
RECOUNT_CONTRACT_OUT=<path> also writes every response body the suite saw, one per state.
"""
import datetime as dt
import json
import os
import threading
import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import pytest
import sqlalchemy
from flask import Flask
from sqlalchemy.orm import sessionmaker

PG_URL = os.environ.get("RECOUNT_PG_URL")
pytestmark = pytest.mark.skipif(not PG_URL, reason="RECOUNT_PG_URL not set")
ADMIN = "admin-secret"
ADMIN_EMAIL = "toka778@gmail.com"
GCS = "https://storage.googleapis.com/test-bucket"
CONTRACT = {}

SCHEMA = """
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;
CREATE TYPE lift_type AS ENUM ('Squat', 'Plank', 'Pushup', 'Situp', 'Auto', 'Bench Press', 'Bowling');
CREATE TYPE attempt_status AS ENUM ('pending', 'completed', 'failed');
CREATE TABLE "User" (id UUID PRIMARY KEY, name TEXT NOT NULL, email TEXT, is_test BOOLEAN DEFAULT false,
    username TEXT, gender TEXT, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE "Competition" (
    id UUID PRIMARY KEY, name TEXT NOT NULL, description TEXT, location TEXT,
    start_date TIMESTAMPTZ NOT NULL DEFAULT now() - interval '30 days',
    end_date TIMESTAMPTZ NOT NULL DEFAULT now() + interval '30 days',
    status TEXT DEFAULT 'in_progress', created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE "UserCompetition" (
    id UUID PRIMARY KEY, user_id UUID REFERENCES "User"(id), competition_id UUID REFERENCES "Competition"(id),
    weight_class TEXT, gender TEXT, age INT, status TEXT DEFAULT 'registered',
    created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE "Attempt" (
    id UUID PRIMARY KEY, user_competition_id UUID REFERENCES "UserCompetition"(id) ON DELETE CASCADE,
    lift_type lift_type NOT NULL, weight_kg DECIMAL(5,2) NOT NULL,
    status attempt_status NOT NULL DEFAULT 'pending', video_url TEXT,
    lift_type_source TEXT, lift_type_confidence REAL,
    created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE "LiftingResult" (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id UUID REFERENCES "Attempt"(id) ON DELETE CASCADE UNIQUE,
    processing_status TEXT NOT NULL DEFAULT 'queued', annotated_video_url TEXT, summary_url TEXT,
    normalized_video_url TEXT,
    report JSONB, processing_time_s DECIMAL(8,2), error_message TEXT,
    created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE "AnalysisNotification" (
    id SERIAL PRIMARY KEY, result_type TEXT NOT NULL, attempt_id UUID NOT NULL, email TEXT,
    short_code TEXT, created_at TIMESTAMPTZ DEFAULT now(), UNIQUE (result_type, attempt_id));
CREATE TABLE "ShortLink" (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), short_code TEXT NOT NULL UNIQUE,
    target_url TEXT NOT NULL, created_by_user_id UUID, created_at TIMESTAMPTZ DEFAULT now());
"""

SITUP_REPORT = {
    "total_reps": 26, "lift_type": "situp", "lift_type_scores": {"situp": 0.93},
    "rep_metrics": [{"peak_s": s, "form_score": 90 if i < 22 else 40}
                    for i, s in enumerate([2.0 + 0.9 * i for i in range(24)] + [32.9, 40.9])],
}


def _desc(lifttypes, mode=None, week_start=None):
    meta = {"lifttypes": lifttypes}
    if mode:
        meta["mode"] = mode
        meta["rules"] = {"week_start": week_start, "tz": "America/New_York"}
    return f"Practice: Recount - {json.dumps(meta)}"


@pytest.fixture(scope="module")
def engine():
    url = urlparse(PG_URL.replace("+pg8000", ""))
    assert url.hostname in ("127.0.0.1", "localhost"), "RECOUNT_PG_URL must be a local throwaway DB"
    assert url.port not in (None, 5432, 5433), "5433 is the Cloud SQL proxy; use a docker Postgres port"
    assert url.path.lstrip("/") != "postgres"
    eng = sqlalchemy.create_engine(PG_URL)
    yield eng
    eng.dispose()
    out = os.environ.get("RECOUNT_CONTRACT_OUT")
    if out and CONTRACT:
        with open(out, "w") as fh:
            json.dump(CONTRACT, fh, indent=2, sort_keys=True, default=str)


@pytest.fixture
def db(engine, monkeypatch):
    with engine.begin() as c:
        for stmt in SCHEMA.split(";"):
            if stmt.strip():
                c.execute(sqlalchemy.text(stmt))
    factory = sessionmaker(bind=engine)
    import toms_gym.db as dbmod
    monkeypatch.setattr(dbmod, "get_db_connection", lambda: factory())
    from toms_gym.routes import (attempt_routes, competition_routes, lifting_routes, recount_routes,
                                 user_routes)
    for mod in (attempt_routes, lifting_routes, competition_routes, user_routes, recount_routes):
        monkeypatch.setattr(mod, "get_db_connection", lambda: factory())
    monkeypatch.setenv("ADMIN_TOKEN", ADMIN)
    monkeypatch.setenv("RECOUNT_ADMIN_EMAIL", ADMIN_EMAIL)
    monkeypatch.setenv("AUTO_LIFT_TYPE", "1")
    monkeypatch.delenv("SECOND_READER_URL", raising=False)
    monkeypatch.delenv("SECOND_READER_LIFTS", raising=False)
    from toms_gym.app import run_startup_migrations
    run_startup_migrations()
    return factory


@pytest.fixture
def on(db, monkeypatch):
    """The second engine switched on and Cloud Tasks accepting: an ask stores an open row with the reader queued."""
    monkeypatch.setenv("SECOND_READER_URL", "https://opinion2.example")
    monkeypatch.setenv("SECOND_READER_REVISION", "bowling-service-00075-xuq")
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True) as enq:
        yield enq


@pytest.fixture
def client(db):
    from toms_gym.routes.attempt_routes import attempt_bp
    from toms_gym.routes.competition_routes import competition_bp
    from toms_gym.routes.lifting_routes import lifting_bp
    from toms_gym.routes.recount_routes import recount_bp
    from toms_gym.routes.user_routes import user_bp
    app = Flask(__name__)
    app.config["TESTING"] = True
    for bp in (attempt_bp, lifting_bp, recount_bp, competition_bp, user_bp):
        app.register_blueprint(bp)
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True), \
         patch("toms_gym.integrations.analysis_notify._get_frontend_base", return_value="https://fe"):
        yield app.test_client()


def _seed(factory, *, lift_type="Situp", report=None, email="canary@example.com", name="Canary",
          lifttypes=("Situp", "Pushup", "Squat", "Plank"), mode="consistency", week_start=None,
          created_days_ago=0.0, end_in_days=30, delete_flag=False, deleted=False, status="completed",
          comp=None, user=None):
    ids = SimpleNamespace(user=user or str(uuid.uuid4()), comp=comp or str(uuid.uuid4()), uc=str(uuid.uuid4()),
                          attempt=str(uuid.uuid4()), result=str(uuid.uuid4()))
    if week_start is None:
        week_start = (dt.datetime.now(ZoneInfo("America/New_York")).date() - dt.timedelta(days=21)).isoformat()
    s = factory()
    s.execute(sqlalchemy.text("""INSERT INTO "User" (id, name, email) VALUES (:u, :n, :e)
                                 ON CONFLICT DO NOTHING"""), {"u": ids.user, "n": name, "e": email})
    s.execute(sqlalchemy.text("""
        INSERT INTO "Competition" (id, name, description, end_date)
        VALUES (:c, 'Practice', :d, now() + make_interval(days => :end)) ON CONFLICT DO NOTHING"""),
              {"c": ids.comp, "d": _desc(list(lifttypes), mode, week_start), "end": end_in_days})
    s.execute(sqlalchemy.text("""INSERT INTO "UserCompetition" (id, user_id, competition_id)
                                 VALUES (:uc, :u, :c)"""), {"uc": ids.uc, "u": ids.user, "c": ids.comp})
    s.execute(sqlalchemy.text("""
        INSERT INTO "Attempt" (id, user_competition_id, lift_type, weight_kg, status, video_url,
                               delete_video_after_analysis, video_deleted_at, video_rotation, created_at)
        VALUES (:a, :uc, :lt, 0, 'completed', :v, :f, CASE WHEN :del THEN now() END, 90,
                now() - make_interval(secs => :ago))"""),
              {"a": ids.attempt, "uc": ids.uc, "lt": lift_type, "v": f"{GCS}/videos/{ids.attempt}.mp4",
               "f": delete_flag, "del": deleted, "ago": created_days_ago * 86400})
    s.execute(sqlalchemy.text("""
        INSERT INTO "LiftingResult" (id, attempt_id, processing_status, annotated_video_url, report)
        VALUES (:r, :a, :st, :an, CAST(:rep AS jsonb))"""),
              {"r": ids.result, "a": ids.attempt, "st": status, "an": f"{GCS}/lifting/{ids.attempt}/annotated.mp4",
               "rep": json.dumps(report if report is not None else SITUP_REPORT)})
    s.commit()
    s.close()
    return ids


def _q(factory, sql, **params):
    s = factory()
    try:
        return s.execute(sqlalchemy.text(sql), params).fetchone()
    finally:
        s.close()


def _x(factory, sql, **params):
    s = factory()
    s.execute(sqlalchemy.text(sql), params)
    s.commit()
    s.close()


def _ask(client, ids, value, user=None, note=None, key=None):
    body = {"user_id": user or ids.user, "value": value}
    if note is not None:
        body["note"] = note
    resp = client.post(f"/attempts/{ids.attempt}/recount", json=body)
    if key:
        CONTRACT[key] = {"status": resp.status_code, "body": resp.get_json()}
    return resp


def _admin(client, method, path, key=None, **kw):
    resp = getattr(client, method)(path, headers={"X-Admin-Token": ADMIN}, **kw)
    if key:
        CONTRACT[key] = {"status": resp.status_code, "body": resp.get_json()}
    return resp


def _report(factory, attempt):
    return _q(factory, 'SELECT report::text AS txt, report FROM "LiftingResult" WHERE attempt_id = :a', a=attempt)


# --------------------------------------------------------------------------- #

def test_migration_023_creates_the_table_and_is_idempotent(db, engine):
    from toms_gym.app import run_startup_migrations
    run_startup_migrations()
    with engine.connect() as c:
        cols = {r[0] for r in c.execute(sqlalchemy.text(
            "SELECT column_name FROM information_schema.columns WHERE table_name = 'Recount'"))}
        idx = {r[0]: r[1] for r in c.execute(sqlalchemy.text(
            "SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'Recount'"))}
    assert {"first_report", "decide_by", "reader_status", "claimant_is_admin", "reviewer_value"} <= cols
    assert "WHERE (status <> 'void'::text)" in idx["uq_recount_live_attempt"]


def test_one_live_row_per_attempt_and_void_frees_the_slot(db):
    ids = _seed(db)
    insert = """INSERT INTO "Recount" (attempt_id, metric, machine_value, claimed_value, first_report, decide_by)
                VALUES (:a, 'reps', 26, 33, '{}', now() + interval '7 days') RETURNING id"""
    s = db()
    first = s.execute(sqlalchemy.text(insert), {"a": ids.attempt}).fetchone()
    s.commit()
    with pytest.raises(sqlalchemy.exc.IntegrityError):
        s.execute(sqlalchemy.text(insert), {"a": ids.attempt})
    s.rollback()
    s.close()
    _x(db, """UPDATE "Recount" SET status = 'void' WHERE id = :id""", id=first.id)
    s = db()
    s.execute(sqlalchemy.text(insert), {"a": ids.attempt})
    s.commit()
    s.close()


@pytest.mark.parametrize("status, lapsed, locked", [
    ("open", False, "open"), ("accepted", False, "accepted"), ("accepted", True, "accepted"),
    ("open", True, None), ("kept", False, None), ("reverted", False, None), ("void", False, None),
    ("unverifiable", False, None),
])
def test_queue_lock_for_each_status(db, status, lapsed, locked):
    from toms_gym.routes.lifting_routes import queue_lifting_analysis
    ids = _seed(db)
    _x(db, """INSERT INTO "Recount" (attempt_id, metric, machine_value, claimed_value, first_report, status, decide_by)
              VALUES (:a, 'reps', 26, 33, '{}', :st, now() + make_interval(days => :d))""",
       a=ids.attempt, st=status, d=-1 if lapsed else 7)
    before = _report(db, ids.attempt).txt
    s = db()
    with patch("toms_gym.routes.lifting_routes.enqueue_analysis_job"):
        _, second, outcome = queue_lifting_analysis(s, ids.attempt)
    s.rollback()
    s.close()
    if locked:
        assert (outcome, second) == ("recount_locked", locked)
        assert _report(db, ids.attempt).txt == before
    else:
        assert outcome == "requeued"


def test_both_callers_roll_back_their_attempt_writes_on_the_lock(db, client, on):
    ids = _seed(db, lift_type="Situp", lifttypes=("Situp", "Pushup"), mode=None)
    assert _ask(client, ids, 33).status_code == 201
    resp = client.post(f"/lifting/analyze/{ids.attempt}", json={"video_rotation": 180},
                       headers={"X-Admin-Token": ADMIN})
    CONTRACT["analyze_locked_409"] = {"status": resp.status_code, "body": resp.get_json()}
    assert resp.status_code == 409 and resp.get_json() == {"error": "recount", "recount_status": "open"}
    resp = client.post(f"/attempts/{ids.attempt}/lift-type", json={"user_id": ids.user, "lift_type": "Pushup"})
    CONTRACT["lift_type_locked_409"] = {"status": resp.status_code, "body": resp.get_json()}
    assert resp.status_code == 409 and resp.get_json()["error"] == "recount"
    row = _q(db, 'SELECT video_rotation, lift_type::text AS lt, status::text AS st FROM "Attempt" WHERE id = :a',
             a=ids.attempt)
    assert (row.video_rotation, row.lt, row.st) == (90, "Situp", "completed")
    assert _report(db, ids.attempt).report["total_reps"] == 26


def test_full_flow_ask_count_accept_revert(db, client, on):
    ids = _seed(db)
    other = str(uuid.uuid4())
    assert _ask(client, ids, 33, user=other, key="ask_403_not_owner").status_code == 403
    assert _ask(client, ids, 27, key="ask_422_within_tolerance").status_code == 422
    assert _ask(client, ids, 3.5, key="ask_400_bad_value").status_code == 400
    assert client.post(f"/attempts/{ids.attempt}/recount", json={"value": 33}).status_code == 400
    resp = _ask(client, ids, 33, note="missed the middle ones", key="ask_201_open")
    assert resp.status_code == 201
    rec = resp.get_json()["recount"]
    assert rec["status"] == "open" and rec["claimed_value"] == 33 and rec["machine_value"] == 26
    assert rec["reader"]["status"] == "queued" and rec["decide_by"] is not None
    assert _ask(client, ids, 40, key="ask_409_already_asked").status_code == 409
    assert _q(db, """SELECT count(*) AS n FROM "AnalysisNotification" WHERE result_type = 'recount-ask'""").n == 0

    pub = client.get(f"/lifting/result/{ids.attempt}").get_json()
    CONTRACT["result_public_open"] = {"status": 200, "body": pub}
    assert "claimed_value" not in pub["recount"] and "recount_eligible" not in pub
    own = client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()
    CONTRACT["result_owner_open"] = {"status": 200, "body": own}
    assert own["recount"]["claimed_value"] == 33 and own["recount"]["note"] == "missed the middle ones"
    assert own["recount_eligible"] is False and "recount_reviewer_name" not in own

    listed = _admin(client, "get", "/recounts?status=open", key="list_open").get_json()["recounts"]
    assert len(listed) == 1 and listed[0]["claimed_value"] == 33 and listed[0]["note"] == "missed the middle ones"
    assert listed[0]["reader"]["status"] == "queued" and listed[0]["decided_by"] is None
    assert [25.6, 32.9] in listed[0]["quiet_gaps"] or any(g[1] == 32.9 for g in listed[0]["quiet_gaps"])
    assert client.get("/recounts?status=open").status_code == 401
    rid = rec["id"]
    assert _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"},
                  key="accept_409_count_first").status_code == 409

    counted = _admin(client, "post", f"/recounts/{rid}/count", json={"value": 33}, key="count_200").get_json()
    assert counted["claimed_value"] == 33 and counted["will_apply"] == 33
    assert _admin(client, "post", f"/recounts/{rid}/count", json={"value": 30},
                  key="count_409_already_counted").status_code == 409

    resp = _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"}, key="accept_200")
    assert resp.status_code == 200, resp.get_json()
    body = resp.get_json()
    assert body["recount"]["status"] == "accepted" and body["result"]["report"]["recount"]["first_value"] == 26
    assert body["recount"]["decided_by"] == "admin" and body["result"]["report"]["recount"]["by"] == "admin"
    typed = _q(db, """SELECT jsonb_typeof(report->'total_reps') AS kind, report->>'total_reps' AS v
                      FROM "LiftingResult" WHERE attempt_id = :a""", a=ids.attempt)
    assert (typed.kind, typed.v) == ("number", "33")
    assert body["board_effect"]["after"]["recounted"] is True
    assert _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"},
                  key="accept_409_not_open").get_json() == {"error": "not_open"}
    board = client.get(f"/competitions/{ids.comp}/leaderboard").get_json()
    assert board["rows"][0]["recounted"] is True
    lifts = client.get(f"/users/{ids.user}/lifts").get_json()["lifts"]
    assert lifts[0]["recount"]["first_value"] == 26 and lifts[0]["total_reps"] == 33
    CONTRACT["result_public_accepted"] = {"status": 200, "body": client.get(f"/lifting/result/{ids.attempt}").get_json()}
    assert client.post(f"/lifting/analyze/{ids.attempt}").get_json() == {"error": "recount",
                                                                         "recount_status": "accepted"}
    assert _admin(client, "post", f"/recounts/{rid}/void", json={"reason": "x"},
                  key="void_409_revert_first").status_code == 409

    resp = _admin(client, "post", f"/recounts/{rid}/revert", key="revert_200")
    assert resp.status_code == 200
    same = _q(db, """SELECT lr.report = r.first_report AS eq, lr.report ? 'recount' AS has
                     FROM "LiftingResult" lr JOIN "Recount" r ON r.attempt_id = lr.attempt_id
                     WHERE lr.attempt_id = :a""", a=ids.attempt)
    assert (same.eq, same.has) == (True, False)
    assert _admin(client, "post", f"/recounts/{rid}/revert", key="revert_409_not_accepted").get_json() == \
        {"error": "not_accepted"}
    CONTRACT["result_public_reverted"] = {"status": 200,
                                          "body": client.get(f"/lifting/result/{ids.attempt}").get_json()}
    from toms_gym.routes.lifting_routes import queue_lifting_analysis
    s = db()
    with patch("toms_gym.routes.lifting_routes.enqueue_analysis_job"):
        assert queue_lifting_analysis(s, ids.attempt)[2] == "requeued"
    s.rollback()
    s.close()


def test_the_clamp_records_keep_and_keep_decision(db, client, on):
    ids = _seed(db, lift_type="Pushup", report={"total_reps": 15})
    rid = _ask(client, ids, 20).get_json()["recount"]["id"]
    _admin(client, "post", f"/recounts/{rid}/count", json={"value": 15})
    resp = _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"}, key="accept_200_clamped_to_kept")
    assert resp.get_json()["recount"]["status"] == "kept" and resp.get_json()["outcome"] == "kept"
    assert _report(db, ids.attempt).report == {"total_reps": 15}
    CONTRACT["result_owner_kept"] = {"status": 200, "body": client.get(
        f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()}
    other = _seed(db, lift_type="Pushup", report={"total_reps": 15})
    rid2 = _ask(client, other, 20).get_json()["recount"]["id"]
    resp = _admin(client, "put", f"/recounts/{rid2}", json={"decision": "keep"}, key="keep_200")
    assert resp.status_code == 200 and resp.get_json()["recount"]["final_value"] == 15
    over = _seed(db, lift_type="Pushup", report={"total_reps": 15})
    rid3 = _ask(client, over, 20).get_json()["recount"]["id"]
    _admin(client, "post", f"/recounts/{rid3}/count", json={"value": 25})
    resp = _admin(client, "put", f"/recounts/{rid3}", json={"decision": "accept"}, key="accept_200_clamped_to_claim")
    assert resp.get_json()["applied"] == 20 and _report(db, over.attempt).report["total_reps"] == 20
    assert _admin(client, "put", f"/recounts/{rid2}", json={"decision": "maybe"},
                  key="decide_400_bad_decision").status_code == 400


def test_plank_accept_writes_a_number_with_its_decimal(db, client, on):
    ids = _seed(db, lift_type="Plank", report={"total_in_plank_s": 39.57}, email=ADMIN_EMAIL, name="Tom")
    resp = _ask(client, ids, 45.5, key="ask_201_own_plank")
    rec = resp.get_json()["recount"]
    assert rec["own"] is True and rec["claimant_name"] == "Tom" and rec["metric"] == "hold_s"
    CONTRACT["result_public_own_open"] = {"status": 200,
                                          "body": client.get(f"/lifting/result/{ids.attempt}").get_json()}
    resp = _admin(client, "put", f"/recounts/{rec['id']}", json={"decision": "accept", "final_value": 41.5},
                  key="accept_200_own_plank")
    assert resp.status_code == 200, resp.get_json()
    typed = _q(db, """SELECT jsonb_typeof(report->'total_in_plank_s') AS kind, report->>'total_in_plank_s' AS v
                      FROM "LiftingResult" WHERE attempt_id = :a""", a=ids.attempt)
    assert (typed.kind, typed.v) == ("number", "41.5")
    assert _q(db, """SELECT count(*) AS n FROM "AnalysisNotification" WHERE result_type = 'recount-ask'""").n == 0


def test_accept_refusals(db, client, on):
    lapsed = _seed(db)
    rid = _ask(client, lapsed, 33).get_json()["recount"]["id"]
    _admin(client, "post", f"/recounts/{rid}/count", json={"value": 33})
    _x(db, """UPDATE "Recount" SET decide_by = now() - interval '1 minute', reader_status = 'completed'
              WHERE id = :id""", id=rid)
    assert _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"},
                  key="accept_409_lapsed").get_json()["error"] == "lapsed"
    assert _admin(client, "post", f"/recounts/{rid}/reopen", key="reopen_200").status_code == 200
    _x(db, """UPDATE "Recount" SET decide_by = now() - interval '1 minute' WHERE id = :id""", id=rid)
    assert _admin(client, "post", f"/recounts/{rid}/reopen", key="reopen_409").get_json()["error"] == "not_reopenable"
    CONTRACT["result_owner_lapsed"] = {"status": 200, "body": client.get(
        f"/lifting/result/{lapsed.attempt}?user_id={lapsed.user}").get_json()}
    assert client.get(f"/lifting/result/{lapsed.attempt}").get_json()["recount"] is None

    ended = _seed(db)
    rid = _ask(client, ended, 33).get_json()["recount"]["id"]
    _admin(client, "post", f"/recounts/{rid}/count", json={"value": 33})
    _x(db, """UPDATE "Competition" SET end_date = now() - interval '1 minute' WHERE id = :c""", c=ended.comp)
    assert _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"},
                  key="accept_409_challenge_ended").get_json()["error"] == "challenge_ended"
    assert _ask(client, _seed(db, end_in_days=-1), 33, key="ask_409_challenge_ended").status_code == 409

    gone = _seed(db)
    rid = _ask(client, gone, 33).get_json()["recount"]["id"]
    _admin(client, "post", f"/recounts/{rid}/count", json={"value": 33})
    _x(db, """UPDATE "Attempt" SET video_deleted_at = now() WHERE id = :a""", a=gone.attempt)
    assert _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"},
                  key="accept_409_video_deleted").get_json()["error"] == "video_deleted"
    assert _q(db, 'SELECT status FROM "Recount" WHERE id = :id', id=rid).status == "unverifiable"

    changed = _seed(db)
    rid = _ask(client, changed, 33).get_json()["recount"]["id"]
    _admin(client, "post", f"/recounts/{rid}/count", json={"value": 33})
    _x(db, """UPDATE "LiftingResult" SET report = jsonb_set(report, '{total_reps}', '27') WHERE attempt_id = :a""",
       a=changed.attempt)
    assert _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"},
                  key="accept_409_result_changed").get_json()["error"] == "result_changed"


def test_ask_gates(db, client, on):
    assert _ask(client, _seed(db, created_days_ago=8), 33, key="ask_409_too_late").status_code == 409
    assert _ask(client, _seed(db, status="processing"), 33, key="ask_409_not_ready").status_code == 409
    assert _ask(client, _seed(db, lift_type="Auto"), 33).get_json()["error"] == "not_ready"
    resp = _ask(client, _seed(db, lift_type="Plank", report={"total_in_plank_s": 6.0}, delete_flag=True,
                              deleted=True), 10.0, key="ask_201_unverifiable")
    assert resp.status_code == 201 and resp.get_json()["recount"]["status"] == "unverifiable"
    assert _admin(client, "get", "/recounts?status=open").get_json()["recounts"] == []
    user = str(uuid.uuid4())
    for _ in range(3):
        assert _ask(client, _seed(db, user=user), 33).status_code == 201
    assert _ask(client, _seed(db, user=user), 33, key="ask_429_rate_limited").status_code == 429
    r = client.post(f"/attempts/{uuid.uuid4()}/recount", json={"user_id": user, "value": 3})
    CONTRACT["ask_404_not_found"] = {"status": r.status_code, "body": r.get_json()}
    assert r.status_code == 404


def test_ask_is_503_when_the_admin_email_is_unset(db, client, monkeypatch):
    monkeypatch.delenv("RECOUNT_ADMIN_EMAIL")
    assert _ask(client, _seed(db), 33, key="ask_503_not_configured").status_code == 503


def test_finished_week_needs_confirm_and_dry_run_writes_nothing(db, client, on):
    week_start = (dt.datetime.now(ZoneInfo("America/New_York")).date() - dt.timedelta(days=7)).isoformat()
    ids = _seed(db, week_start=week_start, created_days_ago=1.5)
    rid = _ask(client, ids, 33).get_json()["recount"]["id"]
    _admin(client, "post", f"/recounts/{rid}/count", json={"value": 33})
    before = _report(db, ids.attempt).txt
    resp = _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept", "dry_run": True},
                  key="accept_200_dry_run")
    assert resp.status_code == 200 and resp.get_json()["board_effect"]["finished_week"] is True
    assert _report(db, ids.attempt).txt == before
    assert _q(db, 'SELECT status FROM "Recount" WHERE id = :id', id=rid).status == "open"
    resp = _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"}, key="accept_409_confirm_needed")
    assert resp.status_code == 409 and resp.get_json()["error"] == "confirm_needed"
    effect = resp.get_json()["board_effect"]
    assert effect["after"]["score"] > effect["before"]["score"]
    assert _report(db, ids.attempt).txt == before
    resp = _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept", "confirm_finished_week": True})
    assert resp.status_code == 200 and _report(db, ids.attempt).report["total_reps"] == 33


def test_void_frees_the_slot_and_lists(db, client, on):
    ids = _seed(db)
    rid = _ask(client, ids, 33).get_json()["recount"]["id"]
    assert _admin(client, "post", f"/recounts/{rid}/void", json={"reason": "proof"}, key="void_200").status_code == 200
    assert client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()["recount"] is None
    assert _ask(client, ids, 30).status_code == 201
    _admin(client, "get", "/recounts?status=all", key="list_all")
    listed = _admin(client, "get", f"/recounts?status=all&attempt_id={ids.attempt}").get_json()["recounts"]
    assert {r["status"] for r in listed} == {"void", "open"}


def _job_session_factory(db):
    return lambda: db()


@pytest.mark.parametrize("path", ["store", "failure"])
def test_store_step_guard_keeps_an_accepted_result(db, client, on, path):
    from toms_gym.integrations import lifting_processor
    ids = _seed(db)
    rid = _ask(client, ids, 33).get_json()["recount"]["id"]
    _admin(client, "post", f"/recounts/{rid}/count", json={"value": 33})
    assert _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"}).status_code == 200
    before = _report(db, ids.attempt).txt
    response = MagicMock(status_code=200)
    response.json.return_value = {"report": {"total_reps": 5}, "annotated_video_url": "x"}
    effect = RuntimeError("engine 500") if path == "failure" else None
    with patch.object(lifting_processor, "_get_id_token", return_value="t"), \
         patch.object(lifting_processor.requests, "post", return_value=response, side_effect=effect), \
         patch.object(lifting_processor, "_apply_video_retention"):
        lifting_processor._process_job(_job_session_factory(db), ids.result, ids.attempt,
                                       f"{GCS}/videos/x.mp4", "Situp")
    row = _q(db, """SELECT lr.report::text AS txt, lr.processing_status AS ps, a.status::text AS st
                    FROM "LiftingResult" lr JOIN "Attempt" a ON a.id = lr.attempt_id WHERE a.id = :a""",
             a=ids.attempt)
    assert (row.txt, row.ps, row.st) == (before, "completed", "completed")


def test_racing_asks_one_201_one_409(db, client, on):
    ids = _seed(db)
    results = []
    barrier = threading.Barrier(2)

    def go(value):
        barrier.wait()
        results.append(_ask(client, ids, value).status_code)

    threads = [threading.Thread(target=go, args=(v,)) for v in (33, 34)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(results) == [201, 409]
    assert _q(db, 'SELECT count(*) AS n FROM "Recount" WHERE attempt_id = :a', a=ids.attempt).n == 1


def test_second_engine_keeps_a_same_count_and_retention_nulls_its_video(db, client, monkeypatch):
    from toms_gym.integrations import lifting_processor, recount_reader
    from toms_gym.services.video_retention import _null_reader_video
    monkeypatch.setenv("SECOND_READER_URL", "https://opinion2.example")
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
    monkeypatch.setenv("SECOND_READER_REVISION", "bowling-service-00075-xuq")
    ids = _seed(db)
    enqueued = []
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", side_effect=lambda *a: enqueued.append(a) or True):
        rec = _ask(client, ids, 33, key="ask_201_reader_queued").get_json()["recount"]
    assert rec["reader"]["status"] == "queued" and enqueued == [("recount", rec["id"])]
    sent = _q(db, 'SELECT reader_request FROM "Recount" WHERE id = :id', id=rec["id"]).reader_request
    assert sent["attempt_id"] == f"{ids.attempt}/opinion2" and sent["lift_type"] == "auto"
    assert sent["video_rotation"] == 90
    before = _report(db, ids.attempt).txt
    response = MagicMock(status_code=200)
    response.json.return_value = {"report": {"total_reps": 26}, "annotated_video_url": f"{GCS}/lifting/{ids.attempt}/opinion2/annotated.mp4"}
    with patch.object(lifting_processor, "_get_id_token", return_value="t"), \
         patch.object(recount_reader.requests, "post", return_value=response) as post:
        assert recount_reader.run_reader(db, rec["id"]) == "completed"
        assert post.call_args.args[0] == "https://opinion2.example/analyze-lift"
        assert recount_reader.run_reader(db, rec["id"]) == "skipped"
    row = _q(db, 'SELECT reader_status, reader_value, reader_revision FROM "Recount" WHERE id = :id', id=rec["id"])
    assert (row.reader_status, int(row.reader_value), row.reader_revision) == \
        ("completed", 26, "bowling-service-00075-xuq")
    assert _report(db, ids.attempt).txt == before
    assert _q(db, 'SELECT status, decided_by FROM "Recount" WHERE id = :id', id=rec["id"])._tuple() == \
        ("kept", "second_engine")
    owner = client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()
    CONTRACT["result_owner_reader_completed"] = {"status": 200, "body": owner}
    assert owner["recount"]["reader"]["value"] == 26
    s = db()
    _null_reader_video(s, ids.attempt)
    s.commit()
    s.close()
    assert _q(db, 'SELECT reader_annotated_video_url AS u FROM "Recount" WHERE id = :id', id=rec["id"]).u is None


WRITE_ROUTES = [
    ("post", "/recounts/{id}/count", {"value": 30}),
    ("put", "/recounts/{id}", {"decision": "accept"}),
    ("post", "/recounts/{id}/revert", None),
    ("post", "/recounts/{id}/void", {"reason": "x"}),
    ("post", "/recounts/{id}/reopen", None),
    ("get", "/recounts?status=all", None),
    ("post", "/recounts/reread", {}),
]


@pytest.mark.parametrize("method, path, body", WRITE_ROUTES)
def test_admin_routes_need_the_token_and_write_nothing_without_it(db, client, on, monkeypatch, method, path, body):
    ids = _seed(db)
    rid = _ask(client, ids, 33).get_json()["recount"]["id"]
    before = _q(db, 'SELECT row_to_json(r)::text AS j FROM "Recount" r WHERE id = :id', id=rid).j
    url = path.format(id=rid)
    kw = {"json": body} if body is not None else {}
    resp = getattr(client, method)(url, headers={"X-Admin-Token": "wrong"}, **kw)
    assert resp.status_code == 401
    CONTRACT["admin_401"] = {"status": 401, "body": resp.get_json()}
    monkeypatch.delenv("ADMIN_TOKEN")
    resp = getattr(client, method)(url, headers={"X-Admin-Token": ADMIN}, **kw)
    assert resp.status_code == 503
    CONTRACT["admin_503"] = {"status": 503, "body": resp.get_json()}
    assert _q(db, 'SELECT row_to_json(r)::text AS j FROM "Recount" r WHERE id = :id', id=rid).j == before


def test_owner_eligibility_from_the_real_sql(db, client, on, monkeypatch):
    ids = _seed(db)
    body = client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()
    CONTRACT["result_owner_not_asked_eligible"] = {"status": 200, "body": body}
    assert body["recount"] is None and body["recount_eligible"] is True
    old = _seed(db, created_days_ago=8)
    assert client.get(f"/lifting/result/{old.attempt}?user_id={old.user}").get_json()["recount_eligible"] is False
    ended = _seed(db, end_in_days=-1)
    assert client.get(f"/lifting/result/{ended.attempt}?user_id={ended.user}").get_json()["recount_eligible"] is False
    gone = _seed(db, lift_type="Plank", report={"total_in_plank_s": 6.0}, delete_flag=True, deleted=True)
    _ask(client, gone, 10.0)
    CONTRACT["result_owner_unverifiable"] = {"status": 200, "body": client.get(
        f"/lifting/result/{gone.attempt}?user_id={gone.user}").get_json()}
    assert client.get(f"/lifting/result/{gone.attempt}").get_json()["recount"] is None
    monkeypatch.delenv("RECOUNT_ADMIN_EMAIL")
    resp = client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}")
    assert resp.status_code == 200 and resp.get_json()["recount_eligible"] is False
    assert "recount_reviewer_name" not in resp.get_json()


def test_board_and_lifts_bodies_carry_the_mark(db, client, on):
    ids = _seed(db, lifttypes=("Situp", "Pushup"), mode=None)
    rid = _ask(client, ids, 33).get_json()["recount"]["id"]
    _admin(client, "post", f"/recounts/{rid}/count", json={"value": 33})
    _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"})
    board = client.get(f"/competitions/{ids.comp}/leaderboard").get_json()
    CONTRACT["leaderboard_reps_recounted"] = {"status": 200, "body": board}
    assert board["rows"][0]["recounted"] is True and board["rows"][0]["score"] == 27.5
    lifts = client.get(f"/users/{ids.user}/lifts").get_json()
    CONTRACT["user_lifts_recounted"] = {"status": 200, "body": lifts}
    assert lifts["lifts"][0]["recount"]["final_value"] == 33


def test_revert_reopen_count_and_keep_refusals(db, client, on):
    ids = _seed(db)
    rid = _ask(client, ids, 33).get_json()["recount"]["id"]
    assert _admin(client, "post", f"/recounts/{rid}/count", json={"value": 3.5},
                  key="count_400_bad_value").get_json() == {"error": "bad_value"}
    _admin(client, "post", f"/recounts/{rid}/count", json={"value": 33})
    _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"})
    _x(db, """UPDATE "LiftingResult" SET report = jsonb_set(report, '{recount,recount_id}', '"x"')
              WHERE attempt_id = :a""", a=ids.attempt)
    assert _admin(client, "post", f"/recounts/{rid}/revert",
                  key="revert_409_result_changed").get_json() == {"error": "result_changed"}
    _x(db, """UPDATE "LiftingResult" SET report = jsonb_set(report, '{recount,recount_id}', to_jsonb(CAST(:r AS text)))
              WHERE attempt_id = :a""", a=ids.attempt, r=rid)
    _x(db, """UPDATE "Competition" SET end_date = now() - interval '1 minute' WHERE id = :c""", c=ids.comp)
    assert _admin(client, "post", f"/recounts/{rid}/revert",
                  key="revert_409_challenge_ended").get_json() == {"error": "challenge_ended"}
    assert _admin(client, "post", f"/recounts/{rid}/count", json={"value": 30},
                  key="count_409_not_open").get_json() == {"error": "not_open"}

    lapsed = _seed(db)
    rid = _ask(client, lapsed, 33).get_json()["recount"]["id"]
    _x(db, """UPDATE "Recount" SET decide_by = now() - interval '1 minute' WHERE id = :id""", id=rid)
    assert _admin(client, "post", f"/recounts/{rid}/count", json={"value": 30}).get_json() == {"error": "not_open"}
    assert _admin(client, "put", f"/recounts/{rid}", json={"decision": "keep"},
                  key="keep_409_lapsed").get_json() == {"error": "lapsed"}
    _x(db, """UPDATE "LiftingResult" SET report = jsonb_set(report, '{total_reps}', '27') WHERE attempt_id = :a""",
       a=lapsed.attempt)
    assert _admin(client, "post", f"/recounts/{rid}/reopen").get_json() == {"error": "not_reopenable"}
    ended = _seed(db)
    rid = _ask(client, ended, 33).get_json()["recount"]["id"]
    _x(db, """UPDATE "Recount" SET decide_by = now() - interval '1 minute' WHERE id = :id""", id=rid)
    _x(db, """UPDATE "Competition" SET end_date = now() - interval '1 minute' WHERE id = :c""", c=ended.comp)
    assert _admin(client, "post", f"/recounts/{rid}/reopen").get_json() == {"error": "not_reopenable"}
    kept = _seed(db)
    rid = _ask(client, kept, 33).get_json()["recount"]["id"]
    _admin(client, "put", f"/recounts/{rid}", json={"decision": "keep"})
    assert _admin(client, "put", f"/recounts/{rid}", json={"decision": "keep"},
                  key="keep_409_not_open").get_json() == {"error": "not_open"}


def test_reader_job_door_and_retry_rule(db, client, monkeypatch):
    from toms_gym.integrations import lifting_processor, recount_reader
    from toms_gym.routes.jobs_routes import jobs_bp
    import requests as real_requests
    app = Flask(__name__)
    app.register_blueprint(jobs_bp)
    assert app.test_client().post(f"/jobs/recount/{uuid.uuid4()}").status_code == 403
    monkeypatch.setenv("SECOND_READER_URL", "https://opinion2.example")
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
    ids = _seed(db)
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job"):
        rid = _ask(client, ids, 33).get_json()["recount"]["id"]
    with patch.object(lifting_processor, "_get_id_token", return_value="t"), \
         patch.object(recount_reader.requests, "post", side_effect=real_requests.ConnectionError("down")):
        assert recount_reader.run_reader(db, rid, retry_count=0) == "retry"
        assert recount_reader.run_reader(db, rid, retry_count=2) == "failed"
    row = _q(db, 'SELECT status, void_reason, reader_status FROM "Recount" WHERE id = :id', id=rid)
    assert (row.status, row.void_reason, row.reader_status) == ("void", "reader_failed", "failed")


def test_missing_recount_table_reads_as_unlocked(db):
    from toms_gym.integrations import lifting_processor
    from toms_gym.routes.lifting_routes import queue_lifting_analysis
    ids = _seed(db)
    _x(db, 'DROP TABLE "Recount"')
    response = MagicMock(status_code=200)
    response.json.return_value = {"report": {"total_reps": 5}}
    with patch.object(lifting_processor, "_get_id_token", return_value="t"), \
         patch.object(lifting_processor.requests, "post", return_value=response), \
         patch.object(lifting_processor, "_apply_video_retention"), \
         patch.object(lifting_processor, "_competition_lifttypes", return_value=[]):
        lifting_processor._process_job(lambda: db(), ids.result, ids.attempt, "v", "Situp")
    assert _report(db, ids.attempt).report == {"total_reps": 5}
    s = db()
    with patch("toms_gym.routes.lifting_routes.enqueue_analysis_job"):
        assert queue_lifting_analysis(s, ids.attempt)[2] == "requeued"
    s.close()


# --------------------------------------------------------------------------- #
# Section 12: the second engine decides.

PUSHUP_5 = {"total_reps": 5, "lift_type": "pushup", "lift_type_scores": {"pushup": 0.9}}


def _engine(db, rid, report, side_effect=None, retry_count=0, status_code=200):
    from toms_gym.integrations import lifting_processor, recount_reader
    response = MagicMock(status_code=status_code, text="engine says no")
    response.json.return_value = {"report": report, "annotated_video_url": f"{GCS}/lifting/x/opinion2/annotated.mp4"}
    with patch.object(lifting_processor, "_get_id_token", return_value="t"), \
         patch.object(recount_reader.requests, "post", return_value=response, side_effect=side_effect):
        return recount_reader.run_reader(db, rid, retry_count=retry_count)


def _ask_on(client, monkeypatch, ids, value, key=None):
    monkeypatch.setenv("SECOND_READER_URL", "https://opinion2.example")
    monkeypatch.setenv("SECOND_READER_REVISION", "bowling-service-00075-xuq")
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True):
        resp = _ask(client, ids, value, key=key)
    assert resp.status_code == 201, resp.get_json()
    assert resp.get_json()["recount"]["reader"]["status"] == "queued"
    return resp.get_json()["recount"]["id"]


def _ledger(db, attempt, kind):
    return _q(db, """SELECT count(*) AS n FROM "AnalysisNotification" WHERE result_type = :k AND attempt_id = :a""",
              k=kind, a=attempt).n


def _row(db, rid):
    return _q(db, 'SELECT * FROM "Recount" WHERE id = :id', id=rid)


def _board_score(client, ids):
    rows = client.get(f"/competitions/{ids.comp}/leaderboard").get_json()["rows"]
    return next(r["score"] for r in rows if r["user_id"] == ids.user)


def test_engine_accepts_toward_the_claim_with_no_admin_call(db, client, monkeypatch):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    before = _board_score(client, ids)
    rid = _ask_on(client, monkeypatch, ids, 19, key="ask_201_reader_queued_engine")
    assert _ledger(db, ids.attempt, "recount-ask") == 0
    queued = client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()
    CONTRACT["result_owner_reader_queued"] = {"status": 200, "body": queued}
    assert queued["recount"]["reader"]["status"] == "queued" and queued["recount"]["status"] == "open"
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        assert _engine(db, rid, {"total_reps": 19, "lift_type": "pushup"}) == "completed"
    row = _row(db, rid)
    assert (row.status, row.decided_by, int(row.final_value), row.reviewer_value) == \
        ("accepted", "second_engine", 19, None)
    typed = _q(db, """SELECT jsonb_typeof(report->'total_reps') AS kind, report->'recount' AS rec
                      FROM "LiftingResult" WHERE attempt_id = :a""", a=ids.attempt)
    assert typed.kind == "number"
    assert typed.rec == {"recount_id": rid, "first_value": 5, "final_value": 19, "metric": "reps",
                         "by": "second_engine", "own": False, "at": typed.rec["at"],
                         "revision": "bowling-service-00075-xuq"}
    assert _board_score(client, ids) == before + 14
    assert _ledger(db, ids.attempt, "recount-ask") == 0 and _ledger(db, ids.attempt, "recount-decided") == 1
    assert "Second engine counted 19: 19 now counts (first count 5)." in sent.call_args.args[2]
    pub = client.get(f"/lifting/result/{ids.attempt}").get_json()
    CONTRACT["result_public_engine_accepted"] = {"status": 200, "body": pub}
    assert pub["recount"]["decided_by"] == "second_engine" and pub["recount"]["reader"]["value"] == 19
    assert client.post(f"/lifting/analyze/{ids.attempt}").status_code == 409
    assert _ask(client, ids, 25).status_code == 409


def test_engine_count_past_the_claim_is_held_at_the_claim(db, client, monkeypatch):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    assert _engine(db, rid, {"total_reps": 21}) == "completed"
    assert _report(db, ids.attempt).report["total_reps"] == 19
    pub = client.get(f"/lifting/result/{ids.attempt}").get_json()
    CONTRACT["result_public_engine_accepted_clamped"] = {"status": 200, "body": pub}
    assert (pub["recount"]["final_value"], pub["recount"]["reader"]["value"]) == (19, 21)
    assert int(_row(db, rid).reader_value) == 21


def test_engine_keeps_within_tolerance_and_mails_the_athlete_only(db, client, monkeypatch):
    ids = _seed(db)
    before = _report(db, ids.attempt).txt
    rid = _ask_on(client, monkeypatch, ids, 33)
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        assert _engine(db, rid, {"total_reps": 27}) == "completed"
    row = _row(db, rid)
    assert (row.status, row.decided_by, int(row.final_value)) == ("kept", "second_engine", 26)
    assert _report(db, ids.attempt).txt == before
    assert _ledger(db, ids.attempt, "recount-ask") == 0 and _ledger(db, ids.attempt, "recount-decided") == 1
    assert "Second engine counted 27: 26 stands." in sent.call_args.args[2]
    CONTRACT["result_owner_engine_kept"] = {"status": 200, "body": client.get(
        f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()}
    pub = client.get(f"/lifting/result/{ids.attempt}").get_json()
    CONTRACT["result_public_engine_kept"] = {"status": 200, "body": pub}
    assert (pub["recount"]["status"], pub["recount"]["decided_by"], pub["recount"]["reader"]["value"]) == \
        ("kept", "second_engine", 27)


@pytest.mark.parametrize("guard", ["lapsed", "challenge_ended", "result_changed", "video_deleted"])
def test_each_apply_guard_stops_the_engine(db, client, monkeypatch, guard):
    ids = _seed(db)
    rid = _ask_on(client, monkeypatch, ids, 33)
    if guard == "lapsed":
        _x(db, """UPDATE "Recount" SET decide_by = now() - interval '1 minute' WHERE id = :id""", id=rid)
    elif guard == "challenge_ended":
        _x(db, """UPDATE "Competition" SET end_date = now() - interval '1 minute' WHERE id = :c""", c=ids.comp)
    elif guard == "result_changed":
        _x(db, """UPDATE "LiftingResult" SET report = jsonb_set(report, '{total_reps}', '24')
                  WHERE attempt_id = :a""", a=ids.attempt)
    else:
        _x(db, """UPDATE "Attempt" SET video_deleted_at = now() WHERE id = :a""", a=ids.attempt)
    before = _report(db, ids.attempt).txt
    assert _engine(db, rid, {"total_reps": 33}) == "failed"
    row = _row(db, rid)
    assert _report(db, ids.attempt).txt == before
    assert row.decided_by is None and int(row.reader_value) == 33
    assert _ledger(db, ids.attempt, "recount-ask") == 0
    if guard == "video_deleted":
        assert row.status == "unverifiable" and _ledger(db, ids.attempt, "recount-decided") == 0
    else:
        reason = "reader_timeout" if guard == "lapsed" else guard
        assert (row.status, row.void_reason, row.reader_status, row.reader_error) == \
            ("void", reason, "failed", f"apply refused: {guard}")
        assert _ledger(db, ids.attempt, "recount-decided") == 1
    if guard == "challenge_ended":
        CONTRACT["result_owner_engine_refused"] = {"status": 200, "body": client.get(
            f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()}


def test_duplicate_delivery_decides_once(db, client, monkeypatch):
    from toms_gym.integrations import recount_reader
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    _x(db, """UPDATE "Recount" SET reader_status = 'processing' WHERE id = :id""", id=rid)
    outcome = {"value": 19, "report": {"total_reps": 19}, "annotated": None}
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        assert recount_reader._decide(db, rid, outcome) == "completed"
        after = _report(db, ids.attempt).txt
        assert recount_reader._decide(db, rid, {**outcome, "value": 12}) == "skipped"
        assert _engine(db, rid, {"total_reps": 12}) == "skipped"
    assert _report(db, ids.attempt).txt == after and sent.call_count == 1
    assert int(_row(db, rid).reader_value) == 19


def test_admin_decided_first_then_the_engine_stores_only_its_reading(db, client, monkeypatch):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    assert _admin(client, "put", f"/recounts/{rid}", json={"decision": "keep"}).status_code == 200
    before = _report(db, ids.attempt).txt
    assert _engine(db, rid, {"total_reps": 19}) == "completed"
    row = _row(db, rid)
    assert (row.status, row.decided_by, row.reader_status, int(row.reader_value)) == \
        ("kept", "admin", "completed", 19)
    assert _report(db, ids.attempt).txt == before


def test_void_while_the_engine_runs_stores_only_its_reading(db, client, monkeypatch):
    from toms_gym.integrations import recount_reader
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    _x(db, """UPDATE "Recount" SET reader_status = 'processing' WHERE id = :id""", id=rid)
    assert _admin(client, "post", f"/recounts/{rid}/void", json={"reason": "proof"}).status_code == 200
    before = _report(db, ids.attempt).txt
    assert recount_reader._decide(db, rid, {"value": 19, "report": {"total_reps": 19}}) == "completed"
    row = _row(db, rid)
    assert (row.status, row.decided_by, int(row.reader_value)) == ("void", None, 19)
    assert _report(db, ids.attempt).txt == before


def test_a_response_without_a_count_ends_void_and_mails_the_athlete_only(db, client, monkeypatch):
    ids = _seed(db)
    rid = _ask_on(client, monkeypatch, ids, 33)
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        assert _engine(db, rid, {"lift_type": "situp"}) == "failed"
    row = _row(db, rid)
    assert (row.status, row.void_reason, row.reader_status, row.reader_value) == \
        ("void", "reader_bad_count", "failed", None)
    assert row.reader_error == "no count in the engine's report" and row.reader_report == {"lift_type": "situp"}
    assert row.reader_revision is None
    assert _ledger(db, ids.attempt, "recount-ask") == 0 and _ledger(db, ids.attempt, "recount-decided") == 1
    assert sent.call_args.args[0] == "canary@example.com"
    assert "We couldn't re-check this one right now. 26 stands. You can ask again." in sent.call_args.args[2]
    owner = client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()
    CONTRACT["result_owner_engine_failed"] = {"status": 200, "body": owner}
    assert (owner["recount"]["status"], owner["recount"]["void_reason"]) == ("void", "reader_bad_count")
    assert owner["recount_eligible"] is True
    assert client.get(f"/lifting/result/{ids.attempt}").get_json()["recount"] is None


def test_transient_errors_retry_without_mail_then_end_void(db, client, monkeypatch):
    import requests as real_requests
    ids = _seed(db)
    rid = _ask_on(client, monkeypatch, ids, 33)
    down = real_requests.ConnectionError("down")
    assert _engine(db, rid, None, side_effect=down, retry_count=0) == "retry"
    assert _ledger(db, ids.attempt, "recount-decided") == 0 and _row(db, rid).reader_status == "processing"
    assert _row(db, rid).status == "open"
    assert _engine(db, rid, None, side_effect=down, retry_count=2) == "failed"
    assert (_row(db, rid).status, _row(db, rid).void_reason) == ("void", "reader_failed")
    assert _ledger(db, ids.attempt, "recount-ask") == 0 and _ledger(db, ids.attempt, "recount-decided") == 1


def test_ask_with_the_reader_off_closes_void_at_once_with_no_email(db, client):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        resp = _ask(client, ids, 19, key="ask_201_void_reader_off")
    assert resp.status_code == 201
    rec = resp.get_json()["recount"]
    assert (rec["status"], rec["void_reason"], rec["reader"]["status"]) == ("void", "reader_off", "not_offered")
    assert rec["claimed_value"] == 19 and rec["machine_value"] == 5
    assert sent.call_count == 0 and _ledger(db, ids.attempt, "recount-decided") == 0
    owner = client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()
    CONTRACT["result_owner_void_reader_off"] = {"status": 200, "body": owner}
    assert owner["recount"]["status"] == "void" and owner["recount_eligible"] is True


def test_reopen_once_after_an_engine_keep_then_admin_accepts_and_reverts(db, client, monkeypatch):
    ids = _seed(db)
    rid = _ask_on(client, monkeypatch, ids, 33)
    assert _engine(db, rid, {"total_reps": 26}) == "completed"
    assert _row(db, rid).status == "kept"
    resp = _admin(client, "post", f"/recounts/{rid}/reopen", key="reopen_200_after_engine_keep")
    assert resp.status_code == 200
    row = _row(db, rid)
    assert (row.status, row.decided_by, row.final_value, row.decided_at) == ("open", None, None, None)
    assert _engine(db, rid, {"total_reps": 26}) == "skipped" and _row(db, rid).status == "open"
    assert _ledger(db, ids.attempt, "recount-decided") == 0
    assert _admin(client, "post", f"/recounts/{rid}/count", json={"value": 33}).status_code == 200
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        resp = _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept"})
    assert resp.status_code == 200 and resp.get_json()["recount"]["decided_by"] == "admin"
    assert "33 now counts (first count 26)" in sent.call_args.args[2]
    assert _ledger(db, ids.attempt, "recount-decided") == 1
    assert _report(db, ids.attempt).report["total_reps"] == 33
    assert _admin(client, "post", f"/recounts/{rid}/reopen").get_json() == {"error": "not_reopenable"}
    assert _admin(client, "post", f"/recounts/{rid}/revert").status_code == 200
    assert _q(db, """SELECT lr.report = r.first_report AS eq FROM "LiftingResult" lr
                     JOIN "Recount" r ON r.attempt_id = lr.attempt_id WHERE r.id = :id""", id=rid).eq is True


def test_reopen_refuses_an_admin_keep(db, client, on, monkeypatch):
    ids = _seed(db)
    rid = _ask(client, ids, 33).get_json()["recount"]["id"]
    _admin(client, "put", f"/recounts/{rid}", json={"decision": "keep"})
    assert _admin(client, "post", f"/recounts/{rid}/reopen").get_json() == {"error": "not_reopenable"}


def test_revert_after_an_engine_accept(db, client, monkeypatch):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    before = _board_score(client, ids)
    rid = _ask_on(client, monkeypatch, ids, 19)
    assert _engine(db, rid, {"total_reps": 19}) == "completed"
    resp = _admin(client, "post", f"/recounts/{rid}/revert", key="revert_200_engine")
    assert resp.status_code == 200 and "recount" not in resp.get_json()["result"]["report"]
    assert _board_score(client, ids) == before
    assert _report(db, ids.attempt).report == PUSHUP_5


def test_result_get_survives_a_missing_recount_table(db, client):
    ids = _seed(db)
    _x(db, 'DROP TABLE "Recount"')
    resp = client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}")
    assert resp.status_code == 200, resp.get_json()
    body = resp.get_json()
    assert body["recount"] is None and body["recount_eligible"] is False and body["report"]["total_reps"] == 26
    assert client.get(f"/lifting/result/{ids.attempt}").status_code == 200


def test_no_video_is_not_eligible_and_the_ask_is_refused(db, client):
    ids = _seed(db)
    _x(db, """UPDATE "Attempt" SET video_url = NULL WHERE id = :a""", a=ids.attempt)
    assert client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()["recount_eligible"] is False
    resp = _ask(client, ids, 33, key="ask_409_no_video")
    assert (resp.status_code, resp.get_json()) == (409, {"error": "no_video"})


def test_owner_check_by_uuid(db, client):
    ids = _seed(db)
    assert _ask(client, ids, 33, user=ids.user.upper()).status_code == 201
    orphan = _seed(db)
    _x(db, """UPDATE "UserCompetition" SET user_id = NULL WHERE id = :uc""", uc=orphan.uc)
    resp = _ask(client, orphan, 33, user="None")
    assert (resp.status_code, resp.get_json()) == (403, {"error": "not_owner"})


def test_a_500_carries_no_sql_text(db, client, on):
    from toms_gym.services import recount as rc
    ids = _seed(db)
    with patch.object(rc, "recount_view", side_effect=RuntimeError('relation "Secret" does not exist')):
        resp = _ask(client, ids, 33)
    assert (resp.status_code, resp.get_json()) == (500, {"error": "server_error"})
    resp = client.get("/lifting/result/not-a-uuid")
    assert resp.status_code == 500 and resp.get_json() == {"error": "server_error"}
    resp = _admin(client, "put", f"/recounts/{uuid.uuid4()}", json={"decision": "accept"})
    assert resp.status_code == 404
    from toms_gym.routes import recount_routes
    boom = RuntimeError('relation "Secret" does not exist')
    with patch.object(recount_routes, "_lock_for_decision", side_effect=boom), \
         patch.object(recount_routes, "_load_admin_rows", side_effect=boom):
        rid = _ask(client, _seed(db), 33).get_json()["recount"]["id"]
        for method, path, body in WRITE_ROUTES:
            if "reopen" in path or "reread" in path:
                continue
            resp = getattr(client, method)(path.format(id=rid), headers={"X-Admin-Token": ADMIN},
                                           **({"json": body} if body is not None else {}))
            assert (resp.status_code, resp.get_json()) == (500, {"error": "server_error"}), path


def test_engine_changes_a_finished_week_without_a_confirm(db, client, monkeypatch):
    week_start = (dt.datetime.now(ZoneInfo("America/New_York")).date() - dt.timedelta(days=7)).isoformat()
    ids = _seed(db, week_start=week_start, created_days_ago=1.5)
    rid = _ask_on(client, monkeypatch, ids, 33)
    assert _engine(db, rid, {"total_reps": 33}) == "completed"
    assert _row(db, rid).status == "accepted" and _report(db, ids.attempt).report["total_reps"] == 33


def test_admin_may_type_the_count_inline_but_never_rewrite_a_stored_one(db, client, on):
    ids = _seed(db)
    rid = _ask(client, ids, 33).get_json()["recount"]["id"]
    resp = _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept", "final_value": 30},
                  key="accept_200_inline_count")
    assert resp.status_code == 200 and _report(db, ids.attempt).report["total_reps"] == 30
    assert int(_row(db, rid).reviewer_value) == 30
    other = _seed(db)
    rid = _ask(client, other, 33).get_json()["recount"]["id"]
    _admin(client, "post", f"/recounts/{rid}/count", json={"value": 32})
    _admin(client, "put", f"/recounts/{rid}", json={"decision": "accept", "final_value": 28})
    assert _report(db, other.attempt).report["total_reps"] == 32


# --------------------------------------------------------------------------- #
# Fix round 1.

@pytest.mark.parametrize("value", [0, 20, 25])
def test_a_claim_below_the_first_count_is_422_with_no_row_and_no_engine(db, client, on, value):
    ids = _seed(db)
    before = _report(db, ids.attempt).txt
    resp = _ask(client, ids, value, key="ask_422_claim_below_first" if value == 20 else None)
    assert (resp.status_code, resp.get_json()) == (422, {"error": "claim_below_first", "machine_value": 26})
    assert on.call_count == 0
    assert _q(db, 'SELECT count(*) AS n FROM "Recount" WHERE attempt_id = :a', a=ids.attempt).n == 0
    assert _report(db, ids.attempt).txt == before
    assert _ask(client, ids, 33).status_code == 201


def test_the_engine_never_lowers_a_score_even_on_a_queued_row(db, client, monkeypatch):
    ids = _seed(db)
    rid = _ask_on(client, monkeypatch, ids, 33)
    _x(db, """UPDATE "Recount" SET claimed_value = 0 WHERE id = :id""", id=rid)
    before = _report(db, ids.attempt).txt
    assert _engine(db, rid, {"total_reps": 10}) == "failed"
    row = _row(db, rid)
    assert (row.status, row.void_reason, row.reader_status, row.reader_error, int(row.reader_value)) == \
        ("void", "claim_below_first", "failed", "apply refused: claim_below_first", 10)
    assert _report(db, ids.attempt).txt == before and _ledger(db, ids.attempt, "recount-ask") == 0


@pytest.mark.parametrize("count, error", [
    (1e9, "engine count out of range: 1000000000.0"),
    (True, "engine count is not a number: bool"),
    ("19", "engine count is not a number: str"),
])
def test_an_odd_engine_count_fails_cleanly(db, client, monkeypatch, count, error):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    with patch.object(__import__("toms_gym.integrations.recount_reader", fromlist=["x"]).logger, "warning") as warn:
        assert _engine(db, rid, {"total_reps": count}) == "failed"
    assert not any("RECOUNT_DECIDE_FAILED" in str(c) for c in warn.call_args_list)
    row = _row(db, rid)
    assert (row.status, row.void_reason, row.reader_status, row.reader_value, row.reader_error) == \
        ("void", "reader_bad_count", "failed", None, error)
    assert _report(db, ids.attempt).report == PUSHUP_5


def test_an_engine_report_of_another_lift_is_not_applied(db, client, monkeypatch):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    assert _engine(db, rid, {"total_reps": 19, "lift_type": "situp"}) == "failed"
    row = _row(db, rid)
    assert (row.status, row.void_reason, row.reader_status, row.reader_error) == \
        ("void", "reader_other_lift", "failed", "engine read a different lift: situp")
    assert _report(db, ids.attempt).report == PUSHUP_5 and _ledger(db, ids.attempt, "recount-ask") == 0
    assert _ledger(db, ids.attempt, "recount-decided") == 1


def test_a_busy_engine_is_retried_and_a_refusal_is_not(db, client, monkeypatch):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    assert _engine(db, rid, {"total_reps": 19}, status_code=503) == "retry"
    assert _row(db, rid).reader_status == "processing" and _ledger(db, ids.attempt, "recount-ask") == 0
    assert _engine(db, rid, {"total_reps": 19}, status_code=429, retry_count=2) == "failed"
    other = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid2 = _ask_on(client, monkeypatch, other, 19)
    assert _engine(db, rid2, {"total_reps": 19}, status_code=401) == "failed"
    assert _row(db, rid2).reader_error.startswith("RuntimeError: reader returned 401")
    assert (_row(db, rid2).status, _row(db, rid2).void_reason) == ("void", "reader_failed")


def test_a_failing_decided_email_still_reports_the_decision(db, client, monkeypatch):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    with patch("toms_gym.integrations.analysis_notify.notify_recount_decided", side_effect=RuntimeError("smtp")):
        assert _engine(db, rid, {"total_reps": 19}) == "completed"
    assert _row(db, rid).status == "accepted" and _ledger(db, ids.attempt, "recount-ask") == 0


def test_no_dispatch_closes_void_at_once(db, client, monkeypatch):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    monkeypatch.setenv("SECOND_READER_URL", "https://opinion2.example")
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "poller")
    resp = _ask(client, ids, 19, key="ask_201_void_dispatch_off")
    assert resp.status_code == 201
    rec = resp.get_json()["recount"]
    assert (rec["status"], rec["void_reason"], rec["reader"]["status"]) == ("void", "dispatch_off", "not_offered")
    assert _ledger(db, ids.attempt, "recount-ask") == 0 and _ledger(db, ids.attempt, "recount-decided") == 0


def test_a_result_stored_now_is_offered_to_the_reader(db, client, monkeypatch):
    """13.2: no cutoff. A leftover SECOND_READER_PRIMARY_UNTIL in the env is ignored."""
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    monkeypatch.setenv("SECOND_READER_PRIMARY_UNTIL", "2000-01-01T00:00:00Z")
    monkeypatch.setenv("SECOND_READER_URL", "https://opinion2.example")
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
    assert client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()["recount_engine"] is True
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True) as enq:
        resp = _ask(client, ids, 19)
    assert resp.status_code == 201, resp.get_json()
    assert enq.call_count == 1 and resp.get_json()["recount"]["reader"]["status"] == "queued"
    assert _row(db, resp.get_json()["recount"]["id"]).reader_reason is None


def test_a_failed_enqueue_closes_void_at_once(db, client, monkeypatch):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    monkeypatch.setenv("SECOND_READER_URL", "https://opinion2.example")
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=False):
        resp = _ask(client, ids, 19, key="ask_201_enqueue_failed")
    assert resp.status_code == 201 and resp.get_json()["recount"]["reader"]["status"] == "failed"
    assert resp.get_json()["recount"]["status"] == "void"
    row = _row(db, resp.get_json()["recount"]["id"])
    assert (row.status, row.void_reason, row.reader_status, row.reader_error) == \
        ("void", "enqueue_failed", "failed", "enqueue failed")
    assert _ledger(db, ids.attempt, "recount-ask") == 0 and _ledger(db, ids.attempt, "recount-decided") == 0


def test_the_owner_view_says_whether_the_engine_is_offered(db, client, monkeypatch):
    """QA-7: the sheet's promise follows what the ask would get, not the lift type alone."""
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    url = f"/lifting/result/{ids.attempt}?user_id={ids.user}"
    assert client.get(url).get_json()["recount_engine"] is False
    monkeypatch.setenv("SECOND_READER_URL", "https://opinion2.example")
    assert client.get(url).get_json()["recount_engine"] is False
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
    assert client.get(url).get_json()["recount_engine"] is True
    assert client.get(url).get_json()["recount_unverifiable"] is False
    assert "recount_engine" not in client.get(f"/lifting/result/{ids.attempt}").get_json()
    assert "recount_unverifiable" not in client.get(f"/lifting/result/{ids.attempt}").get_json()


# --------------------------------------------------------------------------- #
# Revision 2 (design section 13): nothing waits for a person.

def _requeue_state(db, ids):
    """What a re-run would meet, read without queueing (queue_lifting_analysis commits a requeue)."""
    from toms_gym.services.recount import recount_lock_status
    s = db()
    try:
        return "recount_locked" if recount_lock_status(s, ids.attempt) else "requeued"
    finally:
        s.rollback()
        s.close()


def _expire(db, rid):
    _x(db, """UPDATE "Recount" SET decide_by = now() - interval '1 minute' WHERE id = :id""", id=rid)


@pytest.mark.parametrize("cause", ["reader_off", "dispatch_off", "enqueue_failed", "reader_failed",
                                   "reader_other_lift", "reader_timeout"])
def test_each_transient_failure_ends_void_frees_the_lock_and_a_second_ask_is_taken(db, client, monkeypatch, cause):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        if cause == "reader_off":
            rid = _ask(client, ids, 19).get_json()["recount"]["id"]
        elif cause == "dispatch_off":
            monkeypatch.setenv("SECOND_READER_URL", "https://opinion2.example")
            rid = _ask(client, ids, 19).get_json()["recount"]["id"]
        elif cause == "enqueue_failed":
            monkeypatch.setenv("SECOND_READER_URL", "https://opinion2.example")
            monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
            with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=False):
                rid = _ask(client, ids, 19).get_json()["recount"]["id"]
        else:
            rid = _ask_on(client, monkeypatch, ids, 19)
            if cause == "reader_failed":
                assert _engine(db, rid, None, status_code=401) == "failed"
            elif cause == "reader_other_lift":
                assert _engine(db, rid, {"total_reps": 19, "lift_type": "situp"}) == "failed"
            else:
                assert _requeue_state(db, ids) == "recount_locked"
                _expire(db, rid)
                owner = client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()
                CONTRACT["result_owner_void_timeout"] = {"status": 200, "body": owner}
                assert owner["recount"]["void_reason"] == "reader_timeout" and owner["recount_eligible"] is True
    row = _row(db, rid)
    assert (row.status, row.void_reason) == ("void", cause)
    assert _ledger(db, ids.attempt, "recount-ask") == 0
    after_ask = cause in ("reader_failed", "reader_other_lift", "reader_timeout")
    assert _ledger(db, ids.attempt, "recount-decided") == (1 if after_ask else 0)
    assert sent.call_count == (1 if after_ask else 0)
    if after_ask:
        assert sent.call_args.args[0] == "canary@example.com"
        assert "We couldn't re-check this one right now. 5 stands. You can ask again." in sent.call_args.args[2]
    assert _requeue_state(db, ids) == "requeued"
    again = _ask_on(client, monkeypatch, ids, 19, key="ask_201_after_void" if cause == "reader_failed" else None)
    assert again != rid
    assert _q(db, """SELECT count(*) AS n FROM "Recount" WHERE attempt_id = :a AND status <> 'void'""",
              a=ids.attempt).n == 1
    assert _ledger(db, ids.attempt, "recount-decided") == 0
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        assert _engine(db, again, {"total_reps": 19}) == "completed"
    assert _row(db, again).status == "accepted" and sent.call_count == 1
    assert "Second engine counted 19: 19 now counts (first count 5)." in sent.call_args.args[2]


def test_no_path_writes_a_recount_ask_row(db, client, monkeypatch):
    """13.1: the ledger sees recount rows (recount-decided), and none of them is a recount-ask."""
    test_user = _seed(db, lift_type="Pushup", report=PUSHUP_5, email="tester@example.com")
    _x(db, """UPDATE "User" SET is_test = true WHERE id = :u""", u=test_user.user)
    _ask(client, test_user, 19)
    _ask(client, _seed(db, lift_type="Pushup", report=PUSHUP_5), 19)
    _ask(client, _seed(db, lift_type="Squat", report={"total_reps": 5}, email=ADMIN_EMAIL, name="Tom"), 19)
    monkeypatch.setenv("SECOND_READER_URL", "https://opinion2.example")
    _ask(client, _seed(db, lift_type="Pushup", report=PUSHUP_5), 19)
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=False):
        _ask(client, _seed(db, lift_type="Pushup", report=PUSHUP_5), 19)
    _ask(client, _seed(db, lift_type="Bench Press", report={"total_reps": 5}), 19)
    _engine(db, _ask_on(client, monkeypatch, _seed(db, lift_type="Pushup", report=PUSHUP_5), 19), None, status_code=401)
    _engine(db, _ask_on(client, monkeypatch, _seed(db, lift_type="Pushup", report=PUSHUP_5), 19),
            {"total_reps": 19, "lift_type": "situp"})
    timed = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    _expire(db, _ask_on(client, monkeypatch, timed, 19))
    _admin(client, "get", "/recounts?status=not_checked")
    kinds = {r.result_type: r.n for r in _all(db, """SELECT result_type, count(*) AS n FROM "AnalysisNotification"
                                                    GROUP BY result_type""")}
    assert kinds.get("recount-decided") == 3 and "recount-ask" not in kinds
    statuses = _all(db, """SELECT status, count(*) AS n FROM "Recount" GROUP BY status""")
    assert {r.status: r.n for r in statuses} == {"void": 8, "unverifiable": 1}


def _all(factory, sql, **params):
    s = factory()
    try:
        return s.execute(sqlalchemy.text(sql), params).fetchall()
    finally:
        s.close()


def test_a_lift_the_engine_does_not_measure_is_unverifiable(db, client, on):
    ids = _seed(db, lift_type="Bench Press", report={"total_reps": 5})
    resp = _ask(client, ids, 9, key="ask_201_unverifiable_lift_not_measured")
    rec = resp.get_json()["recount"]
    assert resp.status_code == 201 and rec["status"] == "unverifiable" and on.call_count == 0
    assert _row(db, rec["id"]).reader_reason == "lift_not_measured"
    assert _ask(client, ids, 9).get_json()["error"] == "already_asked"
    assert _requeue_state(db, ids) == "requeued"


def test_timeout_closure_on_read_is_idempotent_and_spares_a_reopened_row(db, client, monkeypatch):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    row = _row(db, rid)
    minutes = (row.decide_by - row.created_at).total_seconds() / 60
    assert 29.9 < minutes < 30.1
    assert client.get(f"/lifting/result/{ids.attempt}").get_json()["recount"]["status"] == "open"
    _expire(db, rid)
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        pub = client.get(f"/lifting/result/{ids.attempt}").get_json()
        CONTRACT["result_public_void"] = {"status": 200, "body": pub}
        assert pub["recount"] is None
        first = _row(db, rid)
        client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}")
        _admin(client, "get", "/recounts?status=all")
    assert (first.status, first.void_reason) == ("void", "reader_timeout")
    assert _row(db, rid).updated_at == first.updated_at and sent.call_count == 1
    assert _engine(db, rid, {"total_reps": 19}) == "skipped" and _row(db, rid).status == "void"

    listed = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid2 = _ask_on(client, monkeypatch, listed, 19)
    _expire(db, rid2)
    body = _admin(client, "get", "/recounts?status=not_checked", key="list_not_checked").get_json()["recounts"]
    assert [r["id"] for r in body][:1] == [rid2] and body[0]["void_reason"] == "reader_timeout"
    assert {r["status"] for r in body} == {"void"}

    asked = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid3 = _ask_on(client, monkeypatch, asked, 19)
    _expire(db, rid3)
    assert _ask_on(client, monkeypatch, asked, 19) != rid3
    assert _row(db, rid3).void_reason == "reader_timeout"

    kept = _seed(db)
    rid4 = _ask_on(client, monkeypatch, kept, 33)
    assert _engine(db, rid4, {"total_reps": 26}) == "completed"
    assert _admin(client, "post", f"/recounts/{rid4}/reopen").status_code == 200
    _expire(db, rid4)
    client.get(f"/lifting/result/{kept.attempt}?user_id={kept.user}")
    assert _row(db, rid4).status == "open"


def _kept_by(db, client, monkeypatch, revision, report=None, lift_type="Situp", claim=33, count=26):
    ids = _seed(db, lift_type=lift_type, report=report)
    rid = _ask_on(client, monkeypatch, ids, claim)
    monkeypatch.setenv("SECOND_READER_REVISION", revision)
    assert _engine(db, rid, {"total_reps": count}) == "completed"
    assert (_row(db, rid).status, _row(db, rid).reader_revision) == ("kept", revision)
    return ids, rid


def test_reread_queues_only_engine_kept_rows_of_another_revision_and_never_lowers(db, client, monkeypatch):
    old, new = "bowling-service-00075-xuq", "bowling-service-00099-new"
    a, ra = _kept_by(db, client, monkeypatch, old)
    b, rb = _kept_by(db, client, monkeypatch, new)
    g, rg = _kept_by(db, client, monkeypatch, old)
    f, rf = _kept_by(db, client, monkeypatch, old)
    gone, rgone = _kept_by(db, client, monkeypatch, old)
    _x(db, """UPDATE "Attempt" SET video_deleted_at = now() WHERE id = :a""", a=gone.attempt)
    admin_kept = _seed(db)
    radmin = _ask_on(client, monkeypatch, admin_kept, 33)
    _admin(client, "put", f"/recounts/{radmin}", json={"decision": "keep"})
    _x(db, """UPDATE "Recount" SET reader_revision = :r, reader_status = 'completed' WHERE id = :id""", r=old, id=radmin)
    accepted = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    racc = _ask_on(client, monkeypatch, accepted, 19)
    assert _engine(db, racc, {"total_reps": 19}) == "completed"

    monkeypatch.setenv("SECOND_READER_REVISION", new)
    rf_public = client.get(f"/lifting/result/{f.attempt}").get_json()
    assert client.post("/recounts/reread", json={}).status_code == 401
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True) as enq:
        resp = _admin(client, "post", "/recounts/reread", json={}, key="reread_200")
        again = _admin(client, "post", "/recounts/reread", json={}).get_json()
    assert resp.status_code == 200
    assert sorted(resp.get_json()["queued"]) == sorted([ra, rg, rf]) and resp.get_json()["enqueue_failed"] == []
    assert sorted(c.args for c in enq.call_args_list) == sorted(("recount", r) for r in (ra, rg, rf))
    assert again == {"queued": [], "enqueue_failed": []}
    assert _row(db, ra).status == "kept" and _row(db, ra).reader_status == "queued"

    assert _ledger(db, a.attempt, "recount-decided") == 1
    _x(db, """DELETE FROM "AnalysisNotification" WHERE attempt_id = :a""", a=f.attempt)
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        assert _engine(db, ra, {"total_reps": 33}) == "completed"
        assert _engine(db, rg, {"total_reps": 10}) == "completed"
        assert _engine(db, rf, None, status_code=401) == "failed"
    assert (_row(db, ra).status, _row(db, ra).decided_by, int(_row(db, ra).final_value)) == \
        ("accepted", "second_engine", 33)
    rec = _report(db, a.attempt).report["recount"]
    assert (rec["first_value"], rec["final_value"], rec["revision"], rec["by"]) == (26, 33, new, "second_engine")
    assert sent.call_count == 1 and "Second engine counted 33: 33 now counts (first count 26)." in sent.call_args.args[2]
    assert (_row(db, rg).status, _row(db, rg).reader_revision, int(_row(db, rg).reader_value)) == ("kept", new, 10)
    assert _report(db, g.attempt).report == SITUP_REPORT
    row = _row(db, rf)
    assert (row.status, row.reader_revision, row.reader_status, int(row.reader_value)) == ("kept", old, "completed", 26)
    assert row.reader_error.startswith("reread failed: RuntimeError: reader returned 401")
    assert client.get(f"/lifting/result/{f.attempt}").get_json() == rf_public
    assert _report(db, f.attempt).report == SITUP_REPORT
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True):
        assert _admin(client, "post", "/recounts/reread", json={"attempt_id": g.attempt}).get_json()["queued"] == []
        assert _admin(client, "post", "/recounts/reread",
                      json={"since": "2999-01-01T00:00:00Z"}).get_json()["queued"] == []
        assert _admin(client, "post", "/recounts/reread", json={"attempt_id": f.attempt}).get_json()["queued"] == [rf]
    for rid in (rb, rgone, radmin, racc):
        assert _row(db, rid).reader_status == "completed"
    assert _admin(client, "post", "/recounts/reread", json={"since": "yesterday"}).status_code == 400
    monkeypatch.delenv("SECOND_READER_URL")
    resp = _admin(client, "post", "/recounts/reread", json={}, key="reread_409_reader_off")
    assert (resp.status_code, resp.get_json()) == (409, {"error": "reader_off"})


def test_reread_takes_the_revision_the_engine_names(db, client, monkeypatch):
    ids, rid = _kept_by(db, client, monkeypatch, "bowling-service-00075-xuq")
    monkeypatch.setenv("SECOND_READER_REVISION", "bowling-service-00099-new")
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True):
        assert _admin(client, "post", "/recounts/reread", json={}).get_json()["queued"] == [rid]
    from toms_gym.integrations import lifting_processor, recount_reader
    response = MagicMock(status_code=200)
    response.json.return_value = {"report": {"total_reps": 26}, "revision": "bowling-service-00100-abc"}
    with patch.object(lifting_processor, "_get_id_token", return_value="t"), \
         patch.object(recount_reader.requests, "post", return_value=response):
        assert recount_reader.run_reader(db, rid) == "completed"
    assert _row(db, rid).reader_revision == "bowling-service-00100-abc"


def test_a_refused_reread_stays_kept_and_a_reread_never_lapses(db, client, monkeypatch):
    ended, r_ended = _kept_by(db, client, monkeypatch, "bowling-service-00075-xuq")
    late, r_late = _kept_by(db, client, monkeypatch, "bowling-service-00075-xuq")
    gone, r_gone = _kept_by(db, client, monkeypatch, "bowling-service-00075-xuq")
    changed, r_changed = _kept_by(db, client, monkeypatch, "bowling-service-00075-xuq")
    over, r_over = _kept_by(db, client, monkeypatch, "bowling-service-00075-xuq")
    _x(db, """UPDATE "LiftingResult" SET report = jsonb_set(report, '{total_reps}', '27') WHERE attempt_id = :a""",
       a=changed.attempt)
    _x(db, """UPDATE "Competition" SET end_date = now() - interval '1 minute' WHERE id = :c""", c=over.comp)
    monkeypatch.setenv("SECOND_READER_REVISION", "bowling-service-00099-new")

    def shown(i):
        rec = client.get(f"/lifting/result/{i.attempt}").get_json()["recount"]
        return (rec["status"], rec["final_value"], rec["decided_by"], rec["reader"]["status"], rec["reader"]["value"])

    public_before = {i.attempt: shown(i) for i in (ended, gone)}
    assert public_before[ended.attempt] == ("kept", 26, "second_engine", "completed", 26)
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True):
        assert sorted(_admin(client, "post", "/recounts/reread", json={}).get_json()["queued"]) == \
            sorted([r_ended, r_late, r_gone])
    _x(db, """UPDATE "Attempt" SET video_deleted_at = now() WHERE id = :a""", a=gone.attempt)
    _x(db, """UPDATE "Competition" SET end_date = now() - interval '1 minute' WHERE id = :c""", c=ended.comp)
    _expire(db, r_late)
    client.get(f"/lifting/result/{late.attempt}?user_id={late.user}")
    _x(db, 'DELETE FROM "AnalysisNotification"')
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        assert _engine(db, r_ended, {"total_reps": 33}) == "failed"
        assert _engine(db, r_gone, {"total_reps": 33}) == "failed"
        assert sent.call_count == 0
        assert _engine(db, r_late, {"total_reps": 33}) == "completed"
    assert sent.call_count == 1 and "33 now counts" in sent.call_args.args[2]
    for rid, ids, why in ((r_ended, ended, "challenge_ended"), (r_gone, gone, "video_deleted")):
        row = _row(db, rid)
        assert (row.status, row.reader_status, int(row.reader_value), row.reader_revision, row.reader_error) == \
            ("kept", "completed", 26, "bowling-service-00075-xuq", f"reread refused: {why}")
        assert shown(ids) == public_before[ids.attempt]
    assert _report(db, ended.attempt).report == SITUP_REPORT
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True):
        assert _admin(client, "post", "/recounts/reread", json={}).get_json()["queued"] == []
    assert _row(db, r_late).status == "accepted" and _report(db, late.attempt).report["total_reps"] == 33


def test_a_crash_in_the_decide_step_ends_void_and_tells_the_athlete(db, client, monkeypatch):
    from toms_gym.services import recount as rc
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    with patch.object(rc, "engine_decision", side_effect=RuntimeError("boom")), \
         patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        assert _engine(db, rid, {"total_reps": 19}) == "failed"
    row = _row(db, rid)
    assert (row.status, row.void_reason, row.reader_status, row.reader_error) == \
        ("void", "reader_failed", "failed", "decide failed: RuntimeError")
    assert sent.call_count == 1 and "You can ask again." in sent.call_args.args[2]
    assert _report(db, ids.attempt).report == PUSHUP_5


def test_reread_refusals_and_a_failed_enqueue(db, client, monkeypatch):
    ids, rid = _kept_by(db, client, monkeypatch, "bowling-service-00075-xuq")
    monkeypatch.setenv("SECOND_READER_REVISION", "bowling-service-00099-new")
    resp = _admin(client, "post", "/recounts/reread", json={"attempt_id": "nope"}, key="reread_400_bad_attempt_id")
    assert (resp.status_code, resp.get_json()) == (400, {"error": "bad_attempt_id"})
    resp = _admin(client, "post", "/recounts/reread", json={"since": "yesterday"}, key="reread_400_bad_since")
    assert (resp.status_code, resp.get_json()) == (400, {"error": "bad_since"})
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "poller")
    resp = _admin(client, "post", "/recounts/reread", json={}, key="reread_409_dispatch_off")
    assert (resp.status_code, resp.get_json()) == (409, {"error": "dispatch_off"})
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
    assert _row(db, rid).reader_status == "completed"
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=False):
        resp = _admin(client, "post", "/recounts/reread", json={}, key="reread_200_enqueue_failed")
    assert resp.get_json() == {"queued": [], "enqueue_failed": [rid]}
    row = _row(db, rid)
    assert (row.status, row.reader_status, row.reader_error, int(row.reader_value)) == \
        ("kept", "completed", "reread enqueue failed", 26)
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True):
        assert _admin(client, "post", "/recounts/reread",
                      json={"since": "2000-01-01T00:00:00Z", "attempt_id": ids.attempt}).get_json()["queued"] == [rid]


def test_a_reader_switched_off_after_the_ask_ends_void_and_tells_the_athlete(db, client, monkeypatch):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    monkeypatch.delenv("SECOND_READER_URL")
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        assert _engine(db, rid, {"total_reps": 19}) == "failed"
    row = _row(db, rid)
    assert (row.status, row.void_reason, row.reader_error) == ("void", "reader_off", "reader not configured")
    assert sent.call_count == 1 and "You can ask again." in sent.call_args.args[2]


DEPLOYED_LIFTS = "situp;pushup;squat"


def test_13_9_a_plank_with_the_deployed_list_is_unverifiable_with_no_reader_call(db, client, on, monkeypatch):
    monkeypatch.setenv("SECOND_READER_LIFTS", DEPLOYED_LIFTS)
    ids = _seed(db, lift_type="Plank", report={"total_in_plank_s": 38.99})
    owner = client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()
    assert (owner["recount_eligible"], owner["recount_engine"], owner["recount_unverifiable"]) == (True, False, True)
    score = _board_score(client, ids)
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        resp = _ask(client, ids, 54.0, key="ask_201_plank_reader_lifts")
    rec = resp.get_json()["recount"]
    assert (resp.status_code, rec["status"], rec["reader"]["status"]) == (201, "unverifiable", "not_offered")
    assert _row(db, rec["id"]).reader_reason == "lift_not_measured"
    assert on.call_count == 0 and sent.call_count == 0 and _board_score(client, ids) == score
    assert _requeue_state(db, ids) == "requeued"
    pushup = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    assert _ask(client, pushup, 19).get_json()["recount"]["reader"]["status"] == "queued" and on.call_count == 1


def test_13_9_reread_skips_a_lift_outside_the_list(db, client, monkeypatch):
    old = "bowling-service-00075-xuq"
    plank = _seed(db, lift_type="Plank", report={"total_in_plank_s": 38.99})
    rplank = _ask_on(client, monkeypatch, plank, 54.0)
    assert _engine(db, rplank, {"total_in_plank_s": 39.2}) == "completed" and _row(db, rplank).status == "kept"
    situp, rsitup = _kept_by(db, client, monkeypatch, old)
    monkeypatch.setenv("SECOND_READER_REVISION", "bowling-service-00099-new")
    monkeypatch.setenv("SECOND_READER_LIFTS", DEPLOYED_LIFTS)
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True):
        assert _admin(client, "post", "/recounts/reread", json={}).get_json()["queued"] == [rsitup]
    assert _row(db, rplank).reader_status == "completed"


@pytest.mark.parametrize("reader, reason", [("not_offered", "reader_off"), ("failed", "reader_failed"),
                                            ("completed", "reader_failed")])
def test_a_row_an_earlier_version_left_open_is_closed_on_read(db, client, monkeypatch, reader, reason):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    _x(db, """UPDATE "Recount" SET reader_status = :r, decide_by = now() + interval '7 days' WHERE id = :id""",
       r=reader, id=rid)
    assert _requeue_state(db, ids) == "recount_locked"
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        view = client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}").get_json()
        client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}")
    row = _row(db, rid)
    assert (row.status, row.void_reason) == ("void", reason)
    assert view["recount"]["status"] == "void" and view["recount_eligible"] is True
    assert sent.call_count == 1 and "You can ask again." in sent.call_args.args[2]
    assert _requeue_state(db, ids) == "requeued"
    assert _ask_on(client, monkeypatch, ids, 19) != rid


def test_reopen_is_refused_while_a_reread_runs(db, client, monkeypatch):
    ids, rid = _kept_by(db, client, monkeypatch, "bowling-service-00075-xuq")
    monkeypatch.setenv("SECOND_READER_REVISION", "bowling-service-00099-new")
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True):
        assert _admin(client, "post", "/recounts/reread", json={}).get_json()["queued"] == [rid]
    resp = _admin(client, "post", f"/recounts/{rid}/reopen", key="reopen_409_reread_running")
    assert (resp.status_code, resp.get_json()) == (409, {"error": "not_reopenable"})
    assert (_row(db, rid).status, _row(db, rid).reader_status) == ("kept", "queued")
    assert _engine(db, rid, {"total_reps": 27}) == "completed" and _row(db, rid).status == "kept"
    assert _admin(client, "post", f"/recounts/{rid}/reopen").status_code == 200


def test_a_lost_reread_is_released_on_read_and_can_be_queued_again(db, client, monkeypatch):
    ids, rid = _kept_by(db, client, monkeypatch, "bowling-service-00075-xuq")
    monkeypatch.setenv("SECOND_READER_REVISION", "bowling-service-00099-new")
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True):
        assert _admin(client, "post", "/recounts/reread", json={}).get_json()["queued"] == [rid]
    view = client.get(f"/lifting/result/{ids.attempt}?user_id={ids.user}", ).get_json()["recount"]
    assert (view["status"], view["reader"]["status"], view["reader"]["value"]) == ("kept", "queued", 26)
    assert _row(db, rid).reader_status == "queued"
    _x(db, """UPDATE "Recount" SET updated_at = now() - interval '31 minutes' WHERE id = :id""", id=rid)
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        client.get(f"/lifting/result/{ids.attempt}")
    row = _row(db, rid)
    assert (row.status, row.reader_status, int(row.reader_value)) == ("kept", "completed", 26)
    assert row.reader_error.startswith("reread lost") and sent.call_count == 0
    with patch("toms_gym.services.analysis_dispatch.enqueue_analysis_job", return_value=True):
        assert _admin(client, "post", "/recounts/reread", json={}).get_json()["queued"] == [rid]


def test_the_void_email_does_not_offer_another_ask_after_the_challenge_ended(db, client, monkeypatch):
    ids = _seed(db, lift_type="Pushup", report=PUSHUP_5)
    rid = _ask_on(client, monkeypatch, ids, 19)
    _x(db, """UPDATE "Competition" SET end_date = now() - interval '1 minute' WHERE id = :c""", c=ids.comp)
    with patch("toms_gym.integrations.analysis_notify._send_email", return_value=True) as sent:
        assert _engine(db, rid, None, status_code=500, retry_count=2) == "failed"
    assert _row(db, rid).status == "void"
    body = sent.call_args.args[2]
    assert sent.call_count == 1 and "We couldn't re-check this one right now. 5 stands." in body
    assert "ask again" not in body


def test_reread_refuses_a_body_that_is_not_an_object(db, client, on):
    resp = _admin(client, "post", "/recounts/reread", data="[1,2]", content_type="application/json",
                  key="reread_400_bad_body")
    assert (resp.status_code, resp.get_json()) == (400, {"error": "bad_body"})
    assert _admin(client, "post", "/recounts/reread").status_code == 200


def test_a_hold_claim_equal_to_the_shown_first_count_is_within_tolerance(db, client, on):
    ids = _seed(db, lift_type="Plank", report={"total_in_plank_s": 39.04})
    assert _ask(client, ids, 39.0).get_json()["error"] == "within_tolerance"
    assert _ask(client, ids, 38.9).get_json()["error"] == "claim_below_first"


def test_the_reader_void_never_touches_a_decided_row(db, client, monkeypatch):
    from toms_gym.integrations import recount_reader
    ids, rid = _kept_by(db, client, monkeypatch, "bowling-service-00075-xuq")
    _x(db, recount_reader._VOID_SQL, id=rid, reason="reader_failed")
    assert (_row(db, rid).status, _row(db, rid).void_reason) == ("kept", None)

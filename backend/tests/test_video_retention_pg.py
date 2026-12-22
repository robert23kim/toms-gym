"""Delete-my-video SQL against a real, throwaway Postgres (migration 021, locks, read sites).

Skipped unless VIDEO_RETENTION_PG_URL names a local database, e.g.
  docker run --rm -d -p 5434:5432 -e POSTGRES_PASSWORD=test -e POSTGRES_DB=vr_test postgres:15
  VIDEO_RETENTION_PG_URL=postgresql+pg8000://postgres:test@127.0.0.1:5434/vr_test
The schema is dropped and recreated on every test, so the URL must never point at a shared database.
"""
import os
import threading
import time
import uuid
from types import SimpleNamespace
from urllib.parse import urlparse

import pytest
import sqlalchemy
from flask import Flask
from sqlalchemy.orm import sessionmaker

from tests.test_video_retention import BUCKET, GCS, FakeBucket

PG_URL = os.environ.get("VIDEO_RETENTION_PG_URL")
pytestmark = pytest.mark.skipif(not PG_URL, reason="VIDEO_RETENTION_PG_URL not set")

DESC = ('Plank - {"lifttypes": ["Plank"], "weightclasses": [], "gender": "", "metric": "time"}')

SCHEMA = """
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;
CREATE TYPE lift_type AS ENUM ('Squat', 'Plank', 'Pushup', 'Situp');
CREATE TYPE attempt_status AS ENUM ('pending', 'completed', 'failed');
CREATE TABLE "User" (id UUID PRIMARY KEY, name TEXT NOT NULL, email TEXT, is_test BOOLEAN DEFAULT false,
    username TEXT, gender TEXT, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE "Competition" (
    id UUID PRIMARY KEY, name TEXT NOT NULL, description TEXT, location TEXT,
    start_date TIMESTAMPTZ NOT NULL DEFAULT now() - interval '1 day',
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
"""


@pytest.fixture(scope="module")
def engine():
    url = urlparse(PG_URL.replace("+pg8000", ""))
    assert url.hostname in ("127.0.0.1", "localhost"), "VIDEO_RETENTION_PG_URL must be a local throwaway DB"
    assert url.port not in (None, 5432, 5433), "5433 is the Cloud SQL proxy; use a docker Postgres port"
    assert url.path.lstrip("/") != "postgres"
    eng = sqlalchemy.create_engine(PG_URL)
    yield eng
    eng.dispose()


@pytest.fixture
def db(engine, monkeypatch):
    with engine.begin() as c:
        for stmt in SCHEMA.split(";"):
            if stmt.strip():
                c.execute(sqlalchemy.text(stmt))
    factory = sessionmaker(bind=engine)
    import toms_gym.db as dbmod
    monkeypatch.setattr(dbmod, "get_db_connection", lambda: factory())
    from toms_gym.routes import attempt_routes, competition_routes, lifting_routes, user_routes
    for mod in (attempt_routes, lifting_routes, competition_routes, user_routes):
        monkeypatch.setattr(mod, "get_db_connection", lambda: factory())
    from toms_gym.app import run_startup_migrations
    run_startup_migrations()
    return factory


def _seed(factory, *, flag=True, video_url=None, status="completed", created_at=None, ids=None):
    ids = ids or SimpleNamespace(user=str(uuid.uuid4()), comp=str(uuid.uuid4()), uc=str(uuid.uuid4()))
    ids = SimpleNamespace(**vars(ids), attempt=str(uuid.uuid4()), result=str(uuid.uuid4()))
    original = f"videos/20261128_{ids.attempt[:8]}.mp4"
    ids.original = original
    s = factory()
    s.execute(sqlalchemy.text("""
        INSERT INTO "User" (id, name, email) VALUES (:u, 'Athlete', 'a@example.com') ON CONFLICT DO NOTHING"""),
              {"u": ids.user})
    s.execute(sqlalchemy.text("""
        INSERT INTO "Competition" (id, name, description) VALUES (:c, 'Plank', :d) ON CONFLICT DO NOTHING"""),
              {"c": ids.comp, "d": DESC})
    s.execute(sqlalchemy.text("""
        INSERT INTO "UserCompetition" (id, user_id, competition_id) VALUES (:uc, :u, :c) ON CONFLICT DO NOTHING"""),
              {"uc": ids.uc, "u": ids.user, "c": ids.comp})
    s.execute(sqlalchemy.text("""
        INSERT INTO "Attempt" (id, user_competition_id, lift_type, weight_kg, status, video_url,
                               delete_video_after_analysis, created_at)
        VALUES (:a, :uc, 'Plank', 0, 'completed', :v, :f, COALESCE(CAST(:ts AS timestamptz), now()))"""),
              {"a": ids.attempt, "uc": ids.uc, "v": video_url or f"{GCS}/{original}", "f": flag,
               "ts": created_at})
    s.execute(sqlalchemy.text("""
        INSERT INTO "LiftingResult" (id, attempt_id, processing_status, annotated_video_url, summary_url, report)
        VALUES (:r, :a, :st, :an, :su, '{"total_in_plank_s": 42.0}')"""),
              {"r": ids.result, "a": ids.attempt, "st": status,
               "an": f"{GCS}/lifting/{ids.attempt}/annotated.mp4", "su": f"{GCS}/lifting/{ids.attempt}/summary.json"})
    s.commit()
    s.close()
    return ids


def _objects(ids):
    return {ids.original, f"lifting/{ids.attempt}/annotated.mp4", f"lifting/{ids.attempt}/summary.json"}


def _row(factory, attempt_id):
    s = factory()
    row = s.execute(sqlalchemy.text("""
        SELECT a.video_deleted_at, a.delete_video_after_analysis, lr.processing_status,
               lr.annotated_video_url, lr.summary_url, lr.report
        FROM "Attempt" a LEFT JOIN "LiftingResult" lr ON lr.attempt_id = a.id WHERE a.id = :a"""),
                    {"a": attempt_id}).fetchone()
    s.close()
    return row


def test_migration_021_adds_both_columns_and_is_idempotent(db, engine):
    from toms_gym.app import run_startup_migrations
    run_startup_migrations()
    with engine.connect() as c:
        cols = {r.column_name: (r.data_type, r.column_default, r.is_nullable) for r in c.execute(sqlalchemy.text("""
            SELECT column_name, data_type, column_default, is_nullable FROM information_schema.columns
            WHERE table_name = 'Attempt'
              AND column_name IN ('delete_video_after_analysis', 'video_deleted_at')"""))}
    assert cols == {"delete_video_after_analysis": ("boolean", "false", "NO"),
                    "video_deleted_at": ("timestamp with time zone", None, "YES")}


def test_delete_marks_and_nulls_on_the_real_schema(db):
    from toms_gym.services.video_retention import delete_attempt_video
    ids = _seed(db)
    bucket = FakeBucket(_objects(ids))
    out = delete_attempt_video(db, bucket, ids.attempt)
    assert out["deleted"] is True, out
    row = _row(db, ids.attempt)
    assert row.video_deleted_at is not None
    assert row.annotated_video_url is None and row.summary_url is None
    assert row.report == {"total_in_plank_s": 42.0}
    assert bucket.objects == set()


def test_an_older_attempt_holding_the_object_in_any_url_form_blocks_deletion(db):
    from toms_gym.services.video_retention import delete_attempt_video
    victim = _seed(db, flag=False, created_at="2026-11-01T00:00:00Z")
    attacker = _seed(db, video_url=f"{GCS}/{victim.original}")
    s = db()
    s.execute(sqlalchemy.text('UPDATE "Attempt" SET video_url = :v WHERE id = :a'),
              {"v": f"https://storage.cloud.google.com/{BUCKET}/{victim.original}", "a": victim.attempt})
    s.commit()
    s.close()
    bucket = FakeBucket(_objects(victim))
    out = delete_attempt_video(db, bucket, attacker.attempt)
    assert out["reason"] == "original_shared"
    assert victim.original in bucket.objects


def test_a_newer_attempt_pointing_at_the_object_cannot_block_the_owner(db):
    from toms_gym.services.video_retention import delete_attempt_video
    owner = _seed(db, created_at="2026-11-01T00:00:00Z")
    _seed(db, flag=False, video_url=f"{GCS}/{owner.original}")
    bucket = FakeBucket(_objects(owner))
    assert delete_attempt_video(db, bucket, owner.attempt)["deleted"] is True


class _SlowBucket(FakeBucket):
    """Blocks inside the first delete until released, so a requeue can race the deletion."""

    def __init__(self, objects, entered, release):
        super().__init__(objects)
        self.entered, self.release = entered, release

    def blob(self, name):
        blob = super().blob(name)
        real = blob.delete

        def delete():
            self.entered.set()
            assert self.release.wait(10)
            real()
        blob.delete = delete
        return blob


@pytest.fixture
def client(db, monkeypatch):
    from toms_gym.routes import competition_routes, lifting_routes, user_routes
    monkeypatch.setattr(lifting_routes, "enqueue_analysis_job", lambda *a: None)
    app = Flask(__name__)
    app.config["TESTING"] = True
    for bp in (lifting_routes.lifting_bp, competition_routes.competition_bp, user_routes.user_bp):
        app.register_blueprint(bp)
    return app.test_client()


def test_a_requeue_during_deletion_waits_then_is_refused_and_the_report_survives(db, client):
    from toms_gym.services.video_retention import delete_attempt_video
    ids = _seed(db)
    entered, release = threading.Event(), threading.Event()
    bucket = _SlowBucket(_objects(ids), entered, release)
    out = {}
    deleter = threading.Thread(target=lambda: out.update(delete_attempt_video(db, bucket, ids.attempt)))
    deleter.start()
    assert entered.wait(10)
    resp = {}
    requeue = threading.Thread(target=lambda: resp.update(r=client.post(f"/lifting/analyze/{ids.attempt}")))
    requeue.start()
    time.sleep(0.5)
    assert requeue.is_alive(), "the requeue must wait on the Attempt lock"
    release.set()
    deleter.join(10)
    requeue.join(10)
    assert out["deleted"] is True
    assert resp["r"].status_code == 409
    row = _row(db, ids.attempt)
    assert row.processing_status == "completed" and row.report == {"total_in_plank_s": 42.0}


def test_a_requeue_that_wins_the_race_keeps_the_video(db, client):
    from toms_gym.services.video_retention import delete_attempt_video
    ids = _seed(db)
    assert client.post(f"/lifting/analyze/{ids.attempt}").status_code == 200
    bucket = FakeBucket(_objects(ids))
    out = delete_attempt_video(db, bucket, ids.attempt)
    assert out["reason"] == "not_completed"
    assert bucket.objects == _objects(ids)
    assert _row(db, ids.attempt).video_deleted_at is None


def test_a_late_duplicate_run_neither_stores_nor_fails_a_deleted_attempt(db, monkeypatch):
    from toms_gym.integrations import lifting_processor as lp
    from toms_gym.services.video_retention import delete_attempt_video
    ids = _seed(db)
    assert delete_attempt_video(db, FakeBucket(_objects(ids)), ids.attempt)["deleted"] is True
    reupload = FakeBucket({f"lifting/{ids.attempt}/annotated.mp4"})
    monkeypatch.setattr(lp, "_retention_bucket", lambda: reupload)
    monkeypatch.setattr(lp, "_get_id_token", lambda: "tok")
    import toms_gym.integrations.analysis_notify as notify
    monkeypatch.setattr(notify, "notify_analysis_complete", lambda *a, **k: None)
    monkeypatch.setattr(notify, "notify_video_deleted", lambda *a, **k: None)
    for status_code in (200, 500):
        body = {"annotated_video_url": "x", "summary_url": "y", "report": {"total_in_plank_s": 1.0}}
        monkeypatch.setattr(lp.requests, "post",
                            lambda *a, **k: SimpleNamespace(status_code=status_code, json=lambda: body, text="404"))
        lp._process_job(db, ids.result, ids.attempt, "v", "Plank")
        row = _row(db, ids.attempt)
        assert row.processing_status == "completed"
        assert row.report == {"total_in_plank_s": 42.0} and row.annotated_video_url is None
    assert reupload.objects == set()


def test_pending_attempts_query_runs_on_the_real_schema(db):
    from toms_gym.services.video_retention import delete_attempt_video, pending_attempt_ids
    pending = _seed(db)
    done = _seed(db)
    _seed(db, flag=False)
    _seed(db, status="queued")
    assert delete_attempt_video(db, FakeBucket(_objects(done)), done.attempt)["deleted"] is True
    assert set(pending_attempt_ids(db, exclude=str(uuid.uuid4()))) == {pending.attempt, done.attempt}
    s = db()
    s.execute(sqlalchemy.text("""INSERT INTO "AnalysisNotification" (result_type, attempt_id, email)
                                 VALUES ('video-deleted', :a, 'a@example.com')"""), {"a": done.attempt})
    s.commit()
    s.close()
    assert pending_attempt_ids(db, exclude=pending.attempt) == []


def test_read_sites_select_the_new_columns_and_mask_a_deleted_video(db, client):
    from toms_gym.services.video_retention import delete_attempt_video
    kept = _seed(db, flag=False)
    gone = _seed(db, ids=SimpleNamespace(user=kept.user, comp=kept.comp, uc=kept.uc))
    assert delete_attempt_video(db, FakeBucket(_objects(gone)), gone.attempt)["deleted"] is True

    for attempt, deleted in ((kept.attempt, False), (gone.attempt, True)):
        r = client.get(f"/lifting/result/{attempt}")
        assert r.status_code == 200, r.get_data(as_text=True)
        body = r.get_json()
        assert body["video_deleted"] is deleted
        assert (body["annotated_video_url"] is None) is deleted

        r = client.get(f"/competitions/{kept.comp}/participants/{kept.user}/attempts/{attempt}")
        assert r.status_code == 200, r.get_data(as_text=True)
        assert r.get_json()["video_deleted"] is deleted

    r = client.get(f"/competitions/{kept.comp}/lifts")
    assert r.status_code == 200, r.get_data(as_text=True)
    lifts = r.get_data(as_text=True)
    assert "video_deleted" in lifts and gone.original not in lifts and kept.original in lifts

    for path in (f"/competitions/{kept.comp}/leaderboard", f"/users/{kept.user}/lifts",
                 f"/users/{kept.user}/profile"):
        r = client.get(path)
        assert r.status_code == 200, (path, r.get_data(as_text=True)[:500])
        assert gone.original not in r.get_data(as_text=True), path

"""Delete my video after analysis (docs/plans/2026-11-28-delete-video-after-analysis.md), DB-free.

Fakes sit at the storage boundary (FakeBucket) and the DB boundary (FakeDB);
the functions under test run for real.
"""
import datetime as dt
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from flask import Flask
from google.api_core.exceptions import NotFound

from toms_gym.routes import competition_routes, upload_routes, user_routes
from toms_gym.services import video_retention as vr

BUCKET = "jtr-lift-u-4ever-cool-bucket"
GCS = f"https://storage.googleapis.com/{BUCKET}"
ATTEMPT_ID = "33333333-3333-4333-8333-333333333333"
OTHER_ATTEMPT = "77777777-7777-4777-8777-777777777777"
USER_ID = "11111111-1111-4111-8111-111111111111"
COMP_ID = "55555555-5555-4555-8555-555555555555"
UC_ID = "22222222-2222-4222-8222-222222222222"
ORIGINAL = "videos/20261128_192716_lift.mp4"


# --------------------------------------------------------------------------- #
# Storage fake
# --------------------------------------------------------------------------- #

class FakeBlob:
    def __init__(self, bucket, name):
        self.bucket = bucket
        self.name = name

    def exists(self):
        if self.bucket.raise_on_exists:
            raise RuntimeError("GCS exists() down")
        return self.name in self.bucket.objects

    def delete(self):
        self.bucket.delete_calls.append(self.name)
        if self.bucket.raise_on_delete or len(self.bucket.delete_calls) == self.bucket.fail_on_delete_n:
            raise RuntimeError("GCS delete down")
        if self.name in self.bucket.sticky:
            return  # GCS said OK but the object is still there
        if self.name not in self.bucket.objects:
            raise NotFound("gone")
        self.bucket.objects.discard(self.name)


class FakeBucket:
    def __init__(self, objects, name=BUCKET):
        self.name = name
        self.objects = set(objects)
        self.sticky = set()
        self.raise_on_delete = False
        self.raise_on_exists = False
        self.fail_on_delete_n = None
        self.delete_calls = []
        self.list_calls = []

    def blob(self, name):
        return FakeBlob(self, name)

    def list_blobs(self, prefix=None):
        self.list_calls.append(prefix)
        return [FakeBlob(self, n) for n in sorted(self.objects) if n.startswith(prefix or "")]


def _prod_objects(attempt_id=ATTEMPT_ID):
    return {
        ORIGINAL,
        f"lifting/{attempt_id}/annotated.mp4",
        f"lifting/{attempt_id}/summary.json",
        f"lifting/{attempt_id}/clips/rep1_depth.mp4",
        f"lifting/{attempt_id}/clips/rep2_depth.mp4",
        "videos/someone_elses.mp4",
        f"lifting/{OTHER_ATTEMPT}/annotated.mp4",
        f"lifting/{attempt_id}-not-a-prefix-match/x.mp4",
    }


# --------------------------------------------------------------------------- #
# DB fake
# --------------------------------------------------------------------------- #

class FakeDB:
    """Just enough of Attempt ⟕ LiftingResult for delete_attempt_video."""

    def __init__(self, *, flag=True, deleted_at=None, video_url=f"{GCS}/{ORIGINAL}",
                 annotated=f"{GCS}/lifting/{ATTEMPT_ID}/annotated.mp4",
                 summary=f"{GCS}/lifting/{ATTEMPT_ID}/summary.json",
                 normalized=None, shared=0, exists=True, lift_type="Plank", status="completed"):
        self.attempt = {"delete_video_after_analysis": flag, "video_deleted_at": deleted_at,
                        "video_url": video_url, "lift_type": lift_type} if exists else None
        self.lr = {"processing_status": status, "annotated_video_url": annotated,
                   "summary_url": summary, "normalized_video_url": normalized}
        self.shared = shared
        self.sqls = []
        self.connections = 0
        self.commits = 0

    def connect(self):
        self.connections += 1
        return _FakeSession(self)


class _FakeSession:
    def __init__(self, db):
        self.db = db

    def execute(self, statement, params=None):
        sql = str(statement)
        db = self.db
        db.sqls.append((sql, params))
        result = MagicMock()
        if "SELECT delete_video_after_analysis" in sql:
            assert "FOR UPDATE" in sql
            a = db.attempt
            result.fetchone.return_value = None if a is None else SimpleNamespace(**a)
        elif "SELECT processing_status, annotated_video_url" in sql:
            result.fetchone.return_value = SimpleNamespace(**db.lr)
        elif "COUNT(*)" in sql.upper() and '"Attempt"' in sql:
            result.scalar.return_value = db.shared
        elif sql.lstrip().startswith('UPDATE "Attempt"'):
            if db.attempt["video_deleted_at"] is None:
                db.attempt["video_deleted_at"] = dt.datetime(2026, 11, 28, 20, 0, tzinfo=dt.timezone.utc)
                result.fetchone.return_value = (db.attempt["video_deleted_at"],)
            else:
                result.fetchone.return_value = None
        elif sql.lstrip().startswith('UPDATE "LiftingResult"'):
            db.lr["annotated_video_url"] = None
            for k in ("summary_url", "normalized_video_url"):
                if params and k in params:
                    db.lr[k] = params[k]
        return result

    def commit(self):
        self.db.commits += 1

    def begin_nested(self):
        import contextlib
        return contextlib.nullcontext()

    def rollback(self):
        pass

    def close(self):
        pass


# --------------------------------------------------------------------------- #
# parse_delete_flag
# --------------------------------------------------------------------------- #

@pytest.mark.parametrize("value, expected", [
    (True, True), ("true", True), ("TRUE", True), ("1", True), ("on", True), ("On", True),
    ("yes", True), ("YES", True), (" true ", True),
    (False, False), (None, False), ("", False), ("false", False), ("0", False), ("off", False),
    ("no", False), ("y", False), ("t", False), ("truthy", False), (1, False), (0, False),
    ([], False), ({}, False),
])
def test_parse_delete_flag_truth_table(value, expected):
    assert vr.parse_delete_flag(value) is expected


# --------------------------------------------------------------------------- #
# attempt_object_names
# --------------------------------------------------------------------------- #

def test_object_names_map_our_urls_and_the_engine_prefix():
    names, prefixes = vr.attempt_object_names(
        BUCKET, f"{GCS}/{ORIGINAL}", ATTEMPT_ID,
        [f"{GCS}/lifting/{ATTEMPT_ID}/annotated.mp4", None, ""])
    assert names == [ORIGINAL, f"lifting/{ATTEMPT_ID}/annotated.mp4"]
    assert prefixes == [f"lifting/{ATTEMPT_ID}/"]


def test_object_names_ignore_urls_outside_our_bucket():
    names, _ = vr.attempt_object_names(
        BUCKET, "https://storage.googleapis.com/other-bucket/videos/x.mp4", ATTEMPT_ID,
        ["https://evil.example/jtr-lift-u-4ever-cool-bucket/videos/y.mp4",
         f"https://storage.googleapis.com/{BUCKET}-evil/videos/z.mp4",
         f"http://localhost:5000/video/{ORIGINAL}"])
    assert names == []


def test_object_names_decode_url_encoded_names():
    names, _ = vr.attempt_object_names(
        BUCKET, f"{GCS}/videos/20261128_my%20lift%2B1.mp4", ATTEMPT_ID, [])
    assert names == ["videos/20261128_my lift+1.mp4"]


@pytest.mark.parametrize("attempt_id", ["", None, "   ", "lifting", "../", "abc", "*"])
def test_object_names_never_build_a_bucket_wide_prefix(attempt_id):
    _, prefixes = vr.attempt_object_names(BUCKET, f"{GCS}/{ORIGINAL}", attempt_id, [])
    assert prefixes == []


def test_object_names_never_return_the_bucket_root():
    names, _ = vr.attempt_object_names(BUCKET, f"{GCS}/", ATTEMPT_ID, [f"{GCS}", f"gs://{BUCKET}/"])
    assert names == []


# --------------------------------------------------------------------------- #
# delete_attempt_video
# --------------------------------------------------------------------------- #

def _run(db, bucket, attempt_id=ATTEMPT_ID):
    return vr.delete_attempt_video(db.connect, bucket, attempt_id)


def test_flag_off_deletes_nothing():
    db, bucket = FakeDB(flag=False), FakeBucket(_prod_objects())
    out = _run(db, bucket)
    assert out["deleted"] is False
    assert bucket.objects == _prod_objects()
    assert bucket.delete_calls == [] and bucket.list_calls == []
    assert db.attempt["video_deleted_at"] is None


def test_flag_on_deletes_original_and_every_prefix_object_then_marks(caplog):
    db, bucket = FakeDB(), FakeBucket(_prod_objects())
    caplog.set_level("INFO")
    out = _run(db, bucket)
    assert out["deleted"] is True
    assert out["objects"] == 5
    assert bucket.objects == {"videos/someone_elses.mp4", f"lifting/{OTHER_ATTEMPT}/annotated.mp4",
                              f"lifting/{ATTEMPT_ID}-not-a-prefix-match/x.mp4"}
    assert db.attempt["video_deleted_at"] is not None
    assert db.lr["annotated_video_url"] is None
    assert db.lr["summary_url"] is None
    assert f"VIDEO_DELETED attempt={ATTEMPT_ID} objects=5" in caplog.text


def test_missing_objects_count_as_deleted():
    db, bucket = FakeDB(), FakeBucket({ORIGINAL})  # engine outputs already gone
    out = _run(db, bucket)
    assert out["deleted"] is True
    assert bucket.objects == set()
    assert db.attempt["video_deleted_at"] is not None


def test_normalized_copy_is_deleted_too():
    norm = "normalized/20261128_lift.mp4"
    db = FakeDB(normalized=f"{GCS}/{norm}")
    bucket = FakeBucket(_prod_objects() | {norm})
    assert _run(db, bucket)["deleted"] is True
    assert norm not in bucket.objects
    assert db.lr["normalized_video_url"] is None


def test_summary_outside_deleted_set_is_kept():
    db = FakeDB(summary="https://cdn.example/summary.json")
    bucket = FakeBucket(_prod_objects())
    assert _run(db, bucket)["deleted"] is True
    assert db.lr["summary_url"] == "https://cdn.example/summary.json"


def test_an_object_that_survives_is_not_marked(caplog):
    db, bucket = FakeDB(), FakeBucket(_prod_objects())
    bucket.sticky.add(f"lifting/{ATTEMPT_ID}/clips/rep2_depth.mp4")
    out = _run(db, bucket)
    assert out["deleted"] is False
    assert db.attempt["video_deleted_at"] is None
    assert db.lr["annotated_video_url"] is not None
    assert f"VIDEO_DELETE_FAILED attempt={ATTEMPT_ID}" in caplog.text


def test_a_surviving_original_is_not_marked():
    db, bucket = FakeDB(), FakeBucket(_prod_objects())
    bucket.sticky.add(ORIGINAL)
    assert _run(db, bucket)["deleted"] is False
    assert db.attempt["video_deleted_at"] is None


@pytest.mark.parametrize("break_it", ["raise_on_delete", "raise_on_exists"])
def test_a_raising_bucket_never_raises_out(break_it, caplog):
    db, bucket = FakeDB(), FakeBucket(_prod_objects())
    setattr(bucket, break_it, True)
    out = _run(db, bucket)
    assert out["deleted"] is False
    assert db.attempt["video_deleted_at"] is None
    assert "VIDEO_DELETE_FAILED" in caplog.text


def test_a_raising_db_never_raises_out():
    def boom():
        raise RuntimeError("db down")
    out = vr.delete_attempt_video(boom, FakeBucket(_prod_objects()), ATTEMPT_ID)
    assert out["deleted"] is False


def test_second_run_is_a_no_op():
    db, bucket = FakeDB(), FakeBucket(_prod_objects())
    assert _run(db, bucket)["deleted"] is True
    first_mark = db.attempt["video_deleted_at"]
    bucket.delete_calls.clear()
    bucket.list_calls.clear()
    out = _run(db, bucket)
    assert out["deleted"] is False and out["reason"] == "already_deleted"
    assert bucket.delete_calls == [] and bucket.list_calls == [f"lifting/{ATTEMPT_ID}/"]
    assert db.attempt["video_deleted_at"] == first_mark


def test_already_deleted_resweeps_footage_a_late_run_re_uploaded(caplog):
    marked = dt.datetime(2026, 11, 28, 20, 0, tzinfo=dt.timezone.utc)
    db = FakeDB(deleted_at=marked)
    late = {f"lifting/{ATTEMPT_ID}/annotated.mp4", f"lifting/{ATTEMPT_ID}/clips/rep1_depth.mp4"}
    others = {"videos/someone_elses.mp4", f"lifting/{OTHER_ATTEMPT}/annotated.mp4",
              f"lifting/{ATTEMPT_ID}-not-a-prefix-match/x.mp4"}
    bucket = FakeBucket(late | others)
    out = _run(db, bucket)
    assert out["reason"] == "already_deleted" and out["swept"] == 2
    assert bucket.objects == others
    assert db.attempt["video_deleted_at"] == marked
    assert "VIDEO_RESWEPT" in caplog.text


def test_derived_copies_are_deleted_before_the_original():
    db, bucket = FakeDB(), FakeBucket(_prod_objects())
    assert _run(db, bucket)["deleted"] is True
    assert bucket.delete_calls[-1] == ORIGINAL
    assert bucket.delete_calls.count(ORIGINAL) == 1


def test_a_delete_failing_partway_keeps_the_original_so_it_can_be_retried():
    db, bucket = FakeDB(), FakeBucket(_prod_objects())
    bucket.fail_on_delete_n = 2
    out = _run(db, bucket)
    assert out["deleted"] is False and out["reason"] == "error"
    assert ORIGINAL in bucket.objects
    assert db.attempt["video_deleted_at"] is None
    bucket.fail_on_delete_n = None
    assert _run(db, bucket)["deleted"] is True
    assert ORIGINAL not in bucket.objects and db.attempt["video_deleted_at"] is not None


@pytest.mark.parametrize("status", ["queued", "processing", "failed", None])
def test_a_result_that_is_not_completed_keeps_its_video(status):
    db, bucket = FakeDB(status=status), FakeBucket(_prod_objects())
    out = _run(db, bucket)
    assert out["deleted"] is False and out["reason"] == "not_completed"
    assert bucket.objects == _prod_objects() and bucket.delete_calls == []
    assert db.attempt["video_deleted_at"] is None


def test_lock_check_delete_and_mark_share_one_session():
    db, bucket = FakeDB(), FakeBucket(_prod_objects())
    assert _run(db, bucket)["deleted"] is True
    assert db.connections == 1 and db.commits == 1
    first_sql = db.sqls[0][0]
    assert "FOR UPDATE" in first_sql and '"Attempt"' in first_sql
    status_read = next(i for i, (q, _) in enumerate(db.sqls) if "SELECT processing_status" in q)
    mark = next(i for i, (q, _) in enumerate(db.sqls) if q.lstrip().startswith('UPDATE "Attempt"'))
    assert 0 < status_read < mark


@pytest.mark.parametrize("attempt_id", ["", "a/b", "..", "../x", f"{ATTEMPT_ID}/.."])
def test_a_non_uuid_attempt_id_fails_closed(attempt_id):
    db, bucket = FakeDB(), FakeBucket(_prod_objects())
    out = _run(db, bucket, attempt_id=attempt_id)
    assert out["deleted"] is False and out["reason"] == "bad_attempt_id"
    assert bucket.delete_calls == [] and db.attempt["video_deleted_at"] is None


def test_share_check_matches_on_object_name_and_only_older_attempts():
    db, bucket = FakeDB(), FakeBucket(_prod_objects())
    _run(db, bucket)
    sql, params = next((q, p) for q, p in db.sqls if "COUNT(*)" in q.upper())
    assert "strpos(video_url, :name)" in sql and params["name"] == ORIGINAL
    assert "created_at <=" in sql


def test_an_original_outside_our_bucket_fails_closed():
    db = FakeDB(video_url="https://storage.googleapis.com/other-bucket/videos/x.mp4")
    bucket = FakeBucket(_prod_objects())
    out = _run(db, bucket)
    assert out["deleted"] is False
    assert bucket.delete_calls == [] and bucket.list_calls == []
    assert db.attempt["video_deleted_at"] is None


def test_an_original_outside_videos_prefix_fails_closed():
    db = FakeDB(video_url=f"{GCS}/og-cards/abc.png")
    bucket = FakeBucket(_prod_objects() | {"og-cards/abc.png"})
    assert _run(db, bucket)["deleted"] is False
    assert "og-cards/abc.png" in bucket.objects
    assert bucket.delete_calls == []


def test_an_original_shared_with_another_attempt_fails_closed():
    db, bucket = FakeDB(shared=1), FakeBucket(_prod_objects())
    out = _run(db, bucket)
    assert out["deleted"] is False
    assert ORIGINAL in bucket.objects
    assert bucket.delete_calls == []
    assert db.attempt["video_deleted_at"] is None


@pytest.mark.parametrize("alias", [
    f"http://storage.googleapis.com/{BUCKET}/{ORIGINAL}",
    f"https://storage.cloud.google.com/{BUCKET}/{ORIGINAL}",
    f"gs://{BUCKET}/{ORIGINAL}",
    f"{GCS}/{ORIGINAL}?x=1",
    f"{GCS}/videos/20261128_192716_lift%2Emp4",
])
def test_an_aliased_original_fails_closed(alias):
    db, bucket = FakeDB(video_url=alias, shared=0), FakeBucket(_prod_objects())
    out = _run(db, bucket)
    assert out["deleted"] is False
    assert bucket.delete_calls == []
    assert ORIGINAL in bucket.objects


def test_an_auto_attempt_keeps_its_video_until_a_type_is_set(caplog):
    db, bucket = FakeDB(lift_type="Auto"), FakeBucket(_prod_objects())
    caplog.set_level("INFO")
    out = _run(db, bucket)
    assert out["deleted"] is False and out["reason"] == "awaiting_lift_type"
    assert bucket.objects == _prod_objects() and bucket.delete_calls == []
    assert db.attempt["video_deleted_at"] is None
    assert "VIDEO_DELETE_FAILED" not in caplog.text


def test_unknown_attempt_is_a_no_op():
    db, bucket = FakeDB(exists=False), FakeBucket(_prod_objects())
    assert _run(db, bucket)["deleted"] is False
    assert bucket.delete_calls == []


# --------------------------------------------------------------------------- #
# Masking helper
# --------------------------------------------------------------------------- #

def test_mask_hides_every_footage_url_and_keeps_the_score():
    row = {"video_url": "v", "annotated_video_url": "a", "summary_url": "s", "clip_url": "c",
           "video_deleted_at": dt.datetime(2026, 11, 28), "reps": 12,
           "report": {"total_reps": 12, "rep_metrics": [
               {"form_score": 90, "metrics": [{"name": "depth", "clip_url": "c1"}]}]}}
    out = vr.mask_deleted_video(row)
    assert out["video_deleted"] is True
    assert out["video_url"] is None and out["annotated_video_url"] is None
    assert out["summary_url"] is None and out["clip_url"] is None
    assert out["report"]["rep_metrics"][0]["metrics"][0]["clip_url"] is None
    assert out["report"]["rep_metrics"][0]["metrics"][0]["name"] == "depth"
    assert out["report"]["total_reps"] == 12 and out["reps"] == 12
    assert "video_deleted_at" not in out


def test_mask_leaves_a_kept_video_alone():
    row = {"video_url": "v", "annotated_video_url": "a", "video_deleted_at": None,
           "report": {"rep_metrics": [{"metrics": [{"clip_url": "c1"}]}]}}
    out = vr.mask_deleted_video(row)
    assert out["video_deleted"] is False
    assert out["video_url"] == "v" and out["annotated_video_url"] == "a"
    assert out["report"]["rep_metrics"][0]["metrics"][0]["clip_url"] == "c1"


# --------------------------------------------------------------------------- #
# Upload paths carry the flag
# --------------------------------------------------------------------------- #

def _dispatch_session(handlers):
    session = MagicMock()

    def execute(statement, params=None):
        sql = str(statement)
        result = MagicMock()
        for marker, configure in handlers:
            if marker in sql:
                configure(result)
                break
        return result

    session.execute.side_effect = execute
    return session


def _attempt_inserts(session):
    return [c.args[1] for c in session.execute.call_args_list
            if 'INSERT INTO "Attempt"' in str(c.args[0]) and len(c.args) > 1]


@pytest.fixture
def upload_client(monkeypatch):
    b = MagicMock()
    b.name = BUCKET
    b.blob.return_value.exists.return_value = True
    monkeypatch.setattr(upload_routes, "bucket", b)
    session = _dispatch_session([('FROM "UserCompetition"', lambda r: setattr(
        r.fetchone, "return_value", (UC_ID,)))])
    monkeypatch.setattr(upload_routes, "get_db_connection", lambda: session)
    app = Flask(__name__)
    app.config["TESTING"] = True
    app.register_blueprint(upload_routes.upload_bp)
    return app.test_client(), session


def _finalize(client, **extra):
    return client.post("/upload/finalize", json={
        "object_name": ORIGINAL, "public_url": f"{GCS}/{ORIGINAL}",
        "competition_id": COMP_ID, "user_id": USER_ID, "lift_type": "Plank", "weight": "0",
        **extra})


def _multipart(client, **extra):
    return client.post("/upload", data={
        "video": (BytesIO(b"bytes"), "lift.mp4"),
        "competition_id": COMP_ID, "user_id": USER_ID, "lift_type": "Plank", "weight": "0",
        **extra}, content_type="multipart/form-data")


@pytest.mark.parametrize("extra, expected", [
    ({}, False),
    ({"delete_video_after_analysis": True}, True),
    ({"delete_video_after_analysis": "yes"}, True),
    ({"delete_video_after_analysis": False}, False),
    ({"delete_video_after_analysis": "nope"}, False),
])
def test_finalize_stores_and_echoes_the_flag(upload_client, extra, expected):
    client, session = upload_client
    resp = _finalize(client, **extra)
    assert resp.status_code == 200
    assert resp.get_json()["delete_video_after_analysis"] is expected
    (insert,) = _attempt_inserts(session)
    assert insert["delete_video_after_analysis"] is expected


@pytest.mark.parametrize("extra, expected", [
    ({}, False),
    ({"delete_video_after_analysis": "on"}, True),
    ({"delete_video_after_analysis": "true"}, True),
    ({"delete_video_after_analysis": "1"}, True),
    ({"delete_video_after_analysis": "false"}, False),
])
def test_multipart_upload_stores_and_echoes_the_flag(upload_client, extra, expected):
    client, session = upload_client
    resp = _multipart(client, **extra)
    assert resp.status_code == 200
    assert resp.get_json()["delete_video_after_analysis"] is expected
    (insert,) = _attempt_inserts(session)
    assert insert["delete_video_after_analysis"] is expected


# --------------------------------------------------------------------------- #
# Read sites mask the URLs
# --------------------------------------------------------------------------- #

@pytest.fixture
def comp_client():
    app = Flask(__name__)
    app.config["TESTING"] = True
    app.register_blueprint(competition_routes.competition_bp)
    app.register_blueprint(user_routes.user_bp)
    return app.test_client()


def _mapping_row(d):
    row = MagicMock()
    row._mapping = d
    return row


DELETED_AT = dt.datetime(2026, 11, 28, 20, 0, tzinfo=dt.timezone.utc)


@pytest.mark.parametrize("deleted_at, expect_url", [(DELETED_AT, None), (None, f"{GCS}/{ORIGINAL}")])
def test_video_player_endpoint_masks_a_deleted_video(comp_client, monkeypatch, deleted_at, expect_url):
    detail = {"id": ATTEMPT_ID, "participant_id": USER_ID, "competition_id": COMP_ID,
              "participant_name": "alice", "lift_type": "Plank", "weight": 0,
              "status": "completed", "video_url": f"{GCS}/{ORIGINAL}",
              "lift_type_source": "user", "lift_type_confidence": None,
              "analysis_status": "completed", "delete_video_after_analysis": True,
              "video_deleted_at": deleted_at}
    session = MagicMock()
    session.execute.return_value.fetchone.return_value = _mapping_row(detail)
    monkeypatch.setattr(competition_routes, "get_db_connection", lambda: session)
    body = comp_client.get(
        f"/competitions/{COMP_ID}/participants/{USER_ID}/attempts/{ATTEMPT_ID}").get_json()
    assert body["video_url"] == expect_url
    assert body["video_deleted"] is (deleted_at is not None)
    assert body["delete_video_after_analysis"] is True
    assert "video_deleted_at" not in body
    sql = str(session.execute.call_args[0][0])
    assert "a.video_deleted_at" in sql and "a.delete_video_after_analysis" in sql


def test_competition_lifts_mask_a_deleted_video(comp_client, monkeypatch):
    rows = [
        _mapping_row({"id": ATTEMPT_ID, "video_url": f"{GCS}/{ORIGINAL}", "weight": 0,
                      "video_deleted_at": DELETED_AT}),
        _mapping_row({"id": OTHER_ATTEMPT, "video_url": f"{GCS}/videos/kept.mp4", "weight": 0,
                      "video_deleted_at": None}),
    ]
    session = MagicMock()
    session.execute.return_value = rows
    monkeypatch.setattr(competition_routes, "get_db_connection", lambda: session)
    lifts = comp_client.get(f"/competitions/{COMP_ID}/lifts").get_json()["lifts"]
    assert lifts[0]["video_url"] is None and lifts[0]["video_deleted"] is True
    assert lifts[1]["video_url"] == f"{GCS}/videos/kept.mp4" and lifts[1]["video_deleted"] is False
    assert "a.video_deleted_at" in str(session.execute.call_args[0][0])


def test_profile_uploaded_videos_mask_a_deleted_video(comp_client, monkeypatch):
    def videos(r):
        r.fetchall.return_value = [
            _mapping_row({"attempt_id": ATTEMPT_ID, "video_url": f"{GCS}/{ORIGINAL}",
                          "video_deleted_at": DELETED_AT}),
            _mapping_row({"attempt_id": OTHER_ATTEMPT, "video_url": f"{GCS}/videos/kept.mp4",
                          "video_deleted_at": None}),
        ]

    def user(r):
        r.fetchone.return_value = _mapping_row({"id": USER_ID, "name": "alice", "avatar": None})
    session = _dispatch_session([("LIMIT 10", videos), ('FROM "User" WHERE id', user)])
    monkeypatch.setattr(user_routes, "get_db_connection", lambda: session)
    body = comp_client.get(f"/users/{USER_ID}/profile").get_json()
    vids = body["uploaded_videos"]
    assert vids[0]["video_url"] is None and vids[0]["video_deleted"] is True
    assert vids[1]["video_url"] == f"{GCS}/videos/kept.mp4" and vids[1]["video_deleted"] is False
    sqls = [str(c.args[0]) for c in session.execute.call_args_list if "LIMIT 10" in str(c.args[0])]
    assert sqls and "a.video_deleted_at" in sqls[0]


def test_user_lifts_carry_the_retention_fields(comp_client, monkeypatch):
    def lifts(r):
        r.fetchall.return_value = [_mapping_row({
            "attempt_id": ATTEMPT_ID, "lift_type": "Plank", "weight": 0,
            "video_url": f"{GCS}/{ORIGINAL}", "created_at": DELETED_AT, "status": "completed",
            "competition_id": COMP_ID, "competition_name": "c", "analysis_status": "completed",
            "grade": None, "report_lift_type": "plank", "total_reps": None, "hold_s": "61.5",
            "steadiness": None, "video_deleted_at": DELETED_AT,
            "delete_video_after_analysis": True})]

    def total(r):
        r.scalar.return_value = 1
    session = _dispatch_session([("LIMIT :limit", lifts), ("COUNT(*)", total)])
    monkeypatch.setattr(user_routes, "get_db_connection", lambda: session)
    (lift,) = comp_client.get(f"/users/{USER_ID}/lifts").get_json()["lifts"]
    assert lift["video_deleted"] is True
    assert lift["delete_video_after_analysis"] is True
    assert lift["hold_s"] == 61.5
    assert "video_url" not in lift or lift["video_url"] is None
    sql = [str(c.args[0]) for c in session.execute.call_args_list if "LIMIT :limit" in str(c.args[0])][0]
    assert "a.video_deleted_at" in sql and "a.delete_video_after_analysis" in sql


def test_lift_history_row_defaults_to_kept():
    from toms_gym.services.lift_history import shape_lift_row
    row = shape_lift_row({"attempt_id": "a", "lift_type": "Plank"})
    assert row["video_deleted"] is False
    assert row["delete_video_after_analysis"] is False


# --------------------------------------------------------------------------- #
# Migration 021
# --------------------------------------------------------------------------- #

def _migrate(monkeypatch, columns_present):
    import toms_gym.db as db
    from toms_gym.app import run_startup_migrations
    session = _dispatch_session([("information_schema.columns",
                                  lambda r: setattr(r.scalar, "return_value", columns_present))])
    monkeypatch.setattr(db, "get_db_connection", lambda: session)
    run_startup_migrations()
    return [str(c.args[0]) for c in session.execute.call_args_list]


def test_migration_021_adds_both_columns_behind_a_lock_timeout(monkeypatch):
    calls = _migrate(monkeypatch, 0)
    (alter,) = [s for s in calls if "video_deleted_at TIMESTAMPTZ" in s]
    assert 'ALTER TABLE "Attempt"' in alter
    assert ("ADD COLUMN IF NOT EXISTS delete_video_after_analysis BOOLEAN NOT NULL DEFAULT false"
            in alter)
    assert "ADD COLUMN IF NOT EXISTS video_deleted_at TIMESTAMPTZ" in alter
    assert "lock_timeout" in calls[calls.index(alter) - 1]


def test_migration_021_skips_the_alter_once_the_columns_exist(monkeypatch):
    calls = _migrate(monkeypatch, 2)
    assert any("'delete_video_after_analysis', 'video_deleted_at'" in s for s in calls)
    assert [s for s in calls if "video_deleted_at TIMESTAMPTZ" in s] == []


@pytest.mark.parametrize("public_url", [
    f"{GCS}/videos/someone_elses.mp4",
    f"https://storage.cloud.google.com/{BUCKET}/{ORIGINAL}",
    f"{GCS}/{ORIGINAL}?x=1",
    f"https://storage.googleapis.com/other-bucket/{ORIGINAL}",
])
def test_finalize_refuses_a_public_url_that_is_not_the_objects_own(upload_client, public_url):
    client, session = upload_client
    resp = _finalize(client, public_url=public_url, delete_video_after_analysis=True)
    assert resp.status_code == 400
    assert _attempt_inserts(session) == []

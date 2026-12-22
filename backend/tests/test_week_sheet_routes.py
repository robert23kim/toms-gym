"""GET /competitions/<id>/week-sheet.png and the sheet short-link unfurl, DB-free.

The DB is a mock that answers each query by its SQL text, so the test-account
filter in the payload builder's SQL is pinned here as text, not executed.
"""
import io
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

import pytest
from flask import Flask
from PIL import Image

from toms_gym.integrations import og_card
from toms_gym.routes import competition_routes
from toms_gym.routes.competition_routes import competition_bp
from toms_gym.routes.short_link_routes import short_link_bp

CLUB = "32ca7bad-a970-4a09-acec-02b768793063"
NY = ZoneInfo("America/New_York")


def _desc(week_start):
    return ('Gym - {"lifttypes": ["Situp", "Pushup", "Squat", "Plank"], "weightclasses": [], '
            f'"gender": "", "mode": "consistency", "rules": {{"week_start": "{week_start}"}}}}')


ENDED = _desc("2020-01-06")


def _live_desc():
    today = datetime.now(NY).date()
    return _desc((today - timedelta(days=today.weekday() + 14)).isoformat())


def _attempt(uid, name, aid, reps, created_at, status="completed", analysis_status="completed",
             analysis_updated_at=None):
    return {
        "user_id": uid, "name": name, "weight_class": None, "gender": None,
        "attempt_id": aid, "lift_type": "Squat", "weight_kg": 0, "status": status,
        "created_at": created_at, "video_url": "v", "annotated_video_url": None,
        "held_s": None, "form_score": None, "steadiness": None, "reps": reps,
        "rep_form_scores": None, "video_deleted_at": None, "analysis_status": analysis_status,
        "analysis_updated_at": analysis_updated_at, "recount": None,
    }


def _rows(week1, riley="Riley Q", jordan="Jordan", pending=False):
    rows = [
        _attempt("u-riley", riley, "a1", "120", f"{week1}T17:00:00+00:00"),
        _attempt("u-jordan", jordan, "a2", "30", f"{week1}T18:00:00+00:00"),
    ]
    if pending:
        rows.append(_attempt("u-jordan", jordan, "a3", None, f"{week1}T19:00:00+00:00", status="processing",
                             analysis_status="processing",
                             analysis_updated_at=datetime.now(timezone.utc) - timedelta(minutes=5)))
    return rows


def _session(description, rows, name="The 100 Club", missing=False):
    session = MagicMock()
    session.sql = []

    def execute(statement, params=None):
        sql = str(statement)
        session.sql.append(sql)
        result = MagicMock()
        if 'FROM "Competition"' in sql:
            comp = MagicMock()
            comp._mapping = {"name": name, "description": description}
            result.fetchone.return_value = None if missing else comp
        elif 'FROM "UserCompetition"' in sql and 'COUNT(*)' not in sql:
            result.mappings.return_value.fetchall.return_value = rows
        elif 'COUNT(*)' in sql:
            result.scalar.return_value = 0
        return result

    session.execute.side_effect = execute
    return session


@pytest.fixture(autouse=True)
def _empty_cache():
    competition_routes._week_sheet_cache.clear()
    yield
    competition_routes._week_sheet_cache.clear()


@pytest.fixture
def client():
    app = Flask(__name__)
    app.config["TESTING"] = True
    app.register_blueprint(competition_bp)
    app.register_blueprint(short_link_bp)
    return app.test_client()


def _get(client, session, week, **kw):
    with patch("toms_gym.routes.competition_routes.get_db_connection", return_value=session) as conn:
        resp = client.get(f"/competitions/{CLUB}/week-sheet.png", query_string={"week": week, **kw.pop("query", {})},
                          **kw)
    return resp, conn


def test_a_closed_week_is_a_cacheable_png(client):
    resp, _ = _get(client, _session(ENDED, _rows("2020-01-07")), "1")
    assert resp.status_code == 200
    assert resp.mimetype == "image/png"
    assert resp.headers["Cache-Control"] == "public, max-age=300"
    assert Image.open(io.BytesIO(resp.data)).size == (1200, 630)


def test_the_live_week_is_400_and_the_week_before_it_is_200(client):
    desc = _live_desc()
    week1 = (datetime.now(NY).date() - timedelta(days=datetime.now(NY).date().weekday() + 14)).isoformat()
    assert _get(client, _session(desc, _rows(week1)), "3")[0].status_code == 400
    assert _get(client, _session(desc, _rows(week1)), "4")[0].status_code == 400
    assert _get(client, _session(desc, _rows(week1)), "2")[0].status_code == 200


@pytest.mark.parametrize("week", ["", "abc", "-1", "1.5", "²", "0", "9", "0001"])
def test_a_week_that_is_missing_garbled_or_not_closed_is_400(client, week):
    resp, _ = _get(client, _session(ENDED, _rows("2020-01-07")), week)
    assert resp.status_code == 400


def test_no_week_parameter_is_400(client):
    with patch("toms_gym.routes.competition_routes.get_db_connection") as conn:
        assert client.get(f"/competitions/{CLUB}/week-sheet.png").status_code == 400
    conn.assert_not_called()


def test_not_a_club_or_unknown_is_404(client):
    plain = 'Gym - {"lifttypes": ["Squat"], "weightclasses": [], "gender": ""}'
    assert _get(client, _session(plain, _rows("2020-01-07")), "1")[0].status_code == 404
    assert _get(client, _session(ENDED, [], missing=True), "1")[0].status_code == 404


def test_a_member_who_missed_cannot_appear_on_the_image(client):
    base = _get(client, _session(ENDED, _rows("2020-01-07")), "1")[0].data
    competition_routes._week_sheet_cache.clear()
    renamed_missed = _get(client, _session(ENDED, _rows("2020-01-07", jordan="Avery Long")), "1")[0].data
    competition_routes._week_sheet_cache.clear()
    renamed_met = _get(client, _session(ENDED, _rows("2020-01-07", riley="Casey")), "1")[0].data
    assert renamed_missed == base
    assert renamed_met != base


def test_the_name_comes_from_the_one_competition_query_and_the_board_query_excludes_test_accounts(client):
    session = _session(ENDED, _rows("2020-01-07"))
    _get(client, session, "1")
    assert sum('FROM "Competition"' in s for s in session.sql) == 1
    assert len(session.sql) == 3
    board = next(s for s in session.sql if 'FROM "UserCompetition"' in s and "COUNT(*)" not in s)
    assert "COALESCE(u.is_test, false) = false" in board
    competition_routes._week_sheet_cache.clear()
    other = _get(client, _session(ENDED, _rows("2020-01-07"), name="Plank Off"), "1")[0].data
    competition_routes._week_sheet_cache.clear()
    assert other != _get(client, _session(ENDED, _rows("2020-01-07")), "1")[0].data


def test_a_second_hit_is_served_from_the_cache_without_the_board_query(client):
    session = _session(ENDED, _rows("2020-01-07"))
    with patch("toms_gym.routes.competition_routes.get_db_connection", return_value=session) as conn:
        first = client.get(f"/competitions/{CLUB}/week-sheet.png?week=1")
        second = client.get(f"/competitions/{CLUB}/week-sheet.png?week=1")
    assert conn.call_count == 1
    assert second.data == first.data
    assert second.headers["Cache-Control"] == "public, max-age=300"


def test_a_set_still_being_counted_is_no_store_and_never_cached(client):
    session = _session(ENDED, _rows("2020-01-07", pending=True))
    with patch("toms_gym.routes.competition_routes.get_db_connection", return_value=session) as conn:
        first = client.get(f"/competitions/{CLUB}/week-sheet.png?week=1")
        client.get(f"/competitions/{CLUB}/week-sheet.png?week=1")
    assert first.status_code == 200
    assert first.headers["Cache-Control"] == "no-store"
    assert conn.call_count == 2
    assert competition_routes._week_sheet_cache == {}


def test_as_of_is_admin_only_checked_before_the_cache_and_never_cached(client, monkeypatch):
    monkeypatch.setenv("ADMIN_TOKEN", "s3cret")
    competition_routes._week_sheet_cache[(CLUB, 1)] = (competition_routes.time.monotonic(), b"cached")
    as_of = {"as_of": "2020-03-30T12:00:00Z"}
    assert _get(client, _session(ENDED, _rows("2020-01-07")), "1", query=as_of)[0].status_code == 401
    resp, conn = _get(client, _session(ENDED, _rows("2020-01-07")), "1", query=as_of,
                      headers={"X-Admin-Token": "s3cret"})
    assert resp.status_code == 200 and resp.data != b"cached"
    assert resp.headers["Cache-Control"] == "no-store"
    assert conn.call_count == 1
    assert competition_routes._week_sheet_cache[(CLUB, 1)][1] == b"cached"


def test_as_of_renders_a_week_the_live_board_has_not_closed(client, monkeypatch):
    monkeypatch.setenv("ADMIN_TOKEN", "s3cret")
    desc = _desc("2020-01-06")
    early = {"as_of": "2020-01-15T12:00:00Z"}
    hdr = {"X-Admin-Token": "s3cret"}
    assert _get(client, _session(desc, _rows("2020-01-07")), "2", query=early, headers=hdr)[0].status_code == 400
    assert _get(client, _session(desc, _rows("2020-01-07")), "1", query=early, headers=hdr)[0].status_code == 200


# --- short links ------------------------------------------------------------

PROD = "https://my-frontend-quyiiugyoq-ue.a.run.app"


@pytest.mark.parametrize("url,want", [
    (f"{PROD}/challenges/{CLUB}?sheet=6", (CLUB, 6)),
    (f"{PROD}/challenges/{CLUB.upper()}?sheet=6", (CLUB, 6)),
    (f"{PROD}/challenges/{CLUB}?upload=1&sheet=12", (CLUB, 12)),
    (f"http://my-frontend-quyiiugyoq-ue.a.run.app/challenges/{CLUB}?sheet=6", None),
    (f"https://localhost:5173/challenges/{CLUB}?sheet=6", None),
    (f"https://my-frontend-quyiiugyoq-ue.a.run.app@evil.example/challenges/{CLUB}?sheet=6", None),
    (f"https://my-frontend-quyiiugyoq-ue.a.run.app:8443/challenges/{CLUB}?sheet=6", None),
    (f"https://evil.example/challenges/{CLUB}?sheet=6", None),
    (f"{PROD}/challenges/{CLUB}/participants/p/video/v?sheet=6", None),
    (f"{PROD}/challenges/not-a-uuid?sheet=6", None),
    (f"{PROD}/challenges/{CLUB.replace('-', '')}?sheet=6", None),
    (f"{PROD}/challenges/{CLUB}", None),
    (f"{PROD}/challenges/{CLUB}?sheet=0", None),
    (f"{PROD}/challenges/{CLUB}?sheet=abc", None),
    (f"{PROD}/challenges/{CLUB}?sheet=6&sheet=5", None),
    ("", None),
    (None, None),
])
def test_only_a_board_sheet_link_on_the_production_frontend_is_a_sheet(url, want):
    assert og_card.sheet_target(url) == want
    assert (og_card.infer_kind(url) == "sheet") is (want is not None)


def test_a_non_production_host_keeps_today_s_card_kind():
    assert og_card.infer_kind(f"https://evil.example/challenges/{CLUB}?sheet=6") == "lift"


def test_the_sheet_image_url_is_the_public_backend_route():
    assert og_card.sheet_image_url(CLUB, 6) == \
        f"https://my-python-backend-quyiiugyoq-ue.a.run.app/competitions/{CLUB}/week-sheet.png?week=6"


def _link_session(target):
    session = MagicMock()
    session.sql = []

    def execute(statement, params=None):
        session.sql.append(str(statement))
        result = MagicMock()
        result.fetchone.return_value = SimpleNamespace(
            target_url=target, og_title="Week 6’s sheet", og_description="Week 6’s sheet at Tom’s",
            og_stat=None, og_image_source=None, og_image_url=None)
        return result

    session.execute.side_effect = execute
    return session


def _crawl(client, target):
    session = _link_session(target)
    with patch("toms_gym.routes.short_link_routes.get_db_connection", return_value=session), \
            patch("toms_gym.routes.short_link_routes._get_or_build_og_image",
                  return_value="https://storage.example/og-cards/abc.png") as build:
        resp = client.get("/s/abc123", headers={"User-Agent": "WhatsApp/2.23"})
    return resp, session, build


def test_a_crawler_on_a_sheet_link_gets_the_live_route_and_nothing_is_stored(client):
    resp, session, build = _crawl(client, f"{PROD}/challenges/{CLUB}?sheet=6")
    assert resp.status_code == 200
    html = resp.get_data(as_text=True)
    assert (f'property="og:image" content="https://my-python-backend-quyiiugyoq-ue.a.run.app/competitions/'
            f'{CLUB}/week-sheet.png?week=6"') in html
    build.assert_not_called()
    assert not any("UPDATE" in s for s in session.sql)


def test_a_crawler_on_any_other_link_keeps_the_stored_card(client):
    resp, _, build = _crawl(client, f"https://evil.example/challenges/{CLUB}?sheet=6")
    assert resp.status_code == 200
    build.assert_called_once()
    assert "storage.example/og-cards/abc.png" in resp.get_data(as_text=True)


def test_the_real_app_serves_the_png_cross_origin_with_its_cache_header():
    from toms_gym.app import app as real_app

    origin = {"Origin": "https://my-frontend-quyiiugyoq-ue.a.run.app"}
    with patch("toms_gym.routes.competition_routes.get_db_connection",
               return_value=_session(ENDED, _rows("2020-01-07"))):
        resp = real_app.test_client().get(f"/competitions/{CLUB}/week-sheet.png?week=1", headers=origin)
    assert resp.status_code == 200 and resp.mimetype == "image/png"
    assert resp.headers.get("Access-Control-Allow-Origin") in ("*", origin["Origin"])
    assert resp.headers["Cache-Control"] == "public, max-age=300"


def test_one_cache_entry_per_club_however_the_id_is_spelled_and_a_non_uuid_is_404_without_a_query(client):
    session = _session(ENDED, _rows("2020-01-07"))
    with patch("toms_gym.routes.competition_routes.get_db_connection", return_value=session) as conn:
        assert client.get(f"/competitions/{CLUB.upper()}/week-sheet.png?week=1").status_code == 200
        assert client.get(f"/competitions/{CLUB}/week-sheet.png?week=1").status_code == 200
        assert client.get("/competitions/not-a-uuid/week-sheet.png?week=1").status_code == 404
    assert conn.call_count == 1
    assert list(competition_routes._week_sheet_cache) == [(CLUB, 1)]


def test_expired_entries_are_dropped_when_a_new_sheet_is_stored(client):
    competition_routes._week_sheet_cache[(CLUB, 7)] = (competition_routes.time.monotonic() - 301, b"stale")
    _get(client, _session(ENDED, _rows("2020-01-07")), "1")
    assert list(competition_routes._week_sheet_cache) == [(CLUB, 1)]

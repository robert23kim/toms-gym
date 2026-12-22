"""Public user routes return only public fields (DB-free, mocked session).

Rules from docs/superpowers/specs/2026-12-13-public-profile-allowlist-design.md.
Every value below is invented except OWNER_EMAIL, which already ships in the
public frontend bundle.
"""
import datetime
import json
from unittest.mock import MagicMock, PropertyMock, patch

import pytest
from flask import Flask

from toms_gym.routes.bowling_routes import bowling_bp
from toms_gym.routes.user_routes import user_bp
from toms_gym.services.public_user import OWNER_EMAIL, PUBLIC_USER_FIELDS, public_user

USER_ID = "11111111-2222-3333-4444-555555555555"
OTHER_EMAIL = "zq-private-mailbox@example.com"
OTHER_USERNAME = "zq-handle-7731"
OTHER_HASH = "$2b$12$FAKEhashFAKEhashFAKEhashFAKEhashFAKEhashFAKEhashFAKEh"
OTHER_GOOGLE_ID = "google-sub-000999"
OTHER_RESET_TOKEN = "reset-token-abc123"

PUBLIC_KEYS = {"id", "name", "avatar", "created_at", "is_owner"}
PROFILE_TOP_LEVEL_KEYS = {"user", "competitions", "best_lifts", "achievements", "uploaded_videos"}


def _full_row(**overrides):
    row = {
        "id": USER_ID,
        "name": "Rowan",
        "username": OTHER_USERNAME,
        "email": OTHER_EMAIL,
        "password_hash": OTHER_HASH,
        "google_id": OTHER_GOOGLE_ID,
        "auth_method": "password",
        "role": "admin",
        "status": "active",
        "is_test": False,
        "avatar": None,
        "created_at": datetime.datetime(2026, 1, 2, 3, 4, 5),
        "updated_at": datetime.datetime(2026, 2, 3, 4, 5, 6),
        "password_reset_token": OTHER_RESET_TOKEN,
        "password_reset_expiry": datetime.datetime(2026, 3, 4, 5, 6, 7),
        "last_login_attempt": datetime.datetime(2026, 4, 5, 6, 7, 8),
        "failed_login_attempts": 3,
        "account_locked_until": datetime.datetime(2026, 5, 6, 7, 8, 9),
    }
    row.update(overrides)
    return row


def _db_row(mapping):
    row = MagicMock()
    row._mapping = mapping
    return row


def _row_list(dicts):
    return [_db_row(d) for d in dicts]


COMPETITIONS = [{"id": "c1", "name": "Squat Cup", "start_date": "2026-01-01", "end_date": "2026-02-01",
                 "description": "Gym", "weight_class": "83kg", "status": "active",
                 "total_weight": 100, "successful_lifts": 1}]
BEST_LIFTS = [{"type": "Squat", "best_weight": 100, "competition_name": "Squat Cup", "competition_id": "c1"}]
ACHIEVEMENTS = {"total_competitions": 1, "total_successful_lifts": 1, "heaviest_lift": 100,
                "best_snatch": 0, "best_clean_and_jerk": 0}
VIDEOS = [{"attempt_id": "a1", "lift_type": "Squat", "weight": 100, "video_url": "https://v/a1.mp4",
           "video_deleted_at": None, "created_at": "2026-01-05T00:00:00", "status": "completed",
           "competition_id": "c1", "competition_name": "Squat Cup"}]


def _session(user_row=None, user_raises=False, executed=None, unexpected=None):
    session = MagicMock()

    def execute(statement, params=None):
        sql = str(statement)
        if executed is not None:
            executed.append(sql)
        result = MagicMock()
        if 'FROM "User" WHERE id' in sql:
            if user_raises:
                raise RuntimeError("db down")
            result.fetchone.return_value = user_row
        elif "total_competitions" in sql:
            result.fetchone.return_value = _db_row(dict(ACHIEVEMENTS))
        elif "best_weight" in sql:
            result.fetchall.return_value = _row_list(BEST_LIFTS)
        elif "LIMIT 10" in sql:
            result.fetchall.return_value = _row_list(VIDEOS)
        elif "GROUP BY c.id" in sql:
            result.fetchall.return_value = _row_list(COMPETITIONS)
        else:
            if unexpected is not None:
                unexpected.append(sql)
            raise AssertionError(f"unexpected query: {sql[:80]}")
        return result

    session.execute.side_effect = execute
    return session


@pytest.fixture
def client():
    app = Flask(__name__)
    app.config["TESTING"] = True
    app.register_blueprint(user_bp)
    app.register_blueprint(bowling_bp)
    return app.test_client()


def _get(client, path, session):
    with patch("toms_gym.routes.user_routes.get_db_connection", return_value=session):
        return client.get(path)


# 1. every column populated, non-owner -> exactly the public keys plus is_owner
def test_public_user_filters_a_full_row_by_allowlist():
    out = public_user(_full_row())
    assert set(out) == PUBLIC_KEYS
    assert set(PUBLIC_USER_FIELDS) == {"id", "name", "avatar", "created_at"}
    assert out["id"] == USER_ID
    assert out["name"] == "Rowan"
    assert out["created_at"] == "2026-01-02T03:04:05"
    assert out["is_owner"] is False


def test_public_user_keeps_none_and_stringifies_id():
    import uuid
    uid = uuid.UUID(USER_ID)
    out = public_user({"id": uid, "name": None, "avatar": None, "created_at": datetime.date(2026, 1, 2)})
    assert out == {"id": USER_ID, "name": None, "avatar": None, "created_at": "2026-01-02", "is_owner": False}


# 2. sensitive literals appear nowhere in either route's body
@pytest.mark.parametrize("path", [f"/users/{USER_ID}/profile", f"/users/{USER_ID}"])
def test_sensitive_values_absent_from_response_body(client, path):
    resp = _get(client, path, _session(_db_row(_full_row())))
    assert resp.status_code == 200
    body = resp.get_data(as_text=True)
    assert "Rowan" in body
    for secret in (OTHER_EMAIL, OTHER_USERNAME, OTHER_HASH, OTHER_GOOGLE_ID, OTHER_RESET_TOKEN):
        assert secret not in body
    for key in ("email", "username", "password_hash", "google_id", "password_reset_token",
                "role", "auth_method", "is_test", "account_locked_until"):
        assert f'"{key}"' not in body


@pytest.mark.parametrize("path", [f"/users/{USER_ID}/profile", f"/users/{USER_ID}"])
def test_user_query_names_its_columns(client, path):
    executed = []
    _get(client, path, _session(_db_row(_full_row()), executed=executed))
    user_sql = [s for s in executed if 'FROM "User" WHERE id' in s]
    assert user_sql == ['SELECT id, name, avatar, created_at, email FROM "User" WHERE id = :user_id']


# 3. owner row: email on /profile only; case and spaces do not matter
@pytest.mark.parametrize("stored", [OWNER_EMAIL, f"  {OWNER_EMAIL.upper()}  ", "Toka778@Gmail.com"])
def test_owner_row_profile_carries_email(client, stored):
    resp = _get(client, f"/users/{USER_ID}/profile", _session(_db_row(_full_row(email=stored))))
    user = resp.get_json()["user"]
    assert user["is_owner"] is True
    assert user["email"] == stored
    assert set(user) == PUBLIC_KEYS | {"avatar_url", "email"}


@pytest.mark.parametrize("stored", [OWNER_EMAIL, f"  {OWNER_EMAIL.upper()}  "])
def test_owner_row_get_user_has_no_email(client, stored):
    resp = _get(client, f"/users/{USER_ID}", _session(_db_row(_full_row(email=stored))))
    user = resp.get_json()["user"]
    assert user["is_owner"] is True
    assert "email" not in user
    assert set(user) == PUBLIC_KEYS


@pytest.mark.parametrize("lookalike", [
    "x" + OWNER_EMAIL,
    OWNER_EMAIL + ".evil.org",
    OWNER_EMAIL[:-1],
    OWNER_EMAIL.replace("k", "\u212a"),
])
def test_owner_lookalike_is_not_owner(lookalike):
    out = public_user(_full_row(email=lookalike))
    assert out["is_owner"] is False
    assert "email" not in out


# 4. no e-mail -> not owner, no email key
@pytest.mark.parametrize("email", [None, ""])
def test_row_without_email(email):
    row = _full_row(email=email)
    out = public_user(row)
    assert out["is_owner"] is False
    assert "email" not in out


def test_row_missing_email_column():
    out = public_user({"id": USER_ID, "name": "Rowan"})
    assert out == {"id": USER_ID, "name": "Rowan", "avatar": None, "created_at": None, "is_owner": False}


# 5. unknown id -> 404 on both routes
@pytest.mark.parametrize("path", [f"/users/{USER_ID}/profile", f"/users/{USER_ID}"])
def test_unknown_id_is_404(client, path):
    resp = _get(client, path, _session(None))
    assert resp.status_code == 404
    assert resp.get_json() == {"error": "User not found"}


# 6. error fallbacks carry no email key
def test_fallback_when_user_query_fails_has_no_email(client, caplog):
    with caplog.at_level("ERROR"):
        resp = _get(client, f"/users/{USER_ID}/profile", _session(user_raises=True))
    assert "Error fetching user data" in caplog.text
    assert "Error converting user data" not in caplog.text
    assert resp.status_code == 200
    user = resp.get_json()["user"]
    assert "email" not in user
    assert user == {"id": USER_ID, "name": "Unknown", "is_owner": False, "avatar_url": None}


def test_fallback_when_row_conversion_fails_has_no_email(client, caplog):
    row = MagicMock()
    type(row)._mapping = PropertyMock(side_effect=RuntimeError("bad row"))
    with caplog.at_level("ERROR"):
        resp = _get(client, f"/users/{USER_ID}/profile", _session(row))
    assert "Error converting user data" in caplog.text
    assert "Error fetching user data" not in caplog.text
    assert resp.status_code == 200
    user = resp.get_json()["user"]
    assert "email" not in user
    assert user == {"id": USER_ID, "name": "Unknown", "is_owner": False, "avatar_url": None}


USER_COLUMNS_NOT_PUBLIC = ("email", "username", "password", "google_id", "reset", "role", "auth_method", "is_test")


@pytest.mark.parametrize("path", [f"/users/{USER_ID}/profile", f"/users/{USER_ID}"])
def test_only_the_user_query_reads_user_columns(client, path):
    executed, unexpected = [], []
    resp = _get(client, path, _session(_db_row(_full_row()), executed=executed, unexpected=unexpected))
    assert resp.status_code == 200
    assert unexpected == []
    others = [s for s in executed if 'FROM "User" WHERE id' not in s]
    for sql in others:
        lowered = sql.lower()
        for col in USER_COLUMNS_NOT_PUBLIC:
            assert col not in lowered, (col, sql[:80])


def test_profile_resolves_a_catalog_avatar(client):
    from toms_gym.services.achievements import AVATAR_CATALOG
    key = next(iter(AVATAR_CATALOG))
    resp = _get(client, f"/users/{USER_ID}/profile", _session(_db_row(_full_row(avatar=key))))
    user = resp.get_json()["user"]
    assert user["avatar"] == key
    assert user["avatar_url"] == AVATAR_CATALOG[key]
    assert user["avatar_url"]


# 7. the rest of /profile keeps its keys and content
def test_profile_rest_of_payload_unchanged(client):
    resp = _get(client, f"/users/{USER_ID}/profile", _session(_db_row(_full_row(avatar="plank-pharaoh"))))
    data = resp.get_json()
    assert set(data) == PROFILE_TOP_LEVEL_KEYS
    assert data["competitions"] == COMPETITIONS
    assert data["best_lifts"] == BEST_LIFTS
    assert data["achievements"] == ACHIEVEMENTS
    expected_videos = [{**{k: v for k, v in VIDEOS[0].items() if k != "video_deleted_at"}, "video_deleted": False}]
    assert data["uploaded_videos"] == expected_videos
    assert set(data["user"]) == PUBLIC_KEYS | {"avatar_url"}
    assert data["user"]["avatar"] == "plank-pharaoh"


# Audit fix: GET /bowling/results is public and returned other people's e-mail.
def _bowling_session(executed):
    row = ("r1", "a1", "completed", None, None, 12.0, 10.0, 3.2, 0.9, None,
           "2026-01-01", "Rowan", "c1", "Lane Night")
    session = MagicMock()

    def execute(statement, params=None):
        executed.append(str(statement))
        result = MagicMock()
        result.fetchall.return_value = [row]
        return result

    session.execute.side_effect = execute
    return session


@pytest.mark.parametrize("query", [f"user_id={USER_ID}", "competition_id=c1"])
def test_bowling_results_carry_no_email(client, query):
    executed = []
    with patch("toms_gym.routes.bowling_routes.get_db_connection", return_value=_bowling_session(executed)):
        resp = client.get(f"/bowling/results?{query}")
    assert resp.status_code == 200
    assert len(executed) == 1
    assert "email" not in executed[0]
    body = resp.get_data(as_text=True)
    assert '"user_email"' not in body
    item = json.loads(body)[0]
    assert item["user_name"] == "Rowan"
    assert item["competition_id"] == "c1"
    assert item["competition_name"] == "Lane Night"


# Audit fix: POST /integrations/email/check needs no sign-in and echoed process_email's
# error strings, which can name an inbound sender's address.
SENDER_EMAIL = "zq-inbound-sender@example.com"


@pytest.fixture
def email_client():
    from toms_gym.integrations.email_upload import email_upload_bp
    app = Flask(__name__)
    app.config["TESTING"] = True
    app.register_blueprint(email_upload_bp, url_prefix="/integrations")
    return app.test_client()


@pytest.mark.parametrize("results", [
    {"processed": 2, "succeeded": 1, "failed": 1,
     "errors": [f"Failed to create user account for {SENDER_EMAIL}. Please try again or register manually."]},
    {"error": f"Error checking inbox: mailbox for {SENDER_EMAIL} unavailable"},
])
def test_email_check_returns_no_message_text(email_client, results):
    with patch("toms_gym.integrations.email_upload.check_inbox", return_value=results):
        resp = email_client.post("/integrations/email/check")
    body = resp.get_data(as_text=True)
    assert SENDER_EMAIL not in body
    assert "@" not in body
    data = resp.get_json()
    if "error" in results:
        assert data == {"error": "Inbox check failed"}
    else:
        assert data == {"processed": 2, "succeeded": 1, "failed": 1}

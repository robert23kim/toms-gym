"""GET /auth/user/<id> answers only for the token's own user (DB-free, mocked session).

Registration is open, so a signed-in caller is not a trusted one: the address of
another account must not be readable with any valid token. Values are invented.
"""
import datetime
from unittest.mock import MagicMock, patch

import jwt
import pytest
from flask import Flask

from toms_gym.routes.auth_routes import auth_bp

SECRET = "test-secret-not-a-real-key"
ME = "11111111-2222-3333-4444-555555555555"
SOMEONE = "99999999-8888-7777-6666-555555555555"
MY_EMAIL = "zq-me@example.com"
THEIR_EMAIL = "zq-private-mailbox@example.com"
THEIR_USERNAME = "zq-handle-7731"


def _token(user_id):
    now = datetime.datetime.utcnow()
    return jwt.encode({"user_id": user_id, "exp": now + datetime.timedelta(minutes=5), "iat": now}, SECRET, algorithm="HS256")


def _session(row):
    session = MagicMock()
    session.execute.return_value.fetchone.return_value = row
    return session


@pytest.fixture
def client():
    app = Flask(__name__)
    app.register_blueprint(auth_bp, url_prefix="/auth")
    return app.test_client()


def _get(client, session, token_user, asked):
    with patch("toms_gym.routes.auth_routes.get_jwt_secret_key", return_value=SECRET), \
         patch("toms_gym.routes.auth_routes.get_db_connection", return_value=session):
        return client.get(f"/auth/user/{asked}", headers={"Authorization": f"Bearer {_token(token_user)}"})


def test_another_accounts_details_are_refused(client):
    session = _session((SOMEONE, THEIR_USERNAME, THEIR_EMAIL, "Rowan", "password"))
    resp = _get(client, session, ME, SOMEONE)
    assert resp.status_code == 403
    body = resp.get_data(as_text=True)
    assert THEIR_EMAIL not in body and THEIR_USERNAME not in body
    assert session.execute.call_count == 0


def test_own_details_still_answer(client):
    session = _session((ME, "me-handle", MY_EMAIL, "Me", "password"))
    resp = _get(client, session, ME, ME)
    assert resp.status_code == 200
    assert resp.get_json()["email"] == MY_EMAIL
    assert session.execute.call_count == 1


def test_no_token_is_still_401(client):
    with patch("toms_gym.routes.auth_routes.get_jwt_secret_key", return_value=SECRET):
        assert client.get(f"/auth/user/{ME}").status_code == 401


def test_token_without_a_user_is_refused(client):
    session = _session((SOMEONE, THEIR_USERNAME, THEIR_EMAIL, "Rowan", "password"))
    now = datetime.datetime.utcnow()
    token = jwt.encode({"exp": now + datetime.timedelta(minutes=5)}, SECRET, algorithm="HS256")
    with patch("toms_gym.routes.auth_routes.get_jwt_secret_key", return_value=SECRET), \
         patch("toms_gym.routes.auth_routes.get_db_connection", return_value=session):
        resp = client.get(f"/auth/user/{SOMEONE}", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 403
    assert THEIR_EMAIL not in resp.get_data(as_text=True)

"""Callback route POST /jobs/<kind>/<result_id>/complete.

Covers the explicit state machine (every current_status x callback_status
cell for both lifting and bowling), OIDC rejection paths (with zero DB
access), and body/kind validation.

This file deliberately does NOT define an `app` fixture: the sibling
test_jobs_routes.py does, and its function-scoped `app` collides with the
session-scoped autouse `init_db` in conftest (the 4 pre-existing
ScopeMismatch baseline errors). We build a client directly instead.
"""
import pytest
from flask import Flask

import toms_gym.routes.jobs_routes as jobs_routes


def make_client():
    app = Flask(__name__)
    app.register_blueprint(jobs_routes.jobs_bp)
    app.config["TESTING"] = True
    return app.test_client()


class FakeRow:
    def __init__(self, status):
        self.id = "r-1"
        self.attempt_id = "a-1"
        self.processing_status = status


class FakeSession:
    """Records executed statements; returns a fixed row for SELECT."""

    def __init__(self, row):
        self._row = row
        self.executed = []

    def execute(self, stmt, params=None):
        self.executed.append(str(stmt))
        row = self._row

        class R:
            def fetchone(self):
                return row

        return R()

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass

    # convenience
    def updated_error_message(self):
        return any("error_message = null" in s.lower() for s in self.executed)

    def did_any_update(self):
        return any(s.strip().lower().startswith("update") or "update " in s.lower()
                   for s in self.executed)


@pytest.fixture
def allow_auth(monkeypatch):
    monkeypatch.setattr(jobs_routes, "_verify_engine_oidc", lambda req: True)


def _patch_stores(monkeypatch):
    """Replace the four store fns with recorders. Returns the call log."""
    calls = {"lift_success": [], "lift_failure": [],
             "bowl_success": [], "bowl_failure": []}
    monkeypatch.setattr("toms_gym.integrations.lifting_processor.store_lifting_success",
                        lambda *a, **k: calls["lift_success"].append(a))
    monkeypatch.setattr("toms_gym.integrations.lifting_processor.store_lifting_failure",
                        lambda *a, **k: calls["lift_failure"].append(a) or "err")
    monkeypatch.setattr("toms_gym.integrations.bowling_processor.store_bowling_success",
                        lambda *a, **k: calls["bowl_success"].append(a))
    monkeypatch.setattr("toms_gym.integrations.bowling_processor.store_bowling_failure",
                        lambda *a, **k: calls["bowl_failure"].append(a) or "err")
    return calls


# (current_status, callback_status, action, expect_error_cleared)
#   action: "success" | "failure" | None (idempotent no-op)
MATRIX = [
    ("queued",     "completed", "success", False),
    ("processing", "completed", "success", False),
    ("queued",     "failed",    "failure", False),
    ("processing", "failed",    "failure", False),
    ("failed",     "completed", "success", True),   # late success wins, clears error
    ("failed",     "failed",    None,      False),   # idempotent, no UPDATE
    ("completed",  "completed", None,      False),   # forbidden transition, no UPDATE
    ("completed",  "failed",    None,      False),   # forbidden transition, no UPDATE
]


@pytest.mark.parametrize("kind", ["lifting", "bowling"])
@pytest.mark.parametrize("current,callback,action,expect_cleared", MATRIX)
def test_state_machine_cell(kind, current, callback, action, expect_cleared,
                            allow_auth, monkeypatch):
    session = FakeSession(FakeRow(current))
    monkeypatch.setattr("toms_gym.db.get_db_connection", lambda: session)
    calls = _patch_stores(monkeypatch)

    body = {"status": callback, "annotated_video_url": "https://x/v.mp4",
            "error_message": "boom" if callback == "failed" else None}
    resp = make_client().post(f"/jobs/{kind}/r-1/complete", json=body)
    assert resp.status_code == 200

    key = "lift" if kind == "lifting" else "bowl"
    if action == "success":
        assert len(calls[f"{key}_success"]) == 1
        assert len(calls[f"{key}_failure"]) == 0
        # calling convention: lifting gets an open session, bowling a factory
        first_arg = calls[f"{key}_success"][0][0]
        if kind == "lifting":
            assert first_arg is session
        else:
            assert callable(first_arg)
    elif action == "failure":
        assert len(calls[f"{key}_failure"]) == 1
        assert len(calls[f"{key}_success"]) == 0
    else:  # idempotent no-op
        assert len(calls[f"{key}_success"]) == 0
        assert len(calls[f"{key}_failure"]) == 0
        assert not session.did_any_update()

    assert session.updated_error_message() is expect_cleared


@pytest.mark.parametrize("kind", ["lifting", "bowling"])
def test_row_not_found_404(kind, allow_auth, monkeypatch):
    session = FakeSession(None)
    monkeypatch.setattr("toms_gym.db.get_db_connection", lambda: session)
    calls = _patch_stores(monkeypatch)
    resp = make_client().post(f"/jobs/{kind}/missing/complete",
                              json={"status": "completed"})
    assert resp.status_code == 404
    assert all(len(v) == 0 for v in calls.values())


@pytest.mark.parametrize("kind", ["lifting", "bowling"])
def test_invalid_status_400(kind, allow_auth, monkeypatch):
    calls = _patch_stores(monkeypatch)
    resp = make_client().post(f"/jobs/{kind}/r-1/complete",
                              json={"status": "banana"})
    assert resp.status_code == 400
    assert all(len(v) == 0 for v in calls.values())


def test_unknown_kind_404(allow_auth, monkeypatch):
    resp = make_client().post("/jobs/curling/r-1/complete",
                              json={"status": "completed"})
    assert resp.status_code == 404


# ---- OIDC rejection paths: 401/403 and ZERO DB access ----

@pytest.fixture
def db_tripwire(monkeypatch):
    """Fail loudly if the route touches the DB."""
    hits = []

    def boom():
        hits.append(1)
        raise AssertionError("DB accessed before auth passed")

    monkeypatch.setattr("toms_gym.db.get_db_connection", boom)
    return hits


def _set_engine_env(monkeypatch):
    monkeypatch.setenv("ENGINE_SERVICE_ACCOUNT", "engine@proj.iam.gserviceaccount.com")
    monkeypatch.setenv("TASKS_TARGET_BASE_URL", "https://backend.example.run.app")


def test_oidc_missing_header_rejected(db_tripwire, monkeypatch):
    _set_engine_env(monkeypatch)
    resp = make_client().post("/jobs/lifting/r-1/complete",
                              json={"status": "completed"})
    assert resp.status_code in (401, 403)
    assert db_tripwire == []


def test_oidc_malformed_header_rejected(db_tripwire, monkeypatch):
    _set_engine_env(monkeypatch)
    resp = make_client().post("/jobs/lifting/r-1/complete",
                              headers={"Authorization": "Token abc"},
                              json={"status": "completed"})
    assert resp.status_code in (401, 403)
    assert db_tripwire == []


def test_oidc_wrong_service_account_rejected(db_tripwire, monkeypatch):
    _set_engine_env(monkeypatch)
    import google.oauth2.id_token as idt
    monkeypatch.setattr(idt, "verify_oauth2_token",
                        lambda *a, **k: {"email": "attacker@evil.com",
                                         "email_verified": True})
    resp = make_client().post("/jobs/lifting/r-1/complete",
                              headers={"Authorization": "Bearer tok"},
                              json={"status": "completed"})
    assert resp.status_code in (401, 403)
    assert db_tripwire == []


def test_oidc_wrong_audience_rejected(db_tripwire, monkeypatch):
    _set_engine_env(monkeypatch)
    import google.oauth2.id_token as idt

    def raise_bad_aud(*a, **k):
        raise ValueError("Token has wrong audience")

    monkeypatch.setattr(idt, "verify_oauth2_token", raise_bad_aud)
    resp = make_client().post("/jobs/lifting/r-1/complete",
                              headers={"Authorization": "Bearer tok"},
                              json={"status": "completed"})
    assert resp.status_code in (401, 403)
    assert db_tripwire == []


def test_oidc_valid_token_accepted(monkeypatch):
    """Happy-path verifier: correct SA + email_verified passes to DB layer."""
    _set_engine_env(monkeypatch)
    import google.oauth2.id_token as idt
    monkeypatch.setattr(idt, "verify_oauth2_token",
                        lambda *a, **k: {"email": "engine@proj.iam.gserviceaccount.com",
                                         "email_verified": True})
    session = FakeSession(FakeRow("processing"))
    monkeypatch.setattr("toms_gym.db.get_db_connection", lambda: session)
    calls = _patch_stores(monkeypatch)
    resp = make_client().post("/jobs/lifting/r-1/complete",
                              headers={"Authorization": "Bearer tok"},
                              json={"status": "completed"})
    assert resp.status_code == 200
    assert len(calls["lift_success"]) == 1

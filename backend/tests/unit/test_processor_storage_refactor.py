"""Pins failure-path persistence (1000-char truncation) and the Attempt
auto-complete side effect for the lifting/bowling processors, ahead of
extracting store_*_success/failure functions (Task 3.1).

Success-path column pinning (incl. normalized_video_url) already lives in
test_processor_normalized_video_url.py and must keep passing untouched;
this file covers the failure path and the Attempt-table side effect that
file doesn't exercise.
"""
import requests

import toms_gym.integrations.lifting_processor as lifting_processor
import toms_gym.integrations.bowling_processor as bowling_processor


class FakeResult:
    def fetchone(self):
        return None


class FakeSession:
    """Captures every session.execute() call as (sql_text, params)."""

    def __init__(self):
        self.executed = []
        self.committed = 0
        self.rolled_back = 0

    def execute(self, stmt, params=None):
        self.executed.append((str(stmt), params))
        return FakeResult()

    def commit(self):
        self.committed += 1

    def rollback(self):
        self.rolled_back += 1

    def close(self):
        pass

    def failed_update_call(self, table_name):
        """The single UPDATE call targeting `table_name` that sets
        processing_status = 'failed' (the failure-path row update)."""
        matches = [
            params for sql, params in self.executed
            if f'UPDATE "{table_name}"' in sql and "'failed'" in sql
        ]
        assert len(matches) == 1, f"expected exactly one failed-UPDATE for {table_name}, got {len(matches)}"
        return matches[0]

    def attempt_calls(self):
        return [p for sql, p in self.executed if 'UPDATE "Attempt"' in sql]


class FakeResponse:
    def __init__(self, payload=None, status_code=200, text=""):
        self._payload = payload
        self.status_code = status_code
        self.text = text

    def json(self):
        return self._payload


LONG_ERROR = "x" * 1500


# ---------------------------------------------------------------------------
# lifting_processor._process_job — failure path
# ---------------------------------------------------------------------------

def test_lifting_failure_truncates_error_message_to_1000_chars(monkeypatch):
    monkeypatch.setattr(lifting_processor, "_get_id_token", lambda: "fake-token")

    def raise_long_error(*a, **k):
        raise RuntimeError(LONG_ERROR)

    monkeypatch.setattr(requests, "post", raise_long_error)
    session = FakeSession()

    lifting_processor._process_job(lambda: session, "r-1", "a-1", "https://vid.mp4", lift_type="Plank")

    params = session.failed_update_call("LiftingResult")
    assert len(params["error_message"]) == 1000
    assert params["error_message"] == LONG_ERROR[:1000]
    # failure path must not auto-complete the Attempt
    assert session.attempt_calls() == []


def test_lifting_service_error_response_message_preserved(monkeypatch):
    """Non-200 response path builds its RuntimeError from response.text[:500],
    which is well under the 1000-char cap — pins that the message passes
    through unmodified (no double-truncation) in that case."""
    monkeypatch.setattr(lifting_processor, "_get_id_token", lambda: "fake-token")
    monkeypatch.setattr(requests, "post", lambda *a, **k: FakeResponse(status_code=500, text=LONG_ERROR))
    session = FakeSession()

    lifting_processor._process_job(lambda: session, "r-1", "a-1", "https://vid.mp4")

    url = f"{lifting_processor.ANALYSIS_SERVICE_URL}/analyze-lift"
    expected = f"Service at {url} returned 500: {LONG_ERROR[:500]}"
    params = session.failed_update_call("LiftingResult")
    assert params["error_message"] == expected


def test_lifting_success_fires_attempt_autocomplete_exactly_once(monkeypatch):
    monkeypatch.setattr(lifting_processor, "_get_id_token", lambda: "fake-token")
    monkeypatch.setattr(requests, "post", lambda *a, **k: FakeResponse({
        "annotated_video_url": "https://cdn/annotated.mp4",
        "summary_url": "https://cdn/summary.json",
        "report": {"reps": 3},
        "processing_time_s": 12.5,
    }))
    session = FakeSession()

    lifting_processor._process_job(lambda: session, "r-1", "a-1", "https://vid.mp4", lift_type="Plank")

    attempt_calls = session.attempt_calls()
    assert len(attempt_calls) == 1
    assert attempt_calls[0] == {"attempt_id": "a-1"}
    assert session.committed == 1


# ---------------------------------------------------------------------------
# bowling_processor.process_bowling_video — failure path
# ---------------------------------------------------------------------------

def test_bowling_failure_truncates_error_message_to_1000_chars(monkeypatch):
    monkeypatch.setattr(bowling_processor, "_get_id_token", lambda: "fake-token")

    def raise_long_error(*a, **k):
        raise RuntimeError(LONG_ERROR)

    monkeypatch.setattr(requests, "post", raise_long_error)
    session = FakeSession()
    monkeypatch.setattr("toms_gym.db.get_db_connection", lambda: session)

    bowling_processor.process_bowling_video("r-2", "a-2", "https://vid.mp4")

    params = session.failed_update_call("BowlingResult")
    assert len(params["error_message"]) == 1000
    assert params["error_message"] == LONG_ERROR[:1000]
    assert "processing_time_s" in params


def test_bowling_service_error_response_message_preserved(monkeypatch):
    """Non-200 response path builds its RuntimeError from response.text[:500],
    which is well under the 1000-char cap — pins that the message passes
    through unmodified (no double-truncation) in that case."""
    monkeypatch.setattr(bowling_processor, "_get_id_token", lambda: "fake-token")
    monkeypatch.setattr(requests, "post", lambda *a, **k: FakeResponse(status_code=500, text=LONG_ERROR))
    session = FakeSession()
    monkeypatch.setattr("toms_gym.db.get_db_connection", lambda: session)

    bowling_processor.process_bowling_video("r-2", "a-2", "https://vid.mp4")

    expected = f"Bowling service returned 500: {LONG_ERROR[:500]}"
    params = session.failed_update_call("BowlingResult")
    assert params["error_message"] == expected

"""Success-path persistence of the analysis engine's normalized_video_url.

Pins existing processor behavior (all other columns / calls unchanged) while
verifying the new nullable column round-trips: present in the engine
response -> stored; absent (older engine) -> stored as NULL.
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

    def execute(self, stmt, params=None):
        self.executed.append((str(stmt), params))
        return FakeResult()

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass

    def update_call(self, table_name):
        """The single UPDATE call targeting `table_name` that sets
        processing_status = 'completed' (the success-path row update)."""
        matches = [
            params for sql, params in self.executed
            if f'UPDATE "{table_name}"' in sql and "completed" in sql
        ]
        assert len(matches) == 1, f"expected exactly one completed-UPDATE for {table_name}, got {len(matches)}"
        return matches[0]


class FakeResponse:
    def __init__(self, payload, status_code=200):
        self._payload = payload
        self.status_code = status_code
        self.text = str(payload)

    def json(self):
        return self._payload


# ---------------------------------------------------------------------------
# lifting_processor._process_job
# ---------------------------------------------------------------------------

def _run_lifting_job(monkeypatch, engine_result):
    monkeypatch.setattr(lifting_processor, "_get_id_token", lambda: "fake-token")
    monkeypatch.setattr(requests, "post", lambda *a, **k: FakeResponse(engine_result))
    session = FakeSession()
    lifting_processor._process_job(lambda: session, "r-1", "a-1", "https://vid.mp4", lift_type="Plank")
    return session


def test_lifting_persists_normalized_video_url_when_present(monkeypatch):
    session = _run_lifting_job(monkeypatch, {
        "annotated_video_url": "https://cdn/annotated.mp4",
        "summary_url": "https://cdn/summary.json",
        "report": {"reps": 3},
        "processing_time_s": 12.5,
        "normalized_video_url": "https://cdn/normalized.mp4",
    })
    params = session.update_call("LiftingResult")
    assert params["normalized_video_url"] == "https://cdn/normalized.mp4"
    # unrelated columns untouched by the new field
    assert params["annotated_video_url"] == "https://cdn/annotated.mp4"
    assert params["summary_url"] == "https://cdn/summary.json"
    assert params["processing_time_s"] == 12.5


def test_lifting_persists_null_when_engine_omits_field(monkeypatch):
    """Older engine response with no normalized_video_url key at all."""
    session = _run_lifting_job(monkeypatch, {
        "annotated_video_url": "https://cdn/annotated.mp4",
        "summary_url": "https://cdn/summary.json",
        "report": {"reps": 3},
        "processing_time_s": 12.5,
    })
    params = session.update_call("LiftingResult")
    assert params["normalized_video_url"] is None
    # rest of the success path is unchanged
    assert params["annotated_video_url"] == "https://cdn/annotated.mp4"
    assert params["summary_url"] == "https://cdn/summary.json"
    assert params["processing_time_s"] == 12.5
    # Attempt auto-complete still fires
    attempt_calls = [p for sql, p in session.executed if 'UPDATE "Attempt"' in sql]
    assert len(attempt_calls) == 1


# ---------------------------------------------------------------------------
# bowling_processor.process_bowling_video
# ---------------------------------------------------------------------------

def _run_bowling_job(monkeypatch, engine_result):
    monkeypatch.setattr(bowling_processor, "_get_id_token", lambda: "fake-token")
    monkeypatch.setattr(requests, "post", lambda *a, **k: FakeResponse(engine_result))
    session = FakeSession()
    monkeypatch.setattr("toms_gym.db.get_db_connection", lambda: session)
    bowling_processor.process_bowling_video("r-2", "a-2", "https://vid.mp4")
    return session


def test_bowling_persists_normalized_video_url_when_present(monkeypatch):
    session = _run_bowling_job(monkeypatch, {
        "debug_video_url": "https://cdn/debug.mp4",
        "trajectory_png_url": "https://cdn/traj.png",
        "board_at_pins": 10.5,
        "entry_board": 12.0,
        "detection_rate": 0.9,
        "normalized_video_url": "https://cdn/normalized.mp4",
    })
    params = session.update_call("BowlingResult")
    assert params["normalized_video_url"] == "https://cdn/normalized.mp4"
    assert params["debug_video_url"] == "https://cdn/debug.mp4"
    assert params["board_at_pins"] == 10.5


def test_bowling_persists_null_when_engine_omits_field(monkeypatch):
    """Older engine response with no normalized_video_url key at all."""
    session = _run_bowling_job(monkeypatch, {
        "debug_video_url": "https://cdn/debug.mp4",
        "trajectory_png_url": "https://cdn/traj.png",
        "board_at_pins": 10.5,
        "entry_board": 12.0,
        "detection_rate": 0.9,
    })
    params = session.update_call("BowlingResult")
    assert params["normalized_video_url"] is None
    assert params["debug_video_url"] == "https://cdn/debug.mp4"
    assert params["entry_board"] == 12.0

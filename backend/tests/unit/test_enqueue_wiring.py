"""Pollers no-op in any out-of-request dispatch mode so dispatch isn't duplicated."""
import toms_gym.integrations.lifting_processor as lp
import toms_gym.integrations.bowling_processor as bp


def test_lifting_poller_stands_down_in_jobs_mode(monkeypatch):
    """Found live at the 2026-07-06 cutover: the gate was written as
    == 'tasks', so flipping to 'jobs' resurrected the dormant pollers and
    they raced the jobs dispatcher for queued rows."""
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "jobs")
    monkeypatch.setattr(lp, "LIFTING_PROCESSOR_ENABLED", True)
    # Without this the URL guard returns first and the gate is never reached
    # (prod always has it set, so the guard can't save us there).
    monkeypatch.setattr(lp, "ANALYSIS_SERVICE_URL", "http://engine")
    started = []
    monkeypatch.setattr(lp.threading, "Thread", lambda **k: started.append(k))
    lp.start_lifting_processor()
    assert started == []


def test_bowling_poller_stands_down_in_jobs_mode(monkeypatch):
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "jobs")
    monkeypatch.setattr(bp, "BOWLING_PROCESSOR_ENABLED", True)
    monkeypatch.setattr(bp, "ANALYSIS_SERVICE_URL", "http://engine")
    started = []
    monkeypatch.setattr(bp.threading, "Thread", lambda **k: started.append(k))
    bp.start_bowling_processor()
    assert started == []


def test_lifting_poller_stands_down_in_tasks_mode(monkeypatch):
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
    monkeypatch.setattr(lp, "LIFTING_PROCESSOR_ENABLED", True)
    started = []
    monkeypatch.setattr(lp.threading, "Thread", lambda **k: started.append(k))
    lp.start_lifting_processor()
    assert started == []


def test_bowling_poller_stands_down_in_tasks_mode(monkeypatch):
    monkeypatch.setenv("ANALYSIS_DISPATCH_MODE", "tasks")
    monkeypatch.setattr(bp, "BOWLING_PROCESSOR_ENABLED", True)
    started = []
    monkeypatch.setattr(bp.threading, "Thread", lambda **k: started.append(k))
    bp.start_bowling_processor()
    assert started == []

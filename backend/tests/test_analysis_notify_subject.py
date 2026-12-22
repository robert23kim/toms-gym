"""DB-free tests for the ready e-mail's subject (docs/plans/2026-12-13-see-you-at-toms-steps-1-2.md section 6)."""

import email as _email
import json
from types import SimpleNamespace
from unittest import mock

import pytest

from toms_gym.integrations import analysis_notify as an
from toms_gym.routes import competition_routes

USER = "11111111-1111-1111-1111-111111111111"
CLUB = "32ca7bad-a970-4a09-acec-02b768793063"
OLD = "Your Tom's Gym analysis is ready"
CLUB_DESC = "The 100 Club - " + json.dumps({"mode": "consistency", "lifttypes": ["Situp", "Pushup", "Squat", "Plank"]})
REPS_DESC = "Pushups - " + json.dumps({"lifttypes": ["Pushup"]})


class FakeDB:
    """get_connection stand-in: every session answers the numbers query with `row` and records SQL and closes."""

    def __init__(self, row=None, raises=None):
        self.row = row
        self.raises = raises
        self.queries = []
        self.opened = 0
        self.closed = 0

    def __call__(self):
        db = self
        self.opened += 1

        class Session:
            def execute(self, statement, params=None):
                db.queries.append(str(statement))
                if db.raises:
                    raise db.raises
                return SimpleNamespace(fetchone=lambda: db.row)

            def close(self):
                db.closed += 1

        return Session()


def numbers(lift_type="situp", reps="24", plank_s=None, description=CLUB_DESC, competition_id=CLUB):
    return SimpleNamespace(lift_type=lift_type, total_reps=reps, plank_s=plank_s,
                           competition_id=competition_id, description=description)


def payload(status="live", lifts=163, quota=225, met=False, week_index=6, user_id=USER):
    return {
        "metric": "consistency",
        "rows": [{"user_id": "99999999-0000-0000-0000-000000000000",
                  "this_week": {"lifts": 400, "quota": 100, "met": True}},
                 {"user_id": user_id, "this_week": {"lifts": lifts, "quota": quota, "met": met}}],
        "consistency": {"status": status, "week_index": week_index},
    }


INFO = {"user_id": USER, "email": "riley@example.com", "is_test": False, "competition_id": CLUB}


@pytest.fixture
def board(monkeypatch):
    calls = []
    state = {"payload": payload()}

    def fake(session, competition_id, now=None):
        calls.append(competition_id)
        if isinstance(state["payload"], Exception):
            raise state["payload"]
        return state["payload"]
    monkeypatch.setattr(competition_routes, "_leaderboard_payload", fake)
    return SimpleNamespace(calls=calls, state=state)


def subject(db, caplog, result_type="lifting"):
    caplog.set_level("WARNING")
    out = an._subject_for(db, result_type, INFO, "attempt-1")
    assert out.isascii()
    return out


# --- the pure rule --------------------------------------------------------

@pytest.mark.parametrize("args,expected", [
    (("pushup", "24", None, False), "That's 24 reps."),
    (("Pushup", 1, None, False), "That's 1 rep."),
    (("pushup", "24.5", None, False), "That's 25 reps."),
    (("pushup", "0.4", None, False), OLD),
    (("plank", None, "41.5", False), "That's 41.5s."),
    (("plank", None, 41, True), "That's 41.0s."),
    (("pushup", "0", None, False), OLD),
    (("plank", None, "0.04", True), OLD),
    (("plank", None, None, True), OLD),
    (("squat", "8", None, False), OLD),
    (("situp", "24", None, False), OLD),
    (("bench_press", "5", None, False), OLD),
    (("Bicep Curl", "12", None, False), OLD),
    (("squat", "8", None, True), "That's 8 reps."),
    (("situp", "24", None, True), "That's 24 reps."),
    (("auto", "24", None, True), OLD),
    (("Auto", "24", None, False), OLD),
    (("hula_hoop", "24", None, True), OLD),
    ((None, "24", None, True), OLD),
    (("situp", None, None, True), OLD),
])
def test_build_subject_number(args, expected):
    assert an.build_subject(*args) == expected


@pytest.mark.parametrize("standing,expected", [
    ({"lifts": 163, "quota": 225, "met": False, "week_index": 6}, "That's 24 reps. You're at 163 of 225."),
    ({"lifts": 163.5, "quota": 225, "met": False, "week_index": 6}, "That's 24 reps. You're at 163.5 of 225."),
    ({"lifts": 163.0, "quota": 225.0, "met": False, "week_index": 6}, "That's 24 reps. You're at 163 of 225."),
    ({"lifts": 250, "quota": 225, "met": True, "week_index": 6}, "That's 24 reps. Week 6's yours."),
    (None, "That's 24 reps."),
])
def test_build_subject_standing(standing, expected):
    assert an.build_subject("situp", "24", None, True, standing=standing) == expected


def test_build_subject_ignores_standing_outside_a_club():
    standing = {"lifts": 163, "quota": 225, "met": False, "week_index": 6}
    assert an.build_subject("pushup", "24", None, False, standing=standing) == "That's 24 reps."


# --- _subject_for: the data path -----------------------------------------

def test_club_not_met(board, caplog):
    db = FakeDB(numbers())
    assert subject(db, caplog) == "That's 24 reps. You're at 163 of 225."
    assert board.calls == [CLUB]
    assert len(db.queries) == 1 and db.opened == db.closed == 2
    assert "fell back" not in caplog.text


def test_club_met(board, caplog):
    board.state["payload"] = payload(lifts=250, met=True)
    assert subject(FakeDB(numbers()), caplog) == "That's 24 reps. Week 6's yours."


def test_club_half_credit_lifts(board, caplog):
    board.state["payload"] = payload(lifts=163.5)
    assert subject(FakeDB(numbers()), caplog) == "That's 24 reps. You're at 163.5 of 225."


def test_club_plank(board, caplog):
    assert subject(FakeDB(numbers("plank", None, "41.5")), caplog) == "That's 41.5s. You're at 163 of 225."


@pytest.mark.parametrize("status", ["ended", "upcoming"])
def test_club_not_live_is_number_only(board, caplog, status):
    board.state["payload"] = payload(status=status)
    assert subject(FakeDB(numbers()), caplog) == "That's 24 reps."
    assert "fell back" not in caplog.text


def test_uploader_without_a_row_is_number_only(board, caplog):
    board.state["payload"] = payload(user_id="22222222-0000-0000-0000-000000000000")
    assert subject(FakeDB(numbers()), caplog) == "That's 24 reps."
    assert "fell back" not in caplog.text


def test_missing_competition_payload_is_number_only(board, caplog):
    board.state["payload"] = None
    assert subject(FakeDB(numbers()), caplog) == "That's 24 reps."
    assert "fell back" not in caplog.text


def test_non_club_board_never_calls_the_leaderboard(board, caplog):
    db = FakeDB(numbers("pushup", "24", description=REPS_DESC, competition_id="1"))
    assert subject(db, caplog) == "That's 24 reps."
    assert board.calls == []
    assert db.opened == db.closed == 1
    assert "fell back" not in caplog.text


@pytest.mark.parametrize("row", [
    numbers("squat", "8", description=None, competition_id="1"),
    numbers("situp", "24", description=REPS_DESC),
    numbers("situp", "0"),
    numbers("auto", "24"),
    None,
    numbers(lift_type=None, reps=None),
])
def test_old_subject_without_a_number_and_no_leaderboard(board, caplog, row):
    db = FakeDB(row)
    assert subject(db, caplog) == OLD
    assert board.calls == []
    assert len(db.queries) == 1
    assert "fell back" not in caplog.text


def test_bowling_runs_no_query(board, caplog):
    db = FakeDB(numbers())
    assert subject(db, caplog, result_type="bowling") == OLD
    assert db.queries == [] and db.opened == 0
    assert board.calls == []


def test_numbers_lookup_raising_gives_the_old_subject(board, caplog):
    db = FakeDB(raises=RuntimeError("db exploded"))
    assert subject(db, caplog) == OLD
    assert db.opened == db.closed == 1
    assert "fell back" in caplog.text


def test_leaderboard_raising_gives_the_old_subject(board, caplog):
    board.state["payload"] = RuntimeError("board exploded")
    db = FakeDB(numbers())
    assert subject(db, caplog) == OLD
    assert db.opened == db.closed == 2
    assert "fell back" in caplog.text


def test_numbers_sql_left_joins_the_report():
    db = FakeDB(numbers())
    an._lookup_numbers(db, "attempt-1")
    (sql,) = db.queries
    assert "LEFT JOIN \"LiftingResult\"" in sql
    assert "report->>'total_in_plank_s'" in sql and "report->>'total_reps'" in sql


# --- through notify_analysis_complete and a fake SMTP ---------------------

class _FakeSMTP:
    sent = []
    opened = 0

    def __init__(self, host, port):
        _FakeSMTP.opened += 1

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def starttls(self):
        pass

    def login(self, user, password):
        pass

    def send_message(self, msg):
        _FakeSMTP.sent.append(msg)


@pytest.fixture
def smtp(monkeypatch):
    import smtplib
    _FakeSMTP.sent = []
    _FakeSMTP.opened = 0
    monkeypatch.setattr(smtplib, "SMTP", _FakeSMTP)
    monkeypatch.setattr(an, "EMAIL_USERNAME", "tomsgym@example.com")
    monkeypatch.setattr(an, "EMAIL_PASSWORD", "pw")
    return _FakeSMTP


def _notify(db, info=None):
    with mock.patch.object(an, "_lookup_uploader", return_value=info or dict(INFO)), \
         mock.patch.object(an, "_reserve_notification", return_value=True), \
         mock.patch.object(an, "_create_short_link", return_value="abc123"), \
         mock.patch.object(an, "_get_frontend_base", return_value="https://front.example"):
        an.notify_analysis_complete(db, "lifting", "attempt-1")


def test_subject_reaches_the_header_with_the_sender_name(board, smtp):
    db = FakeDB(numbers())
    expected = an._subject_for(FakeDB(numbers()), "lifting", INFO, "attempt-1")
    assert expected == "That's 24 reps. You're at 163 of 225."
    _notify(db)
    (msg,) = smtp.sent
    assert msg["Subject"] == expected
    assert "Tom's Gym" in msg["From"] and "tomsgym@example.com" in msg["From"]
    body = msg.get_payload()[0].get_payload(decode=True).decode()
    assert "https://front.example/s/abc123" in body


def test_numbers_lookup_raising_still_sends_with_the_old_subject(board, smtp):
    _notify(FakeDB(raises=RuntimeError("db exploded")))
    (msg,) = smtp.sent
    assert msg["Subject"] == OLD


def test_test_account_gets_no_email_and_no_numbers_query(board, smtp):
    db = FakeDB(numbers())
    _notify(db, info=dict(INFO, is_test=True))
    assert smtp.sent == [] and smtp.opened == 0
    assert db.queries == [] and board.calls == []


def test_inbound_reader_skips_the_ready_email(board, smtp):
    from toms_gym.integrations import email_upload
    _notify(FakeDB(numbers()))
    (msg,) = smtp.sent
    ok, reason = email_upload.process_email(_email.message_from_bytes(msg.as_bytes()), "msg-1")
    assert ok is True and reason.startswith("Skipped")

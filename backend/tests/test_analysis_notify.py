"""DB-free unit tests for the analysis-complete email notifier (T9).

Runs under run_ci_tests.sh with --noconftest: no live DB. The DB-touching
helpers (_lookup_uploader, _reserve_notification, _create_short_link) are
patched so we exercise only the orchestration + guard logic.
"""

from unittest import mock

import pytest

from toms_gym.integrations import analysis_notify as an


DUMMY_CONN = object()  # never used — DB helpers are patched


def _uploader(email="golfer@example.com", is_test=False):
    return {
        "user_id": "11111111-1111-1111-1111-111111111111",
        "email": email,
        "is_test": is_test,
        "competition_id": "22222222-2222-2222-2222-222222222222",
    }


# --- bot / undeliverable classification -----------------------------------

@pytest.mark.parametrize("email,expected", [
    ("real.person@gmail.com", False),
    ("", True),
    (None, True),
    ("no-at-sign", True),
    ("e2e-lift-1772469238377@gmail.com", True),
    ("someone@guest.tomsgym.local", True),
    ("bot@e2e.tomsgym.local", True),
])
def test_is_bot_or_undeliverable(email, expected):
    assert an._is_bot_or_undeliverable(email) is expected


# --- (a) skip for test users ----------------------------------------------

def test_skips_email_for_is_test_user():
    with mock.patch.object(an, '_lookup_uploader', return_value=_uploader(is_test=True)), \
         mock.patch.object(an, '_reserve_notification') as reserve, \
         mock.patch.object(an, '_send_ready_email') as send:
        an.notify_analysis_complete(DUMMY_CONN, 'lifting', 'attempt-1')
    reserve.assert_not_called()
    send.assert_not_called()


def test_skips_email_for_bot_address():
    with mock.patch.object(an, '_lookup_uploader',
                           return_value=_uploader(email='e2e-lift-9@gmail.com')), \
         mock.patch.object(an, '_reserve_notification') as reserve, \
         mock.patch.object(an, '_send_ready_email') as send:
        an.notify_analysis_complete(DUMMY_CONN, 'lifting', 'attempt-1')
    reserve.assert_not_called()
    send.assert_not_called()


def test_skips_email_when_no_email_on_file():
    with mock.patch.object(an, '_lookup_uploader', return_value=_uploader(email=None)), \
         mock.patch.object(an, '_send_ready_email') as send:
        an.notify_analysis_complete(DUMMY_CONN, 'lifting', 'attempt-1')
    send.assert_not_called()


# --- (b) completion survives a failing email sender -----------------------

def test_completion_survives_smtp_failure():
    with mock.patch.object(an, '_lookup_uploader', return_value=_uploader()), \
         mock.patch.object(an, '_reserve_notification', return_value=True), \
         mock.patch.object(an, '_create_short_link', return_value='abc123'), \
         mock.patch.object(an, '_send_ready_email',
                           side_effect=RuntimeError("SMTP down")) as send:
        # Must NOT raise — analysis completion has to proceed normally.
        an.notify_analysis_complete(DUMMY_CONN, 'lifting', 'attempt-1')
    send.assert_called_once()


def test_lookup_failure_does_not_raise():
    with mock.patch.object(an, '_lookup_uploader',
                           side_effect=RuntimeError("db exploded")), \
         mock.patch.object(an, '_send_ready_email') as send:
        an.notify_analysis_complete(DUMMY_CONN, 'bowling', 'attempt-1')
    send.assert_not_called()


# --- idempotency -----------------------------------------------------------

def test_idempotent_skip_when_already_reserved():
    with mock.patch.object(an, '_lookup_uploader', return_value=_uploader()), \
         mock.patch.object(an, '_reserve_notification', return_value=False), \
         mock.patch.object(an, '_create_short_link') as short, \
         mock.patch.object(an, '_send_ready_email') as send:
        an.notify_analysis_complete(DUMMY_CONN, 'lifting', 'attempt-1')
    short.assert_not_called()
    send.assert_not_called()


# --- happy path: sends with a short link ----------------------------------

def test_sends_email_with_short_link():
    with mock.patch.object(an, '_lookup_uploader', return_value=_uploader()), \
         mock.patch.object(an, '_reserve_notification', return_value=True), \
         mock.patch.object(an, '_create_short_link', return_value='abc123') as short, \
         mock.patch.object(an, '_get_frontend_base', return_value='https://front.example'), \
         mock.patch.object(an, '_send_ready_email') as send:
        an.notify_analysis_complete(DUMMY_CONN, 'lifting', 'attempt-1')
    short.assert_called_once()
    send.assert_called_once()
    to_email, result_type, link = send.call_args.args
    assert to_email == 'golfer@example.com'
    assert result_type == 'lifting'
    assert link == 'https://front.example/s/abc123'


def test_falls_back_to_direct_url_when_short_link_fails():
    with mock.patch.object(an, '_lookup_uploader', return_value=_uploader()), \
         mock.patch.object(an, '_reserve_notification', return_value=True), \
         mock.patch.object(an, '_create_short_link', return_value=None), \
         mock.patch.object(an, '_get_frontend_base', return_value='https://front.example'), \
         mock.patch.object(an, '_send_ready_email') as send:
        an.notify_analysis_complete(DUMMY_CONN, 'bowling', 'attempt-9')
    _, _, link = send.call_args.args
    assert link == 'https://front.example/bowling/result/attempt-9'


def test_disabled_flag_short_circuits():
    with mock.patch.object(an, 'ANALYSIS_NOTIFY_ENABLED', False), \
         mock.patch.object(an, '_lookup_uploader') as lookup:
        an.notify_analysis_complete(DUMMY_CONN, 'lifting', 'attempt-1')
    lookup.assert_not_called()


# --- video-deleted email (docs/plans/2026-11-28-delete-video-after-analysis.md) ---

import datetime as _dt
import email as _email

DELETED_AT = _dt.datetime(2026, 11, 28, 20, 5, tzinfo=_dt.timezone.utc)


class _FakeSMTP:
    sent = []

    def __init__(self, host, port):
        pass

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
    monkeypatch.setattr(smtplib, 'SMTP', _FakeSMTP)
    monkeypatch.setattr(an, 'EMAIL_USERNAME', 'tomsgym@example.com')
    monkeypatch.setattr(an, 'EMAIL_PASSWORD', 'pw')
    return _FakeSMTP.sent


def _deleted_patches(uploader=None, deleted_at=DELETED_AT, reserved=True):
    return (mock.patch.object(an, '_lookup_uploader', return_value=uploader or _uploader()),
            mock.patch.object(an, '_lookup_video_deleted_at', return_value=deleted_at),
            mock.patch.object(an, '_reserve_notification', return_value=reserved),
            mock.patch.object(an, '_create_short_link', return_value='del123'),
            mock.patch.object(an, '_get_frontend_base', return_value='https://front.example'))


def _notify_deleted(**kw):
    p = _deleted_patches(**kw)
    with p[0], p[1], p[2] as reserve, p[3], p[4]:
        an.notify_video_deleted(DUMMY_CONN, 'attempt-1')
    return reserve


def test_video_deleted_email_is_sent_with_headers_and_body(smtp, caplog):
    caplog.set_level('INFO')
    reserve = _notify_deleted()
    reserve.assert_called_once_with(DUMMY_CONN, 'video-deleted', 'attempt-1', 'golfer@example.com')
    (msg,) = smtp
    assert msg['Subject'] == "Your Tom's Gym video was deleted"
    assert msg['X-Toms-Gym-Email'] == 'video-deleted'
    assert msg['Auto-Submitted'] == 'auto-generated'
    assert msg['To'] == 'golfer@example.com'
    body = msg.get_payload()[0].get_payload(decode=True).decode()
    assert '2026-11-28 20:05 UTC' in body
    assert 'permanently deleted' in body and 'annotated' in body
    assert 'https://front.example/s/del123' in body
    assert 'unsubscribe' in body
    assert 'Video-deleted email sent to golfer@example.com (attempt attempt-1)' in caplog.text


@pytest.mark.parametrize('kw', [
    {'uploader': _uploader(is_test=True)},
    {'uploader': _uploader(email='e2e-lift-9@gmail.com')},
    {'uploader': _uploader(email=None)},
    {'uploader': _uploader(email='guest@guest.tomsgym.local')},
    {'deleted_at': None},
    {'reserved': False},
])
def test_video_deleted_email_skips(smtp, kw):
    _notify_deleted(**kw)
    assert smtp == []


def test_video_deleted_email_skips_reservation_for_unconfirmed_delete(smtp):
    reserve = _notify_deleted(deleted_at=None)
    reserve.assert_not_called()


def test_video_deleted_email_disabled_flag_short_circuits(smtp):
    with mock.patch.object(an, 'ANALYSIS_NOTIFY_ENABLED', False), \
         mock.patch.object(an, '_lookup_uploader') as lookup:
        an.notify_video_deleted(DUMMY_CONN, 'attempt-1')
    lookup.assert_not_called()
    assert smtp == []


def test_video_deleted_email_never_raises(monkeypatch):
    import smtplib

    def boom(*a, **k):
        raise OSError('smtp down')
    monkeypatch.setattr(smtplib, 'SMTP', boom)
    monkeypatch.setattr(an, 'EMAIL_USERNAME', 'tomsgym@example.com')
    monkeypatch.setattr(an, 'EMAIL_PASSWORD', 'pw')
    _notify_deleted()
    with mock.patch.object(an, '_lookup_uploader', side_effect=RuntimeError('db')):
        an.notify_video_deleted(DUMMY_CONN, 'attempt-1')


def test_video_deleted_email_without_credentials_does_not_claim_sent(monkeypatch, caplog):
    monkeypatch.setattr(an, 'EMAIL_USERNAME', '')
    caplog.set_level('INFO')
    _notify_deleted()
    assert 'Video-deleted email sent' not in caplog.text


def test_email_upload_reader_skips_the_video_deleted_email(smtp):
    from toms_gym.integrations import email_upload
    _notify_deleted()
    (msg,) = smtp
    inbound = _email.message_from_bytes(msg.as_bytes())
    ok, reason = email_upload.process_email(inbound, 'msg-1')
    assert ok is True
    assert reason.startswith('Skipped')


class _LedgerDB:
    """AnalysisNotification rows keyed by (result_type, attempt_id); the real reserve/release SQL runs."""

    def __init__(self):
        self.rows = set()

    def __call__(self):
        db = self
        session = mock.MagicMock()

        def execute(statement, params=None):
            sql = str(statement)
            r = mock.MagicMock()
            key = params and (params.get('result_type'), params.get('attempt_id'))
            if 'INSERT INTO "AnalysisNotification"' in sql:
                r.fetchone.return_value = None if key in db.rows else (1,)
                db.rows.add(key)
            elif 'DELETE FROM "AnalysisNotification"' in sql:
                db.rows.discard(key)
            return r
        session.execute.side_effect = execute
        return session


@pytest.mark.parametrize('failure', ['smtp_raises', 'no_credentials'])
def test_an_unsent_deleted_email_releases_its_ledger_row_and_a_retry_sends(monkeypatch, smtp, failure):
    import smtplib
    ledger = _LedgerDB()
    if failure == 'smtp_raises':
        def down(*a, **k):
            raise OSError('smtp down')
        monkeypatch.setattr(smtplib, 'SMTP', down)
    else:
        monkeypatch.setattr(an, 'EMAIL_PASSWORD', '')
    p = _deleted_patches()
    with p[0], p[1], p[3], p[4]:
        an.notify_video_deleted(ledger, 'attempt-1')
        assert ledger.rows == set()
        monkeypatch.setattr(smtplib, 'SMTP', _FakeSMTP)
        monkeypatch.setattr(an, 'EMAIL_PASSWORD', 'pw')
        an.notify_video_deleted(ledger, 'attempt-1')
        an.notify_video_deleted(ledger, 'attempt-1')
    assert len(smtp) == 1
    assert ledger.rows == {('video-deleted', 'attempt-1')}

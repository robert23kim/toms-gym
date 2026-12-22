"""Email the uploader a short link when a lifting or bowling analysis completes.

T9 (docs/plans/2026-07-06-ux-roadmap.md): turn the dead-end wait after upload
into a retention loop. Called from the jobs-pipeline completion hooks
(lifting_processor._process_job and bowling_processor.process_bowling_video).

Design guards (all mandatory — see task T9):
  * Best-effort: notify_analysis_complete NEVER raises and NEVER blocks the
    completion transaction. All work is wrapped; failures log a warning.
  * No email to bot/test users: skip when User.is_test is true, when there is
    no email on file, or when the address is a synthetic/undeliverable bot
    address (e2e-lift-*, *.local).
  * Idempotent: a completion that runs twice (Cloud Tasks retry, poller reset)
    reserves a unique (result_type, attempt_id) row before sending, so the
    email goes out at most once.
"""

import logging
import math
import os

import sqlalchemy

logger = logging.getLogger(__name__)

# Reuse the SMTP config + frontend-base resolution already used by the
# email-upload integration so there is a single source of truth for creds.
from toms_gym.integrations.email_upload import (
    EMAIL_SMTP_SERVER,
    EMAIL_SMTP_PORT,
    EMAIL_USERNAME,
    EMAIL_PASSWORD,
    _get_frontend_base,
)
# Reuse the short-link code generator so codes match the /s/<code> format.
from toms_gym.routes.short_link_routes import _generate_code, _MAX_COLLISION_RETRIES

ANALYSIS_NOTIFY_ENABLED = os.environ.get('ANALYSIS_NOTIFY_ENABLED', 'true').lower() == 'true'

# Marker header so a future inbound processor can recognize/skip these.
_NOTIFY_HEADER_KEY = 'X-Toms-Gym-Email'
_NOTIFY_HEADER_VALUE = 'analysis-ready'

OLD_SUBJECT = "Your Tom's Gym analysis is ready"
SENDER_NAME = "Tom's Gym"
_KNOWN_LIFTS = frozenset({"pushup", "situp", "plank", "squat", "bench_press", "deadlift", "bicep_curl"})


def _is_bot_or_undeliverable(email: str) -> bool:
    """True for synthetic bot/e2e addresses and non-routable local domains.

    Backstop for User.is_test: mirrors the bot patterns in migration 013 and
    also drops *.local addresses (golf guests @guest.tomsgym.local, e2e
    @e2e.tomsgym.local) which are never deliverable.
    """
    if not email:
        return True
    e = email.strip().lower()
    if not e or '@' not in e:
        return True
    if e.startswith('e2e-lift-'):
        return True
    domain = e.rsplit('@', 1)[-1]
    if domain.endswith('.local'):
        return True
    return False


def _ensure_notification_table(session):
    """Create the idempotency ledger lazily (startup-migration-free)."""
    session.execute(sqlalchemy.text("""
        CREATE TABLE IF NOT EXISTS "AnalysisNotification" (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            result_type TEXT NOT NULL,
            attempt_id UUID NOT NULL,
            email TEXT,
            short_code TEXT,
            created_at TIMESTAMPTZ DEFAULT now(),
            UNIQUE (result_type, attempt_id)
        )
    """))
    session.commit()


def _lookup_uploader(get_connection, attempt_id):
    """Return {user_id, email, is_test, competition_id} for an attempt, or None."""
    session = get_connection()
    try:
        row = session.execute(
            sqlalchemy.text("""
                SELECT u.id AS user_id,
                       u.email AS email,
                       COALESCE(u.is_test, false) AS is_test,
                       uc.competition_id AS competition_id
                FROM "Attempt" a
                JOIN "UserCompetition" uc ON uc.id = a.user_competition_id
                JOIN "User" u ON u.id = uc.user_id
                WHERE a.id = :attempt_id
            """),
            {"attempt_id": attempt_id},
        ).fetchone()
        if not row:
            return None
        return {
            "user_id": str(row.user_id),
            "email": row.email,
            "is_test": bool(row.is_test),
            "competition_id": str(row.competition_id) if row.competition_id else None,
        }
    finally:
        session.close()


def _reserve_notification(get_connection, result_type, attempt_id, email):
    """Atomically claim the (result_type, attempt_id) slot.

    Returns True if this caller won the claim (should send), False if a
    notification was already reserved (skip — idempotency guard).
    """
    session = get_connection()
    try:
        _ensure_notification_table(session)
        inserted = session.execute(
            sqlalchemy.text("""
                INSERT INTO "AnalysisNotification" (result_type, attempt_id, email)
                VALUES (:result_type, :attempt_id, :email)
                ON CONFLICT (result_type, attempt_id) DO NOTHING
                RETURNING id
            """),
            {"result_type": result_type, "attempt_id": attempt_id, "email": email},
        ).fetchone()
        session.commit()
        return inserted is not None
    finally:
        session.close()


def _create_short_link(get_connection, target_url):
    """Insert a ShortLink row and return its code, or None on failure."""
    session = get_connection()
    try:
        for _ in range(_MAX_COLLISION_RETRIES):
            code = _generate_code()
            try:
                session.execute(
                    sqlalchemy.text(
                        'INSERT INTO "ShortLink" (short_code, target_url) '
                        'VALUES (:short_code, :target_url)'
                    ),
                    {"short_code": code, "target_url": target_url},
                )
                session.commit()
                return code
            except sqlalchemy.exc.IntegrityError:
                session.rollback()
                continue
        return None
    finally:
        session.close()


def _fmt(x):
    x = float(x)
    return str(int(x)) if x.is_integer() else f"{x:.1f}"


def _number_phrase(lift_type, total_reps, plank_s, is_club):
    """'24 reps', '1 rep' or '41.5s' as the result page shows it, or None when the subject carries no number."""
    lift = (lift_type or "").strip().lower().replace(" ", "_")
    if lift not in _KNOWN_LIFTS:
        return None
    if lift == "plank":
        if plank_s is None:
            return None
        text = f"{float(plank_s):.1f}"
        return None if float(text) == 0 else f"{text}s"
    if not is_club and lift != "pushup":
        return None
    if total_reps is None:
        return None
    n = math.floor(float(total_reps) + 0.5)
    if n == 0:
        return None
    return f"{n} rep" if n == 1 else f"{n} reps"


def build_subject(lift_type, total_reps, plank_s, is_club, standing=None):
    """Pure subject rule (spec section 6). standing: {'lifts','quota','met','week_index'} for a live club row, else None."""
    number = _number_phrase(lift_type, total_reps, plank_s, is_club)
    if number is None:
        return OLD_SUBJECT
    subject = f"That's {number}."
    if is_club and standing is not None:
        if standing["met"]:
            subject += f" Week {standing['week_index']}'s yours."
        else:
            subject += f" You're at {_fmt(standing['lifts'])} of {_fmt(standing['quota'])}."
    return subject


def _lookup_numbers(get_connection, attempt_id):
    """The analysis numbers and competition of an attempt, or None."""
    session = get_connection()
    try:
        row = session.execute(
            sqlalchemy.text("""
                SELECT lr.report->>'lift_type' AS lift_type,
                       lr.report->>'total_reps' AS total_reps,
                       lr.report->>'total_in_plank_s' AS plank_s,
                       c.id AS competition_id, c.description AS description
                FROM "Attempt" a
                LEFT JOIN "LiftingResult" lr ON lr.attempt_id = a.id
                JOIN "UserCompetition" uc ON uc.id = a.user_competition_id
                LEFT JOIN "Competition" c ON c.id = uc.competition_id
                WHERE a.id = :attempt_id
            """),
            {"attempt_id": attempt_id},
        ).fetchone()
        if not row or row.lift_type is None:
            return None
        return {
            "lift_type": row.lift_type,
            "total_reps": row.total_reps,
            "plank_s": row.plank_s,
            "competition_id": str(row.competition_id) if row.competition_id else None,
            "description": row.description,
        }
    finally:
        session.close()


def _club_standing(get_connection, competition_id, user_id):
    from toms_gym.routes.competition_routes import _leaderboard_payload
    session = get_connection()
    try:
        payload = _leaderboard_payload(session, competition_id)
    finally:
        session.close()
    club = (payload or {}).get("consistency") or {}
    if club.get("status") != "live":
        return None
    for row in payload.get("rows", []):
        if str(row.get("user_id")) == user_id:
            week = row["this_week"]
            return {"lifts": week["lifts"], "quota": week["quota"], "met": bool(week["met"]),
                    "week_index": club["week_index"]}
    return None


def _subject_for(get_connection, result_type, info, attempt_id):
    """The ready e-mail's subject. Never raises: the slot is already reserved, so any failure keeps the old subject."""
    try:
        if result_type != 'lifting':
            return OLD_SUBJECT
        numbers = _lookup_numbers(get_connection, attempt_id)
        if numbers is None:
            return OLD_SUBJECT
        from toms_gym.routes.competition_routes import _mode_and_rules, _parse_metadata
        mode, _rules = _mode_and_rules(_parse_metadata(numbers["description"]))
        is_club = mode == 'consistency'
        args = (numbers["lift_type"], numbers["total_reps"], numbers["plank_s"], is_club)
        if build_subject(*args) == OLD_SUBJECT:
            return OLD_SUBJECT
        standing = None
        if is_club and numbers["competition_id"]:
            standing = _club_standing(get_connection, numbers["competition_id"], info["user_id"])
        return build_subject(*args, standing=standing)
    except Exception as e:
        logger.warning(f"Analysis-ready subject fell back for {result_type} {attempt_id}: {e}")
        return OLD_SUBJECT


def _build_result_url(result_type, info, attempt_id):
    base = _get_frontend_base()
    if result_type == 'bowling':
        return f"{base}/bowling/result/{attempt_id}"
    # lifting
    competition_id = info.get("competition_id")
    user_id = info.get("user_id")
    if competition_id and user_id:
        return f"{base}/challenges/{competition_id}/participants/{user_id}/video/{attempt_id}"
    return f"{base}/challenges"


def _send_email(to_email, subject, body, header_value=_NOTIFY_HEADER_VALUE):
    """Send one plain-text notice. Returns False without credentials; raises on SMTP failure."""
    from email.mime.text import MIMEText
    from email.mime.multipart import MIMEMultipart
    from email.utils import formataddr
    import smtplib

    if not EMAIL_USERNAME or not EMAIL_PASSWORD:
        logger.warning(f"Cannot send {header_value} email: SMTP credentials not configured")
        return False

    msg = MIMEMultipart()
    msg['From'] = formataddr((SENDER_NAME, EMAIL_USERNAME))
    msg['To'] = to_email
    msg['Subject'] = subject
    msg[_NOTIFY_HEADER_KEY] = header_value
    msg['Auto-Submitted'] = 'auto-generated'
    msg.attach(MIMEText(body, 'plain'))

    with smtplib.SMTP(EMAIL_SMTP_SERVER, EMAIL_SMTP_PORT) as server:
        server.starttls()
        server.login(EMAIL_USERNAME, EMAIL_PASSWORD)
        server.send_message(msg)
    return True


def _send_ready_email(to_email, result_type, link, subject=OLD_SUBJECT):
    """Send the 'analysis is ready' email. Raises on SMTP failure (caller isolates)."""
    label = "bowling" if result_type == 'bowling' else "lift"
    body = f"""Your {label} analysis is ready!

View your results here:
{link}

Thanks for using Tom's Gym.

—
You're receiving this because you uploaded a video for analysis. To stop
these emails, reply with "unsubscribe" and we'll take you off the list.
"""
    if not _send_email(to_email, subject, body):
        logger.warning("Cannot send analysis-ready email: SMTP credentials not configured")
        return

    logger.info(f"Analysis-ready email sent to {to_email} ({result_type})")


def notify_analysis_complete(get_connection, result_type, attempt_id):
    """Best-effort: email the uploader a short link to their completed analysis.

    result_type: 'lifting' | 'bowling'. NEVER raises — analysis completion must
    proceed normally even when SMTP or the DB lookup fails.
    """
    try:
        if not ANALYSIS_NOTIFY_ENABLED:
            return

        info = _lookup_uploader(get_connection, attempt_id)
        if info is None:
            logger.info(f"Analysis-ready email skipped: no uploader for {result_type} {attempt_id}")
            return

        if info["is_test"]:
            logger.info(f"Analysis-ready email skipped: test user ({result_type} {attempt_id})")
            return

        email = info["email"]
        if _is_bot_or_undeliverable(email):
            logger.info(f"Analysis-ready email skipped: no/undeliverable email ({result_type} {attempt_id})")
            return

        # Idempotency: claim the slot before sending so a re-run can't double-send.
        if not _reserve_notification(get_connection, result_type, attempt_id, email):
            logger.info(f"Analysis-ready email already sent for {result_type} {attempt_id}")
            return

        result_url = _build_result_url(result_type, info, attempt_id)
        short_code = _create_short_link(get_connection, result_url)
        link = f"{_get_frontend_base()}/s/{short_code}" if short_code else result_url

        subject = _subject_for(get_connection, result_type, info, attempt_id)
        _send_ready_email(email, result_type, link, subject=subject)

    except Exception as e:
        # Guard: analysis completion must never fail on email trouble.
        logger.warning(f"Analysis-ready email failed for {result_type} {attempt_id}: {e}")


VIDEO_DELETED_RESULT_TYPE = 'video-deleted'


def _lookup_video_deleted_at(get_connection, attempt_id):
    session = get_connection()
    try:
        return session.execute(
            sqlalchemy.text('SELECT video_deleted_at FROM "Attempt" WHERE id = :attempt_id'),
            {"attempt_id": attempt_id},
        ).scalar()
    finally:
        session.close()


def _format_utc(moment):
    import datetime as dt
    if getattr(moment, 'tzinfo', None) is not None:
        moment = moment.astimezone(dt.timezone.utc)
    return moment.strftime('%Y-%m-%d %H:%M UTC')


def _send_video_deleted_email(to_email, attempt_id, deleted_at, link):
    """Send the 'video was deleted' email. Returns False without credentials; raises on SMTP failure."""
    from email.mime.text import MIMEText
    from email.mime.multipart import MIMEMultipart
    import smtplib

    if not EMAIL_USERNAME or not EMAIL_PASSWORD:
        logger.warning("Cannot send video-deleted email: SMTP credentials not configured")
        return False

    msg = MIMEMultipart()
    msg['From'] = EMAIL_USERNAME
    msg['To'] = to_email
    msg['Subject'] = "Your Tom's Gym video was deleted"
    msg[_NOTIFY_HEADER_KEY] = VIDEO_DELETED_RESULT_TYPE
    msg['Auto-Submitted'] = 'auto-generated'

    body = f"""Your video has been deleted.

We analysed your video, then permanently deleted it and its annotated
copies and clips from our storage at {_format_utc(deleted_at)}, because
you chose not to keep it when you uploaded it.

Your results (score, reps and time) are kept. View them here:
{link}

Thanks for using Tom's Gym.

—
You're receiving this because you uploaded a video for analysis. To stop
these emails, reply with "unsubscribe" and we'll take you off the list.
"""
    msg.attach(MIMEText(body, 'plain'))

    with smtplib.SMTP(EMAIL_SMTP_SERVER, EMAIL_SMTP_PORT) as server:
        server.starttls()
        server.login(EMAIL_USERNAME, EMAIL_PASSWORD)
        server.send_message(msg)

    logger.info(f"Video-deleted email sent to {to_email} (attempt {attempt_id})")
    return True


def _release_notification(get_connection, result_type, attempt_id):
    """Drop an unsent reservation so a later retry can deliver it."""
    session = get_connection()
    try:
        session.execute(
            sqlalchemy.text("""
                DELETE FROM "AnalysisNotification"
                WHERE result_type = :result_type AND attempt_id = :attempt_id
            """),
            {"result_type": result_type, "attempt_id": attempt_id},
        )
        session.commit()
    finally:
        session.close()


def notify_video_deleted(get_connection, attempt_id):
    """Best-effort: tell the uploader their video was deleted. NEVER raises.

    Sends only when Attempt.video_deleted_at is set (deletion confirmed).
    """
    try:
        if not ANALYSIS_NOTIFY_ENABLED:
            return

        info = _lookup_uploader(get_connection, attempt_id)
        if info is None:
            logger.info(f"Video-deleted email skipped: no uploader for attempt {attempt_id}")
            return
        if info["is_test"]:
            logger.info(f"Video-deleted email skipped: test user (attempt {attempt_id})")
            return
        email = info["email"]
        if _is_bot_or_undeliverable(email):
            logger.info(f"Video-deleted email skipped: no/undeliverable email (attempt {attempt_id})")
            return

        deleted_at = _lookup_video_deleted_at(get_connection, attempt_id)
        if deleted_at is None:
            logger.info(f"Video-deleted email skipped: deletion not confirmed (attempt {attempt_id})")
            return

        if not _reserve_notification(get_connection, VIDEO_DELETED_RESULT_TYPE, attempt_id, email):
            logger.info(f"Video-deleted email already sent for attempt {attempt_id}")
            return

        result_url = _build_result_url('lifting', info, attempt_id)
        short_code = _create_short_link(get_connection, result_url)
        link = f"{_get_frontend_base()}/s/{short_code}" if short_code else result_url

        sent = False
        try:
            sent = _send_video_deleted_email(email, attempt_id, deleted_at, link)
        finally:
            if not sent:
                _release_notification(get_connection, VIDEO_DELETED_RESULT_TYPE, attempt_id)

    except Exception as e:
        logger.warning(f"Video-deleted email failed for attempt {attempt_id}: {e}")


RECOUNT_DECIDED_RESULT_TYPE = 'recount-decided'


def _send_recount_notice(get_connection, result_type, attempt_id, to_email, subject, text):
    """Ledger-reserved, best-effort recount email; skipped for test claimants and undeliverable addresses."""
    try:
        if not ANALYSIS_NOTIFY_ENABLED:
            return
        info = _lookup_uploader(get_connection, attempt_id)
        if info is None or info["is_test"]:
            logger.info(f"{result_type} email skipped: no uploader or test user (attempt {attempt_id})")
            return
        to_email = to_email or info["email"]
        if _is_bot_or_undeliverable(to_email):
            logger.info(f"{result_type} email skipped: undeliverable address (attempt {attempt_id})")
            return
        if not _reserve_notification(get_connection, result_type, attempt_id, to_email):
            logger.info(f"{result_type} email already sent for attempt {attempt_id}")
            return
        result_url = _build_result_url('lifting', info, attempt_id)
        short_code = _create_short_link(get_connection, result_url)
        link = f"{_get_frontend_base()}/s/{short_code}" if short_code else result_url
        body = f"""{text}

Open: {link}

Thanks for using Tom's Gym.
"""
        sent = False
        try:
            sent = _send_email(to_email, subject, body, result_type)
        finally:
            if not sent:
                _release_notification(get_connection, result_type, attempt_id)
        if sent:
            logger.info(f"{result_type} email sent (attempt {attempt_id})")
    except Exception as e:
        logger.warning(f"{result_type} email failed for attempt {attempt_id}: {e}")


def notify_recount_decided(get_connection, attempt_id, text):
    """Tell the athlete their recount was checked. NEVER raises."""
    _send_recount_notice(get_connection, RECOUNT_DECIDED_RESULT_TYPE, attempt_id, None,
                         "Your Tom's Gym recount was checked", text)

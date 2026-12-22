"""Second opinion on a lift analysis: pure rules for recount requests.

Design: docs/superpowers/specs/2026-12-13-second-opinion-design.md. Everything here except
recount_lock_status is DB-free.
"""
from __future__ import annotations

import logging
import math
import os
import re
import statistics
import uuid
from decimal import Decimal
from typing import Any, List, Mapping, Optional, Tuple

logger = logging.getLogger(__name__)

ASK_WINDOW_DAYS = 7
DECIDE_DAYS = 7
READER_TIMEOUT_MINUTES = 30
MAX_OPEN_PER_CLAIMANT = 3
MAX_OPEN_TOTAL = 25
NOTE_MAX = 280
REPS_MAX = 500
HOLD_MAX_S = 1800
QUIET_GAP_FACTOR = 2.5
READER_LIFT_TYPES = frozenset({"Pushup", "Situp", "Plank", "Squat"})
STATUSES = ("open", "accepted", "kept", "unverifiable", "reverted", "void")
DECIDED = ("accepted", "kept", "reverted")
NOT_RECOUNTABLE = frozenset({"Auto", "Bowling"})
ADMIN_EMAIL_ENV = "RECOUNT_ADMIN_EMAIL"
SYSTEM_VOID_REASONS = frozenset({
    "reader_off", "dispatch_off", "enqueue_failed", "reader_failed", "reader_other_lift", "reader_bad_count",
    "reader_timeout", "claim_below_first", "challenge_ended", "result_changed",
})
REREAD = "reread"


def admin_email() -> Optional[str]:
    value = os.environ.get(ADMIN_EMAIL_ENV, "").strip()
    return value or None


def claimant_is_admin(email, admin) -> bool:
    """The disclosure flag: the claimant's email equals RECOUNT_ADMIN_EMAIL, case-insensitively."""
    if not isinstance(email, str) or not isinstance(admin, str) or not email.strip() or not admin.strip():
        return False
    return email.strip().lower() == admin.strip().lower()


def metric_for(lift_type, report) -> Optional[str]:
    """'hold_s' for a plank, 'reps' for a rep lift whose report has total_reps, else None."""
    if not isinstance(lift_type, str) or lift_type in NOT_RECOUNTABLE:
        return None
    report = report if isinstance(report, dict) else {}
    if lift_type == "Plank":
        return "hold_s" if report.get("total_in_plank_s") is not None else None
    return "reps" if report.get("total_reps") is not None else None


def report_field(metric) -> str:
    return "total_in_plank_s" if metric == "hold_s" else "total_reps"


def to_number(value, metric):
    """JSON number for a stored value: int for reps, float for seconds, None for None."""
    if value is None:
        return None
    if metric == "reps":
        return int(round(float(value)))
    return round(float(value), 2)


def machine_value(report, metric):
    report = report if isinstance(report, dict) else {}
    raw = report.get(report_field(metric))
    try:
        return to_number(raw, metric)
    except (TypeError, ValueError):
        return None


def parse_value(metric, raw) -> Tuple[Any, Optional[str]]:
    """(value, None) or (None, 'bad_value'). Reps: integer 0..500. Seconds: 0..1800, one decimal."""
    if isinstance(raw, bool) or not isinstance(raw, (int, float, Decimal)):
        return None, "bad_value"
    value = float(raw)
    if not math.isfinite(value) or value < 0:
        return None, "bad_value"
    if metric == "reps":
        if not value.is_integer() or value > REPS_MAX:
            return None, "bad_value"
        return int(value), None
    if value > HOLD_MAX_S or abs(value * 10 - round(value * 10)) > 1e-6:
        return None, "bad_value"
    return round(value, 1), None


def parse_note(raw) -> Tuple[Optional[str], Optional[str]]:
    if raw is None:
        return None, None
    if not isinstance(raw, str):
        return None, "bad_value"
    note = raw.strip()
    if len(note) > NOTE_MAX:
        return None, "bad_value"
    return (note or None), None


def within_tolerance(metric, value, machine) -> bool:
    """A claim this close to the machine's number would change nothing."""
    if metric == "reps":
        return abs(float(value) - float(machine)) <= 1
    return (abs(float(value) - float(machine)) <= 1.0
            and math.floor(float(value) / 10) == math.floor(float(machine) / 10))


def clamp_applied(reviewer, machine, claimed):
    lo, hi = min(machine, claimed), max(machine, claimed)
    return max(lo, min(hi, reviewer))


def is_lapsed(status, decide_by, now) -> bool:
    return status == "open" and decide_by is not None and now > decide_by


def lock_status(status, decide_by, now) -> Optional[str]:
    """'open' or 'accepted' when this row blocks a re-run, else None."""
    if status == "accepted":
        return "accepted"
    if status == "open" and not is_lapsed(status, decide_by, now):
        return "open"
    return None


def ask_refusal(ctx: Mapping) -> Optional[Tuple[int, dict]]:
    """First refusal for an ask, in the design's order, or None. ctx holds what the route read."""
    if not ctx.get("admin_email"):
        return 503, {"error": "not_configured"}
    if not ctx.get("found"):
        return 404, {"error": "not_found"}
    user_id = ctx.get("user_id")
    if not user_id:
        return 400, {"error": "user_id_required"}
    if not same_id(user_id, ctx.get("owner_id")):
        return 403, {"error": "not_owner"}
    metric = ctx.get("metric")
    if (ctx.get("processing_status") != "completed" or ctx.get("lift_type") in NOT_RECOUNTABLE
            or metric is None or ctx.get("machine_value") is None):
        return 409, {"error": "not_ready"}
    if ctx.get("video_missing"):
        return 409, {"error": "no_video"}
    if ctx.get("challenge_ended"):
        return 409, {"error": "challenge_ended"}
    if ctx.get("too_late"):
        return 409, {"error": "too_late"}
    if ctx.get("has_live_row"):
        return 409, {"error": "already_asked"}
    if ctx.get("value_error") or ctx.get("note_error"):
        return 400, {"error": "bad_value"}
    if float(ctx["value"]) < shown_value(metric, ctx["machine_value"]):
        return 422, {"error": "claim_below_first", "machine_value": ctx["machine_value"]}
    if within_tolerance(metric, ctx["value"], ctx["machine_value"]):
        return 422, {"error": "within_tolerance", "machine_value": ctx["machine_value"]}
    if ctx.get("claimant_open", 0) >= MAX_OPEN_PER_CLAIMANT:
        return 429, {"error": "rate_limited", "scope": "claimant"}
    if ctx.get("total_open", 0) >= MAX_OPEN_TOTAL:
        return 429, {"error": "rate_limited", "scope": "overall"}
    return None


def shown_value(metric, machine) -> float:
    """The first count as the page and the sheet show it: a hold to one decimal, reps as stored."""
    return round(float(machine), 1) if metric == "hold_s" else float(machine)


def same_id(user_id, owner_id) -> bool:
    """The owner check: equal UUIDs in any case; never true for a missing owner."""
    if owner_id is None or user_id is None:
        return False
    try:
        return uuid.UUID(str(user_id)) == uuid.UUID(str(owner_id))
    except ValueError:
        return str(user_id) == str(owner_id)


def recount_eligible(*, processing_status, lift_type, report, video_deleted, delete_flag,
                     within_window, challenge_ended, has_live_row, video_present) -> bool:
    return (processing_status == "completed"
            and metric_for(lift_type, report) is not None
            and bool(video_present) and not video_deleted and not delete_flag
            and bool(within_window) and not challenge_ended and not has_live_row)


def _iso(value):
    if value is None:
        return None
    return value.isoformat() if hasattr(value, "isoformat") else str(value)


def _get(row, key):
    if isinstance(row, Mapping):
        return row.get(key)
    return getattr(row, key, None)


def system_void(row) -> bool:
    """A void the system closed (the athlete may ask again), not one the admin typed a reason for."""
    return _get(row, "status") == "void" and _get(row, "void_reason") in SYSTEM_VOID_REASONS


def revealed(row) -> bool:
    """Claim and reader may be shown to anyone: own request, admin already counted, or decided."""
    return bool(_get(row, "claimant_is_admin")) or _get(row, "reviewer_value") is not None \
        or _get(row, "status") in DECIDED


def reader_view(row, video_deleted):
    metric = _get(row, "metric")
    return {
        "status": _get(row, "reader_status"),
        "value": to_number(_get(row, "reader_value"), metric),
        "annotated_video_url": None if video_deleted else _get(row, "reader_annotated_video_url"),
    }


def recount_view(row, *, now, view="public", video_deleted=False, claimant_name=None) -> Optional[dict]:
    """The recount object for 'public', 'owner' or 'admin'. None when the view shows nothing."""
    if row is None:
        return None
    if _get(row, "status") == "void" and not (view == "admin" or view == "owner" and system_void(row)):
        return None
    status = _get(row, "status")
    metric = _get(row, "metric")
    lapsed = is_lapsed(status, _get(row, "decide_by"), now)
    if view == "public" and (status == "unverifiable" or lapsed):
        return None
    own = bool(_get(row, "claimant_is_admin"))
    out = {
        "id": str(_get(row, "id")),
        "attempt_id": str(_get(row, "attempt_id")),
        "metric": metric,
        "status": status,
        "lapsed": lapsed,
        "machine_value": to_number(_get(row, "machine_value"), metric),
        "final_value": to_number(_get(row, "final_value"), metric),
        "own": own,
        "decide_by": _iso(_get(row, "decide_by")),
        "created_at": _iso(_get(row, "created_at")),
        "decided_at": _iso(_get(row, "decided_at")),
        "decided_by": _get(row, "decided_by"),
    }
    if own:
        out["claimant_name"] = claimant_name
    show = view in ("owner", "admin") or revealed(row)
    if show:
        out["claimed_value"] = to_number(_get(row, "claimed_value"), metric)
        out["reader"] = reader_view(row, video_deleted)
    if view in ("owner", "admin") and show:
        out["note"] = _get(row, "note")
    if status == "void":
        out["void_reason"] = _get(row, "void_reason")
    if view == "admin":
        out["reader_reason"] = _get(row, "reader_reason")
        reviewer = to_number(_get(row, "reviewer_value"), metric)
        out["reviewer_value"] = reviewer
        out["reopened_at"] = _iso(_get(row, "reopened_at"))
        out["reverted_at"] = _iso(_get(row, "reverted_at"))
        out["void_reason"] = _get(row, "void_reason")
        out["reader_error"] = _get(row, "reader_error")
        if status == "open" and reviewer is not None and show:
            out["will_apply"] = to_number(clamp_applied(
                reviewer, out["machine_value"], out["claimed_value"]), metric)
    return out


def quiet_gaps(rep_metrics) -> List[List[float]]:
    """Intervals between consecutive rep peaks longer than 2.5x the median interval (reviewer hint)."""
    peaks = []
    for rep in rep_metrics if isinstance(rep_metrics, list) else []:
        value = rep.get("peak_s") if isinstance(rep, dict) else None
        if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
            peaks.append(float(value))
    peaks.sort()
    if len(peaks) < 3:
        return []
    intervals = [b - a for a, b in zip(peaks, peaks[1:])]
    median = statistics.median(intervals)
    if median <= 0:
        return []
    return [[round(a, 1), round(b, 1)] for a, b in zip(peaks, peaks[1:])
            if b - a > QUIET_GAP_FACTOR * median]


def finished_week(metadata, attempt_created_at, now) -> bool:
    """True when a consistency board's attempt belongs to a week before the current one."""
    from toms_gym.services.consistency import fill_rules, week_of
    if not isinstance(metadata, dict) or metadata.get("mode") != "consistency":
        return False
    rules = fill_rules(metadata.get("rules"))
    attempt_week = week_of(attempt_created_at, rules)
    current = week_of(now, rules)
    return attempt_week is not None and current is not None and attempt_week < current


def reader_lifts(env=None) -> frozenset:
    """The lift types the second engine is trusted on (13.9): SECOND_READER_LIFTS, else every lift it measures.

    The env value is split on commas, semicolons or spaces (deploy.py joins its env list with commas).
    """
    env = os.environ if env is None else env
    raw = (env.get("SECOND_READER_LIFTS") or "").strip()
    if not raw:
        return READER_LIFT_TYPES
    named = {part.strip().lower() for part in re.split(r"[\s,;]+", raw) if part.strip()}
    return frozenset(t for t in READER_LIFT_TYPES if t.lower() in named)


def reader_offer(*, lift_type, video_available, env=None) -> Tuple[str, Optional[str]]:
    """('queued', None) when the second engine should read this clip, else ('not_offered', reason).

    The reader behind SECOND_READER_URL reads every eligible result, whichever engine revision stored it.
    """
    env = os.environ if env is None else env
    if not (env.get("SECOND_READER_URL") or "").strip():
        return "not_offered", "disabled"
    if lift_type not in reader_lifts(env):
        return "not_offered", "lift_not_measured"
    if not video_available:
        return "not_offered", "video_unavailable"
    return "queued", None


def ask_outcome(*, lift_type, video_gone, video_url, reader_on, dispatch_on, env=None) -> Tuple[str, str, Optional[str]]:
    """(row status, reader_status, reason) for an ask that passed every refusal (design 13.3).

    'unverifiable' when the video is gone or to be deleted or the lift is not one the reader is trusted on (13.9);
    'void' when the reader cannot be queued now (the athlete may ask again); else 'open' with the reader queued.
    """
    if video_gone or not video_url:
        return "unverifiable", "not_offered", "video_unavailable"
    if lift_type not in reader_lifts(env):
        return "unverifiable", "not_offered", "lift_not_measured"
    if not reader_on:
        return "void", "not_offered", "reader_off"
    if not dispatch_on:
        return "void", "not_offered", "dispatch_off"
    return "open", "queued", None


def answered_unverifiable(*, lift_type, video_available, env=None) -> bool:
    """True when an ask now would be answered 'unverifiable' at once, with no reader call, using up the request."""
    return ask_outcome(lift_type=lift_type, video_gone=not video_available, video_url="v" if video_available else None,
                       reader_on=True, dispatch_on=True, env=env)[0] == "unverifiable"


def reader_request(*, video_url, attempt_id, first_report, lift_type, board_lift_types, video_rotation):
    """The engine request the second reader was measured on."""
    from toms_gym.integrations.lifting_processor import _normalize_lift_type
    from toms_gym.services.lift_type_auto import engine_candidates
    payload = {"video_url": video_url, "attempt_id": f"{attempt_id}/opinion2"}
    if isinstance(first_report, dict) and first_report.get("lift_type_scores") is not None:
        payload["lift_type"] = "auto"
        payload["candidates"] = engine_candidates(board_lift_types)
    else:
        payload["lift_type"] = _normalize_lift_type(lift_type)
    if video_rotation is not None:
        payload["video_rotation"] = video_rotation
    return payload


def engine_decision(metric, machine, claimed, reader):
    """('accept', applied), ('keep', machine) or ('refer', None) for the second engine's count; None without one.

    'refer' is a claim below the first count: the engine never lowers a score.

    applied is the engine's count held between the first count and the claim; it is accepted only when it
    differs from the first count by more than the ask's tolerance.
    """
    if reader is None:
        return None
    if float(claimed) < float(machine):
        return "refer", None
    applied = to_number(clamp_applied(float(reader), float(machine), float(claimed)), metric)
    if within_tolerance(metric, applied, machine):
        return "keep", to_number(machine, metric)
    return "accept", applied


def engine_count(raw, metric) -> Tuple[Any, Optional[str]]:
    """(value, None) for a usable engine count, else (None, reason). Never raises."""
    if raw is None:
        return None, "no count in the engine's report"
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        return None, f"engine count is not a number: {type(raw).__name__}"
    value = float(raw)
    top = REPS_MAX if metric == "reps" else HOLD_MAX_S
    if not math.isfinite(value) or value < 0 or value > top:
        return None, f"engine count out of range: {raw}"
    return to_number(value, metric), None


def engine_lift_mismatch(report, attempt_lift_type) -> Optional[str]:
    """The engine's lift type when its report names one other than the attempt's, else None."""
    from toms_gym.integrations.lifting_processor import _normalize_lift_type
    named = report.get("lift_type") if isinstance(report, dict) else None
    if not isinstance(named, str) or not named.strip() or not attempt_lift_type:
        return None
    if named.strip().lower() == _normalize_lift_type(attempt_lift_type):
        return None
    return named.strip()


def provenance(*, recount_id, metric, first_value, final_value, own, at, by="admin", revision=None) -> dict:
    out = {"recount_id": str(recount_id), "first_value": to_number(first_value, metric),
           "final_value": to_number(final_value, metric), "metric": metric,
           "by": by, "own": bool(own) and by == "admin", "at": at}
    if by == "second_engine":
        out["revision"] = revision
    return out


def format_value(value, metric) -> str:
    if metric == "hold_s":
        return f"{float(value):g} s"
    return str(int(round(float(value))))


def void_line(metric, machine, can_ask=True) -> str:
    """What the athlete reads when a request closed without a reading (13.3)."""
    line = f"We couldn't re-check this one right now. {format_value(machine, metric)} stands."
    return f"{line} You can ask again." if can_ask else line


_ASK_AGAIN_SQL = """
    SELECT a.video_url IS NOT NULL AND a.video_deleted_at IS NULL AND NOT COALESCE(a.delete_video_after_analysis, false)
           AND a.created_at >= now() - make_interval(days => :ask_days)
           AND NOT (c.end_date IS NOT NULL AND c.end_date < now()) AS can_ask
    FROM "Attempt" a
    JOIN "UserCompetition" uc ON uc.id = a.user_competition_id
    JOIN "Competition" c ON c.id = uc.competition_id
    WHERE a.id = :id
"""


def can_ask_again(get_connection, attempt_id) -> bool:
    """Whether the athlete may still ask on this attempt (video kept, inside 7 days, challenge running). Never raises."""
    import sqlalchemy
    session = None
    try:
        session = get_connection()
        value = session.execute(sqlalchemy.text(_ASK_AGAIN_SQL),
                                {"id": str(attempt_id), "ask_days": ASK_WINDOW_DAYS}).scalar()
        return bool(value)
    except Exception as e:
        logger.warning(f"RECOUNT_ASK_AGAIN_CHECK_FAILED attempt={attempt_id} {type(e).__name__}: {e}")
        return True
    finally:
        if session is not None:
            session.close()


def void_reason_for(outcome_error, count_error, lift_mismatch) -> str:
    if lift_mismatch:
        return "reader_other_lift"
    if outcome_error:
        return "reader_failed"
    return "reader_bad_count" if count_error else "reader_failed"


def decided_email_text(status, metric, machine, final, by="admin", reader=None) -> str:
    if by == "second_engine":
        counted = f"Second engine counted {format_value(reader, metric)}"
        if status == "accepted":
            return f"{counted}: {format_value(final, metric)} now counts (first count {format_value(machine, metric)})."
        return f"{counted}: {format_value(machine, metric)} stands."
    if status == "accepted":
        return (f"Your recount was checked: {format_value(final, metric)} now counts "
                f"(first count {format_value(machine, metric)}).")
    return f"Your recount was checked: {format_value(machine, metric)} stands."


_LOCK_SQL = """
    SELECT status FROM "Recount"
    WHERE attempt_id = :attempt_id
      AND ((status = 'open' AND now() <= decide_by) OR status = 'accepted')
    LIMIT 1
"""


def recount_lock_status(session, attempt_id) -> Optional[str]:
    """'open' | 'accepted' when a recount locks this attempt's result, else None.

    Runs in a savepoint so a missing Recount table (migration 023 not applied) reads as unlocked
    without dropping the caller's Attempt row lock.
    """
    import sqlalchemy
    try:
        with session.begin_nested():
            status = session.execute(sqlalchemy.text(_LOCK_SQL), {"attempt_id": attempt_id}).scalar()
    except sqlalchemy.exc.DBAPIError as e:
        if "42P01" not in str(e) and 'relation "Recount" does not exist' not in str(e):
            raise
        logger.warning(f"RECOUNT_TABLE_MISSING attempt={attempt_id}")
        return None
    return status if status in ("open", "accepted") else None


_CLOSE_TIMED_OUT_SQL = """
    UPDATE "Recount"
    SET status = 'void',
        void_reason = CASE WHEN reader_status IN ('queued', 'processing') THEN 'reader_timeout'
                           WHEN COALESCE(reader_status, 'not_offered') = 'not_offered' THEN 'reader_off'
                           ELSE 'reader_failed' END,
        reader_error = COALESCE(reader_error, CASE WHEN reader_status IN ('queued', 'processing')
                                                   THEN 'no reading 30 minutes after the ask'
                                                   ELSE 'left open by an earlier version' END),
        updated_at = now()
    WHERE status = 'open'
      AND ((reader_status IN ('queued', 'processing') AND now() > decide_by)
           OR (reopened_at IS NULL AND COALESCE(reader_status, 'not_offered') NOT IN ('queued', 'processing')))
      {attempt}
    RETURNING id, attempt_id, metric, machine_value
"""

_RELEASE_LOST_REREAD_SQL = """
    UPDATE "Recount"
    SET reader_status = 'completed', reader_error = 'reread lost: no reading 30 minutes after it was queued',
        updated_at = now()
    WHERE status = 'kept' AND reader_reason = :reread AND reader_status IN ('queued', 'processing')
      AND updated_at < now() - make_interval(mins => :mins) {attempt}
"""


def close_timed_out(session, attempt_id=None) -> list:
    """Closes as void every open request nothing will decide (13.3), and releases a lost re-read.

    Voided: a reader that has not finished by decide_by (reader_timeout), and a row an earlier version left open
    with no reader running and no admin reopen (reader_off / reader_failed). An admin-reopened row is never
    touched. A kept row whose re-read has had no answer for 30 minutes goes back to its earlier reading, so it can
    be reopened or re-read again. Idempotent. Runs in a savepoint so a missing Recount table closes nothing. The
    caller commits, then passes the rows to email_closed.
    """
    import sqlalchemy
    scope = "AND attempt_id = :attempt_id" if attempt_id else ""
    params = {"attempt_id": attempt_id} if attempt_id else {}
    try:
        with session.begin_nested():
            rows = session.execute(sqlalchemy.text(_CLOSE_TIMED_OUT_SQL.format(attempt=scope)), params).fetchall()
            session.execute(sqlalchemy.text(_RELEASE_LOST_REREAD_SQL.format(attempt=scope)),
                            {**params, "reread": REREAD, "mins": READER_TIMEOUT_MINUTES})
    except sqlalchemy.exc.DBAPIError as e:
        if "42P01" not in str(e) and 'relation "Recount" does not exist' not in str(e):
            raise
        return []
    for row in rows:
        logger.info(f"RECOUNT_READER_TIMEOUT recount={row.id} attempt={row.attempt_id}")
    return [{"attempt_id": str(r.attempt_id), "metric": r.metric, "machine_value": r.machine_value} for r in rows]


def email_closed(get_connection, closed) -> None:
    from toms_gym.integrations.analysis_notify import notify_recount_decided
    for row in closed or []:
        notify_recount_decided(get_connection, row["attempt_id"],
                               void_line(row["metric"], to_number(row["machine_value"], row["metric"]),
                                         can_ask_again(get_connection, row["attempt_id"])))


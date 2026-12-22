"""The 100 Club's Monday sheet for one closed week — pure, DB-free.

Built from the consistency board's own rows and block. Only members who met the
week are named; everyone else who was in is a count. There is no viewer here:
the sheet is the same for everyone who sees or shares it.
"""
from __future__ import annotations

from datetime import date
from typing import List, Optional

_WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


def first_word(name) -> str:
    words = (name or "").split()
    return words[0] if words else "Someone"


def _week(row, week) -> Optional[dict]:
    return next((w for w in row.get("weeks") or [] if w.get("index") == week), None)


def first_week(row) -> Optional[int]:
    """Week of the member's first scored upload; 1 after warm-up lifts; None with no history."""
    dates = [h.get("date") for h in row.get("history") or [] if h.get("date")]
    if not dates:
        return None
    if (row.get("warmup_lifts") or 0) > 0:
        return 1
    first = min(dates)
    starts = [w for w in row.get("weeks") or [] if w.get("start") and w["start"] <= first]
    return max(starts, key=lambda w: w["start"])["index"] if starts else None


def _met_on(row, wk) -> Optional[str]:
    """Local date on which the cumulative banked score inside the week first reached its quota."""
    start = date.fromisoformat(wk["start"])
    total = 0
    for h in sorted(row.get("history") or [], key=lambda h: h.get("date") or ""):
        d = h.get("date")
        if not d or not 0 <= (date.fromisoformat(d) - start).days < 7:
            continue
        total += h.get("score") or 0
        if total >= wk["quota"]:
            return d
    return None


def build_week_sheet(rows: List[dict], block: dict, week) -> Optional[dict]:
    """The sheet for closed week ``week``, or None when that week has not closed."""
    status = (block or {}).get("status")
    weeks_total = block.get("weeks_total") if block else None
    week_index = block.get("week_index") if block else None
    if status not in ("live", "ended") or not isinstance(weeks_total, int):
        return None
    if isinstance(week, bool) or not isinstance(week, int) or week < 1 or week > weeks_total:
        return None
    if status == "live" and week >= week_index:
        return None

    ended = status == "ended"
    turn = weeks_total + 1 if ended else week_index
    met, others_in, pending = [], 0, 0
    for row in rows or []:
        wk = _week(row, week)
        if wk is None:
            continue
        pending += wk.get("pending") or 0
        if wk.get("met"):
            on = _met_on(row, wk)
            met.append({
                "user_id": row.get("user_id"),
                "name": first_word(row.get("name")),
                "lifts": wk.get("lifts"),
                "quota": wk.get("quota"),
                "met_day": _WEEKDAYS[date.fromisoformat(on).weekday()] if on else None,
                "first_week": first_week(row) == week,
                "_on": on or "9999-99-99",
            })
        elif (wk.get("lifts") or 0) > 0:
            others_in += 1

    met.sort(key=lambda m: (m["_on"], -(m["lifts"] or 0)))
    for m in met:
        m.pop("_on")
    return {
        "week": week,
        "weeks_total": weeks_total,
        "final": not ended and turn == weeks_total,
        "ended": ended,
        "past": week < turn - 1,
        "met": met,
        "others_in": others_in,
        "pending": pending,
    }

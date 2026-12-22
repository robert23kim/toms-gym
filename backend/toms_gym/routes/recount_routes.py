"""Admin decisions on recount requests (X-Admin-Token). Design: docs/superpowers/specs/2026-12-13-second-opinion-design.md."""
import datetime
import json
import logging
import uuid

import sqlalchemy
from flask import Blueprint, request

from toms_gym.db import get_db_connection
from toms_gym.services import recount as rc

recount_bp = Blueprint('recount', __name__)
logger = logging.getLogger(__name__)

LIST_LIMIT_MAX = 100

_ADMIN_ROWS_SQL = """
    SELECT r.*, now() AS db_now,
           a.lift_type, a.created_at AS attempt_created_at, a.video_url, a.video_deleted_at,
           uc.user_id AS athlete_id, uc.competition_id, c.description,
           u.name AS athlete_name, cu.name AS claimant_name
    FROM "Recount" r
    JOIN "Attempt" a ON a.id = r.attempt_id
    JOIN "UserCompetition" uc ON uc.id = a.user_competition_id
    JOIN "Competition" c ON c.id = uc.competition_id
    LEFT JOIN "User" u ON u.id = uc.user_id
    LEFT JOIN "User" cu ON cu.id = r.claimant_user_id
    WHERE {where}
    ORDER BY r.created_at DESC
    LIMIT :limit
"""

_STATUS_FILTERS = {
    "open": "r.status = 'open'",
    "decided": "r.status <> 'open'",
    "not_checked": "r.status IN ('unverifiable', 'void')",
    "all": "true",
}


def _uuid(value):
    try:
        return str(uuid.UUID(str(value)))
    except (ValueError, AttributeError, TypeError):
        return None


def _admin_row(row):
    from toms_gym.routes.competition_routes import _parse_metadata
    row = dict(row)
    video_deleted = row.get("video_deleted_at") is not None
    out = rc.recount_view(row, now=row["db_now"], view="admin", video_deleted=video_deleted,
                          claimant_name=row.get("claimant_name"))
    first = row.get("first_report") if isinstance(row.get("first_report"), dict) else {}
    out.update({
        "athlete_name": row.get("athlete_name"),
        "lift_type": row.get("lift_type"),
        "attempt_created_at": rc._iso(row.get("attempt_created_at")),
        "competition_id": str(row["competition_id"]),
        "result_path": f"/challenges/{row['competition_id']}/participants/{row['athlete_id']}/video/{row['attempt_id']}",
        "video_available": bool(row.get("video_url")) and not video_deleted,
        "week_finished": rc.finished_week(_parse_metadata(row.get("description")),
                                          row.get("attempt_created_at"), row["db_now"]),
        "quiet_gaps": rc.quiet_gaps(first.get("rep_metrics")),
    })
    return out


def _load_admin_rows(session, where, params, limit=1):
    rows = session.execute(sqlalchemy.text(_ADMIN_ROWS_SQL.format(where=where)),
                           {**params, "limit": limit}).mappings().fetchall()
    return [_admin_row(r) for r in rows]


def _admin_guard():
    from toms_gym.routes.ticket_routes import _require_admin
    return _require_admin()


@recount_bp.route('/recounts', methods=['GET'])
def list_recounts():
    denied = _admin_guard()
    if denied:
        return denied
    status = request.args.get("status", "open")
    if status not in _STATUS_FILTERS:
        return {"error": "bad_status"}, 400
    try:
        limit = min(max(int(request.args.get("limit", 50)), 1), LIST_LIMIT_MAX)
    except ValueError:
        return {"error": "bad_limit"}, 400
    where, params = [_STATUS_FILTERS[status]], {}
    if request.args.get("attempt_id"):
        attempt_id = _uuid(request.args.get("attempt_id"))
        if attempt_id is None:
            return {"recounts": []}
        where.append("r.attempt_id = :attempt_id")
        params["attempt_id"] = attempt_id
    session = None
    try:
        session = get_db_connection()
        closed = rc.close_timed_out(session)
        session.commit()
        rc.email_closed(get_db_connection, closed)
        return {"recounts": _load_admin_rows(session, " AND ".join(where), params, limit)}
    except Exception as e:
        logger.error(f"Error listing recounts: {e}")
        return {"error": "server_error"}, 500
    finally:
        if session:
            session.close()


@recount_bp.route('/recounts/<string:recount_id>/count', methods=['POST'])
def store_count(recount_id):
    """The admin's own count from the video, stored once; skips the athlete's tolerance rule."""
    denied = _admin_guard()
    if denied:
        return denied
    recount_id = _uuid(recount_id)
    if recount_id is None:
        return {"error": "not_found"}, 404
    body = request.get_json(silent=True)
    body = body if isinstance(body, dict) else {}
    session = None
    try:
        session = get_db_connection()
        row = session.execute(sqlalchemy.text(
            'SELECT *, now() AS db_now FROM "Recount" WHERE id = :id FOR UPDATE'), {"id": recount_id}
        ).mappings().fetchone()
        if row is None:
            return {"error": "not_found"}, 404
        value, error = rc.parse_value(row["metric"], body.get("value"))
        if error:
            session.rollback()
            return {"error": "bad_value"}, 400
        if row["status"] != "open" or rc.is_lapsed(row["status"], row["decide_by"], row["db_now"]):
            session.rollback()
            return {"error": "not_open"}, 409
        if row["reviewer_value"] is not None:
            session.rollback()
            return {"error": "already_counted"}, 409
        session.execute(sqlalchemy.text("""
            UPDATE "Recount" SET reviewer_value = :value, reviewer_counted_at = now(), updated_at = now()
            WHERE id = :id
        """), {"id": recount_id, "value": value})
        session.commit()
        return _load_admin_rows(session, "r.id = :id", {"id": recount_id})[0]
    except Exception as e:
        if session:
            session.rollback()
        logger.error(f"Error storing recount count: {e}")
        return {"error": "server_error"}, 500
    finally:
        if session:
            session.close()


_LOCK_DECISION_SQL = """
    SELECT a.video_deleted_at, a.created_at AS attempt_created_at,
           uc.user_id AS athlete_id, uc.competition_id, c.description,
           (c.end_date IS NOT NULL AND c.end_date < now()) AS challenge_ended,
           lr.processing_status, lr.report,
           (lr.report IS NOT DISTINCT FROM r.first_report) AS report_unchanged,
           (lr.report->'recount'->>'recount_id') AS report_recount_id,
           now() AS db_now
    FROM "Attempt" a
    JOIN "UserCompetition" uc ON uc.id = a.user_competition_id
    JOIN "Competition" c ON c.id = uc.competition_id
    JOIN "LiftingResult" lr ON lr.attempt_id = a.id
    JOIN "Recount" r ON r.id = :id
    WHERE a.id = :attempt_id
    FOR UPDATE OF lr
"""


def _lock_for_decision(session, recount_id):
    """Locks Attempt, Recount, LiftingResult in that order. (recount, context) or (None, None)."""
    head = session.execute(sqlalchemy.text('SELECT attempt_id FROM "Recount" WHERE id = :id'),
                           {"id": recount_id}).fetchone()
    if head is None:
        return None, None
    attempt_id = str(head.attempt_id)
    session.execute(sqlalchemy.text('SELECT id FROM "Attempt" WHERE id = :id FOR UPDATE'), {"id": attempt_id})
    recount = session.execute(sqlalchemy.text('SELECT * FROM "Recount" WHERE id = :id FOR UPDATE'),
                              {"id": recount_id}).mappings().fetchone()
    ctx = session.execute(sqlalchemy.text(_LOCK_DECISION_SQL),
                          {"id": recount_id, "attempt_id": attempt_id}).mappings().fetchone()
    if recount is None or ctx is None:
        return None, None
    return dict(recount), dict(ctx)


def _athlete_row(session, competition_id, athlete_id):
    from toms_gym.routes.competition_routes import _leaderboard_payload
    payload = _leaderboard_payload(session, str(competition_id))
    for row in (payload or {}).get("rows", []):
        if str(row.get("user_id")) == str(athlete_id):
            return row
    return None


_PATCH_SQL = {
    "reps": """
        UPDATE "LiftingResult"
        SET report = jsonb_set(
                       jsonb_set(report, '{total_reps}', to_jsonb(CAST(:applied AS integer))),
                       '{recount}', CAST(:recount_json AS jsonb))
        WHERE attempt_id = :attempt_id
    """,
    "hold_s": """
        UPDATE "LiftingResult"
        SET report = jsonb_set(
                       jsonb_set(report, '{total_in_plank_s}', to_jsonb(CAST(:applied AS double precision))),
                       '{recount}', CAST(:recount_json AS jsonb))
        WHERE attempt_id = :attempt_id
    """,
}


def _report(session, attempt_id):
    return session.execute(sqlalchemy.text('SELECT report FROM "LiftingResult" WHERE attempt_id = :a'),
                           {"a": attempt_id}).scalar()


def _decided_email(attempt_id, status, metric, machine, final, by="admin", reader=None):
    from toms_gym.integrations.analysis_notify import notify_recount_decided
    notify_recount_decided(get_db_connection, attempt_id,
                           rc.decided_email_text(status, metric, machine, final, by=by, reader=reader))


def _respond(session, recount_id, extra=None, status_code=200):
    out = {"recount": _load_admin_rows(session, "r.id = :id", {"id": recount_id})[0]}
    out.update(extra or {})
    return out, status_code


def apply_refusal(r, ctx, decision):
    """The apply guards, in order, with the locks held: (status_code, body, unverifiable) or None. Writes nothing."""
    if r["status"] != "open":
        return 409, {"error": "not_open"}, False
    if rc.is_lapsed(r["status"], r["decide_by"], ctx["db_now"]):
        return 409, {"error": "lapsed"}, False
    if decision == "keep":
        return None
    if ctx["challenge_ended"]:
        return 409, {"error": "challenge_ended"}, False
    if ctx["video_deleted_at"] is not None:
        return 409, {"error": "video_deleted"}, True
    if ctx["processing_status"] != "completed" or not ctx["report_unchanged"]:
        return 409, {"error": "result_changed"}, False
    return None


def mark_unverifiable(session, recount_id):
    session.execute(sqlalchemy.text("""
        UPDATE "Recount" SET status = 'unverifiable', updated_at = now() WHERE id = :id
    """), {"id": recount_id})


def keep_locked(session, recount_id, *, decided_by, reviewer=None):
    """Records a keep (no report change). The caller commits."""
    session.execute(sqlalchemy.text("""
        UPDATE "Recount"
        SET status = 'kept', final_value = machine_value,
            reviewer_value = COALESCE(CAST(:reviewer AS numeric), reviewer_value),
            reviewer_counted_at = CASE WHEN CAST(:reviewer AS numeric) IS NULL THEN reviewer_counted_at
                                       ELSE COALESCE(reviewer_counted_at, now()) END,
            decided_by = :by, decided_at = now(), updated_at = now()
        WHERE id = :id
    """), {"id": recount_id, "reviewer": reviewer, "by": decided_by})


def accept_locked(session, recount_id, r, ctx, *, applied, reviewer, decided_by, revision=None,
                  confirm=False, dry_run=False, with_board_effect=True):
    """Patches the one number in the report and marks the row accepted, with the locks held.

    Returns {"outcome": 'accepted' | 'dry_run' | 'confirm_needed', "board_effect", "report"}. Commits only on
    'accepted' (then invalidates the champions cache); rolls back otherwise.
    """
    from toms_gym.routes.competition_routes import _parse_metadata, invalidate_champions_cache
    attempt_id = str(r["attempt_id"])
    metric = r["metric"]
    machine = rc.to_number(r["machine_value"], metric)
    finished = False
    if with_board_effect or not confirm:
        finished = rc.finished_week(_parse_metadata(ctx["description"]), ctx["attempt_created_at"], ctx["db_now"])
    before = _athlete_row(session, ctx["competition_id"], ctx["athlete_id"]) if with_board_effect else None
    at = ctx["db_now"].astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    session.execute(sqlalchemy.text(_PATCH_SQL[metric]), {
        "attempt_id": attempt_id, "applied": applied,
        "recount_json": json.dumps(rc.provenance(recount_id=recount_id, metric=metric, first_value=machine,
                                                 final_value=applied, own=r["claimant_is_admin"], at=at,
                                                 by=decided_by, revision=revision)),
    })
    board_effect = None
    if with_board_effect:
        after = _athlete_row(session, ctx["competition_id"], ctx["athlete_id"])
        board_effect = {"finished_week": finished, "before": before, "after": after}
    if dry_run:
        session.rollback()
        return {"outcome": "dry_run", "board_effect": board_effect, "report": None}
    if finished and not confirm:
        session.rollback()
        return {"outcome": "confirm_needed", "board_effect": board_effect, "report": None}
    session.execute(sqlalchemy.text("""
        UPDATE "Recount" SET status = 'accepted', final_value = :applied,
                             reviewer_value = COALESCE(CAST(:reviewer AS numeric), reviewer_value),
                             reviewer_counted_at = CASE WHEN CAST(:reviewer AS numeric) IS NULL THEN reviewer_counted_at
                                                        ELSE COALESCE(reviewer_counted_at, now()) END,
                             decided_by = :by, decided_at = now(), updated_at = now()
        WHERE id = :id
    """), {"id": recount_id, "applied": applied, "reviewer": reviewer, "by": decided_by})
    report = _report(session, attempt_id)
    session.commit()
    invalidate_champions_cache()
    logger.info(f"RECOUNT_ACCEPTED recount={recount_id} attempt={attempt_id} {machine}->{applied} by={decided_by}")
    return {"outcome": "accepted", "board_effect": board_effect, "report": report}


@recount_bp.route('/recounts/<string:recount_id>', methods=['PUT'])
def decide_recount(recount_id):
    """accept: patch the one number in the report (clamped between the machine and the claim); keep: no change."""
    denied = _admin_guard()
    if denied:
        return denied
    body = request.get_json(silent=True)
    body = body if isinstance(body, dict) else {}
    decision = body.get("decision")
    if decision not in ("accept", "keep"):
        return {"error": "bad_decision"}, 400
    recount_id = _uuid(recount_id)
    if recount_id is None:
        return {"error": "not_found"}, 404
    dry_run = body.get("dry_run") is True
    confirm = body.get("confirm_finished_week") is True
    session = None
    try:
        session = get_db_connection()
        r, ctx = _lock_for_decision(session, recount_id)
        if r is None:
            return {"error": "not_found"}, 404
        attempt_id = str(r["attempt_id"])
        metric = r["metric"]
        machine = rc.to_number(r["machine_value"], metric)
        claimed = rc.to_number(r["claimed_value"], metric)
        refusal = apply_refusal(r, ctx, decision)
        if refusal is not None:
            status_code, error, unverifiable = refusal
            if unverifiable:
                mark_unverifiable(session, recount_id)
                session.commit()
            else:
                session.rollback()
            return error, status_code

        if decision == "keep":
            if dry_run:
                session.rollback()
                return _respond(session, recount_id, {"dry_run": True, "outcome": "kept"})
            keep_locked(session, recount_id, decided_by="admin")
            session.commit()
            _decided_email(attempt_id, "kept", metric, machine, machine)
            return _respond(session, recount_id, {"outcome": "kept"})

        own = bool(r["claimant_is_admin"])
        reviewer = rc.to_number(r["reviewer_value"], metric)
        if body.get("final_value") is not None and (own or reviewer is None):
            reviewer, error = rc.parse_value(metric, body.get("final_value"))
            if error:
                session.rollback()
                return {"error": "bad_value"}, 400
        elif reviewer is None:
            if not own:
                session.rollback()
                return {"error": "count_first"}, 409
            reviewer = claimed

        applied = rc.to_number(rc.clamp_applied(reviewer, machine, claimed), metric)
        if applied == machine:
            if dry_run:
                session.rollback()
                return _respond(session, recount_id, {"dry_run": True, "outcome": "kept", "applied": applied})
            keep_locked(session, recount_id, decided_by="admin", reviewer=reviewer)
            session.commit()
            _decided_email(attempt_id, "kept", metric, machine, machine)
            return _respond(session, recount_id, {"outcome": "kept", "applied": applied})

        done = accept_locked(session, recount_id, r, ctx, applied=applied, reviewer=reviewer, decided_by="admin",
                             confirm=confirm, dry_run=dry_run)
        if done["outcome"] == "dry_run":
            return _respond(session, recount_id, {"dry_run": True, "outcome": "accepted", "applied": applied,
                                                  "board_effect": done["board_effect"]})
        if done["outcome"] == "confirm_needed":
            return {"error": "confirm_needed", "applied": applied, "board_effect": done["board_effect"]}, 409
        _decided_email(attempt_id, "accepted", metric, machine, applied)
        return _respond(session, recount_id, {"outcome": "accepted", "applied": applied,
                                              "result": {"report": done["report"]},
                                              "board_effect": done["board_effect"]})
    except Exception as e:
        if session:
            session.rollback()
        logger.error(f"Error deciding recount: {e}")
        return {"error": "server_error"}, 500
    finally:
        if session:
            session.close()


@recount_bp.route('/recounts/<string:recount_id>/revert', methods=['POST'])
def revert_recount(recount_id):
    from toms_gym.routes.competition_routes import invalidate_champions_cache
    denied = _admin_guard()
    if denied:
        return denied
    recount_id = _uuid(recount_id)
    if recount_id is None:
        return {"error": "not_found"}, 404
    session = None
    try:
        session = get_db_connection()
        r, ctx = _lock_for_decision(session, recount_id)
        if r is None:
            return {"error": "not_found"}, 404
        if r["status"] != "accepted":
            session.rollback()
            return {"error": "not_accepted"}, 409
        if ctx["challenge_ended"]:
            session.rollback()
            return {"error": "challenge_ended"}, 409
        if ctx["report_recount_id"] != recount_id:
            session.rollback()
            return {"error": "result_changed"}, 409
        session.execute(sqlalchemy.text("""
            UPDATE "LiftingResult" lr SET report = r.first_report
            FROM "Recount" r WHERE r.id = :id AND lr.attempt_id = r.attempt_id
        """), {"id": recount_id})
        session.execute(sqlalchemy.text("""
            UPDATE "Recount" SET status = 'reverted', reverted_at = now(), updated_at = now() WHERE id = :id
        """), {"id": recount_id})
        report = _report(session, str(r["attempt_id"]))
        session.commit()
        invalidate_champions_cache()
        logger.info(f"RECOUNT_REVERTED recount={recount_id} attempt={r['attempt_id']}")
        return _respond(session, recount_id, {"result": {"report": report}})
    except Exception as e:
        if session:
            session.rollback()
        logger.error(f"Error reverting recount: {e}")
        return {"error": "server_error"}, 500
    finally:
        if session:
            session.close()


@recount_bp.route('/recounts/<string:recount_id>/void', methods=['POST'])
def void_recount(recount_id):
    """Frees the attempt's slot and lock; never for an accepted row (revert first)."""
    denied = _admin_guard()
    if denied:
        return denied
    recount_id = _uuid(recount_id)
    if recount_id is None:
        return {"error": "not_found"}, 404
    body = request.get_json(silent=True)
    body = body if isinstance(body, dict) else {}
    reason, error = rc.parse_note(body.get("reason"))
    if error:
        return {"error": "bad_value"}, 400
    session = None
    try:
        session = get_db_connection()
        row = session.execute(sqlalchemy.text('SELECT status FROM "Recount" WHERE id = :id FOR UPDATE'),
                              {"id": recount_id}).fetchone()
        if row is None:
            return {"error": "not_found"}, 404
        if row.status == "accepted":
            session.rollback()
            return {"error": "revert_first"}, 409
        session.execute(sqlalchemy.text("""
            UPDATE "Recount" SET status = 'void', void_reason = :reason, updated_at = now() WHERE id = :id
        """), {"id": recount_id, "reason": reason})
        session.commit()
        logger.info(f"RECOUNT_VOIDED recount={recount_id}")
        return _respond(session, recount_id)
    except Exception as e:
        if session:
            session.rollback()
        logger.error(f"Error voiding recount: {e}")
        return {"error": "server_error"}, 500
    finally:
        if session:
            session.close()


_REOPEN_SQL = """
    UPDATE "Recount" r
    SET status = 'open', final_value = NULL, decided_at = NULL, decided_by = NULL,
        decide_by = now() + make_interval(days => :decide_days), reopened_at = now(), updated_at = now()
    WHERE r.id = :id AND r.reopened_at IS NULL
      AND COALESCE(r.reader_status, 'not_offered') NOT IN ('queued', 'processing')
      AND ((r.status = 'open' AND now() > r.decide_by) OR (r.status = 'kept' AND r.decided_by = 'second_engine'))
      AND EXISTS (SELECT 1 FROM "LiftingResult" lr
                  WHERE lr.attempt_id = r.attempt_id AND lr.report = r.first_report)
      AND NOT EXISTS (SELECT 1 FROM "Attempt" a
                      JOIN "UserCompetition" uc ON uc.id = a.user_competition_id
                      JOIN "Competition" c ON c.id = uc.competition_id
                      WHERE a.id = r.attempt_id AND c.end_date < now())
    RETURNING r.id
"""


@recount_bp.route('/recounts/<string:recount_id>/reopen', methods=['POST'])
def reopen_recount(recount_id):
    """Once, for a lapsed row or one the second engine kept, while the report is the first one and the challenge runs."""
    denied = _admin_guard()
    if denied:
        return denied
    recount_id = _uuid(recount_id)
    if recount_id is None:
        return {"error": "not_found"}, 404
    session = None
    try:
        session = get_db_connection()
        exists = session.execute(sqlalchemy.text('SELECT 1 FROM "Recount" WHERE id = :id'),
                                 {"id": recount_id}).fetchone()
        if exists is None:
            return {"error": "not_found"}, 404
        reopened = session.execute(sqlalchemy.text(_REOPEN_SQL),
                                   {"id": recount_id, "decide_days": rc.DECIDE_DAYS}).fetchone()
        if reopened is None:
            session.rollback()
            return {"error": "not_reopenable"}, 409
        session.execute(sqlalchemy.text("""
            DELETE FROM "AnalysisNotification" n USING "Recount" r
            WHERE r.id = :id AND n.attempt_id = r.attempt_id AND n.result_type = 'recount-decided'
        """), {"id": recount_id})
        session.commit()
        logger.info(f"RECOUNT_REOPENED recount={recount_id}")
        return _respond(session, recount_id)
    except Exception as e:
        if session:
            session.rollback()
        logger.error(f"Error reopening recount: {e}")
        return {"error": "server_error"}, 500
    finally:
        if session:
            session.close()


_REREAD_SQL = """
    UPDATE "Recount" r
    SET reader_status = 'queued', reader_reason = :reread, reader_error = NULL, updated_at = now()
    FROM "Attempt" a
    WHERE a.id = r.attempt_id
      AND r.status = 'kept' AND r.decided_by = 'second_engine'
      AND r.reader_revision IS DISTINCT FROM :revision
      AND r.reader_status NOT IN ('queued', 'processing')
      AND r.reader_request IS NOT NULL
      AND a.lift_type::text = ANY(CAST(:lifts AS text[]))
      AND a.video_url IS NOT NULL AND a.video_deleted_at IS NULL
      AND NOT COALESCE(a.delete_video_after_analysis, false)
      AND EXISTS (SELECT 1 FROM "LiftingResult" lr WHERE lr.attempt_id = r.attempt_id AND lr.report = r.first_report)
      AND NOT EXISTS (SELECT 1 FROM "UserCompetition" uc JOIN "Competition" c ON c.id = uc.competition_id
                      WHERE uc.id = a.user_competition_id AND c.end_date < now())
      {filters}
    RETURNING r.id
"""


def _parse_since(raw):
    if raw is None:
        return None, None
    if not isinstance(raw, str):
        return None, "bad_since"
    text = raw.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        since = datetime.datetime.fromisoformat(text)
    except ValueError:
        return None, "bad_since"
    return (since if since.tzinfo else since.replace(tzinfo=datetime.timezone.utc)), None


@recount_bp.route('/recounts/reread', methods=['POST'])
def reread_recounts():
    """Queues the second engine again on engine-kept rows another revision read (13.4). Returns the queued ids.

    The new read is decided by rule 12.1 against the original first count and claim, so it can only move a
    count up toward the claim; a failed or refused re-read leaves the row kept.
    """
    import os
    from toms_gym.services.analysis_dispatch import dispatch_enabled, enqueue_analysis_job
    denied = _admin_guard()
    if denied:
        return denied
    body = request.get_json(silent=True)
    if body is None:
        body = {}
    if not isinstance(body, dict):
        return {"error": "bad_body"}, 400
    since, error = _parse_since(body.get("since"))
    if error:
        return {"error": error}, 400
    filters, params = [], {"reread": rc.REREAD}
    if since is not None:
        filters.append("AND r.created_at >= :since")
        params["since"] = since
    if body.get("attempt_id") is not None:
        attempt_id = _uuid(body.get("attempt_id"))
        if attempt_id is None:
            return {"error": "bad_attempt_id"}, 400
        filters.append("AND r.attempt_id = :attempt_id")
        params["attempt_id"] = attempt_id
    revision = (os.environ.get("SECOND_READER_REVISION") or "").strip()
    if not (os.environ.get("SECOND_READER_URL") or "").strip() or not revision:
        return {"error": "reader_off"}, 409
    if not dispatch_enabled():
        return {"error": "dispatch_off"}, 409
    params["revision"] = revision
    params["lifts"] = "{" + ",".join(f'"{t}"' for t in sorted(rc.reader_lifts())) + "}"
    session = None
    try:
        session = get_db_connection()
        closed = rc.close_timed_out(session)
        session.commit()
        rc.email_closed(get_db_connection, closed)
        ids = [str(r.id) for r in session.execute(
            sqlalchemy.text(_REREAD_SQL.format(filters=" ".join(filters))), params).fetchall()]
        session.commit()
        queued, failed = [], []
        for recount_id in ids:
            (queued if enqueue_analysis_job('recount', recount_id) else failed).append(recount_id)
        if failed:
            session.execute(sqlalchemy.text("""
                UPDATE "Recount" SET reader_status = 'completed', reader_error = 'reread enqueue failed',
                                     updated_at = now()
                WHERE id = ANY(CAST(:ids AS uuid[])) AND reader_status = 'queued'
            """), {"ids": "{" + ",".join(failed) + "}"})
            session.commit()
        logger.info(f"RECOUNT_REREAD queued={len(queued)} failed={len(failed)} revision={revision}")
        return {"queued": queued, "enqueue_failed": failed}
    except Exception as e:
        if session:
            session.rollback()
        logger.error(f"Error queueing recount re-reads: {e}")
        return {"error": "server_error"}, 500
    finally:
        if session:
            session.close()


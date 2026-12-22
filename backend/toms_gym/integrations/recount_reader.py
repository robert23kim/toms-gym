"""Second engine: reads a recounted clip again on another engine revision and decides the request.

Design: docs/superpowers/specs/2026-12-13-second-opinion-design.md, sections 12 and 13. The engine's count, held
between the first count and the claim, is accepted through the admin accept's guards and patch
(routes/recount_routes.py), or the request is kept; a request the engine cannot decide ends void. No lock is held
while the engine runs. No email ever goes to the admin.
"""
import json
import logging
import os

import requests
import sqlalchemy

logger = logging.getLogger(__name__)

MAX_TRANSIENT_RETRIES = 2
TRANSIENT_STATUS = frozenset({429, 500, 502, 503, 504})
ENGINE = "second_engine"


def _reader_url():
    return (os.environ.get("SECOND_READER_URL") or "").strip().rstrip("/")


def _store(session, recount_id, sql, params):
    session.execute(sqlalchemy.text(sql), {"id": recount_id, **params})
    session.commit()


_STORE_READER_SQL = """
    UPDATE "Recount"
    SET reader_status = :status, reader_value = :value, reader_report = CAST(:report AS jsonb),
        reader_annotated_video_url = :annotated, reader_revision = :revision, reader_error = :error,
        updated_at = now()
    WHERE id = :id
"""


_KEEP_READING_SQL = """
    UPDATE "Recount" SET reader_status = 'completed', reader_error = :error, updated_at = now() WHERE id = :id
"""

_VOID_SQL = """
    UPDATE "Recount" SET status = 'void', void_reason = :reason, updated_at = now()
    WHERE id = :id AND status = 'open'
"""


def _email(get_connection, attempt_id, text, recount_id):
    from toms_gym.integrations.analysis_notify import notify_recount_decided
    try:
        notify_recount_decided(get_connection, attempt_id, text)
    except Exception as e:
        logger.warning(f"RECOUNT_DECIDED_EMAIL_FAILED recount={recount_id} {type(e).__name__}: {e}")


def _decide(get_connection, recount_id, outcome):
    """Stores the reader's columns and decides, in one transaction under Attempt, Recount, LiftingResult locks.

    outcome is {"value", "report", "annotated", "error", "revision", "void_reason"}. Returns 'completed' | 'failed' |
    'skipped'. An open request always ends decided (13.3): accepted, kept, unverifiable, or void with a reason. A
    re-read of an engine-kept row (POST /recounts/reread) may only turn it accepted; a keep stores the new reading,
    and a failed or refused re-read leaves the row and its previous reading as they were.
    """
    from toms_gym.routes import recount_routes as rr
    from toms_gym.services import recount as rc
    session = get_connection()
    try:
        r, ctx = rr._lock_for_decision(session, recount_id)
        if r is None or r["reader_status"] not in ("queued", "processing"):
            session.rollback()
            return "skipped"
        metric = r["metric"]
        attempt_id = str(r["attempt_id"])
        machine = rc.to_number(r["machine_value"], metric)
        reread = r["status"] == "kept" and r["reader_reason"] == rc.REREAD
        value, count_error = rc.engine_count(outcome.get("value"), metric)
        if outcome.get("error"):
            value = None
        status = "completed" if value is not None else "failed"
        error = outcome.get("error") or count_error
        revision = r["reader_revision"]
        if status == "completed":
            revision = outcome.get("revision") or os.environ.get("SECOND_READER_REVISION") or None
        claimed = rc.to_number(r["claimed_value"], metric)
        if reread:
            refused = f"reread failed: {error}" if status == "failed" else None
            if refused is None:
                decision, applied = rc.engine_decision(metric, machine, claimed, value)
                refusal = rr.apply_refusal({**r, "status": "open", "decide_by": None}, ctx, decision)
                if refusal is None and decision == "refer":
                    refusal = 409, {"error": "claim_below_first"}, False
                if refusal is not None:
                    refused = f"reread refused: {refusal[1]['error']}"
            if refused is not None:
                session.execute(sqlalchemy.text(_KEEP_READING_SQL), {"id": recount_id, "error": refused[:1000]})
                session.commit()
                logger.info(f"RECOUNT_REREAD_UNCHANGED recount={recount_id} {refused[:200]}")
                return "failed"
        params = {"status": status, "value": value, "report": json.dumps(outcome.get("report"))
                  if outcome.get("report") is not None else None,
                  "annotated": outcome.get("annotated"), "revision": revision, "error": error}
        session.execute(sqlalchemy.text(_STORE_READER_SQL), {"id": recount_id, **params})
        if r["status"] != "open" and not reread:
            session.commit()
            logger.info(f"RECOUNT_READER_{status.upper()} recount={recount_id} value={value} row={r['status']}")
            return status
        if status == "failed":
            reason = outcome.get("void_reason") or rc.void_reason_for(
                outcome.get("error"), count_error, outcome.get("lift_mismatch"))
            session.execute(sqlalchemy.text(_VOID_SQL), {"id": recount_id, "reason": reason})
            session.commit()
            logger.info(f"RECOUNT_READER_VOID recount={recount_id} {reason}")
            _email(get_connection, attempt_id,
                   rc.void_line(metric, machine, rc.can_ask_again(get_connection, attempt_id)), recount_id)
            return "failed"

        decision, applied = rc.engine_decision(metric, machine, claimed, value)
        refusal = None if reread else rr.apply_refusal(r, ctx, decision)
        if refusal is None and decision == "refer":
            refusal = 409, {"error": "claim_below_first"}, False
        if refusal is not None:
            code, body, unverifiable = refusal
            session.execute(sqlalchemy.text("""
                UPDATE "Recount" SET reader_status = 'failed', reader_error = :error WHERE id = :id
            """), {"id": recount_id, "error": f"apply refused: {body['error']}"})
            if unverifiable:
                rr.mark_unverifiable(session, recount_id)
            else:
                reason = "reader_timeout" if body["error"] == "lapsed" else body["error"]
                session.execute(sqlalchemy.text(_VOID_SQL), {"id": recount_id, "reason": reason})
            session.commit()
            logger.info(f"RECOUNT_ENGINE_REFUSED recount={recount_id} {body['error']}")
            if not unverifiable:
                _email(get_connection, attempt_id,
                       rc.void_line(metric, machine, rc.can_ask_again(get_connection, attempt_id)), recount_id)
            return "failed"

        if decision == "keep":
            if reread:
                session.commit()
                logger.info(f"RECOUNT_REREAD_KEPT recount={recount_id} read={value}")
                return "completed"
            rr.keep_locked(session, recount_id, decided_by=ENGINE)
            session.commit()
            email = ("kept", machine)
        else:
            done = rr.accept_locked(session, recount_id, r, ctx, applied=applied, reviewer=None, decided_by=ENGINE,
                                    revision=revision, confirm=True, with_board_effect=False)
            if done["outcome"] != "accepted":
                return "failed"
            if reread:
                session.execute(sqlalchemy.text("""
                    DELETE FROM "AnalysisNotification" WHERE attempt_id = :a AND result_type = 'recount-decided'
                """), {"a": attempt_id})
                session.commit()
            email = ("accepted", applied)
        logger.info(f"RECOUNT_ENGINE_DECIDED recount={recount_id} {email[0]} {machine}->{email[1]} read={value}")
        try:
            rr._decided_email(attempt_id, email[0], metric, machine, email[1], by=ENGINE, reader=value)
        except Exception as e:
            logger.warning(f"RECOUNT_DECIDED_EMAIL_FAILED recount={recount_id} {type(e).__name__}: {e}")
        return "completed"
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def run_reader(get_connection, recount_id, retry_count=0):
    """Returns 'completed' | 'failed' | 'skipped' | 'retry' (Cloud Tasks retries only on 'retry')."""
    from toms_gym.integrations.lifting_processor import _get_id_token, _sanitize_for_json
    from toms_gym.services import recount as rc
    from toms_gym.services.recount import report_field
    session = get_connection()
    try:
        row = session.execute(sqlalchemy.text("""
            SELECT r.id, r.status, r.metric, r.reader_status, r.reader_request, a.lift_type::text AS lift_type
            FROM "Recount" r JOIN "Attempt" a ON a.id = r.attempt_id WHERE r.id = :id
        """), {"id": recount_id}).fetchone()
        if row is None or row.status == "void" or row.reader_status not in ("queued", "processing"):
            return "skipped"
        url = _reader_url()
        if not url or not isinstance(row.reader_request, dict):
            outcome = {"error": "reader not configured", "void_reason": "reader_off"}
        else:
            _store(session, recount_id, """
                UPDATE "Recount" SET reader_status = 'processing', reader_tries = reader_tries + 1, updated_at = now()
                WHERE id = :id AND reader_status IN ('queued', 'processing')
            """, {})
            try:
                response = requests.post(f"{url}/analyze-lift", json=row.reader_request,
                                         headers={"Authorization": f"Bearer {_get_id_token()}"}, timeout=890)
                if response.status_code in TRANSIENT_STATUS and retry_count < MAX_TRANSIENT_RETRIES:
                    logger.warning(f"RECOUNT_READER_RETRY recount={recount_id} status={response.status_code}")
                    return "retry"
                if response.status_code != 200:
                    raise RuntimeError(f"reader returned {response.status_code}: {response.text[:300]}")
                result = response.json()
                report = _sanitize_for_json(result.get("report") or {})
                outcome = {"value": report.get(report_field(row.metric)), "report": report,
                           "annotated": result.get("annotated_video_url")}
                if isinstance(result.get("revision"), str) and result["revision"].strip():
                    outcome["revision"] = result["revision"].strip()
                other = rc.engine_lift_mismatch(report, row.lift_type)
                if other is not None:
                    outcome["error"] = f"engine read a different lift: {other}"
                    outcome["lift_mismatch"] = True
            except (requests.ConnectionError, requests.Timeout) as e:
                if retry_count < MAX_TRANSIENT_RETRIES:
                    logger.warning(f"RECOUNT_READER_RETRY recount={recount_id} {type(e).__name__}")
                    return "retry"
                outcome = {"error": f"{type(e).__name__}: {e}"[:1000]}
            except Exception as e:
                logger.warning(f"RECOUNT_READER_FAILED recount={recount_id} {type(e).__name__}: {e}")
                outcome = {"error": f"{type(e).__name__}: {e}"[:1000]}
    except Exception as e:
        session.rollback()
        logger.warning(f"RECOUNT_READER_FAILED recount={recount_id} {type(e).__name__}: {e}")
        outcome = {"error": f"{type(e).__name__}: {e}"[:1000]}
    finally:
        session.close()

    try:
        result = _decide(get_connection, recount_id, outcome)
    except Exception as e:
        logger.warning(f"RECOUNT_DECIDE_FAILED recount={recount_id} {type(e).__name__}: {e}")
        voided = None
        fallback = get_connection()
        try:
            voided = fallback.execute(sqlalchemy.text("""
                WITH prev AS (SELECT id, status FROM "Recount" WHERE id = :id FOR UPDATE)
                UPDATE "Recount" r
                SET reader_status = 'failed', reader_error = :error, updated_at = now(),
                    status = CASE WHEN prev.status = 'open' THEN 'void' ELSE r.status END,
                    void_reason = CASE WHEN prev.status = 'open' THEN 'reader_failed' ELSE r.void_reason END
                FROM prev
                WHERE r.id = prev.id AND r.reader_status IN ('queued', 'processing')
                RETURNING prev.status AS was, r.attempt_id, r.metric, r.machine_value
            """), {"id": recount_id, "error": f"decide failed: {type(e).__name__}"}).fetchone()
            fallback.commit()
        except Exception:
            fallback.rollback()
        finally:
            fallback.close()
        if voided is not None and voided.was == "open":
            _email(get_connection, str(voided.attempt_id),
                   rc.void_line(voided.metric, rc.to_number(voided.machine_value, voided.metric),
                                rc.can_ask_again(get_connection, str(voided.attempt_id))), recount_id)
        result = "failed"
    return result

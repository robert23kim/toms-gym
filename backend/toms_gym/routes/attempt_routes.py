from flask import Blueprint, request, jsonify
import sqlalchemy
from toms_gym.db import get_db_connection, Session
from toms_gym.routes.upload_routes import auto_lift_type_error, bodyweight_weight_kg
from toms_gym.services import lift_type_auto
from toms_gym.services.video_retention import mask_deleted_video
from google.cloud import storage
import random
import datetime
import urllib.parse
import os
import logging
import uuid

attempt_bp = Blueprint('attempt', __name__)
logger = logging.getLogger(__name__)

def is_valid_uuid(val):
    """Check if a string is a valid UUID."""
    try:
        uuid.UUID(str(val))
        return True
    except (ValueError, AttributeError):
        return False

@attempt_bp.route('/attempts/<string:attempt_id>')
def get_attempt(attempt_id):
    """
    Endpoint that queries a single attempt by ID.
    """
    session = None
    try:
        # Validate UUID format
        if not is_valid_uuid(attempt_id):
            return {"error": "Invalid attempt ID format"}, 400
            
        session = get_db_connection()
        result = session.execute(
            sqlalchemy.text("SELECT * FROM \"Attempt\" WHERE id = :id"),
            {"id": attempt_id}
        ).fetchone()
        
        if result is None:
            return {"error": "Attempt not found"}, 404
            
        return {"attempt": mask_deleted_video(dict(result._mapping))}
    except Exception as e:
        logger.error(f"Error getting attempt: {str(e)}")
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()

@attempt_bp.route('/attempts', methods=['POST'])
def create_attempt():
    """
    Endpoint to create a new attempt.
    """
    session = None
    try:
        request_data = request.json
        
        # Generate a UUID for the attempt
        attempt_id = str(uuid.uuid4())
        
        # Map incoming fields
        data = {
            "id": attempt_id,
            "user_competition_id": request_data.get("user_competition_id"),
            "lift_type": request_data.get("lift_type"),
            "weight_kg": bodyweight_weight_kg(request_data.get("lift_type"), request_data.get("weight_kg")),
            "status": request_data.get("status", "pending"),
            "video_url": request_data.get("video_url")
        }
        
        session = get_db_connection()
        if lift_type_auto.is_auto(data["lift_type"]):
            data["lift_type"] = lift_type_auto.AUTO
            uc = session.execute(
                sqlalchemy.text('SELECT competition_id FROM "UserCompetition" WHERE id = :id'),
                {"id": data["user_competition_id"]}
            ).fetchone()
            auto_error = auto_lift_type_error(session, uc[0] if uc else None)
            if auto_error:
                return {"error": auto_error}, 400
        result = session.execute(
            sqlalchemy.text("""
                INSERT INTO "Attempt" (id, user_competition_id, lift_type, weight_kg, status, video_url)
                VALUES (:id, :user_competition_id, :lift_type, :weight_kg, :status, :video_url)
                RETURNING id;
            """),
            data
        )
        attempt_id = result.fetchone()[0]
        session.commit()
        
        return {"message": "Attempt created successfully!", "attempt_id": attempt_id}, 201
    except Exception as e:
        logger.error(f"Error creating attempt: {str(e)}")
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()

# Add an alias for submit_attempt that maps to create_attempt for compatibility with tests
@attempt_bp.route('/submit_attempt', methods=['POST'])
def submit_attempt():
    """
    Endpoint alias for creating a new attempt.
    """
    response, status_code = create_attempt()
    # Adjust message for test compatibility if needed
    if isinstance(response, dict) and "message" in response and response["message"] == "Attempt created successfully!":
        response["message"] = "Attempt submitted successfully!"
    
    return response, status_code

@attempt_bp.route('/attempts/<string:attempt_id>', methods=['PUT'])
def update_attempt(attempt_id):
    """
    Endpoint to update an existing attempt.
    """
    session = None
    try:
        # Validate UUID format
        if not is_valid_uuid(attempt_id):
            return {"error": "Invalid attempt ID format"}, 400
            
        request_data = request.json
        if lift_type_auto.is_auto(request_data.get("lift_type")):
            return {"error": "Automatic lift type can only be chosen at upload"}, 400
        data = {
            "attempt_id": attempt_id,
            "lift_type": request_data.get("lift_type"),
            "weight_kg": bodyweight_weight_kg(request_data.get("lift_type"), request_data.get("weight_kg")),
            "status": request_data.get("status"),
            "video_url": request_data.get("video_url")
        }
        
        session = get_db_connection()
        result = session.execute(
            sqlalchemy.text("""
                UPDATE "Attempt"
                SET lift_type = :lift_type,
                    weight_kg = :weight_kg,
                    status = :status,
                    video_url = :video_url
                WHERE id = :attempt_id
                RETURNING id;
            """),
            data
        )
        
        if result.rowcount == 0:
            return {"error": "Attempt not found"}, 404
            
        session.commit()
        return {"message": "Attempt updated successfully!"}, 200
    except Exception as e:
        logger.error(f"Error updating attempt: {str(e)}")
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()

@attempt_bp.route('/attempts/<string:attempt_id>', methods=['DELETE'])
def delete_attempt(attempt_id):
    """
    Endpoint to delete an attempt.
    """
    session = None
    try:
        # Validate UUID format
        if not is_valid_uuid(attempt_id):
            return {"error": "Invalid attempt ID format"}, 400
            
        session = get_db_connection()
        result = session.execute(
            sqlalchemy.text("DELETE FROM \"Attempt\" WHERE id = :id RETURNING id;"),
            {"id": attempt_id}
        )
        
        if result.rowcount == 0:
            return {"error": "Attempt not found"}, 404
            
        session.commit()
        return {"message": "Attempt deleted successfully!"}, 200
    except Exception as e:
        logger.error(f"Error deleting attempt: {str(e)}")
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()


@attempt_bp.route('/attempts/<string:attempt_id>/lift-type', methods=['POST'])
def change_lift_type(attempt_id):
    """Owner sets the lift type (never Auto) and the attempt is re-analysed."""
    from toms_gym.routes.competition_routes import _parse_metadata, invalidate_champions_cache
    from toms_gym.routes.lifting_routes import queue_lifting_analysis

    body = request.get_json(silent=True) or {}
    if not is_valid_uuid(attempt_id):
        return {"error": "Attempt not found"}, 404
    session = None
    try:
        session = get_db_connection()
        row = session.execute(
            sqlalchemy.text("""
                SELECT a.id, a.lift_type, a.weight_kg, a.video_url, a.video_deleted_at,
                       uc.user_id, uc.competition_id, c.description,
                       lr.processing_status
                FROM "Attempt" a
                JOIN "UserCompetition" uc ON a.user_competition_id = uc.id
                JOIN "Competition" c ON uc.competition_id = c.id
                LEFT JOIN "LiftingResult" lr ON lr.attempt_id = a.id
                WHERE a.id = :id
            """),
            {"id": attempt_id}
        ).fetchone()
        if row is None:
            return {"error": "Attempt not found"}, 404
        metadata = _parse_metadata(row.description)
        declared = metadata.get("lifttypes")
        if not lift_type_auto.enabled_for(declared, metadata.get("mode")):
            return {"error": "Changing the lift type is not available on this challenge"}, 400
        user_id = body.get("user_id")
        if not user_id or str(user_id) != str(row.user_id):
            return {"error": "Only the athlete who uploaded this lift can change it"}, 403
        lift_type = lift_type_auto.match_declared(body.get("lift_type"), declared)
        if lift_type is None:
            return {"error": "lift_type must be one of this challenge's lift types"}, 400
        if row.processing_status in ("queued", "processing"):
            return {"error": "Analysis is still running; try again when it finishes"}, 409
        if row.video_deleted_at is not None:
            return {"error": "Video was deleted after analysis", "video_deleted": True}, 409

        if row.lift_type == lift_type and row.processing_status == "completed":
            session.execute(
                sqlalchemy.text("""
                    UPDATE "Attempt"
                    SET lift_type_source = 'user', lift_type_confidence = NULL
                    WHERE id = :id
                """),
                {"id": attempt_id}
            )
            session.commit()
            return {"attempt_id": attempt_id, "lift_type": lift_type, "status": "unchanged"}, 200

        if not row.video_url:
            return {"error": "Attempt has no video"}, 400
        session.execute(
            sqlalchemy.text("""
                UPDATE "Attempt"
                SET lift_type = :lift_type, lift_type_source = 'user',
                    lift_type_confidence = NULL, weight_kg = :weight_kg, status = :status
                WHERE id = :id
            """),
            {"id": attempt_id, "lift_type": lift_type,
             "weight_kg": bodyweight_weight_kg(lift_type, row.weight_kg), "status": "pending"}
        )
        _, queued_status, outcome = queue_lifting_analysis(session, attempt_id)
        if outcome == "video_deleted":
            session.rollback()
            return {"error": "Video was deleted after analysis", "video_deleted": True}, 409
        if outcome == "recount_locked":
            session.rollback()
            return {"error": "recount", "recount_status": queued_status}, 409
        if outcome == "in_progress":
            session.rollback()
            return {"error": "Analysis is still running; try again when it finishes"}, 409
        session.commit()
        invalidate_champions_cache()
        return {"attempt_id": attempt_id, "lift_type": lift_type, "status": "queued"}, 200
    except Exception as e:
        logger.error(f"Error changing lift type: {str(e)}")
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()


_RECOUNT_ATTEMPT_SQL = """
    SELECT a.id, a.lift_type, a.video_url, a.video_deleted_at, a.delete_video_after_analysis,
           (a.created_at < now() - make_interval(days => :ask_days)) AS too_late,
           uc.user_id, uc.competition_id, c.description,
           (c.end_date IS NOT NULL AND c.end_date < now()) AS challenge_ended,
           u.email, COALESCE(u.is_test, false) AS is_test, u.name,
           lr.id AS result_id, lr.processing_status, lr.report, lr.updated_at AS stored_at
    FROM "Attempt" a
    JOIN "UserCompetition" uc ON uc.id = a.user_competition_id
    JOIN "Competition" c ON c.id = uc.competition_id
    LEFT JOIN "User" u ON u.id = uc.user_id
    LEFT JOIN "LiftingResult" lr ON lr.attempt_id = a.id
    WHERE a.id = :id
"""

_LIVE_RECOUNT_SQL = """SELECT * FROM "Recount" WHERE attempt_id = :id AND status <> 'void'"""

_OPEN_COUNTS_SQL = """
    SELECT count(*) FILTER (WHERE claimant_user_id = :user_id) AS mine, count(*) AS total
    FROM "Recount" WHERE status = 'open' AND now() <= decide_by
"""

_INSERT_RECOUNT_SQL = """
    INSERT INTO "Recount" (attempt_id, claimant_user_id, claimant_is_admin, metric, machine_value,
                           claimed_value, note, first_report, status, void_reason, decide_by,
                           reader_status, reader_reason, reader_request)
    SELECT lr.attempt_id, :claimant, :is_admin, :metric, :machine, :claimed, :note, lr.report, :status,
           :void_reason, now() + make_interval(mins => :timeout_mins), :reader_status, :reader_reason,
           CAST(:reader_request AS jsonb)
    FROM "LiftingResult" lr WHERE lr.attempt_id = :id
    RETURNING *
"""

_VOID_AT_ASK_SQL = """
    UPDATE "Recount" SET status = 'void', void_reason = 'enqueue_failed', reader_status = 'failed',
                         reader_error = 'enqueue failed', updated_at = now()
    WHERE id = :id AND status = 'open' RETURNING *
"""

_CLEAR_DECIDED_LEDGER_SQL = """
    DELETE FROM "AnalysisNotification" WHERE attempt_id = :id AND result_type = 'recount-decided'
"""


@attempt_bp.route('/attempts/<string:attempt_id>/recount', methods=['POST'])
def ask_recount(attempt_id):
    """The athlete asks for a recount of their analysed lift.

    The asking itself changes no score. The second engine may later move the score toward a higher claim
    (section 12). Every request ends decided (13.3): a claim below the first count is refused with no row; a gone
    video or an unmeasured lift is unverifiable; a reader that cannot be queued closes the row void at once.
    """
    import json
    from toms_gym.services import recount as rc
    body = request.get_json(silent=True)
    body = body if isinstance(body, dict) else {}
    admin = rc.admin_email()
    if not admin:
        return {"error": "not_configured"}, 503
    if not is_valid_uuid(attempt_id):
        return {"error": "not_found"}, 404
    now = datetime.datetime.now(datetime.timezone.utc)
    session = None
    try:
        session = get_db_connection()
        closed = rc.close_timed_out(session, attempt_id)
        session.commit()
        rc.email_closed(get_db_connection, closed)
        locked = session.execute(
            sqlalchemy.text('SELECT id FROM "Attempt" WHERE id = :id FOR UPDATE'), {"id": attempt_id}
        ).fetchone()
        row = None if locked is None else session.execute(
            sqlalchemy.text(_RECOUNT_ATTEMPT_SQL), {"id": attempt_id, "ask_days": rc.ASK_WINDOW_DAYS}
        ).fetchone()
        found = row is not None and row.result_id is not None
        metric = rc.metric_for(row.lift_type, row.report) if found else None
        machine = rc.machine_value(row.report, metric) if metric else None
        existing = existing_view = counts = None
        if found:
            existing = session.execute(sqlalchemy.text(_LIVE_RECOUNT_SQL), {"id": attempt_id}).mappings().fetchone()
            existing_view = rc.recount_view(dict(existing), now=now) if existing is not None else None
            if row.user_id is not None:
                counts = session.execute(sqlalchemy.text(_OPEN_COUNTS_SQL),
                                         {"user_id": str(row.user_id)}).fetchone()
        value, value_error = rc.parse_value(metric, body.get("value")) if metric else (None, None)
        note, note_error = rc.parse_note(body.get("note"))
        refusal = rc.ask_refusal({
            "admin_email": admin, "found": found, "user_id": body.get("user_id"),
            "owner_id": row.user_id if found else None,
            "processing_status": row.processing_status if found else None,
            "lift_type": row.lift_type if found else None, "metric": metric, "machine_value": machine,
            "challenge_ended": bool(found and row.challenge_ended), "too_late": bool(found and row.too_late),
            "video_missing": bool(found and not row.video_url),
            "has_live_row": existing is not None,
            "value": value, "value_error": value_error, "note_error": note_error,
            "claimant_open": int(counts.mine or 0) if counts is not None else 0,
            "total_open": int(counts.total or 0) if counts is not None else 0,
        })
        if refusal is not None:
            session.rollback()
            status_code, payload = refusal
            if payload.get("error") == "already_asked":
                payload["recount"] = existing_view
            return payload, status_code

        from toms_gym.services.analysis_dispatch import dispatch_enabled
        status, reader_status, reason = rc.ask_outcome(
            lift_type=row.lift_type, video_url=row.video_url,
            video_gone=row.video_deleted_at is not None or bool(row.delete_video_after_analysis),
            reader_on=rc.reader_offer(lift_type=row.lift_type, video_available=True)[0] == "queued",
            dispatch_on=dispatch_enabled())
        reader_request = None
        if reader_status == "queued":
            from toms_gym.integrations.lifting_processor import _stored_video_rotation
            from toms_gym.routes.competition_routes import _parse_lifttypes
            reader_request = rc.reader_request(
                video_url=row.video_url, attempt_id=attempt_id, first_report=row.report,
                lift_type=row.lift_type, board_lift_types=_parse_lifttypes(row.description),
                video_rotation=_stored_video_rotation(session, attempt_id))
        is_admin = rc.claimant_is_admin(row.email, admin)
        try:
            inserted = session.execute(sqlalchemy.text(_INSERT_RECOUNT_SQL), {
                "id": attempt_id, "claimant": str(row.user_id), "is_admin": is_admin, "metric": metric,
                "machine": machine, "claimed": value, "note": note, "status": status,
                "void_reason": reason if status == "void" else None,
                "timeout_mins": rc.READER_TIMEOUT_MINUTES,
                "reader_status": reader_status, "reader_reason": reason,
                "reader_request": json.dumps(reader_request) if reader_request is not None else None,
            }).mappings().fetchone()
            session.execute(sqlalchemy.text(_CLEAR_DECIDED_LEDGER_SQL), {"id": attempt_id})
            session.commit()
        except sqlalchemy.exc.IntegrityError:
            session.rollback()
            racing = session.execute(sqlalchemy.text(_LIVE_RECOUNT_SQL), {"id": attempt_id}).mappings().fetchone()
            session.rollback()
            return {"error": "already_asked",
                    "recount": rc.recount_view(dict(racing), now=now) if racing is not None else None}, 409

        recount = dict(inserted)
        if reader_status == "queued":
            from toms_gym.services.analysis_dispatch import enqueue_analysis_job
            if not enqueue_analysis_job('recount', str(recount['id'])):
                voided = session.execute(sqlalchemy.text(_VOID_AT_ASK_SQL), {"id": recount["id"]}).mappings().fetchone()
                session.commit()
                recount = dict(voided) if voided is not None else recount
        logger.info(f"RECOUNT_ASKED recount={recount['id']} attempt={attempt_id} status={recount['status']} "
                    f"reader={recount['reader_status']} reason={recount.get('void_reason') or reason}")
        return {"recount": rc.recount_view(recount, now=now, view="owner",
                                           video_deleted=row.video_deleted_at is not None,
                                           claimant_name=row.name)}, 201
    except Exception as e:
        logger.error(f"Error asking for a recount: {str(e)}")
        if session:
            session.rollback()
        return {"error": "server_error"}, 500
    finally:
        if session:
            session.close()

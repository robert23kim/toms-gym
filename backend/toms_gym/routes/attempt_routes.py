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
        _, _, outcome = queue_lifting_analysis(session, attempt_id)
        if outcome == "video_deleted":
            session.rollback()
            return {"error": "Video was deleted after analysis", "video_deleted": True}, 409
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

from flask import Blueprint, request, jsonify
import sqlalchemy
from toms_gym.db import get_db_connection, Session
from toms_gym.services.lift_history import shape_lift_row
from toms_gym.services.video_retention import mask_deleted_video
from google.cloud import storage
import random
import datetime
import urllib.parse
import os
import logging
import uuid

user_bp = Blueprint('user', __name__)

@user_bp.route('/users/by-email/<path:email>')
def get_user_by_email(email):
    """Find user profile by email address"""
    session = None
    try:
        session = get_db_connection()
        result = session.execute(
            sqlalchemy.text('SELECT id, name, email FROM "User" WHERE email = :email'),
            {"email": email}
        ).fetchone()

        if not result:
            return jsonify({"error": "No user found with that email"}), 404

        return jsonify({
            "id": str(result[0]),
            "name": result[1],
            "email": result[2]
        })
    except Exception as e:
        if session:
            session.rollback()
        return jsonify({"error": str(e)}), 500
    finally:
        if session:
            session.close()

@user_bp.route('/users/<string:user_id>')
def get_user(user_id):
    """
    Endpoint that queries a single user by ID.
    """
    session = None
    try:
        session = get_db_connection()
        result = session.execute(
            sqlalchemy.text("SELECT * FROM \"User\" WHERE id = :id"),
            {"id": user_id}
        ).fetchone()

        if result is None:
            return {"error": "User not found"}, 404

        # Convert result to dict properly
        user_data = {}
        for key in result._mapping.keys():
            user_data[key] = result._mapping[key]

        return {"user": user_data}
    except Exception as e:
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()

@user_bp.route('/users/<string:user_id>/competitions')
def get_user_competitions(user_id):
    """
    Endpoint that queries all competitions for a specific user.
    """
    session = None
    try:
        session = get_db_connection()
        result = session.execute(
            sqlalchemy.text("""
                SELECT c.*, uc.weight_class
                FROM "UserCompetition" uc
                JOIN "Competition" c ON uc.competition_id = c.id
                WHERE uc.user_id = :user_id
            """),
            {"user_id": user_id}
        )
        results = [dict(row) for row in result]
        return {"competitions": results}
    except Exception as e:
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()

@user_bp.route('/users/<string:user_id>/lifts')
def get_user_lifts(user_id):
    """Paginated lift history with analysis payoffs (grade / plank hold).

    The LEFT JOIN pulls only scalar fields out of the JSONB report via ->>
    so per_second never ships on list rows. Public read, like the profile.
    """
    try:
        limit = min(max(int(request.args.get('limit', 20)), 1), 50)
        offset = max(int(request.args.get('offset', 0)), 0)
    except ValueError:
        return jsonify({"error": "limit/offset must be integers"}), 400

    # Optional challenge scoping (expandable leaderboard attempt history).
    competition_id = request.args.get('competition_id') or None
    comp_clause = "AND uc.competition_id = :competition_id" if competition_id else ""
    params = {"user_id": user_id}
    if competition_id:
        params["competition_id"] = competition_id

    session = None
    try:
        session = get_db_connection()
        rows = session.execute(
            sqlalchemy.text(f"""
                SELECT a.id AS attempt_id, a.lift_type, a.weight_kg AS weight,
                       a.video_url, a.created_at, a.status,
                       a.video_deleted_at, a.delete_video_after_analysis,
                       uc.competition_id, c.name AS competition_name,
                       lr.processing_status AS analysis_status,
                       lr.report->>'overall_grade'    AS grade,
                       lr.report->>'lift_type'        AS report_lift_type,
                       lr.report->>'total_reps'       AS total_reps,
                       lr.report->>'total_in_plank_s' AS hold_s,
                       lr.report->>'body_line_stdev_deg' AS steadiness
                FROM "Attempt" a
                JOIN "UserCompetition" uc ON a.user_competition_id = uc.id
                JOIN "Competition" c ON uc.competition_id = c.id
                LEFT JOIN "LiftingResult" lr ON lr.attempt_id = a.id
                WHERE uc.user_id = :user_id AND a.video_url IS NOT NULL
                {comp_clause}
                ORDER BY a.created_at DESC
                LIMIT :limit OFFSET :offset
            """),
            {**params, "limit": limit, "offset": offset}
        ).fetchall()

        total = session.execute(
            sqlalchemy.text(f"""
                SELECT COUNT(*)
                FROM "Attempt" a
                JOIN "UserCompetition" uc ON a.user_competition_id = uc.id
                WHERE uc.user_id = :user_id AND a.video_url IS NOT NULL
                {comp_clause}
            """),
            params
        ).scalar() or 0

        lifts = [shape_lift_row(row._mapping) for row in rows]
        return jsonify({"lifts": lifts, "total": int(total), "limit": limit, "offset": offset})
    except Exception as e:
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()

@user_bp.route('/users/<string:user_id>/activity')
def get_user_activity(user_id):
    """Timestamps of every lifting/bowling upload and golf round for the
    home-page streak card. Public read; streak math lives client-side so the
    user's local timezone decides which day an upload belongs to."""
    try:
        days = min(max(int(request.args.get('days', 400)), 1), 2000)
    except ValueError:
        return jsonify({"error": "days must be an integer"}), 400

    session = None
    try:
        session = get_db_connection()
        rows = session.execute(
            sqlalchemy.text("""
                SELECT a.created_at AS at,
                       CASE WHEN br.id IS NOT NULL THEN 'bowl' ELSE 'lift' END AS kind
                FROM "Attempt" a
                JOIN "UserCompetition" uc ON a.user_competition_id = uc.id
                LEFT JOIN "BowlingResult" br ON br.attempt_id = a.id
                WHERE uc.user_id = :user_id AND a.video_url IS NOT NULL
                  AND a.created_at >= NOW() - make_interval(days => :days)
                UNION ALL
                SELECT (r.played_on::timestamp + interval '12 hours') AS at, 'golf' AS kind
                FROM "Round" r
                WHERE r.user_id = :user_id
                  AND r.played_on >= CURRENT_DATE - make_interval(days => :days)
                ORDER BY at DESC
            """),
            {"user_id": user_id, "days": int(days)},
        ).fetchall()
        activity = [
            {"at": row[0].isoformat() if row[0] is not None else None, "kind": row[1]}
            for row in rows
        ]
        return jsonify({"activity": activity})
    except Exception as e:
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()


@user_bp.route('/users/<string:user_id>/profile')
def get_user_profile(user_id):
    """
    Endpoint that queries a user's profile including their competition history and achievements.
    """
    try:
        import logging
        logger = logging.getLogger(__name__)
        logger.info(f"Fetching profile for user_id: {user_id}")
        
        # Get user basic info
        user_data = {}
        try:
            session = get_db_connection()
            user_row = session.execute(
                sqlalchemy.text("SELECT * FROM \"User\" WHERE id = :user_id"),
                {"user_id": user_id}
            ).fetchone()
            
            if user_row is None:
                return jsonify({"error": "User not found"}), 404
            
            # Convert to dict properly with explicit handling of non-serializable types
            try:
                for key in user_row._mapping.keys():
                    value = user_row._mapping[key]
                    # Handle datetime objects
                    if isinstance(value, (datetime.datetime, datetime.date)):
                        user_data[key] = value.isoformat()
                    else:
                        user_data[key] = value
            except Exception as e:
                logger.error(f"Error converting user data: {str(e)}")
                user_data = {
                    "id": user_id,
                    "name": "Unknown",
                    "email": "unknown@example.com"
                }
            session.close()
        except Exception as e:
            logger.error(f"Error fetching user data: {str(e)}")
            user_data = {
                "id": user_id,
                "name": "Unknown",
                "email": "unknown@example.com"
            }

        # Get user's competition history
        competitions_list = []
        try:
            session = get_db_connection()
            competitions = session.execute(
                sqlalchemy.text("""
                    SELECT c.id, c.name, c.start_date, c.end_date, c.description,
                           uc.weight_class, c.status,
                           COALESCE(SUM(CASE WHEN a.status = 'completed' THEN a.weight_kg ELSE 0 END), 0) as total_weight,
                           COUNT(DISTINCT CASE WHEN a.status = 'completed' AND a.lift_type <> 'Auto' THEN a.lift_type END) as successful_lifts
                    FROM "UserCompetition" uc
                    JOIN "Competition" c ON uc.competition_id = c.id
                    LEFT JOIN "Attempt" a ON uc.id = a.user_competition_id
                    WHERE uc.user_id = :user_id
                    GROUP BY c.id, c.name, c.start_date, c.end_date, c.description, uc.weight_class, c.status
                    ORDER BY c.start_date DESC
                """),
                {"user_id": user_id}
            ).fetchall()
            
            # Convert result rows to dicts with serializable values
            try:
                for row in competitions:
                    comp_dict = {}
                    for key in row._mapping.keys():
                        value = row._mapping[key]
                        # Handle non-serializable types
                        if isinstance(value, (datetime.datetime, datetime.date)):
                            comp_dict[key] = value.isoformat()
                        else:
                            comp_dict[key] = value
                    competitions_list.append(comp_dict)
            except Exception as e:
                logger.error(f"Error processing competitions: {str(e)}")
            
            session.close()
        except Exception as e:
            logger.error(f"Error fetching competition history: {str(e)}")

        # Get user's best lifts
        best_lifts_list = []
        try:
            session = get_db_connection()
            best_lifts = session.execute(
                sqlalchemy.text("""
                    SELECT a.lift_type as type,
                           MAX(a.weight_kg) as best_weight,
                           c.name as competition_name,
                           c.id as competition_id
                    FROM "Attempt" a
                    JOIN "UserCompetition" uc ON a.user_competition_id = uc.id
                    JOIN "Competition" c ON uc.competition_id = c.id
                    WHERE uc.user_id = :user_id
                    AND a.status = 'completed'
                    AND a.lift_type <> 'Auto'
                    GROUP BY a.lift_type, c.name, c.id
                """),
                {"user_id": user_id}
            ).fetchall()
            
            # Convert to dicts
            try:
                for row in best_lifts:
                    lift_dict = {}
                    for key in row._mapping.keys():
                        value = row._mapping[key]
                        # Handle non-serializable types
                        if isinstance(value, (datetime.datetime, datetime.date)):
                            lift_dict[key] = value.isoformat()
                        else:
                            lift_dict[key] = value
                    best_lifts_list.append(lift_dict)
            except Exception as e:
                logger.error(f"Error processing best lifts: {str(e)}")
            
            session.close()
        except Exception as e:
            logger.error(f"Error fetching best lifts: {str(e)}")

        # Get user's achievements
        achievements_dict = {
            "total_competitions": 0,
            "total_successful_lifts": 0,
            "heaviest_lift": 0,
            "best_snatch": 0,
            "best_clean_and_jerk": 0
        }
        
        try:
            session = get_db_connection()
            achievements = session.execute(
                sqlalchemy.text("""
                    SELECT 
                        COALESCE(COUNT(DISTINCT c.id), 0) as total_competitions,
                        COALESCE(COUNT(DISTINCT CASE WHEN a.status = 'completed' THEN a.lift_type END), 0) as total_successful_lifts,
                        COALESCE(MAX(a.weight_kg), 0) as heaviest_lift,
                        COALESCE(COUNT(DISTINCT CASE WHEN a.status = 'completed' AND a.lift_type = 'snatch' THEN a.lift_type END), 0) as best_snatch,
                        COALESCE(COUNT(DISTINCT CASE WHEN a.status = 'completed' AND a.lift_type = 'clean_and_jerk' THEN a.lift_type END), 0) as best_clean_and_jerk
                    FROM \"User\" u
                    LEFT JOIN "UserCompetition" uc ON u.id = uc.user_id
                    LEFT JOIN "Competition" c ON uc.competition_id = c.id
                    LEFT JOIN "Attempt" a ON uc.id = a.user_competition_id
                    WHERE u.id = :user_id
                """),
                {"user_id": user_id}
            ).fetchone()
            
            try:
                if achievements:
                    for key in achievements._mapping.keys():
                        achievements_dict[key] = achievements._mapping[key]
            except Exception as e:
                logger.error(f"Error processing achievements: {str(e)}")
            
            session.close()
        except Exception as e:
            logger.error(f"Error fetching achievements: {str(e)}")
        
        # Get user's uploaded videos
        uploaded_videos = []
        try:
            session = get_db_connection()
            videos = session.execute(
                sqlalchemy.text("""
                    SELECT a.id as attempt_id, 
                           a.lift_type, 
                           a.weight_kg as weight,
                           a.video_url,
                           a.video_deleted_at,
                           a.created_at,
                           a.status,
                           c.id as competition_id,
                           c.name as competition_name
                    FROM "Attempt" a
                    JOIN "UserCompetition" uc ON a.user_competition_id = uc.id
                    JOIN "Competition" c ON uc.competition_id = c.id
                    WHERE uc.user_id = :user_id
                    AND a.video_url IS NOT NULL
                    ORDER BY a.created_at DESC
                    LIMIT 10
                """),
                {"user_id": user_id}
            ).fetchall()
            
            # Convert to dicts
            try:
                for row in videos:
                    video_dict = {}
                    for key in row._mapping.keys():
                        value = row._mapping[key]
                        # Handle non-serializable types
                        if isinstance(value, (datetime.datetime, datetime.date)):
                            video_dict[key] = value.isoformat()
                        else:
                            video_dict[key] = value
                    uploaded_videos.append(mask_deleted_video(video_dict))
            except Exception as e:
                logger.error(f"Error processing videos: {str(e)}")
            
            session.close()
        except Exception as e:
            logger.error(f"Error fetching videos: {str(e)}")
            
        # Resolve the stored avatar catalog key (migration 015) to a URL; the
        # frontend never needs the catalog for display.
        try:
            from toms_gym.services.achievements import resolve_avatar_url
            user_data["avatar_url"] = (
                resolve_avatar_url(user_data.get("avatar"))
                if user_data.get("avatar") else None
            )
        except Exception:
            user_data["avatar_url"] = None

        return jsonify({
            "user": user_data,
            "competitions": competitions_list,
            "best_lifts": best_lifts_list,
            "achievements": achievements_dict,
            "uploaded_videos": uploaded_videos
        })
    except Exception as e:
        import traceback
        logger = logging.getLogger(__name__)
        logger.error(f"Error in get_user_profile: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({"error": str(e)}), 500 
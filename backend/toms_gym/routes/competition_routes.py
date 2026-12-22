from flask import Blueprint, request, jsonify, Response, redirect
import sqlalchemy
from toms_gym.db import get_db_connection, Session
from google.cloud import storage
import random
import datetime
import urllib.parse
import os
import logging
import json
import uuid
from toms_gym.config import Config
from toms_gym.services.video_retention import mask_deleted_video
import time
import string
import traceback  # Add this import for detailed stack traces

# Set up logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Use environment variable for bucket name
GCS_BUCKET_NAME = Config.GCS_BUCKET_NAME
# Video base URL from config
VIDEO_BASE_URL = Config.VIDEO_BASE_URL
# Local development flag
LOCAL_DEV = Config.LOCAL_DEV

# Global variable to store video blobs
_video_blobs = []
_current_video_index = 0
_video_blobs_cache = []
_video_blobs_last_updated = 0
_video_cache_ttl = 3600  # 1 hour cache

# Helper function to detect mobile devices
def is_mobile_device(request):
    """Check if the request is coming from a mobile device"""
    user_agent_string = request.user_agent.string.lower() if request.user_agent else ''
    platform = request.user_agent.platform.lower() if request.user_agent else ''
    
    # Check common mobile indicators
    mobile_platforms = ['android', 'iphone', 'ipad']
    mobile_keywords = ['mobile', 'android', 'iphone', 'ipad', 'phone', 'tablet', 'wv']
    
    is_mobile = (
        'mobile' in request.args or 
        platform in mobile_platforms or
        any(keyword in user_agent_string for keyword in mobile_keywords)
    )
    
    # Also consider Linux with small viewport as mobile
    is_linux_mobile = (
        (platform == 'linux' or 'x11' in user_agent_string) and
        'mobile' in user_agent_string
    )
    
    logger.debug(f"Mobile detection: UA={user_agent_string[:100]}, Platform={platform}, IsMobile={is_mobile or is_linux_mobile}")
    return is_mobile or is_linux_mobile

def _get_video_blobs():
    """
    Get a list of video blobs from the GCS bucket with caching.
    Refreshes the cache every 5 minutes.
    """
    global _video_blobs_cache, _video_blobs_last_updated
    
    # Check if we need to refresh the cache
    current_time = time.time()  # Use timestamp instead of datetime
    if (_video_blobs_cache is None or 
        _video_blobs_last_updated is None or 
        (current_time - _video_blobs_last_updated) > 300):  # 5 minutes
        
        try:
            logger.info(f"Refreshing video blobs from bucket: {GCS_BUCKET_NAME}")
            storage_client = storage.Client()
            bucket = storage_client.bucket(GCS_BUCKET_NAME)
            
            # List all blobs in the videos folder
            all_blobs = list(bucket.list_blobs(prefix='videos/'))
            
            # Filter for video files only
            _video_blobs_cache = [
                b for b in all_blobs 
                if b.name.lower().endswith(('.mp4', '.mov', '.webm'))
            ]
            _video_blobs_last_updated = current_time
            
            logger.info(f"Found {len(_video_blobs_cache)} videos in bucket")
        except Exception as e:
            logger.error(f"Error refreshing video blobs: {str(e)}")
            # If we have a cached version, use it; otherwise return empty list
            if _video_blobs_cache is None:
                _video_blobs_cache = []
    
    return _video_blobs_cache

# Central function for video URL transformation
def transform_video_url(url, blob_name=None, force_production=False):
    """
    Transforms video URLs based on various conditions.
    
    Args:
        url: Original URL (could be localhost or cloud storage)
        blob_name: Optional blob name for direct path construction
        force_production: Whether to force using production URL
    
    Returns:
        Transformed URL appropriate for the environment and client
    """
    # If we're in development and client is mobile or forcing production URL
    if (LOCAL_DEV and (is_mobile_device(request) or 'mobile' in request.args)) or force_production:
        # Use the production URL with the video path
        video_path = blob_name
        
        # If no blob name provided, try to extract from URL
        if not video_path and ('storage.googleapis.com' in url or 'localhost' in url):
            # For GCS URLs
            if 'storage.googleapis.com' in url and GCS_BUCKET_NAME in url:
                parts = url.split(GCS_BUCKET_NAME + '/')
                if len(parts) > 1:
                    video_path = parts[1]
            # For localhost URLs
            elif 'localhost' in url and '/video/' in url:
                parts = url.split('/video/')
                if len(parts) > 1:
                    video_path = parts[1]
        
        # If we have a valid path, construct production URL
        if video_path:
            if not video_path.startswith('video/') and not video_path.startswith('/video/'):
                video_path = f"video/{video_path}"
            
            # Create the final production URL
            transformed_url = f"{VIDEO_BASE_URL}/{video_path}"
            logger.info(f"Transformed URL: {url} -> {transformed_url}")
            return transformed_url
    
    # No transformation needed, return original URL
    return url

def _get_video_data(blob):
    """Helper function to create video response data"""
    # Default to GCS URL
    url = f"https://storage.googleapis.com/{blob.bucket.name}/{blob.name}"
    
    # For debugging - log the URL
    logger.info(f"Generated video URL: {url}")
    
    return {
        "video_id": 1,
        "participant_id": 1,
        "competition_id": 1,
        "video_url": url,
        "participant_name": "Random Athlete",
        "lift_type": "snatch",
        "weight": 100,
        "status": "completed",
        "total_videos": len(_video_blobs_cache),
        "current_index": _current_video_index
    }

competition_bp = Blueprint('competition', __name__)

@competition_bp.route('/competitions')
def get_competitions():
    """
    Endpoint that queries all competitions.
    """
    session = None
    try:
        session = get_db_connection()
        result = session.execute(sqlalchemy.text("SELECT * FROM \"Competition\""))
        # Explicitly convert each row to a dict to avoid conversion issues
        results = []
        for row in result:
            row_dict = {}
            for column, value in row._mapping.items():
                # Handle special types that might not be JSON serializable
                if isinstance(value, (datetime.datetime, datetime.date)):
                    row_dict[column] = value.isoformat()
                else:
                    row_dict[column] = value
            results.append(row_dict)
        return {"competitions": results}
    except Exception as e:
        logger.error(f"Error fetching competitions: {str(e)}")
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()

@competition_bp.route('/competitions/<string:competition_id>')
def get_competition_by_id(competition_id):
    """
    Endpoint that queries a single competition by ID.
    """
    session = None
    try:
        logger.info(f"Fetching competition with ID: {competition_id}")
        session = get_db_connection()
        result = session.execute(
            sqlalchemy.text("SELECT * FROM \"Competition\" WHERE id = :id"),
            {"id": competition_id}
        ).fetchone()
        
        if result is None:
            logger.warning(f"Competition not found with ID: {competition_id}")
            return {"error": "Competition not found"}, 404
            
        # Log successful query
        logger.info(f"Found competition with ID: {competition_id}, name: {result._mapping.get('name', 'unknown')}")
        
        # Convert result to dict properly with safer approach
        competition_data = {}
        for key in result._mapping.keys():
            competition_data[key] = result._mapping[key]
            # Log column types for debugging
            logger.debug(f"Column {key}: value={result._mapping[key]}, type={type(result._mapping[key])}")
        
        # Try to extract metadata from description
        try:
            if competition_data.get('description') and ' - ' in competition_data['description']:
                logger.debug(f"Parsing description with metadata: {competition_data['description']}")
                parts = competition_data['description'].split(' - ', 1)
                if len(parts) == 2:
                    location, metadata_json = parts
                    try:
                        logger.debug(f"Attempting to parse JSON metadata: {metadata_json}")
                        metadata = json.loads(metadata_json)
                        
                        # Add the metadata fields directly to the competition data
                        competition_data['location'] = location
                        competition_data['lifttypes'] = metadata.get('lifttypes', [])
                        competition_data['weightclasses'] = metadata.get('weightclasses', [])
                        competition_data['gender'] = metadata.get('gender', 'M')
                        mode, rules = _mode_and_rules(metadata if isinstance(metadata, dict) else {})
                        competition_data['mode'] = mode
                        competition_data['rules'] = rules
                        logger.debug(f"Successfully parsed metadata: {metadata}")
                    except json.JSONDecodeError as json_err:
                        # If JSON parsing fails, just use the description as location
                        logger.error(f"JSON parsing error in competition metadata: {str(json_err)}, metadata string: '{metadata_json}'")
                        competition_data['location'] = competition_data.get('description', '')
                        competition_data['lifttypes'] = []
                        competition_data['weightclasses'] = []
                        competition_data['gender'] = 'M'
                else:
                    logger.debug(f"Description doesn't contain metadata in expected format: {competition_data['description']}")
                    competition_data['location'] = competition_data.get('description', '')
                    competition_data['lifttypes'] = []
                    competition_data['weightclasses'] = []
                    competition_data['gender'] = 'M'
            else:
                # No metadata in description
                logger.debug(f"No metadata in description: {competition_data.get('description', 'None')}")
                competition_data['location'] = competition_data.get('description', '')
                competition_data['lifttypes'] = []
                competition_data['weightclasses'] = []
                competition_data['gender'] = 'M'
        except Exception as e:
            logger.error(f"Error parsing competition metadata: {str(e)}, traceback: {traceback.format_exc()}")
            competition_data['location'] = competition_data.get('description', '')
            competition_data['lifttypes'] = []
            competition_data['weightclasses'] = []
            competition_data['gender'] = 'M'
        
        competition_data.setdefault('mode', None)
        competition_data.setdefault('rules', None)
        from toms_gym.services.lift_type_auto import enabled_for
        competition_data['auto_lift_type_enabled'] = enabled_for(
            competition_data.get('lifttypes'), competition_data.get('mode'))
        logger.info(f"Successfully processed competition data for ID: {competition_id}")
        return {"competition": competition_data}
    except Exception as e:
        error_details = {
            "error_type": type(e).__name__,
            "error_message": str(e),
            "traceback": traceback.format_exc(),
            "competition_id": competition_id,
            "request_path": request.path,
            "request_args": dict(request.args),
            "request_headers": {k: v for k, v in request.headers.items()},
        }
        logger.error(f"Error fetching competition by ID: {str(e)}")
        logger.error(f"Detailed error info: {json.dumps(error_details, default=str)}")
        if session:
            session.rollback()
        return {"error": f"Server error: {type(e).__name__} - {str(e)}"}, 500
    finally:
        if session:
            session.close()

@competition_bp.route('/competitions/<string:competition_id>/participants')
def get_competition_participants(competition_id):
    """
    Endpoint that queries all participants for a specific competition.
    """
    session = None
    try:
        logger.info(f"Fetching participants for competition ID: {competition_id}")
        session = get_db_connection()
        result = session.execute(
            sqlalchemy.text("""
                SELECT u.id, u.name, uc.weight_class,
                       COALESCE(SUM(CASE WHEN a.status = 'completed' THEN a.weight_kg ELSE 0 END), 0) as total_weight,
                       CASE 
                           WHEN COUNT(a.id) > 0 THEN 
                               json_agg(
                                   json_build_object(
                                       'lift_type', a.lift_type,
                                       'weight', a.weight_kg,
                                       'status', a.status
                                   )
                               )
                           ELSE '[]'::json
                       END as attempts
                FROM "UserCompetition" uc
                JOIN "User" u ON uc.user_id = u.id
                LEFT JOIN "Attempt" a ON uc.id = a.user_competition_id
                WHERE uc.competition_id = :competition_id
                  AND COALESCE(u.is_test, false) = false
                GROUP BY u.id, u.name, uc.weight_class
            """),
            {"competition_id": competition_id}
        )
        
        # Safely convert rows to dicts
        results = []
        for row in result:
            try:
                row_dict = {}
                for column, value in row._mapping.items():
                    # Handle special cases for JSON field
                    if column == 'attempts' and value is None:
                        row_dict[column] = []
                    else:
                        row_dict[column] = value
                results.append(row_dict)
            except Exception as e:
                logger.error(f"Error converting participant row to dict: {str(e)}")
                # Skip this row if there's an error
                continue
                
        return {"participants": results}
    except Exception as e:
        error_details = {
            "error_type": type(e).__name__,
            "error_message": str(e),
            "traceback": traceback.format_exc(),
            "competition_id": competition_id,
            "request_path": request.path,
        }
        logger.error(f"Error fetching competition participants: {str(e)}")
        logger.error(f"Detailed error info: {json.dumps(error_details, default=str)}")
        if session:
            session.rollback()
        return {"error": f"Server error: {type(e).__name__} - {str(e)}"}, 500
    finally:
        if session:
            session.close()

def _parse_metadata(description):
    """The JSON metadata blob appended after ' - ' in Competition.description
    (mirrors get_competition_by_id); {} when absent or malformed."""
    if not description or ' - ' not in description:
        return {}
    parts = description.split(' - ', 1)
    if len(parts) != 2:
        return {}
    try:
        metadata = json.loads(parts[1])
    except (json.JSONDecodeError, TypeError):
        return {}
    return metadata if isinstance(metadata, dict) else {}


def _parse_lifttypes(description):
    """Extract the declared lift types from a Competition.description.

    Returns a list (possibly empty) of lift-type strings.
    """
    lifttypes = _parse_metadata(description).get('lifttypes', [])
    return lifttypes if isinstance(lifttypes, list) else []


def _mode_and_rules(metadata):
    """(mode, rules) from competition metadata; consistency rules get defaults."""
    from toms_gym.services.consistency import fill_rules
    mode = metadata.get('mode')
    rules = metadata.get('rules')
    if mode == 'consistency':
        rules = fill_rules(rules)
    return mode, rules


def _leaderboard_payload(session, competition_id, now=None):
    """Build the leaderboard response dict, or None when the competition is
    missing (see _leaderboard_payload_and_name)."""
    built = _leaderboard_payload_and_name(session, competition_id, now=now)
    return None if built is None else built[0]


def _leaderboard_payload_and_name(session, competition_id, now=None):
    """(payload, competition name), or None when the competition is missing.

    Ranks a single challenge by exactly one metric: plank-only challenges by
    longest hold (`time`), everything else by best-lift total (`weight`).
    Mirrors the `/golf/leaderboard` pattern: all ranking logic lives in the
    pure `rank_challenge` helper. Shared by the leaderboard route and
    `GET /champions`.
    """
    from toms_gym.services.challenge_leaderboard import REPS_LIFT_TYPES, rank_challenge

    comp = session.execute(
        sqlalchemy.text('SELECT id, name, description FROM "Competition" WHERE id = :id'),
        {"id": competition_id}
    ).fetchone()
    if comp is None:
        return None

    metadata = _parse_metadata(comp._mapping.get('description'))
    declared = _parse_lifttypes(comp._mapping.get('description'))
    mode, rules = _mode_and_rules(metadata)

    # Participants + their submitted attempts. LEFT JOIN keeps entrants with
    # no attempt (the "who joined" signal); LiftingResult supplies plank hold
    # time / form score / annotated clip.
    #
    # We join any non-failed attempt, NOT just status='completed'. An
    # Attempt only reaches 'completed' after lifting analysis succeeds, but
    # a weight board's score is the self-reported load — known at upload and
    # independent of analysis. Requiring 'completed' left every unanalyzed
    # (pending) upload off the board, so a challenge with real submissions
    # rendered an empty podium ("No entries yet") while analysis lagged.
    rows = session.execute(
        sqlalchemy.text("""
            SELECT u.id AS user_id, u.name, uc.weight_class, uc.gender,
                   a.id AS attempt_id, a.lift_type, a.weight_kg, a.status,
                   a.created_at, a.video_url, a.video_deleted_at,
                   lr.annotated_video_url,
                   lr.processing_status AS analysis_status,
                   lr.updated_at AS analysis_updated_at,
                   lr.report->>'total_in_plank_s'  AS held_s,
                   lr.report->>'overall_form_score' AS form_score,
                   lr.report->>'body_line_stdev_deg' AS steadiness,
                   lr.report->>'total_reps'        AS reps,
                   lr.report->'recount'            AS recount,
                   CASE WHEN jsonb_typeof(lr.report->'rep_metrics') = 'array'
                        THEN (SELECT jsonb_agg(rm->'form_score')
                              FROM jsonb_array_elements(lr.report->'rep_metrics') rm)
                   END AS rep_form_scores
            FROM "UserCompetition" uc
            JOIN "User" u ON uc.user_id = u.id
            LEFT JOIN "Attempt" a
                   ON a.user_competition_id = uc.id
                  AND a.status <> 'failed'
                  AND a.video_url IS NOT NULL
            LEFT JOIN "LiftingResult" lr ON lr.attempt_id = a.id
            WHERE uc.competition_id = :id
              AND COALESCE(u.is_test, false) = false
            ORDER BY u.id, a.created_at
        """),
        {"id": competition_id}
    ).mappings().fetchall()

    def _to_float(value):
        if value is None:
            return None
        try:
            return float(value)
        except (TypeError, ValueError):
            return None

    def _to_int(value):
        if value is None:
            return None
        try:
            return int(float(value))
        except (TypeError, ValueError):
            return None

    participants = {}
    order = []
    completed_lift_types = set()
    for row in rows:
        uid = str(row['user_id'])
        if uid not in participants:
            participants[uid] = {
                "user_id": uid,
                "name": row['name'],
                "weight_class": row['weight_class'],
                "gender": row['gender'],
                "attempts": [],
            }
            order.append(uid)
        if row['attempt_id'] is not None:
            if row['lift_type'] != "Auto":
                completed_lift_types.add(row['lift_type'])
            participants[uid]["attempts"].append(mask_deleted_video({
                "attempt_id": str(row['attempt_id']),
                "lift_type": row['lift_type'],
                "weight_kg": _to_float(row['weight_kg']),
                "status": row['status'],
                "created_at": row['created_at'],
                "video_url": row['video_url'],
                "annotated_video_url": row['annotated_video_url'],
                "held_s": _to_float(row['held_s']),
                "form_score": _to_float(row['form_score']),
                "steadiness": _to_float(row['steadiness']),
                "reps": _to_int(row['reps']),
                "rep_form_scores": row['rep_form_scores'],
                "video_deleted_at": row['video_deleted_at'],
                "analysis_status": row['analysis_status'],
                "analysis_updated_at": row['analysis_updated_at'],
                "recount": row.get('recount'),
            }))

    # Metric selection: declared plank-only -> time; declared rep-lifts-only
    # (pushup/situp) -> reps; other declared -> weight; no metadata -> infer
    # from completed attempts the same way.
    declared_set = set(declared)
    if mode == "consistency":
        metric = "consistency"
    elif declared_set == {"Plank"}:
        metric = "time"
    elif declared_set and declared_set <= REPS_LIFT_TYPES:
        metric = "reps"
    elif declared_set:
        metric = "weight"
    elif completed_lift_types and completed_lift_types == {"Plank"}:
        metric = "time"
    elif completed_lift_types and completed_lift_types <= REPS_LIFT_TYPES:
        metric = "reps"
    else:
        metric = "weight"

    lift_types = declared if declared else sorted(completed_lift_types)

    consistency = None
    if metric == "consistency":
        ranked, consistency = rank_challenge(
            [participants[uid] for uid in order], metric=metric, rules=rules,
            now=now or datetime.datetime.now(datetime.timezone.utc),
            lift_types=lift_types,
        )
    else:
        ranked = rank_challenge(
            [participants[uid] for uid in order], metric=metric
        )

    recounted = {a["attempt_id"] for uid in order for a in participants[uid]["attempts"] if a.get("recount")}
    for row in ranked:
        if metric == "consistency":
            mine = participants.get(str(row.get("user_id")), {}).get("attempts", [])
            hit = any(a["attempt_id"] in recounted for a in mine)
        else:
            hit = row.get("attempt_id") in recounted
        if hit:
            row["recounted"] = True

    uploaded_today = session.execute(
        sqlalchemy.text("""
            SELECT COUNT(*) AS c
            FROM "Attempt" a
            JOIN "UserCompetition" uc ON a.user_competition_id = uc.id
            WHERE uc.competition_id = :id
              AND a.created_at::date = CURRENT_DATE
        """),
        {"id": competition_id}
    ).scalar()

    payload = {
        "competition_id": competition_id,
        "metric": metric,
        "lift_types": lift_types,
        "momentum": {
            "joined": len(order),
            "uploaded_today": int(uploaded_today or 0),
        },
        "rows": ranked,
    }
    if consistency is not None:
        payload["consistency"] = consistency
    return payload, comp._mapping.get('name')


def _parse_as_of(raw):
    """Aware datetime from an ISO string; naive means UTC; None if unparseable.

    An unencoded '+hh:mm' offset arrives as ' hh:mm', so restore the '+'.
    """
    text = (raw or '').strip().replace(' ', '+')
    if text.endswith('Z'):
        text = text[:-1] + '+00:00'
    try:
        parsed = datetime.datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=datetime.timezone.utc)
    return parsed


@competition_bp.route('/competitions/<string:competition_id>/leaderboard')
def get_competition_leaderboard(competition_id):
    """Per-challenge leaderboard (see _leaderboard_payload).

    ``?as_of=<ISO datetime>`` (admin only, X-Admin-Token) computes the board
    as of that instant instead of now.
    """
    now = None
    if 'as_of' in request.args:
        from toms_gym.routes.ticket_routes import _require_admin
        denied = _require_admin()
        if denied:
            return denied
        now = _parse_as_of(request.args.get('as_of'))
        if now is None:
            return {"error": "as_of must be an ISO 8601 datetime"}, 400
    session = None
    try:
        session = get_db_connection()
        payload = _leaderboard_payload(session, competition_id, now=now)
        if payload is None:
            return {"error": "Competition not found"}, 404
        return payload
    except Exception as e:
        logger.error(f"Error fetching competition leaderboard: {str(e)}")
        logger.error(traceback.format_exc())
        if session:
            session.rollback()
        return {"error": f"Server error: {type(e).__name__} - {str(e)}"}, 500
    finally:
        if session:
            session.close()


_week_sheet_cache = {}
_WEEK_SHEET_TTL_S = 300
_WEEK_DIGITS = frozenset("0123456789")


def _png_response(png, cache_control):
    resp = Response(png, mimetype='image/png')
    resp.headers['Cache-Control'] = cache_control
    return resp


@competition_bp.route('/competitions/<string:competition_id>/week-sheet.png')
def get_week_sheet_png(competition_id):
    """The 100 Club's sheet for one closed week as a 1200x630 PNG.

    ``?week=<n>`` must be a closed week. ``?as_of=`` is the leaderboard's
    admin-only preview. A sheet with a set still being counted is never cached.
    """
    now = None
    if 'as_of' in request.args:
        from toms_gym.routes.ticket_routes import _require_admin
        denied = _require_admin()
        if denied:
            return denied
        now = _parse_as_of(request.args.get('as_of'))
        if now is None:
            return {"error": "as_of must be an ISO 8601 datetime"}, 400
    raw = request.args.get('week') or ''
    if not raw or not set(raw) <= _WEEK_DIGITS or len(raw) > 3:
        return {"error": "week must be the number of a closed week"}, 400
    week = int(raw)
    try:
        competition_id = str(uuid.UUID(competition_id))
    except ValueError:
        return {"error": "Not a consistency club"}, 404

    key = (competition_id, week)
    if now is None:
        hit = _week_sheet_cache.get(key)
        if hit and time.monotonic() - hit[0] < _WEEK_SHEET_TTL_S:
            return _png_response(hit[1], f'public, max-age={_WEEK_SHEET_TTL_S}')

    from toms_gym.integrations.og_card import render_sheet_png
    from toms_gym.services.week_sheet import build_week_sheet

    session = None
    try:
        session = get_db_connection()
        built = _leaderboard_payload_and_name(session, competition_id, now=now)
        if built is None or "consistency" not in built[0]:
            return {"error": "Not a consistency club"}, 404
        payload, name = built
        sheet = build_week_sheet(payload["rows"], payload["consistency"], week)
        if sheet is None:
            return {"error": "week must be the number of a closed week"}, 400
        png = render_sheet_png(sheet, name or "")
        if now is not None or sheet["pending"] > 0:
            return _png_response(png, 'no-store')
        stamp = time.monotonic()
        for old in [k for k, v in _week_sheet_cache.items() if stamp - v[0] >= _WEEK_SHEET_TTL_S]:
            del _week_sheet_cache[old]
        _week_sheet_cache[key] = (stamp, png)
        return _png_response(png, f'public, max-age={_WEEK_SHEET_TTL_S}')
    except Exception as e:
        logger.error(f"Error rendering week sheet: {str(e)}")
        logger.error(traceback.format_exc())
        if session:
            session.rollback()
        return {"error": f"Server error: {type(e).__name__}"}, 500
    finally:
        if session:
            session.close()


# Champions are computed on read (rank 1 of each ended challenge) and cached
# in-process; staleness up to the TTL is accepted, and late re-analyses
# self-correct on the next recompute. No Champion table.
_champions_cache = {"at": 0.0, "data": None}
_CHAMPIONS_TTL_S = 600


def invalidate_champions_cache():
    """Drop this instance's champions cache after a lift type changes."""
    _champions_cache.update(at=0.0, data=None)


@competition_bp.route('/champions')
def get_champions():
    """Champions of ended challenges, newest first. ?user_id= filters."""
    import time as _time
    from toms_gym.services.champions import shape_champions

    session = None
    try:
        now = _time.monotonic()
        data = _champions_cache["data"]
        if data is None or now - _champions_cache["at"] > _CHAMPIONS_TTL_S:
            session = get_db_connection()
            comps = session.execute(
                sqlalchemy.text("""
                    SELECT id, name, end_date FROM "Competition"
                    WHERE end_date < NOW()
                    ORDER BY end_date DESC
                """)
            ).mappings().fetchall()
            ended = []
            for c in comps:
                lb = _leaderboard_payload(session, str(c["id"]))
                end_date = c["end_date"]
                ended.append({
                    "competition": {
                        "id": str(c["id"]),
                        "name": c["name"],
                        "end_date": end_date.date().isoformat()
                        if hasattr(end_date, "date") else str(end_date),
                    },
                    "leaderboard": lb,
                })
            data = shape_champions(ended)
            _champions_cache.update(at=now, data=data)
        user_id = request.args.get("user_id")
        if user_id:
            data = [c for c in data if c["user_id"] == user_id]
        return {"champions": data}
    except Exception as e:
        logger.error(f"Error fetching champions: {str(e)}")
        logger.error(traceback.format_exc())
        if session:
            session.rollback()
        return {"error": f"Server error: {type(e).__name__}"}, 500
    finally:
        if session:
            session.close()


@competition_bp.route('/competitions/<string:competition_id>/lifts')
def get_competition_lifts(competition_id):
    """
    Endpoint that queries all lifts for a specific competition.
    """
    session = None
    try:
        logger.info(f"Fetching lifts for competition ID: {competition_id}")
        session = get_db_connection()
        result = session.execute(
            sqlalchemy.text("""
                SELECT a.id, uc.user_id as participant_id, uc.competition_id,
                       a.lift_type, a.weight_kg as weight, a.status,
                       a.video_url, a.video_deleted_at, a.created_at
                FROM "Attempt" a
                JOIN "UserCompetition" uc ON a.user_competition_id = uc.id
                JOIN "User" u ON uc.user_id = u.id
                WHERE uc.competition_id = :competition_id
                  AND COALESCE(u.is_test, false) = false
            """),
            {"competition_id": competition_id}
        )
        
        # Safer conversion from Row objects to dictionaries
        results = []
        for row in result:
            row_dict = {}
            for column, value in row._mapping.items():
                # Handle special types that might not be JSON serializable
                if isinstance(value, (datetime.datetime, datetime.date)):
                    row_dict[column] = value.isoformat()
                else:
                    row_dict[column] = value
            results.append(mask_deleted_video(row_dict))
            
        logger.info(f"Successfully fetched {len(results)} lifts for competition {competition_id}")
        return {"lifts": results}
    except Exception as e:
        error_details = {
            "error_type": type(e).__name__,
            "error_message": str(e),
            "traceback": traceback.format_exc(),
            "competition_id": competition_id,
            "request_path": request.path,
        }
        logger.error(f"Error fetching competition lifts: {str(e)}")
        logger.error(f"Detailed error info: {json.dumps(error_details, default=str)}")
        if session:
            session.rollback()
        return {"error": f"Server error: {type(e).__name__} - {str(e)}"}, 500
    finally:
        if session:
            session.close()

@competition_bp.route('/create_competition', methods=['POST'])
def create_competition():
    """
    Endpoint to insert a new competition entry.
    Expects JSON payload with competition details.
    """
    session = None
    try:
        request_data = request.json
        
        # Generate a UUID for the competition
        competition_id = str(uuid.uuid4())
        
        # Map incoming fields to expected database fields
        data = {
            "id": competition_id,  # Add the generated UUID
            "name": request_data.get("name"),
            "description": request_data.get("description", request_data.get("location", "")),  # Use location as fallback
            "start_date": request_data.get("start_date"),
            "end_date": request_data.get("end_date"),
            "status": request_data.get("status", "upcoming")  # Default status
        }
        
        # Store additional metadata as JSON in the description if needed
        if any(k in request_data for k in ("lifttypes", "weightclasses", "gender", "mode", "rules")):
            metadata = {
                "lifttypes": request_data.get("lifttypes", []),
                "weightclasses": request_data.get("weightclasses", []),
                "gender": request_data.get("gender", "")
            }
            for key in ("mode", "rules"):
                if key in request_data:
                    metadata[key] = request_data[key]
            # Append metadata to description if description exists
            if data["description"]:
                data["description"] = f"{data['description']} - {json.dumps(metadata)}"
            else:
                data["description"] = json.dumps(metadata)
        
        session = get_db_connection()
        result = session.execute(
            sqlalchemy.text(
                """
                INSERT INTO "Competition" (id, name, description, start_date, end_date, status)
                VALUES (:id, :name, :description, :start_date, :end_date, :status)
                RETURNING id;
                """
            ),
            data
        )
        inserted_id = result.fetchone()[0]
        session.commit()

        return {"message": "Competition created successfully!", "competition_id": inserted_id}, 201
    except Exception as e:
        logger.error(f"Error creating competition: {str(e)}")
        if session:
            session.rollback()
        return {"error": "server_error"}, 500
    finally:
        if session:
            session.close()

@competition_bp.route('/competitions/<string:competition_id>', methods=['PATCH'])
def update_competition(competition_id):
    """
    Endpoint to update a competition by ID.
    Accepts JSON payload with fields to update: name, description, start_date, end_date, status.
    """
    session = None
    try:
        request_data = request.json
        if not request_data:
            return {"error": "No data provided"}, 400

        allowed_fields = {"name", "description", "start_date", "end_date", "status"}
        updates = {k: v for k, v in request_data.items() if k in allowed_fields}

        if not updates:
            return {"error": "No valid fields to update"}, 400

        session = get_db_connection()

        # Check competition exists
        existing = session.execute(
            sqlalchemy.text("SELECT id FROM \"Competition\" WHERE id = :id"),
            {"id": competition_id}
        ).fetchone()
        if existing is None:
            return {"error": "Competition not found"}, 404

        # Build dynamic UPDATE query
        set_clauses = ", ".join(f"{field} = :{field}" for field in updates)
        updates["id"] = competition_id
        session.execute(
            sqlalchemy.text(f"UPDATE \"Competition\" SET {set_clauses}, updated_at = NOW() WHERE id = :id"),
            updates
        )
        session.commit()

        logger.info(f"Updated competition {competition_id}: {list(updates.keys())}")
        return {"message": "Competition updated successfully", "competition_id": competition_id}, 200
    except Exception as e:
        logger.error(f"Error updating competition: {str(e)}")
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()

@competition_bp.route('/competitions/<string:competition_id>', methods=['DELETE'])
def delete_competition(competition_id):
    """
    Endpoint to delete a competition by ID.
    Manually cascades: BowlingResult -> Attempt -> UserCompetition -> Competition.
    """
    session = None
    try:
        logger.info(f"Deleting competition with ID: {competition_id}")
        session = get_db_connection()

        # First check if the competition exists
        result = session.execute(
            sqlalchemy.text("SELECT id, name FROM \"Competition\" WHERE id = :id"),
            {"id": competition_id}
        ).fetchone()

        if result is None:
            logger.warning(f"Competition not found with ID: {competition_id}")
            return {"error": "Competition not found"}, 404

        competition_name = result._mapping.get('name', 'unknown')

        # Manually cascade: BowlingResult -> Attempt -> UserCompetition -> Competition
        # 1. Delete BowlingResults for attempts in this competition
        session.execute(
            sqlalchemy.text("""
                DELETE FROM "BowlingResult"
                WHERE attempt_id IN (
                    SELECT a.id FROM "Attempt" a
                    JOIN "UserCompetition" uc ON a.user_competition_id = uc.id
                    WHERE uc.competition_id = :id
                )
            """),
            {"id": competition_id}
        )
        # 2. Delete Attempts for this competition
        session.execute(
            sqlalchemy.text("""
                DELETE FROM "Attempt"
                WHERE user_competition_id IN (
                    SELECT id FROM "UserCompetition"
                    WHERE competition_id = :id
                )
            """),
            {"id": competition_id}
        )
        # 3. Delete UserCompetitions
        session.execute(
            sqlalchemy.text("DELETE FROM \"UserCompetition\" WHERE competition_id = :id"),
            {"id": competition_id}
        )
        # 4. Delete the competition itself
        session.execute(
            sqlalchemy.text("DELETE FROM \"Competition\" WHERE id = :id"),
            {"id": competition_id}
        )
        session.commit()

        logger.info(f"Successfully deleted competition: {competition_name} (ID: {competition_id})")
        return {"message": f"Competition '{competition_name}' deleted successfully", "competition_id": competition_id}, 200
    except Exception as e:
        logger.error(f"Error deleting competition: {str(e)}")
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()

@competition_bp.route('/competitions/cleanup', methods=['DELETE'])
def cleanup_competitions():
    """
    Endpoint to delete all competitions except the default one (ID '1').
    This will cascade delete all associated UserCompetitions and Attempts.
    Query params:
        - keep_id: ID of the competition to keep (default: '1')
    """
    session = None
    try:
        keep_id = request.args.get('keep_id', '1')
        logger.info(f"Cleaning up competitions, keeping ID: {keep_id}")
        session = get_db_connection()
        
        # First get all competitions that will be deleted
        result = session.execute(
            sqlalchemy.text("SELECT id, name FROM \"Competition\" WHERE id != :keep_id"),
            {"keep_id": keep_id}
        )
        
        competitions_to_delete = []
        for row in result:
            competitions_to_delete.append({
                "id": row._mapping.get('id'),
                "name": row._mapping.get('name')
            })
        
        if not competitions_to_delete:
            return {"message": "No competitions to delete", "deleted": []}, 200
        
        # Delete all competitions except the one to keep
        session.execute(
            sqlalchemy.text("DELETE FROM \"Competition\" WHERE id != :keep_id"),
            {"keep_id": keep_id}
        )
        session.commit()
        
        logger.info(f"Successfully deleted {len(competitions_to_delete)} competitions")
        return {
            "message": f"Deleted {len(competitions_to_delete)} competitions, kept ID: {keep_id}",
            "deleted": competitions_to_delete,
            "kept_id": keep_id
        }, 200
    except Exception as e:
        logger.error(f"Error cleaning up competitions: {str(e)}")
        if session:
            session.rollback()
        return {"error": str(e)}, 500
    finally:
        if session:
            session.close()

@competition_bp.route('/join_competition', methods=['POST'])
def join_competition():
    """
    Endpoint to join a competition.
    Expects JSON payload with user competition details.
    """
    try:
        request_data = request.json
        
        # Generate a UUID for the user competition
        usercomp_id = str(uuid.uuid4())
        
        # Prepare data with proper UUID format
        data = {
            "id": usercomp_id,
            "user_id": request_data.get("user_id"),
            "competition_id": request_data.get("competition_id"),
            "weight_class": request_data.get("weight_class"),
            "gender": request_data.get("gender")
        }
        
        insert_query = sqlalchemy.text(
            """
            INSERT INTO "UserCompetition" (id, user_id, competition_id, weight_class, gender)
            VALUES (:id, :user_id, :competition_id, :weight_class, :gender)
            RETURNING id;
            """
        )

        session = get_db_connection()
        try:
            result = session.execute(insert_query, data)
            user_competition_id = result.fetchone()[0]
            session.commit()
            
            return {"message": "Joined competition successfully!", "usercompetition_id": str(user_competition_id)}, 201
        except Exception as e:
            session.rollback()
            logger.error(f"Database error joining competition: {str(e)}")
            raise
        finally:
            session.close()
    except Exception as e:
        logger.error(f"Error joining competition: {str(e)}")
        return {"error": str(e)}, 500

@competition_bp.route('/competitions/<string:competition_id>/participants/<string:participant_id>/attempts/<string:attempt_id>')
def get_attempt_details(competition_id, participant_id, attempt_id):
    """
    Endpoint that queries details for a specific attempt including video URL.
    """
    try:
        logger.info(f"Fetching attempt details: competition_id={competition_id}, participant_id={participant_id}, attempt_id={attempt_id}")
        session = get_db_connection()
        try:
            row = session.execute(
                sqlalchemy.text("""
                    SELECT a.id, 
                           uc.user_id as participant_id, 
                           uc.competition_id,
                           u.name as participant_name,
                           a.lift_type, 
                           a.weight_kg as weight, 
                           a.status,
                           a.video_url,
                           a.video_deleted_at,
                           a.delete_video_after_analysis,
                           a.lift_type_source,
                           a.lift_type_confidence,
                           lr.processing_status AS analysis_status
                    FROM "Attempt" a
                    JOIN "UserCompetition" uc ON a.user_competition_id = uc.id
                    JOIN "User" u ON uc.user_id = u.id
                    LEFT JOIN "LiftingResult" lr ON lr.attempt_id = a.id
                    WHERE uc.competition_id = :competition_id
                    AND uc.user_id = :participant_id
                    AND a.id = :attempt_id
                """),
                {
                    "competition_id": competition_id,
                    "participant_id": participant_id,
                    "attempt_id": attempt_id
                }
            ).fetchone()
            
            if not row:
                logger.warning(f"Attempt not found: competition_id={competition_id}, participant_id={participant_id}, attempt_id={attempt_id}")
                return jsonify({"error": "Attempt not found"}), 404
                
            # Convert row to dict
            result = {}
            for column, value in row._mapping.items():
                # Handle non-JSON serializable types
                if isinstance(value, (datetime.datetime, datetime.date)):
                    result[column] = value.isoformat()
                else:
                    result[column] = value
            from toms_gym.services.lift_type_auto import needs_lift_type
            result['needs_lift_type'] = needs_lift_type(
                result.get('lift_type'), result.pop('analysis_status', None))
            mask_deleted_video(result)
            result['delete_video_after_analysis'] = bool(result.get('delete_video_after_analysis'))

            # Process video URL if available
            if result.get('video_url'):
                logger.info(f"Original video URL: {result['video_url']}")
                
                # Ensure the URL is properly formatted
                video_url = result['video_url']
                
                # Detect if mobile client
                is_mobile = is_mobile_device(request)
                
                # Transform URL for client device
                if is_mobile:
                    logger.info(f"Mobile device detected, transforming URL")
                    video_url = transform_video_url(video_url)
                    result['video_url'] = video_url
                
                logger.info(f"Final video URL: {result['video_url']}")
            else:
                logger.warning(f"No video URL found for attempt: {attempt_id}")
            
            logger.info(f"Successfully retrieved attempt details for {attempt_id}")
            return jsonify(result)
        except Exception as e:
            logger.error(f"Database error getting attempt details: {str(e)}, traceback: {traceback.format_exc()}")
            raise
        finally:
            session.close()
    except Exception as e:
        error_details = {
            "error_type": type(e).__name__,
            "error_message": str(e),
            "traceback": traceback.format_exc(),
            "competition_id": competition_id,
            "participant_id": participant_id,
            "attempt_id": attempt_id,
            "request_path": request.path,
            "request_args": dict(request.args),
            "request_headers": {k: v for k, v in request.headers.items()},
        }
        logger.error(f"Error getting attempt details: {str(e)}")
        logger.error(f"Detailed error info: {json.dumps(error_details, default=str)}")
        return jsonify({"error": f"Server error: {type(e).__name__} - {str(e)}"}), 500

@competition_bp.route('/random-video')
def get_random_video():
    """
    Endpoint that returns a random video from the bucket
    """
    global _current_video_index
    try:
        # Get video blobs with caching
        video_blobs = _get_video_blobs()
        
        if not video_blobs:
            return jsonify({"error": "No videos available"}), 404
            
        # Pick a random video
        index = random.randint(0, len(video_blobs) - 1)
        _current_video_index = index
        blob = video_blobs[index]
        
        # Get basic video data
        video_data = _get_video_data(blob)
        
        # Transform the URL before returning it to client
        video_data['video_url'] = transform_video_url(
            video_data['video_url'], 
            blob_name=blob.name
        )
        
        # Return the video data
        return jsonify(video_data)
    except Exception as e:
        logger.error(f"Error getting random video: {str(e)}")
        return jsonify({"error": str(e)}), 500

@competition_bp.route('/next-video')
def get_next_video():
    """
    Endpoint that returns the next video in sequence
    """
    global _current_video_index
    try:
        # Get video blobs with caching
        video_blobs = _get_video_blobs()
        
        if not video_blobs:
            return jsonify({"error": "No videos available"}), 404
            
        # Move to next video
        _current_video_index = (_current_video_index + 1) % len(video_blobs)
        blob = video_blobs[_current_video_index]
        
        # Get basic video data
        video_data = _get_video_data(blob)
        
        # Transform the URL before returning it to client
        video_data['video_url'] = transform_video_url(
            video_data['video_url'], 
            blob_name=blob.name
        )
        
        # Return the video data
        return jsonify(video_data)
    except Exception as e:
        logger.error(f"Error getting next video: {str(e)}")
        return jsonify({"error": str(e)}), 500

@competition_bp.route('/video/<path:video_path>')
def serve_video(video_path):
    """
    Endpoint to serve a video from GCS.
    For mobile devices, always use direct streaming for better compatibility.
    """
    try:
        # Use our helper to detect mobile devices
        is_mobile = is_mobile_device(request)
        is_android = 'android' in request.user_agent.string.lower() if request.user_agent else False
        is_linux = ('linux' in request.user_agent.platform.lower() if request.user_agent else False) or \
                   ('x11' in request.user_agent.string.lower() if request.user_agent else False)
        
        logger.info(f"Video request from: UA={request.user_agent.string[:100] if request.user_agent else 'Unknown'}")
        logger.info(f"Device detection: Mobile={is_mobile}, Android={is_android}, Linux={is_linux}")
        
        # Clean the path to ensure it's properly formatted
        clean_path = video_path.strip('/')
        if not clean_path.startswith('videos/'):
            clean_path = f"videos/{clean_path}"
        
        logger.info(f"Serving video: {clean_path}")
        
        # Get the video from GCS
        try:
            storage_client = storage.Client()
            bucket = storage_client.bucket(GCS_BUCKET_NAME)
            blob = bucket.blob(clean_path)
            
            if not blob.exists():
                logger.warning(f"Video not found at path: {clean_path}")
                # Try listing files in the bucket to debug
                all_blobs = list(bucket.list_blobs(prefix='videos/'))
                video_blobs = [b.name for b in all_blobs if b.name.lower().endswith(('.mp4', '.mov'))]
                logger.info(f"Available videos: {video_blobs[:10]}...")
                return jsonify({"error": "Video not found", "path": clean_path}), 404
        except Exception as blob_error:
            logger.error(f"Error accessing GCS: {str(blob_error)}")
            return jsonify({"error": "Storage access error", "details": str(blob_error)}), 500
            
        # Determine content type based on file extension
        content_type = "video/mp4"
        file_extension = clean_path.lower().split('.')[-1]
        
        if file_extension == 'mov':
            # For Android or Linux, use more compatible MIME type
            if is_android or is_linux:
                content_type = "video/mp4"  # More compatible with Android and Linux
                logger.info(f"Android or Linux detected, using content_type: {content_type}")
            else:
                content_type = "video/quicktime"
        elif file_extension == 'webm':
            content_type = "video/webm"
            
        logger.info(f"Content type: {content_type}")
        
        # Generate direct URL for access
        direct_url = f"https://storage.googleapis.com/{GCS_BUCKET_NAME}/{clean_path}"
        
        # For mobile devices, transform URL if needed
        if is_mobile or 'mobile' in request.args:
            # Apply our URL transformation to ensure consistent handling 
            direct_url = transform_video_url(direct_url, blob_name=clean_path, force_production=True)
        
        # For all devices, use enhanced headers
        logger.info(f"Using direct GCS URL for {'mobile' if is_mobile else 'desktop'} device")
            
        # Create response with appropriate headers for the device
        response = redirect(direct_url, code=302)
        response.headers['Content-Type'] = content_type
        response.headers['Accept-Ranges'] = 'bytes'
        response.headers['Access-Control-Allow-Origin'] = '*'
        response.headers['Access-Control-Allow-Methods'] = 'GET, HEAD, OPTIONS'
        response.headers['Access-Control-Allow-Headers'] = 'Content-Type, Range, Content-Length, Accept-Ranges'
        response.headers['Access-Control-Expose-Headers'] = 'Content-Range, Content-Length, Accept-Ranges'
        response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
            
        # For Android or Linux, set additional compatibility headers
        if is_android or is_linux:
            # Ensure proper caching and avoid unnecessary redirects
            response.headers['X-Content-Type-Options'] = 'nosniff'
            response.headers['Content-Disposition'] = f'inline; filename="{clean_path.split("/")[-1]}"'
            logger.info(f"Adding {'Android' if is_android else 'Linux'}-specific headers for compatibility")
        
        # Add extra debug info in the headers
        response.headers['X-Video-Path'] = clean_path
        response.headers['X-Content-Type-Detected'] = content_type
        response.headers['X-Device-Type'] = 'mobile' if is_mobile else 'desktop'
        
        return response
                
    except Exception as e:
        logger.error(f"Error serving video: {str(e)}")
        return jsonify({"error": "Error serving video", "details": str(e)}), 500

@competition_bp.route('/health')
def health_check():
    """
    Simple health check endpoint for monitoring
    """
    return jsonify({
        "status": "healthy", 
        "timestamp": datetime.datetime.now().isoformat(),
        "service": "toms-gym-backend"
    }) 
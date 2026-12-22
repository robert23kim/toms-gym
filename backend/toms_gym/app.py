# app.py
import os
from flask import Flask, request, jsonify
from flask_cors import CORS
from dotenv import load_dotenv
import datetime
import secrets
from toms_gym.utils.json_encoder import CustomJSONEncoder
import logging

# Import route blueprints
from toms_gym.routes.competition_routes import competition_bp
from toms_gym.routes.user_routes import user_bp
from toms_gym.routes.attempt_routes import attempt_bp
from toms_gym.routes.upload_routes import upload_bp
from toms_gym.routes.auth_routes import auth_bp
from toms_gym.routes.telemetry_routes import telemetry_bp
from toms_gym.routes.admin_routes import admin_bp
from toms_gym.routes.weekly_lifts_routes import weekly_lifts_bp
from toms_gym.config import get_config, Config
from toms_gym.db import cleanup_session

# Import integrations
from toms_gym.integrations.email_upload import email_upload_bp, start_background_processor
from toms_gym.integrations.bowling_processor import start_bowling_processor
from toms_gym.integrations.lifting_processor import start_lifting_processor
from toms_gym.routes.bowling_routes import bowling_bp
from toms_gym.routes.lifting_routes import lifting_bp
from toms_gym.routes.golf_routes import golf_bp
from toms_gym.routes.short_link_routes import short_link_bp
from toms_gym.routes.jobs_routes import jobs_bp
from toms_gym.routes.ticket_routes import ticket_bp
from toms_gym.routes.recount_routes import recount_bp
from toms_gym.routes.achievement_routes import achievement_bp
from toms_gym.routes.bowling_sheet_routes import bowling_sheet_bp

load_dotenv()

def run_startup_migrations():
    """Run any pending database migrations on startup"""
    try:
        from toms_gym.db import get_db_connection
        import sqlalchemy
        session = get_db_connection()

        # Add 'Bicep Curl' to lift_type enum if not exists
        try:
            session.execute(sqlalchemy.text("ALTER TYPE lift_type ADD VALUE IF NOT EXISTS 'Bicep Curl'"))
            session.commit()
            logging.info("Added 'Bicep Curl' to lift_type enum")
        except Exception as e:
            session.rollback()
            # Ignore if already exists or other non-critical errors
            logging.info(f"Enum migration note: {e}")

        # Add 'Bowling' to lift_type enum if not exists
        try:
            session.execute(sqlalchemy.text("ALTER TYPE lift_type ADD VALUE IF NOT EXISTS 'Bowling'"))
            session.commit()
            logging.info("Added 'Bowling' to lift_type enum")
        except Exception as e:
            session.rollback()
            logging.info(f"Bowling enum migration note: {e}")

        # Add 'Plank' to lift_type enum if not exists (migration 009)
        try:
            session.execute(sqlalchemy.text("ALTER TYPE lift_type ADD VALUE IF NOT EXISTS 'Plank'"))
            session.commit()
            logging.info("Added 'Plank' to lift_type enum")
        except Exception as e:
            session.rollback()
            logging.info(f"Plank enum migration note: {e}")

        # Add 'Pushup' to lift_type enum if not exists (migration 016)
        try:
            session.execute(sqlalchemy.text("ALTER TYPE lift_type ADD VALUE IF NOT EXISTS 'Pushup'"))
            session.commit()
            logging.info("Added 'Pushup' to lift_type enum")
        except Exception as e:
            session.rollback()
            logging.info(f"Pushup enum migration note: {e}")

        # Add 'Situp' to lift_type enum if not exists (migration 019)
        try:
            session.execute(sqlalchemy.text("ALTER TYPE lift_type ADD VALUE IF NOT EXISTS 'Situp'"))
            session.commit()
            logging.info("Added 'Situp' to lift_type enum")
        except Exception as e:
            session.rollback()
            logging.info(f"Situp enum migration note: {e}")

        # Add 'Auto' to lift_type enum if not exists (migration 020)
        try:
            session.execute(sqlalchemy.text("ALTER TYPE lift_type ADD VALUE IF NOT EXISTS 'Auto'"))
            session.commit()
            logging.info("Added 'Auto' to lift_type enum")
        except Exception as e:
            session.rollback()
            logging.info(f"Auto enum migration note: {e}")

        # Who set Attempt.lift_type and how sure the engine was (migration 020)
        try:
            present = session.execute(sqlalchemy.text("""
                SELECT count(*) FROM information_schema.columns
                WHERE table_schema = current_schema() AND table_name = 'Attempt'
                  AND column_name IN ('lift_type_source', 'lift_type_confidence')
            """)).scalar()
            session.commit()
            if present != 2:
                # ALTER takes ACCESS EXCLUSIVE even when the columns exist; never queue every Attempt reader behind it.
                session.execute(sqlalchemy.text("SET LOCAL lock_timeout = '5s'"))
                session.execute(sqlalchemy.text("""
                    ALTER TABLE "Attempt"
                        ADD COLUMN IF NOT EXISTS lift_type_source TEXT NOT NULL DEFAULT 'user',
                        ADD COLUMN IF NOT EXISTS lift_type_confidence REAL
                """))
                session.commit()
            logging.info("Attempt lift_type_source 020 migration complete")
        except Exception as e:
            session.rollback()
            logging.info(f"Attempt lift_type_source 020 migration note: {e}")

        # Delete my video after analysis (migration 021)
        try:
            present = session.execute(sqlalchemy.text("""
                SELECT count(*) FROM information_schema.columns
                WHERE table_schema = current_schema() AND table_name = 'Attempt'
                  AND column_name IN ('delete_video_after_analysis', 'video_deleted_at')
            """)).scalar()
            session.commit()
            if present != 2:
                session.execute(sqlalchemy.text("SET LOCAL lock_timeout = '5s'"))
                session.execute(sqlalchemy.text("""
                    ALTER TABLE "Attempt"
                        ADD COLUMN IF NOT EXISTS delete_video_after_analysis BOOLEAN NOT NULL DEFAULT false,
                        ADD COLUMN IF NOT EXISTS video_deleted_at TIMESTAMPTZ
                """))
                session.commit()
            logging.info("Attempt video retention 021 migration complete")
        except Exception as e:
            session.rollback()
            logging.error(f"Attempt video retention 021 migration FAILED: {e}")

        # Recorder clip orientation, clockwise degrees to upright (migration 022)
        try:
            present = session.execute(sqlalchemy.text("""
                SELECT count(*) FROM information_schema.columns
                WHERE table_schema = current_schema() AND table_name = 'Attempt'
                  AND column_name = 'video_rotation'
            """)).scalar()
            session.commit()
            if not present:
                session.execute(sqlalchemy.text("SET LOCAL lock_timeout = '5s'"))
                session.execute(sqlalchemy.text("""
                    ALTER TABLE "Attempt" ADD COLUMN IF NOT EXISTS video_rotation SMALLINT
                """))
                session.commit()
            logging.info("Attempt video_rotation 022 migration complete")
        except Exception as e:
            session.rollback()
            logging.error(f"Attempt video_rotation 022 migration FAILED: {e}")

        # Recount requests, second opinion on a lift analysis (migration 023)
        try:
            present = session.execute(sqlalchemy.text("""SELECT to_regclass('"Recount"') IS NOT NULL""")).scalar()
            session.commit()
            if not present:
                session.execute(sqlalchemy.text("SET LOCAL lock_timeout = '5s'"))
                session.execute(sqlalchemy.text("""
                    CREATE TABLE IF NOT EXISTS "Recount" (
                        id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        attempt_id          UUID NOT NULL REFERENCES "Attempt"(id) ON DELETE CASCADE,
                        claimant_user_id    UUID REFERENCES "User"(id) ON DELETE SET NULL,
                        claimant_is_admin   BOOLEAN NOT NULL DEFAULT false,
                        metric              TEXT NOT NULL CHECK (metric IN ('reps', 'hold_s')),
                        machine_value       NUMERIC(7,2) NOT NULL,
                        claimed_value       NUMERIC(7,2) NOT NULL,
                        note                TEXT CHECK (note IS NULL OR length(note) <= 280),
                        first_report        JSONB NOT NULL,
                        reviewer_value      NUMERIC(7,2),
                        reviewer_counted_at TIMESTAMPTZ,
                        final_value         NUMERIC(7,2),
                        status              TEXT NOT NULL DEFAULT 'open'
                                            CHECK (status IN ('open', 'accepted', 'kept', 'unverifiable',
                                                              'reverted', 'void')),
                        decide_by           TIMESTAMPTZ NOT NULL,
                        reopened_at         TIMESTAMPTZ,
                        decided_at          TIMESTAMPTZ,
                        decided_by          TEXT CHECK (decided_by IN ('admin', 'second_engine')),
                        reverted_at         TIMESTAMPTZ,
                        void_reason         TEXT,
                        reader_status       TEXT CHECK (reader_status IN ('not_offered', 'queued', 'processing',
                                                                          'completed', 'failed')),
                        reader_reason       TEXT,
                        reader_revision     TEXT,
                        reader_request      JSONB,
                        reader_value        NUMERIC(7,2),
                        reader_report       JSONB,
                        reader_annotated_video_url TEXT,
                        reader_tries        SMALLINT NOT NULL DEFAULT 0,
                        reader_error        TEXT,
                        created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
                        updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
                    )
                """))
                session.execute(sqlalchemy.text("""
                    CREATE UNIQUE INDEX IF NOT EXISTS uq_recount_live_attempt
                        ON "Recount" (attempt_id) WHERE status <> 'void'
                """))
                session.execute(sqlalchemy.text("""
                    CREATE INDEX IF NOT EXISTS idx_recount_status_created_at
                        ON "Recount" (status, created_at DESC)
                """))
                session.execute(sqlalchemy.text("""
                    CREATE INDEX IF NOT EXISTS idx_recount_claimant_status
                        ON "Recount" (claimant_user_id, status)
                """))
                session.commit()
            decided_by = session.execute(sqlalchemy.text("""
                SELECT count(*) FROM information_schema.columns
                WHERE table_schema = current_schema() AND table_name = 'Recount' AND column_name = 'decided_by'
            """)).scalar()
            session.commit()
            if not decided_by:
                session.execute(sqlalchemy.text("SET LOCAL lock_timeout = '5s'"))
                session.execute(sqlalchemy.text("""
                    ALTER TABLE "Recount" ADD COLUMN IF NOT EXISTS decided_by TEXT
                        CHECK (decided_by IN ('admin', 'second_engine'))
                """))
                session.commit()
            logging.info("Recount 023 migration complete")
        except Exception as e:
            session.rollback()
            logging.error(f"Recount 023 migration FAILED: {e}")

        # Create BowlingResult table if not exists
        try:
            session.execute(sqlalchemy.text("""
                CREATE TABLE IF NOT EXISTS "BowlingResult" (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    attempt_id UUID REFERENCES "Attempt"(id) UNIQUE,
                    processing_status TEXT DEFAULT 'queued',
                    debug_video_url TEXT,
                    trajectory_png_url TEXT,
                    board_at_pins DECIMAL(5,2),
                    entry_board DECIMAL(5,2),
                    processing_time_s DECIMAL(8,2),
                    detection_rate DECIMAL(5,2),
                    error_message TEXT,
                    created_at TIMESTAMPTZ DEFAULT now(),
                    updated_at TIMESTAMPTZ DEFAULT now()
                )
            """))
            session.execute(sqlalchemy.text("""
                CREATE INDEX IF NOT EXISTS idx_bowling_result_processing_status
                    ON "BowlingResult" (processing_status)
            """))
            session.commit()
            logging.info("BowlingResult table migration complete")
        except Exception as e:
            session.rollback()
            logging.info(f"BowlingResult migration note: {e}")

        # Add lane edge columns if not exists (migration 005)
        try:
            session.execute(sqlalchemy.text("""
                ALTER TABLE "BowlingResult"
                    ADD COLUMN IF NOT EXISTS lane_edges_auto JSONB,
                    ADD COLUMN IF NOT EXISTS lane_edges_manual JSONB,
                    ADD COLUMN IF NOT EXISTS frame_url TEXT
            """))
            session.commit()
            logging.info("Lane edge columns migration complete")
        except Exception as e:
            session.rollback()
            logging.info(f"Lane edge columns migration note: {e}")

        # Add annotation and frames_url columns (migration 006)
        try:
            session.execute(sqlalchemy.text("""
                ALTER TABLE "BowlingResult"
                    ADD COLUMN IF NOT EXISTS annotation JSONB,
                    ADD COLUMN IF NOT EXISTS frames_url TEXT
            """))
            session.commit()
            logging.info("Annotation columns migration complete")
        except Exception as e:
            session.rollback()
            logging.info(f"Annotation columns migration note: {e}")

        # Create ShortLink table if not exists (migration 010)
        try:
            session.execute(sqlalchemy.text("""
                CREATE TABLE IF NOT EXISTS "ShortLink" (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    short_code TEXT NOT NULL UNIQUE,
                    target_url TEXT NOT NULL,
                    created_by_user_id UUID REFERENCES "User"(id) ON DELETE SET NULL,
                    created_at TIMESTAMPTZ DEFAULT now()
                )
            """))
            session.execute(sqlalchemy.text("""
                CREATE INDEX IF NOT EXISTS idx_short_link_short_code
                    ON "ShortLink" (short_code)
            """))
            session.commit()
            logging.info("ShortLink table migration complete")
        except Exception as e:
            session.rollback()
            logging.info(f"ShortLink migration note: {e}")

        # Create Ticket table if not exists (migration 012)
        try:
            session.execute(sqlalchemy.text("""
                CREATE TABLE IF NOT EXISTS "Ticket" (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    type TEXT NOT NULL CHECK (type IN ('bug', 'feature')),
                    title TEXT NOT NULL,
                    description TEXT NOT NULL,
                    page_url TEXT,
                    contact_email TEXT,
                    user_id UUID REFERENCES "User"(id) ON DELETE SET NULL,
                    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'closed')),
                    created_at TIMESTAMPTZ DEFAULT now(),
                    updated_at TIMESTAMPTZ DEFAULT now()
                )
            """))
            session.execute(sqlalchemy.text("""
                CREATE INDEX IF NOT EXISTS idx_ticket_status_created_at
                    ON "Ticket" (status, created_at DESC)
            """))
            session.commit()
            logging.info("Ticket table migration complete")
        except Exception as e:
            session.rollback()
            logging.info(f"Ticket migration note: {e}")

        # Add is_test flag to User + backfill bot/e2e accounts (migration 013)
        # Excludes flagged users from public leaderboards / Top Lifts. Golf guest
        # users (*@guest.tomsgym.local) are real people and are never flagged.
        try:
            session.execute(sqlalchemy.text("""
                ALTER TABLE "User"
                    ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT false
            """))
            session.execute(sqlalchemy.text("""
                UPDATE "User"
                SET is_test = true
                WHERE is_test = false
                  AND email NOT LIKE '%@guest.tomsgym.local'
                  AND (
                        name LIKE 'e2e-lift-%'
                     OR name = 'T30G Upload Bot'
                     OR email LIKE 'e2e-lift-%'
                     OR email LIKE '%@e2e.tomsgym.local'
                  )
            """))
            session.execute(sqlalchemy.text("""
                CREATE INDEX IF NOT EXISTS idx_user_is_test
                    ON "User"(is_test) WHERE is_test = true
            """))
            session.commit()
            logging.info("User is_test migration complete")
        except Exception as e:
            session.rollback()
            logging.info(f"User is_test migration note: {e}")

        # Chosen avatar catalog key on User (migration 015) — challenge
        # champions feature; resolved to a URL via services/achievements.py.
        try:
            session.execute(sqlalchemy.text(
                'ALTER TABLE "User" ADD COLUMN IF NOT EXISTS avatar TEXT'
            ))
            session.commit()
            logging.info("User avatar migration complete")
        except Exception as e:
            session.rollback()
            logging.info(f"User avatar migration note: {e}")

        # Create BowlingScoreSheet / BowlingGame tables (migration 017) —
        # photographed score sheets. Games stay unclaimed (user_id NULL) until
        # the uploader picks their row on the review page.
        try:
            session.execute(sqlalchemy.text("""
                CREATE TABLE IF NOT EXISTS "BowlingScoreSheet" (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    user_id UUID REFERENCES "User"(id) ON DELETE CASCADE,
                    sheet_type TEXT NOT NULL CHECK (sheet_type IN ('night', 'game')),
                    played_on DATE NOT NULL,
                    image_url TEXT NOT NULL,
                    parser TEXT,
                    raw_parse JSONB,
                    processing_status TEXT NOT NULL DEFAULT 'parsed'
                        CHECK (processing_status IN ('parsed', 'failed', 'confirmed')),
                    error_message TEXT,
                    team_name TEXT,
                    created_at TIMESTAMPTZ DEFAULT now(),
                    updated_at TIMESTAMPTZ DEFAULT now()
                )
            """))
            session.execute(sqlalchemy.text("""
                CREATE TABLE IF NOT EXISTS "BowlingGame" (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    sheet_id UUID NOT NULL REFERENCES "BowlingScoreSheet"(id) ON DELETE CASCADE,
                    user_id UUID REFERENCES "User"(id) ON DELETE SET NULL,
                    player_name TEXT NOT NULL,
                    game_number INT NOT NULL,
                    total_score INT,
                    hdcp INT,
                    frames JSONB,
                    computed_total INT,
                    flagged BOOLEAN NOT NULL DEFAULT false,
                    flag_reason TEXT,
                    confidence REAL,
                    played_on DATE NOT NULL,
                    created_at TIMESTAMPTZ DEFAULT now(),
                    UNIQUE (sheet_id, player_name, game_number)
                )
            """))
            session.execute(sqlalchemy.text("""
                CREATE INDEX IF NOT EXISTS idx_bowlinggame_user
                    ON "BowlingGame" (user_id, played_on DESC)
            """))
            session.execute(sqlalchemy.text("""
                CREATE INDEX IF NOT EXISTS idx_bowlingscoresheet_user
                    ON "BowlingScoreSheet" (user_id, played_on DESC)
            """))
            session.commit()
            logging.info("BowlingScoreSheet 017 migration complete")
        except Exception as e:
            session.rollback()
            logging.info(f"BowlingScoreSheet 017 migration note: {e}")

        # BowlingPlayerLink (migration 018) — which profile each sheet name saves to, per uploader
        try:
            session.execute(sqlalchemy.text("""
                CREATE TABLE IF NOT EXISTS "BowlingPlayerLink" (
                    owner_user_id UUID NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
                    player_name TEXT NOT NULL,
                    user_id UUID NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
                    created_at TIMESTAMPTZ DEFAULT now(),
                    updated_at TIMESTAMPTZ DEFAULT now(),
                    PRIMARY KEY (owner_user_id, player_name)
                )
            """))
            session.commit()
            logging.info("BowlingPlayerLink 018 migration complete")
        except Exception as e:
            session.rollback()
            logging.info(f"BowlingPlayerLink 018 migration note: {e}")

        # Create MagicLinkToken table (migration 014) — one-time passwordless
        # sign-in links. Only the token hash is stored; single-use is enforced
        # by an atomic UPDATE in the consume route.
        try:
            session.execute(sqlalchemy.text("""
                CREATE TABLE IF NOT EXISTS "MagicLinkToken" (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    token_hash TEXT NOT NULL UNIQUE,
                    user_id UUID NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
                    email TEXT NOT NULL,
                    expires_at TIMESTAMPTZ NOT NULL,
                    used_at TIMESTAMPTZ,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """))
            session.execute(sqlalchemy.text("""
                CREATE INDEX IF NOT EXISTS idx_magic_link_token_hash
                    ON "MagicLinkToken" (token_hash)
            """))
            session.execute(sqlalchemy.text("""
                CREATE INDEX IF NOT EXISTS idx_magic_link_email_created
                    ON "MagicLinkToken" (email, created_at DESC)
            """))
            session.commit()
            logging.info("MagicLinkToken table migration complete")
        except Exception as e:
            session.rollback()
            logging.info(f"MagicLinkToken migration note: {e}")

        session.close()
    except Exception as e:
        logging.warning(f"Startup migration skipped: {e}")

# Run migrations
run_startup_migrations()

# Set up logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = Flask(__name__)

# Load configuration
config = get_config()
app.config.from_object(config)

# Override JWT_SECRET_KEY from env if explicitly set (otherwise config default is used)
if os.environ.get('JWT_SECRET_KEY'):
    app.config['JWT_SECRET_KEY'] = os.environ['JWT_SECRET_KEY']

# Set custom JSON encoder
app.json_encoder = CustomJSONEncoder

# Basic configuration
app.secret_key = os.environ.get('APP_SECRET_KEY', secrets.token_hex(16))
app.config['UPLOAD_FOLDER'] = 'uploads'
app.config['MAX_CONTENT_LENGTH'] = 500 * 1024 * 1024  # 500 MB max upload size
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

# Frontend URL for redirects
app.config['FRONTEND_URL'] = os.environ.get('FRONTEND_URL', 'http://localhost:3000')

# Configure CORS with more permissive settings
CORS(app, resources={
    r"/*": {
        "origins": ["*", "http://localhost:8085", "http://localhost:3000", "http://localhost:8080", "http://localhost:8082"],
        "allow_headers": "*",
        "expose_headers": "*",
        "supports_credentials": True
    }
})

# Register blueprints
app.register_blueprint(competition_bp)
app.register_blueprint(user_bp)
app.register_blueprint(attempt_bp)
app.register_blueprint(upload_bp)
app.register_blueprint(auth_bp, url_prefix='/auth')
app.register_blueprint(admin_bp)
app.register_blueprint(weekly_lifts_bp)
app.register_blueprint(email_upload_bp, url_prefix='/integrations')
app.register_blueprint(bowling_bp)
app.register_blueprint(bowling_sheet_bp)
app.register_blueprint(lifting_bp)
app.register_blueprint(golf_bp)
app.register_blueprint(telemetry_bp)
app.register_blueprint(short_link_bp)
app.register_blueprint(jobs_bp)
app.register_blueprint(ticket_bp)
app.register_blueprint(recount_bp)
app.register_blueprint(achievement_bp)

# Start email processor if enabled
start_background_processor()

# Start bowling processor if enabled
start_bowling_processor()

# Start lifting processor if enabled
start_lifting_processor()

# Clean up scoped DB session after every request to prevent
# broken transactions from leaking across requests
app.teardown_appcontext(cleanup_session)

@app.route('/health')
def health():
    """Health check endpoint"""
    return jsonify({
        "service": "toms-gym-backend",
        "status": "healthy",
        "timestamp": str(datetime.datetime.now())
    })

@app.route('/')
def hello():
    return "Hello from Toms Gym!"

@app.after_request
def after_request(response):
    # Log request info
    logger.info(f"Request: {request.method} {request.path}")
    return response

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)



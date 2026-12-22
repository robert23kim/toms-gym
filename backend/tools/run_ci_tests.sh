#!/usr/bin/env bash
# DB-free backend test gate, used by .github/workflows/ci-cd.yml and runnable
# locally: cd backend && tools/run_ci_tests.sh
#
# tests/conftest.py has an autouse session fixture (init_db) that connects to
# the real Cloud SQL instance, so CI runs with --noconftest and selects only
# the suites that are pure or mock the DB themselves. Tests that need the
# conftest's live-DB fixtures are deselected below; run those locally with
# DB credentials.
set -euo pipefail
cd "$(dirname "$0")/.."

PYTHON="${PYTHON:-python}"

exec "$PYTHON" -m pytest \
  tests/test_handicap.py \
  tests/test_scorecard_grid.py \
  tests/test_challenge_leaderboard.py \
  tests/test_consistency.py \
  tests/test_guest_round_classify.py \
  tests/test_golf_parser.py \
  tests/test_competition_routes.py \
  tests/test_analysis_notify.py \
  tests/test_analysis_notify_subject.py \
  tests/test_lift_history.py \
  tests/test_lifting_processor_mapping.py \
  tests/test_lifting_routes.py \
    tests/test_analysis_timing.py \
    tests/test_upload_composite.py \
    tests/test_bodyweight_weight.py \
    tests/test_db_guard.py \
  tests/test_achievements.py \
  tests/test_champions.py \
  tests/test_magic_link.py \
  tests/test_public_user_fields.py \
  tests/test_auth_user_self_only.py \
  tests/test_register_route.py \
  tests/test_og_card.py \
  tests/test_week_sheet.py \
  tests/test_week_sheet_routes.py \
  tests/test_bowling_sheet_parser.py \
  tests/test_bowling_score.py \
  tests/test_bowling_insights.py \
  tests/test_lift_type_auto.py \
  tests/test_lift_type_auto_pg.py \
  tests/test_bowling_sheet_parser.py \
  tests/test_video_retention.py \
  tests/test_video_retention_pg.py \
  tests/test_attempt_get_route.py \
  tests/test_video_rotation.py \
  tests/test_recount.py \
  tests/test_recount_pg.py \
  --noconftest -q \
  --deselect tests/test_golf_parser.py::test_rate_limit_bypass_is_wired \
  --deselect tests/test_golf_parser.py::test_upload_resolves_existing_course_by_name \
  --deselect tests/test_golf_parser.py::test_upload_creates_pending_course_on_miss \
  --deselect tests/test_golf_parser.py::test_upload_marks_needs_tee_when_no_tee_on_course \
  --deselect tests/test_competition_routes.py::test_get_competitions \
  --deselect tests/test_competition_routes.py::test_get_nonexistent_competition \
  --deselect tests/test_competition_routes.py::test_create_competition \
  --deselect tests/test_competition_routes.py::test_get_competition_by_id

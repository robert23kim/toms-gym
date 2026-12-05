# Gate notes 2026-11-28 (pre-flight, delete video after analysis)

## 1 gcloud: writable
project = toms-gym; `gcloud auth print-access-token >/dev/null` -> TOKEN_OK.

## 2 cloudrun: writable (read)
backend latestReadyRevision my-python-backend-00199-tg7; frontend my-frontend-00209-6rt.
Backend SA: toms-gym-service@toms-gym.iam.gserviceaccount.com. `gsutil iam get`: that SA holds roles/storage.objectAdmin on the bucket (includes object delete). Also allUsers objectViewer (objects are public-read by URL). Prior evidence: upload_routes._delete_in_background already deletes composite parts in prod.
Prod env var NAMES (no values): ADMIN_TOKEN ANALYSIS_DISPATCH_MODE ANALYSIS_SERVICE_URL ANALYSIS_TASKS_QUEUE AUTO_LIFT_TYPE BACKEND_URL BOWLING_POLL_INTERVAL BOWLING_PROCESSOR_ENABLED DB_INSTANCE DB_NAME DB_PASS DB_USER EMAIL_IMAP_PORT EMAIL_IMAP_SERVER EMAIL_PASSWORD EMAIL_POLL_INTERVAL EMAIL_SEND_CONFIRMATIONS EMAIL_SMTP_PORT EMAIL_SMTP_SERVER EMAIL_UPLOAD_ENABLED EMAIL_USERNAME FLASK_ENV FRONTEND_URL GCS_BUCKET_NAME JWT_SECRET_KEY LIFTING_PROCESSOR_ENABLED PROD_FRONTEND_URL TASKS_SERVICE_ACCOUNT TASKS_TARGET_BASE_URL.
ANALYSIS_NOTIFY_ENABLED is NOT set on prod; analysis_notify.py:37 defaults it to 'true', so notifications are on. EMAIL_USERNAME/EMAIL_PASSWORD/EMAIL_SMTP_* are present.

## 3 gcs: writable
`gsutil cp /tmp/gate-x gs://jtr-lift-u-4ever-cool-bucket/gate/2026-11-28-x && gsutil rm ...` -> both "Operation completed", exit 0.

## 4 bucket_retention (not a write check)
`gsutil versioning get` -> Suspended. soft_delete_policy retentionDurationSeconds '0' (soft delete OFF). No retention_policy. Lifecycle: Delete age 30 only on prefix normalized/.
Verdict: a deleted object (videos/, lifting/) is NOT recoverable. Nothing changed.

## 5 admin_token: writable
`gcloud secrets versions access latest --secret=admin-token --project=toms-gym | wc -c` -> 48 (value not printed).

## 6 cloudsql: writable
Recipe: run in background `~/Downloads/google-cloud-sdk/bin/cloud_sql_proxy -instances=toms-gym:us-east1:my-db=tcp:5433` (log: "Ready for new connections"; the bg task shows exit 144 after pkill, expected).
Python: backend/venv/bin/python with pg8000.native.Connection(user="postgres", password=<subprocess `gcloud secrets versions access latest --secret=db-password --project=toms-gym`>, host="127.0.0.1", port=5433, database="postgres") (deploy.py DB_USER=postgres, DB_NAME=postgres). Working script: SCRATCH/dbgate.py (SCRATCH=/private/tmp/claude-502/-Users-toka-code-toms-gym/ac63fa90-5b8b-4638-a166-267e8e09c650/scratchpad). Kill with `pkill -f cloud_sql_proxy` (done).
Results: SELECT 1 -> [[1]]; COUNT("Attempt") -> 134; BEGIN; DELETE FROM "User" WHERE id='0000...'; ROLLBACK -> ok.
Columns:
- Attempt: id uuid, user_competition_id uuid, lift_type varchar, weight_kg numeric, status enum, video_url text, created_at, updated_at, lift_type_source text, lift_type_confidence real
- LiftingResult: id, attempt_id, processing_status text, annotated_video_url, summary_url, report jsonb, processing_time_s, error_message, created_at, updated_at, normalized_video_url text
- AnalysisNotification: id, result_type text, attempt_id, email, short_code, created_at
Object layout (3 most recent completed lifting attempts, all 2026-11-28):
- Attempt.video_url = https://storage.googleapis.com/jtr-lift-u-4ever-cool-bucket/videos/<YYYYMMDD_HHMMSS>_<orig>.mp4 (object exists, e.g. videos/20261128_192716_20261128_142628.mp4)
- annotated_video_url = .../lifting/<attempt_id>/annotated.mp4 (7-16 MB); summary_url = .../lifting/<attempt_id>/summary.json (15-79 KB). `gsutil ls lifting/<attempt_id>/` shows exactly those two objects.
- normalized_video_url column exists but is NULL-ish/unused for these (normalized/ prefix has no objects; 30-day lifecycle on it). Delete code must still handle it if set.
- Attempts: 75936c58-884e-4189-a67a-19bd7d7e2a17, 3df72be1-1ba5-4e1b-9ad1-26ec79014485, d3878b45-fe2c-46e6-822e-e911bb510437.

## 7 chrome: NOT confirmed
tabs_context_mcp (no args) returned: "This session has no tab group of its own. ... Use createIfEmpty: true to create this session's group." No tab context; createIfEmpty would open a window, not done (gate said do not open tabs). Tool is reachable.

## 8 backend_gate
As given (`PYTHON=venv/bin/python tools/run_ci_tests.sh`) exit 1: venv pytest-cov broken (ModuleNotFoundError: No module named 'coverage').
Workaround: `PYTEST_ADDOPTS="-p no:cov" PYTHON=venv/bin/python tools/run_ci_tests.sh` -> 483 passed, 7 skipped, 8 deselected, 0 failed, exit 0. Later stages must use the workaround.

## 9 frontend_gate: PARTIAL
`npx tsc --noEmit` exit 0.
jest: NOT RUN. PreToolUse hook guard-heavy-node-jobs.sh denied it three times: "Memory is already tight (51% of RAM in active+wired+compressed, 0 MB swap free) ... Override with ALLOW_HEAVY=1." I did not override (past jetsam events on this machine). jest-baseline.json not written. Reference only: 2026-10-31 baseline was 634 tests, 0 failed. Later stages should re-run jest once memory is free (or Tom approves ALLOW_HEAVY=1).

## 10 git
Branch: feat/delete-video-after-analysis (confirmed). Pre-existing dirty set (`git status --porcelain`, 112 entries):
 M .claude/settings.json
 M frontend/.env.production
?? .claude/workflows/100-club-fix-deploy-prove.js
?? .claude/workflows/feature-build-deploy-prove.js
?? .claude/workflows/persona-walk.js
?? .superpowers/
?? backend/=3.5.0
?? backend/tests/fixtures/test_video_plank_10s.mp4
?? backend/tools/grid_debug_out/
?? docs/delight/2026-09-19-iteration-07/
?? docs/delight/persona-walk.config.json
?? docs/plans/2026-03-04-bowling-pages-implementation.md
?? docs/plans/2026-03-04-bowling-pages-redesign.md
?? docs/plans/2026-03-04-challenge-video-redesign.md
?? docs/plans/2026-03-05-robust-elbow-swing-filter.md
?? docs/plans/labeler-port-progress.md
?? docs/research/2026-09-14-alley-face/results/e6_eval_class_lovo_20260112_121117.json
?? docs/research/2026-09-14-alley-face/results/e6_eval_class_lovo_sample_input.json
?? docs/research/2026-09-14-alley-face/results/e6_eval_landmark_lovo_20260112_121117.json
?? docs/research/2026-09-14-alley-face/results/e6_eval_landmark_lovo_sample_input.json
?? docs/research/2026-09-19-new-alley-videos/
?? docs/research/2026-11-27-ff-lm-audit/
?? docs/sessions/2026-08-28-bug-ticket-loop-admin-gate.md
?? docs/sessions/2026-08-28-site-map-walk-and-home-challenges-fixes.md
?? docs/sessions/2026-08-29-bowling-scoresheet-photos-feature.md
?? docs/sessions/2026-08-29-hall-of-champions-replaces-lift-leaderboard.md
?? docs/sessions/2026-08-29-home-activity-streak-card.md
?? docs/sessions/2026-08-29-upload-analysis-perf-loop.md
?? docs/sessions/2026-08-31-delight-loop-six-iterations.md
?? docs/sessions/2026-09-08-bowling-night-four-photos-loop.md
?? docs/sessions/2026-10-05-manhattan-mile-reel-video.md
?? docs/sessions/2026-10-31-100-club/jest-baseline.json
?? docs/sessions/2026-10-31-100-club/jest-qa.json
?? docs/sessions/2026-10-31-100-club/legacy-situp-leaderboard-before.json
?? docs/sessions/2026-10-31-100-club/prove-asof-checks.txt
?? docs/sessions/2026-10-31-100-club/prove-lb-after.json
?? docs/sessions/2026-10-31-100-club/prove-lb-asof.json
?? docs/sessions/2026-10-31-100-club/prove-lb-public-seeded.json
?? docs/sessions/2026-10-31-100-club/prove-lb-warmup.json
?? docs/sessions/2026-10-31-100-club/prove2-asof-checks.txt
?? docs/sessions/2026-10-31-100-club/prove2-lb-after.json
?? docs/sessions/2026-10-31-100-club/prove2-lb-asof.json
?? docs/sessions/2026-10-31-100-club/prove2-lb-public-seeded.json
?? docs/sessions/2026-10-31-100-club/prove2-lb-warmup.json
?? docs/sessions/2026-11-07-100-club-week1/apk-prove-2/
?? docs/sessions/2026-11-07-100-club-week1/apk-prove/tomsgym-prove.apk
?? docs/sessions/2026-11-07-100-club-week1/jest-baseline.json
?? docs/sessions/2026-11-07-100-club-week1/jest-fix-frontend.json
?? docs/sessions/2026-11-07-100-club-week1/jest-fix.json
?? docs/sessions/2026-11-07-100-club-week1/jest-fix2.json
?? docs/sessions/2026-11-07-100-club-week1/jest-qa.json
?? docs/sessions/2026-11-13-auto-lift-type/apk-build-stamp-2.txt
?? docs/sessions/2026-11-13-auto-lift-type/apk-build-stamp.txt
?? docs/sessions/2026-11-13-auto-lift-type/bundle-after-2/
?? docs/sessions/2026-11-13-auto-lift-type/bundle-after/
?? docs/sessions/2026-11-13-auto-lift-type/bundle-before/
?? docs/sessions/2026-11-13-auto-lift-type/clips/
?? docs/sessions/2026-11-13-auto-lift-type/competition-after-2.json
?? docs/sessions/2026-11-13-auto-lift-type/competition-after.json
?? docs/sessions/2026-11-13-auto-lift-type/competition-before.json
?? docs/sessions/2026-11-13-auto-lift-type/engine/after-intermediate/
?? docs/sessions/2026-11-13-auto-lift-type/engine/after/
?? docs/sessions/2026-11-13-auto-lift-type/engine/before/
?? docs/sessions/2026-11-13-auto-lift-type/fix2-browser.json
?? docs/sessions/2026-11-13-auto-lift-type/gate-pw.mjs
?? docs/sessions/2026-11-13-auto-lift-type/git-status.txt
?? docs/sessions/2026-11-13-auto-lift-type/jest-baseline.json
?? docs/sessions/2026-11-13-auto-lift-type/jest-fix.json
?? docs/sessions/2026-11-13-auto-lift-type/jest-fix2.json
?? docs/sessions/2026-11-13-auto-lift-type/jest-impl-frontend.json
?? docs/sessions/2026-11-13-auto-lift-type/jest-qa.json
?? docs/sessions/2026-11-13-auto-lift-type/live-after-2.json
?? docs/sessions/2026-11-13-auto-lift-type/live-after.json
?? docs/sessions/2026-11-13-auto-lift-type/live-before.json
?? docs/sessions/2026-11-13-auto-lift-type/live-scores.txt
?? docs/sessions/2026-11-13-auto-lift-type/pose-cache-linux/
?? docs/sessions/2026-11-13-auto-lift-type/pose-cache/
?? docs/sessions/2026-11-13-auto-lift-type/qa-jest-before.json
?? docs/sessions/2026-11-13-auto-lift-type/qa-tmp-tests/
?? docs/sessions/2026-11-13-auto-lift-type/sheets/
?? docs/sessions/2026-11-13-auto-lift-type/shots-fix2/
?? docs/sessions/2026-11-13-auto-lift-type/shots-prod/
?? docs/sessions/2026-11-13-auto-lift-type/shots/
?? docs/sessions/2026-11-13-caleb-feedback/bundle-after-2/
?? docs/sessions/2026-11-13-caleb-feedback/bundle-after/
?? docs/sessions/2026-11-13-caleb-feedback/bundle-before/
?? docs/sessions/2026-11-13-caleb-feedback/c3/
?? docs/sessions/2026-11-13-caleb-feedback/jest-baseline.json
?? docs/sessions/2026-11-13-caleb-feedback/jest-fix-frontend.json
?? docs/sessions/2026-11-13-caleb-feedback/jest-fix.json
?? docs/sessions/2026-11-13-caleb-feedback/jest-fix2.json
?? docs/sessions/2026-11-13-caleb-feedback/jest-qa.json
?? docs/sessions/2026-11-13-caleb-feedback/live-after-deploy-2.json
?? docs/sessions/2026-11-13-caleb-feedback/live-after-deploy.json
?? docs/sessions/2026-11-13-caleb-feedback/live-before.json
?? docs/sessions/2026-11-13-caleb-feedback/local-you-row-anon.png
?? docs/sessions/2026-11-13-caleb-feedback/local-you-row-control-unknown-id-el.png
?? docs/sessions/2026-11-13-caleb-feedback/local-you-row-control-unknown-id.png
?? docs/sessions/2026-11-13-caleb-feedback/local-you-row-reporter.png
?? docs/sessions/2026-11-13-caleb-feedback/local-you-row-unknown-anon-el.png
?? docs/sessions/2026-11-13-caleb-feedback/prove/
?? docs/sessions/2026-11-13-caleb-feedback/prove2/
?? docs/sessions/2026-11-13-caleb-feedback/qa-spec.tsx.txt
?? docs/sessions/2026-11-13-caleb-feedback/refute/
?? docs/sessions/2026-11-13-caleb-feedback/refute2/
?? docs/sessions/2026-11-13-caleb-feedback/render-fix-toast.png
?? docs/sessions/2026-11-13-caleb-feedback/render-fix-upload-open.png
?? docs/sessions/2026-11-13-caleb-feedback/reporter-clip/
?? docs/sessions/2026-11-13-caleb-feedback/reporter-lifts.json
?? fairway_spec_bundle/
?? frontend/scripts/persona-walk.mjs
?? hardware/

## 11 canary_email: writable
Backend venv import of toms_gym.integrations.analysis_notify (dummy SECRET_KEY/JWT/DB_PASS/EMAIL_PASSWORD env): `_is_bot_or_undeliverable("<canary>+deletecanary@gmail.com")` -> False, so deliverable. Env flags: see section 2.

## 12 logs: writable
Ran, 3 rows (newest 2026-11-28T19:27:58Z): "INFO:toms_gym.integrations.analysis_notify:Analysis-ready email sent to <email> (lifting)". Log line format to mirror for the new deletion email.

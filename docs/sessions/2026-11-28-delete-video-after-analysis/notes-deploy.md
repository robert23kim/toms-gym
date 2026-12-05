# Deploy notes: delete my video after analysis (2026-12-04 evening, 2026-12-05 UTC)

Status: DONE. Backend, frontend and APK are live from `e62165d` on `feat/delete-video-after-analysis`.

## Why the 2026-11-28 deploy never landed
`deploy-backend-1.log` holds two runs: lines 1-1395 are deploy.py replaying the previous (2026-11-14) build log, the rest is the 11-28 run. Cloud Build `763e880b` finished in under 3 minutes, but deploy.py never reached the Cloud Run step. The laptop slept repeatedly that evening (the agent transcript has sleep errors at 22:33, 22:51 and 00:26 UTC), so the likely cause is the sleep breaking the gcloud stream. Not proven. Both deploys below ran under `caffeinate -i` and finished in about 4 and 2 minutes.

## Preconditions
- `git diff --stat 25e977c..HEAD`: one docs file. No code changed since the fix-stage gates.
- Backend gate re-run: `PYTEST_ADDOPTS="-p no:cov" PYTHON=venv/bin/python tools/run_ci_tests.sh` -> 609 passed, 16 skipped (the two `_pg` suites, no URL set), exit 0.
- Frontend jest and tsc were NOT re-run. The 11-28 fix-stage result on the same code was jest 1027/1027.

## Backend
- `caffeinate -i python3 deploy.py --backend-only --skip-iam` (log `deploy-backend-2.log`), build `8d3d18d1`.
- Revision `my-python-backend-00200-2xf`, 100% traffic (was `00199-tg7`).
- `/health` 200; `/competitions` returns 7.
- Migration 021: log line `Attempt video retention 021 migration complete` (2 hits on the new revision; the 020 line is there too). Before the deploy the same query found 0 hits for 021 and 31 for 020, and `information_schema` had only `lift_type_source`. After: `delete_video_after_analysis boolean NOT NULL DEFAULT false`, `video_deleted_at timestamptz NULL`. 159 attempts, 0 flagged, 0 deleted.
- Leaderboard payload: `video_deleted` key count 0 before the deploy, 2 after.

## Frontend
- `caffeinate -i python3 deploy.py --frontend-only --skip-iam` (log `deploy-frontend-1.log`).
- Revision `my-frontend-00210-m2l`, 100% traffic (was `00209-6rt`).
- The served page reports `build: 1796442191` in its boot beacon, and the checkbox renders in a fresh headless browser (see notes-prove.md).

## Android APK
- `npm run android:build` (log `apk-build.log`), then `npm run android:publish` (log `apk-publish.log`).
- Object `gs://jtr-lift-u-4ever-cool-bucket/apk/tomsgym-debug-20261204-230202.apk`, 4,946,473 bytes. Install link (7 days): `https://my-python-backend-quyiiugyoq-ue.a.run.app/s/v1Idsl`.
- Checked: the APK's bundled JS contains `delete-after-analysis`; the link redirects once and serves `application/vnd.android.package-archive` with `content-range .../4946473` and `cache-control: no-store`.
- Not checked: installing or running it on a phone or the emulator.

## Not done
- The branch has no upstream. Nothing was pushed.
- `frontend/.env.production` carries the new build timestamp, uncommitted, as after every deploy.

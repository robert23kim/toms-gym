# Delete my video after analysis

Live since 2026-12-04 (backend `my-python-backend-00200-2xf`, frontend `my-frontend-00210-m2l`, APK `tomsgym-debug-20261204-230202.apk`). Design and as-built deltas: `docs/plans/2026-11-28-delete-video-after-analysis.md`. Run notes: `docs/sessions/2026-11-28-delete-video-after-analysis/`.

## What it does
An upload option, off by default. When it is on, a successful lifting analysis deletes the original video and everything under `lifting/<attempt_id>/`, keeps the numeric report so the score still counts, and emails the uploader. Lifting only; bowling and golf are out of scope.

## Where it lives
- Backend: `services/video_retention.py` (`parse_delete_flag`, `delete_attempt_video`, `mask_deleted_video`), hook in `integrations/lifting_processor._process_job`, email in `integrations/analysis_notify.notify_video_deleted`, flag parsing in `routes/upload_routes.py` (`/upload`, `/upload/finalize`).
- Migration 021: `Attempt.delete_video_after_analysis BOOLEAN NOT NULL DEFAULT false`, `Attempt.video_deleted_at TIMESTAMPTZ`.
- Frontend: `lib/videoRetention.ts` (localStorage key `deleteVideoAfterAnalysis`), `components/VideoRetention.tsx` (checkbox `data-testid="delete-after-analysis"`, notices `video-deleted` and `video-delete-pending`), checkbox on `UploadVideo` and the `ChallengeDetail` capture form.
- Tests: `tests/test_video_retention.py`, `tests/test_video_retention_pg.py` (needs `VIDEO_RETENTION_PG_URL`, a local postgres:15), jest files named `*deleteAfterAnalysis*` and `videoDeleted.*`.

## Rules that bite
- **`Attempt.video_url` is never nulled.** The leaderboard SQL joins on it. `video_deleted_at` is the marker and every response masks the URLs through `mask_deleted_video`. A new read path that returns an attempt must mask too.
- **Absent flag means keep.** Email uploads, stale APKs and any client that omits the key keep the video.
- **The choice is remembered per device, not per user.** It is a localStorage key. It does not follow the user to another browser, is not mirrored to Capacitor Preferences, and "Forget Me" clears it.
- **Once deleted, re-analyse and change-lift-type return 409.** A wrong auto-picked lift type on a deleted attempt cannot be corrected.
- **An Auto attempt with no detected type keeps its video** until the owner picks a type and the re-analysis completes.
- **Retry is opportunistic.** There is no scheduler. A failed deletion is retried when the next analysis by anyone completes (up to 5 pending attempts from the last 14 days).
- **Deletion is not recoverable.** Bucket versioning is suspended and soft delete is off.
- **The public URL can outlive the object by up to an hour.** Bucket objects are public with `cache-control: public, max-age=3600`, so an edge that served the URL before deletion keeps serving it until the cached copy expires. Storage itself is empty (JSON API 404). Not fixed; candidate fix is `Cache-Control: no-store` on the object at finalize when the flag is set.
- **`GET /attempts/<id>` is not masked.** It 500s for every attempt today; mask it when that is fixed.

## Proving it in production
Recipe and scripts: `docs/sessions/2026-11-28-delete-video-after-analysis/prove/` (`prove_upload.py on|off`, `check_attempt.py`, `prove-browser.mjs`, `cleanup.py`). Log lines to grep: `VIDEO_DELETED attempt=`, `VIDEO_DELETE_FAILED`, `VIDEO_RESWEPT`, `Video-deleted email sent`.

Prod SQL from the laptop: the `cloud_sql_proxy` binary could not resolve DNS from a background task and application-default credentials had expired, so `prove/db.py` uses the Cloud SQL Python connector with `gcloud auth print-access-token`. The instance is `db-f1-micro` with 25 connections and the backend pool holds most of them; after a challenge-page load expect `remaining connection slots are reserved` for several minutes and retry.

## Open follow-ups
- Edge-cache window above.
- Make the choice a user setting (options: `docs/sessions/2026-11-28-delete-video-after-analysis/notes-user-setting.md`).
- A scheduled or admin-triggered sweep for pending deletions.
- The email was proven by log line and ledger row only, never read in an inbox.
- The challenge page's 31 concurrent `GET /lifting/result/<id>` calls exhaust the database's connection slots (pre-existing).

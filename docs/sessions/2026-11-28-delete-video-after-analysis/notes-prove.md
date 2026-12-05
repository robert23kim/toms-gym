# Prove notes: delete my video after analysis (production, 2026-12-05 03:43-04:05 UTC)

Backend `my-python-backend-00200-2xf`, frontend `my-frontend-00210-m2l`. Scripts and raw output are in `prove/`.

Verdict: the feature works in production. One caveat to the "old URL returns 404" step: Google's edge cache can keep serving a deleted video at its exact public URL for up to an hour (finding 1).

## Setup
Canary `toka778+deletecanary@gmail.com` (not `is_test`, so emails are sent), The 100 Club, fixture `backend/tests/fixtures/test_video_plank_10s.mp4` (6.8 MB). Both uploads went through the real client path: `POST /upload/signed-url`, PUT to GCS, `POST /upload/finalize`, `POST /lifting/analyze/<id>` (`prove/prove_upload.py`).

| | attempt | object |
|---|---|---|
| flag on | `2b616be1-881d-48f0-98d7-a9421b88fd13` | `videos/20261205_034325_delete-canary-on.mp4` |
| control (flag absent) | `3f6266df-ff54-4f7c-a1a4-ac2322a939ca` | `videos/20261205_034336_delete-canary-off.mp4` |

## 1. Flag on
Before analysis finished: `gsutil ls -l` showed the object (6,826,224 bytes) and the public URL returned 200. So every "gone" check below could have failed.

After analysis (completed about 30 s after upload), from `prove/check_attempt.py`, `prove/db-after.txt`, `prove/logs-after.txt`:

| check | result |
|---|---|
| original object | `gsutil ls`: no object. JSON API `storage/v1/b/.../o/...`: 404 |
| `lifting/<id>/` prefix | lists empty; `annotated.mp4` and `summary.json` URLs 404 |
| original public URL | 404 with a cache-busting query string. **206 on the exact URL** (finding 1) |
| `GET /lifting/result/<id>` | `video_deleted: true`, `delete_video_after_analysis: true`, annotated and summary URLs null, `total_in_plank_s: 6.0` |
| `GET /users/<id>/lifts` | row has `video_deleted: true` |
| board | canary row `attempt_count: 2`, `plank_seconds: 12` (6 + 6), so the deleted attempt still counts. The payload contains neither the object name nor the `lifting/<id>/` prefix |
| `POST /lifting/analyze/<id>` | 409 `{"error": "Video was deleted after analysis", "video_deleted": true}` |
| DB | `video_deleted_at = 2026-12-05 03:43:52.948+00`, `video_url` still non-null (by design), LiftingResult annotated and summary URLs NULL, status `completed` |
| ledger | `AnalysisNotification` rows `video-deleted` (03:43:53) and `lifting` (03:43:54) |
| Cloud Run log | `VIDEO_DELETED attempt=2b616be1-... objects=3` (03:43:53) and `Video-deleted email sent to toka778+deletecanary@gmail.com (attempt 2b616be1-...)` (03:43:54) |

## 2. Control
Original object and both `lifting/<id>/` objects exist; all three URLs return 206 to a range request; `video_deleted: false`; `video_deleted_at` NULL; one `lifting` ledger row, no `video-deleted` row.

## 3. Browser
`prove/prove-browser.mjs`: scripted headless Playwright against production, fresh contexts at 1280x800 and 390x844. Not Chrome with real sessions; the Claude in Chrome tools were not available in this session. 34 of 38 checks pass (`prove/browser-results.json`). The 4 that fail are my own "no writes attempted" check tripping on the pre-existing boot telemetry beacon (`POST /log-error`, `action: boot`), which the script fulfilled instead of sending.

- New visitor, `/challenges/<id>/upload`: one checkbox, unchecked, label and helper text present, nothing in localStorage.
- Ticking it stores `deleteVideoAfterAnalysis=true`, and it is still ticked after a reload.
- `/challenges/<id>`: "Log this week's lifts" opens the capture form; the checkbox is there and ticked from memory.
- Deleted attempt's player page: "Video deleted at your request", no `<video>` element, "Longest hold: 4s" still shown, no re-analyse or change-lift-type control.
- Control's player page: a `<video>` element, no deleted state.
- `/lift/status/<deleted id>`: deleted state, no pending notice.
- Challenge and profile pages render for the canary with no page errors.

`prove/prove-submit.mjs` (output `prove/submit-results.json`): the real upload form at 390x844, submitted twice with a 2 KB dummy file, every write fulfilled by the script so nothing reached the backend or GCS. Box ticked: the `POST /upload/finalize` body carries `delete_video_after_analysis: true`. Box unticked: `false`. Request order both times: signed-url, PUT, finalize, analyze. `GET /users/by-email/prove-submit@example.com` afterwards: 404.

## 4. Cleanup
- SQL, one transaction (`prove/cleanup.py`, output `prove/cleanup-db.txt`): 3 ShortLink, 3 AnalysisNotification, 2 LiftingResult, 2 Attempt, 1 UserCompetition, 1 User. COMMITTED.
- GCS (`prove/cleanup-gcs.txt`): removed the control's 3 objects. A bucket-wide listing has 0 objects matching either attempt id or `delete-canary`.
- Board afterwards: 2 rows (caleb.li.larson, Toka), no canary. `GET /users/by-email/<canary>`: 404.
- The canary was visible at rank 3 on the live 100 Club board for about 20 minutes.

## Findings
1. **Edge cache keeps a deleted video reachable for up to an hour.** Objects in this bucket are public and served with `cache-control: public, max-age=3600`. I fetched the flag-on original once before it was deleted; after deletion the exact URL still returned 206 with `age: 68` and `expires` one hour after my fetch, while the JSON API and a cache-busted URL returned 404. The control's first fetch had no `age` header, so the engine's own download had not cached it at this edge. Exposure in the real flow: only if someone fetches the public URL before deletion, only at that edge location, for at most an hour. The original's URL is public during that window: `GET /competitions/<id>/lifts` returns original `videos/...` URLs (110 in the 100 Club payload) with no auth; the leaderboard carries only annotated `lifting/...` URLs. The confirmation email says "permanently deleted from our storage", which is true of storage. Fix candidate: set `Cache-Control: no-store` on the object at finalize when the flag is set. Re-check at 04:45:08 UTC, 92 s after the cached copy's expiry (04:43:36): the exact flag-on URL returns 404 with `cache-control: private, max-age=0` and no `age` header (`prove/edge-cache-after-expiry.txt`). So the window closed when the cache entry expired, as the headers predicted. Only the flag-on line in that file is the test; the control URLs were fetched later and deleted in cleanup.
2. **Pre-existing, not from this deploy: the challenge page exhausts the database.** One load of `/challenges/<100 Club id>` fires 31 `GET /lifting/result/<id>` calls and all 31 returned 500: `remaining connection slots are reserved` (Postgres 53300). The instance is `db-f1-micro` (25 connections; the backend pool held 18 idle). The same error is in the previous revision's logs every day back to at least 2026-11-27 (the query hit its 1000-row cap). During this run it also locked my own SQL connection out for about 15 minutes. A deletion that hits this logs `VIDEO_DELETE_FAILED` and waits for the next analysis by anyone.

## Not covered
- The email arriving in an inbox, and its rendered body. Evidence is the send log line and the ledger row only.
- A refuter pass. Nobody other than me re-checked these claims, and the canary data is gone.
- Real Chrome, a real phone, the installed APK.
- One end-to-end upload from the UI. The chain is proven in two halves: the form puts the flag in the finalize request (intercepted submit), and a finalize request with the flag leads to deletion (API uploads).
- The camera-first paths (`ChallengeDetail` auto-upload, the home record row) and the parallel and resumable upload clients sending the flag. Unit tests only.
- The retry driver, the lock races, a failed analysis and an Auto attempt, in production. Local tests only.
- Engine temp files and browser caches.

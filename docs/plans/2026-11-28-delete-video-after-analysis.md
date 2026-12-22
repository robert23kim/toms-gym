# Delete my video after analysis (2026-11-28)

## Ask

Some users do not want their video kept once it has been analysed (security). Give them an option, **off by default** (today's behaviour: the video is saved), and email them when the video has been deleted.

## Decisions (builder's, flagged to Tom)

1. **"The video" means every object with footage**: the original upload, the annotated video, per-rep/metric clips, and any share/og card rendered from frames for that attempt. The numeric report (reps, hold time, form scores) stays, so the score still counts on boards.
2. **Absent flag = save.** Stale APKs, email uploads and any client that does not send the flag keep today's behaviour.
3. **Lifting analysis only.** Bowling and golf are owner-only surfaces and are out of scope.
4. **Deletion happens only after a successful analysis.** A failed analysis keeps the video so the user can retry; the flag stays set and the deletion runs when a later analysis completes.
5. **`Attempt.video_url` is NOT nulled in the database.** The leaderboard SQL joins on `a.video_url IS NOT NULL`; nulling it would drop the score. A `video_deleted_at` timestamp is the marker and API responses hide the URLs.
6. **Once deleted, re-analysis is refused** (there is nothing to analyse) and "Change lift type + re-analyse" is hidden.
7. **The preference is remembered per device** (localStorage) so camera-first auto-upload honours it without a form.

## Data model: migration 021 (startup migration in `app.py`, idempotent)

```sql
ALTER TABLE "Attempt" ADD COLUMN IF NOT EXISTS delete_video_after_analysis BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Attempt" ADD COLUMN IF NOT EXISTS video_deleted_at TIMESTAMPTZ;
```

## API contract

### Upload (all three paths that reach `_create_attempt_record`)

- `POST /upload` (multipart): optional form field `delete_video_after_analysis`.
- `POST /upload/finalize` (JSON): optional key `delete_video_after_analysis`.
- Truthy values: JSON `true`, or strings `"true"`, `"1"`, `"on"`, `"yes"` (case-insensitive). Anything else, or absent, is `false`.
- Both responses add `"delete_video_after_analysis": <bool>`.

### Reads

Every payload that carries an attempt's `video_url` and/or `annotated_video_url` (competition participants/lifts, leaderboard rows and attempt history, consistency `clip_url`, `GET /users/<id>/lifts`, profile attempts, the video-player endpoints in `competition_routes.py`, `GET /lifting/result/<attempt_id>`) also carries:

- `video_deleted: bool` (true when `video_deleted_at` is set)
- `delete_video_after_analysis: bool` where the attempt object is the primary subject (video-player endpoint, lifting result, user lifts)

When `video_deleted` is true, `video_url`, `annotated_video_url`, `clip_url` and `summary_url` are `null` in the response (never a dead link). Scores, reps, hold time and form scores are unchanged.

### Re-analysis

`POST /lifting/analyze/<attempt_id>` on an attempt with `video_deleted_at` set returns **409** `{"error": "Video was deleted after analysis", "video_deleted": true}` and queues nothing.

## Backend behaviour

New module `backend/toms_gym/services/video_retention.py`:

- `parse_delete_flag(value) -> bool`: the truthy rule above (pure).
- `attempt_object_names(bucket_name, video_url, attempt_id, extra_urls) -> (names, prefixes)`: pure mapping from the stored URLs to object names in our bucket plus the engine's output prefix for the attempt. A URL that is not in our bucket yields nothing (never delete outside the bucket, never a prefix shorter than one attempt id).
- `delete_attempt_video(get_connection, bucket, attempt_id) -> dict`: best-effort, **never raises**. Runs only when `delete_video_after_analysis` is true and `video_deleted_at` is null. Deletes the original object and every object under the attempt's engine output prefix (find the real prefix in `~/code/bowling-app/auto-perf-engine`, read-only; prod data shows `lifting/<attempt_id>/`), plus any og/share card for the attempt. A missing object counts as deleted. Then **verifies** by listing/`exists()` that nothing remains; only then sets `Attempt.video_deleted_at = now()` and nulls `LiftingResult.annotated_video_url` and `summary_url` (only if `summary_url` points at a deleted object). Any failure leaves `video_deleted_at` null and logs `VIDEO_DELETE_FAILED attempt=<id> ...`; success logs `VIDEO_DELETED attempt=<id> objects=<n>`.

Hook: in `lifting_processor._process_job`, after the completion commit and before the analysis-ready notify, call `delete_attempt_video`. It must not be able to turn a completed analysis into a failed one.

### Email

In `integrations/analysis_notify.py`, `notify_video_deleted(get_connection, attempt_id)`, called only when `delete_attempt_video` reports confirmed deletion:

- Same skips as the ready email: `ANALYSIS_NOTIFY_ENABLED` off, `is_test` user, no/undeliverable address (`_is_bot_or_undeliverable`).
- Idempotent through the existing `AnalysisNotification` ledger with `result_type = 'video-deleted'` (unique on `(result_type, attempt_id)`).
- Subject: `Your Tom's Gym video was deleted`. Header `X-Toms-Gym-Email: video-deleted` and `Auto-Submitted: auto-generated`. The email-upload IMAP reader must skip it exactly as it skips `analysis-ready` mail (check `email_upload.py`).
- Body says: the video and its annotated copies were permanently deleted from our storage at `<UTC time>` because the uploader chose not to keep it; the results (score/reps/time) are kept and viewable at `<short link to the result page>`; unsubscribe line as in the ready email.
- Success logs `Video-deleted email sent to <email> (attempt <id>)`. Never raises.

The analysis-ready email is still sent for these attempts.

## Frontend

- `lib/videoRetention.ts`: `getDeleteAfterAnalysis()` / `setDeleteAfterAnalysis(bool)` over localStorage key `deleteVideoAfterAnalysis` (default false; tolerate a throwing/absent storage).
- **Every** upload client sends the flag: `lib/upload.ts`, `lib/parallelUpload.ts`, `lib/resumableUpload.ts` (finalize body) and the multipart fallback. Callers pass it explicitly; camera-first auto-upload (`ChallengeDetail` `startUpload`, the home record row) reads the remembered preference.
- A labelled checkbox, `data-testid="delete-after-analysis"`, unchecked by default, on `UploadVideo` and on the `ChallengeDetail` capture form, placed so it is visible **before** "Record now" fires an auto-upload: label "Delete my video after analysis", helper "We'll analyse it, keep only your score, and email you when the video is gone." Toggling it writes the preference.
- `types.ts`: `video_deleted?: boolean`, `delete_video_after_analysis?: boolean` on the attempt/lift/leaderboard types.
- Every surface that plays or links a video (`VideoPlayer`, `ChallengeDetail` attempt history, `ChallengeVideos`, `VideoGallery`, `Profile`, `AnalysisStatus`) renders a "Video deleted at your request" state, `data-testid="video-deleted"`, instead of a player or link when `video_deleted` is true, keeps the metrics, and hides re-analyse / change lift type. `AnalysisStatus` for a flagged attempt that is still processing says the video will be deleted when analysis finishes.
- Phone vs desktop by width only; no new dependencies.

## Proof in production

1. **Flag on** (canary user, real plank upload): after analysis the original object and the attempt's output prefix list empty, the old public URL returns 404, the API returns `video_deleted: true` with null URLs, the score is still on the board payload for that attempt, re-analyse returns 409, the ledger holds a `video-deleted` row and the Cloud Run log holds both `VIDEO_DELETED` and `Video-deleted email sent`.
2. **Flag off control** (same user, same video, no flag): objects still exist and the URL returns 200. This is both the default-save requirement and the proof that check 1 could have failed.
3. Browser: the checkbox is unchecked by default; the deleted attempt's player page shows the deleted state with metrics.
4. Cleanup by SQL (`DELETE /attempts` 500s on analysed attempts) and `gsutil rm` of the control's objects.

Not covered by this proof unless stated in the run notes: the email landing in a real inbox (log line + ledger only), GCS soft-delete/versioning retention on the bucket (reported, not changed), copies held by CDN/browser caches, the engine's own temp files, and the Android APK (stale until rebuilt).

## Deltas from this design (as built, 2026-11-28)

- **Fail closed** (no delete, no mark, no email, `VIDEO_DELETE_FAILED reason=...`): the original must be `videos/...` in our bucket in the exact canonical URL form; an **older** Attempt whose `video_url` contains the same object name in any form (`strpos`) blocks deletion (`original_shared`); a newer one cannot. A non-UUID attempt id is `bad_attempt_id`.
- **`/upload/finalize` requires `public_url == https://storage.googleapis.com/<bucket>/<object_name>`** (400 otherwise).
- **Locking:** deletion holds `SELECT ... FROM "Attempt" ... FOR UPDATE` from the status check to the mark, in one transaction, and runs only when `LiftingResult.processing_status = 'completed'` (`not_completed` otherwise). `queue_lifting_analysis` (re-analyse and change-lift-type) takes the same lock and refuses with 409 once `video_deleted_at` is set. The processor's store and failure writes take it too and write nothing for a deleted attempt, so a duplicate job can neither bring the footage back nor mark the result failed. Lock order everywhere: Attempt, then LiftingResult.
- **Order:** derived copies (`lifting/<id>/...`, annotated, summary, normalized) are deleted first and the original last, so a partial failure keeps the original and a re-analysis still works.
- **Retry:** an already-deleted attempt re-lists `lifting/<id>/` and deletes what is there (`VIDEO_RESWEPT`). Every completed analysis also retries up to 5 flagged, completed attempts from the last 14 days that are not deleted yet, or deleted without a `video-deleted` ledger row (non-test users with an email). There is no scheduler, so a pending deletion waits for the next analysis by anyone.
- **Email ledger:** the `video-deleted` row is released when the send fails or SMTP credentials are missing, so the retry can deliver it. For prod proof use the `Video-deleted email sent` log line; the ready email still reserves before sending.
- **Change lift type** also returns 409 once the video is deleted (a requeue nulls the report). A wrong auto-picked type on a deleted attempt cannot be corrected (accepted).
- **Auto attempts with no detected type keep their video** (`awaiting_lift_type`) until the owner picks a type and the re-analysis completes. AnalysisStatus and VideoPlayer show `data-testid="video-delete-pending"` for any flagged, completed attempt whose video is not deleted yet, with a "pick a lift type" variant.
- **Responses** expose `video_deleted` and never the raw `video_deleted_at`.
- **Frontend:** "Forget Me" also clears the remembered choice; the home record row shows "Delete my video after analysis: on" when it is remembered. Nothing to implement for the multipart fallback (no lifting caller) or the og card (text only).
- **Migration 021** failure logs at ERROR (`Attempt video retention 021 migration FAILED`); deploy must grep `Attempt video retention 021 migration complete`.
- **Not masked:** `GET /attempts/<id>` (`SELECT *` + `dict(Row)`), which already 500s for every attempt; mask it when that is fixed.

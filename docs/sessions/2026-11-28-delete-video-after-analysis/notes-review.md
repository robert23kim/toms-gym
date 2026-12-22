# Review: delete my video after analysis (2026-11-28)

Reviewer, read-only. Scope: the uncommitted change set on feat/delete-video-after-analysis, against
docs/plans/2026-11-28-delete-video-after-analysis.md. Pre-existing dirty files ignored.

## Gates (run by the reviewer)
- Backend: `PYTEST_ADDOPTS="-p no:cov" PYTHON=venv/bin/python tools/run_ci_tests.sh` -> 584 passed, 7 skipped,
  8 deselected, 0 failed, exit 0. tests/test_video_retention.py is registered in run_ci_tests.sh.
- Frontend `npx tsc --noEmit` -> exit 0, but this config checks nothing (known).
- Frontend `npx tsc --noEmit -p tsconfig.app.json` -> 43 errors. Equals the doer-claimed baseline; I did NOT
  re-measure the baseline on HEAD, so "no new errors" is unverified. 4 of the 43 are TS2322 on
  ChallengeLeaderboardRow fixtures in MomentumLine/Podium/StandingCard/standing tests; the new field is
  optional so they are probably pre-existing, unproven.
- The front-end test runner was NOT run (QA runs it; the guard denies two node jobs).

## What holds (checked, not just read)
- Absent / "false" / garbage / int 1 flag -> False (parse_delete_flag); column DEFAULT false covers the
  email-upload path and stale APKs. Bowling jobs never call retention.
- attempt_object_names: non-bucket URLs, gs:// other bucket, uppercase host, query strings, %2F and //
  aliases all fail closed (canonical-string check + videos/ prefix + uuid-canonical engine prefix).
  The root fixture test_video_plank_10s.mp4 is outside videos/ -> refused. Engine writes only
  lifting/<id>/{annotated.mp4,summary.json,clips/*} (auto-perf-engine service/app.py:311,400,415).
- Shared original: COUNT of other Attempts with the same raw video_url -> refuse. All current writers
  store the canonical https://storage.googleapis.com/<bucket>/videos/... form (upload_routes 340,584,716,796).
- Mark only after delete + exists() + prefix re-list; _mark guarded by video_deleted_at IS NULL.
- Hook after completion commit, before ready email; wrapped twice in try/except; tests cover raising
  retention and raising email.
- 409 on /lifting/analyze and on change-lift-type; tests assert nothing enqueued.
- Masking: leaderboard attempts (and derived clip_url in time/reps/weight/consistency), /lifts,
  attempt details, /lifting/result (incl. report clip_url scrub), profile uploaded_videos, user lifts
  (shape_lift_row exposes no URL). _prow updated.
- Email skips match notify_analysis_complete in order; headers set; IMAP reader skips via Auto-Submitted.
- Frontend: storage read tolerates throw/absent; checkbox has htmlFor/id + aria-describedby; checkbox sits
  above VideoCaptureInput; startUpload is not memoised so no stale closure; every finalize body forces
  `=== true`; no <video src=null> on VideoPlayer/LeaderboardRow/YouRow; no deletion time is rendered
  (so no bare-ISO issue).

## Findings

### MAJOR R1: a second run after deletion resurrects footage or flips the result to failed
jobs_routes.py `_load_and_mark_processing` only refuses `completed`; `_process_job` has no video_deleted_at
check. Cloud Tasks dispatch_deadline is 900 s (analysis_dispatch.py:52) vs a 890 s engine timeout, so a
retry can land while the first run is still in flight (status `processing`). When the first run deletes:
- second run's engine fetch 404s -> failure UPDATE sets processing_status='failed' on a deleted attempt;
  re-analysis is now 409 forever; VideoPlayer shows the failed state.
- or the second run already has the bytes, re-uploads lifting/<id>/annotated.mp4 + clips after the
  verified-empty listing, and its own retention returns `already_deleted` without sweeping. Public footage
  then exists after the "permanently deleted" email (truthfulness).
Fix: refuse to run (and refuse the store UPDATE) when Attempt.video_deleted_at is set; on `already_deleted`
re-list the prefix and delete. No test covers a run after deletion.

### MAJOR R2: partial deletion is not retriable and the natural retry destroys the score
Deletion order is original first (names list starts with video_url). If a later delete raises or the
verify finds objects_remain, the original is gone but video_deleted_at stays NULL. The spec's retry path
("runs when a later analysis completes") cannot complete: /lifting/analyze is allowed (not marked), the
requeue in lifting_routes.py:33-45 NULLs report/annotated/summary, the engine 404s on the original, the
result goes failed with report NULL -> the score is gone. Meanwhile the player shows a broken original.
Fix: delete derived objects first and the original last; refuse re-analysis when the original object is
missing; or add a sweep for flagged, completed, unmarked attempts.

### MAJOR R3: re-analyse in the commit-to-mark window loses the score
Between the completion commit and `_mark` (the delete+verify duration), video_deleted_at is NULL and status
is completed, so the owner's Re-analyze button (VideoPlayer, shown while !videoDeleted) or a second tab
passes trigger_analysis, NULLs the report, and enqueues; retention then deletes the original; the new job
fails -> score gone, 409 forever. `_load` never re-checks processing_status. Fix: in delete_attempt_video
re-check LiftingResult.processing_status='completed' inside `_mark`'s transaction (and before deleting),
or take a row lock / set a "deleting" marker that trigger_analysis honours.

### MAJOR R4: the remembered preference outlives "Forget Me" and drives the checkbox-less home row
lib/identity.ts:70-78 `forget()` drops userId/email only; `deleteVideoAfterAnalysis` stays "true". The home
record row (PromptList.tsx ChallengeVideoRow) uploads with getDeleteAfterAnalysis() and shows no checkbox
or indicator. On a shared device the next person's videos are permanently deleted without them asking.
Decision needed: clear the key in forget(), and/or show the active state on the home row.

### MAJOR R5: fail-closed outcomes are silent and permanent
Reasons original_shared, noncanonical_original, original_outside_bucket, objects_remain, error and
awaiting_lift_type are logged only. The user who asked for deletion gets no email, no UI signal (the
`video-delete-pending` copy is only in AnalysisStatus's processing branch), and nothing retries.
/upload/finalize stores the client `public_url` unchecked against `object_name` (upload_routes.py:603-604,
existence is checked on object_name only), so anyone can finalize an attempt pointing at a victim's
canonical URL and block the victim's deletion forever (original_shared). Fix: in finalize require
public_url == canonical(object_name) (also closes the spoof surface); surface a "deletion pending/failed"
state for flagged, completed, unmarked attempts.

### MINOR R6: share guard is only as strong as historical URL hygiene
The guard compares raw strings. If any historical Attempt stores a videos/ object in a non-canonical form
(storage.cloud.google.com, gs://, a signed URL), a canonical spoof finalized with the flag deletes that
victim's object. Ask for evidence: prod count of Attempt.video_url LIKE '%/videos/%' that is not exactly
'https://storage.googleapis.com/jtr-lift-u-4ever-cool-bucket/videos/%' without '?'. R5's finalize binding
fix removes the vector.

### MINOR R7: migration 021 failure is swallowed at INFO
app.py:122-141 logs "migration note" at INFO on a lock timeout, no retry. The new INSERT in
_create_attempt_record and every read selecting the columns then 500 (all uploads break). Log at error;
the deploy step must grep "Attempt video retention 021 migration complete". Otherwise idempotent
(information_schema check + IF NOT EXISTS, SET LOCAL in the ALTER's own transaction), and the bool binds
fine under pg8000.

### MINOR R8: ledger row is not proof of send
notify_video_deleted reserves the AnalysisNotification row before SMTP; missing creds return silently and
SMTP errors leave the row with no mail, and no retry. Same pattern as the ready email. The prod proof must
use the "Video-deleted email sent" log line, not the ledger.

### MINOR R9: Auto + flag edge cases
An auto-detected type is final for a flagged attempt: deletion runs right after detection and
change-lift-type now 409s, so a wrong auto-pick in the 100 Club cannot be corrected. An Auto attempt with
no detection keeps the video until a type is picked (backend deviation from the spec, reasonable, but
undocumented in the design and invisible to the user).

### MINOR R10: Profile surface
Profile.tsx:61 still types video_url as string; videoCount (Profile.tsx:244) counts deleted attempts as
videos. lib/api.ts:339 drops deleted lifts from the feed (not a dead link). The spec lists Profile as a
deleted-state surface; nothing renders it there.

### MINOR R11: spec deltas and test gaps
Beyond spec (all defensible, record in the design): 409 on change-lift-type, the fail-closed guards,
awaiting_lift_type, raw timestamp hidden. Spec items with nothing to do: frontend multipart lifting
fallback (no caller exists), og card (text-only). Not tested: a run after deletion (R1), deletion order /
partial failure retry (R2), the analyze race (R3), resolveClipHref for a deleted row, the Analyze Form gate
alone. The random/next-video blob cache may serve a deleted path until refresh (404, not footage).

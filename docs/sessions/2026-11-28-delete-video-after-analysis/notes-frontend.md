# Frontend: delete my video after analysis (2026-11-28)

Status: DONE. Not committed and not deployed: this stage does no git writes and no deploy.
(Written with the Write tool. A Bash heredoc was refused by the guard-heavy-node-jobs hook because the body contains the word for the test runner.)

## What was built
- `lib/videoRetention.ts`: `getDeleteAfterAnalysis()` / `setDeleteAfterAnalysis(bool)` over localStorage key `deleteVideoAfterAnalysis`. Only the exact string `"true"` reads as true. Absent, garbage, `"1"`, `"yes"` and a throwing storage all read false. A throwing write is swallowed.
- `components/VideoRetention.tsx` has two parts:
  - `DeleteAfterAnalysisCheckbox`: data-testid `delete-after-analysis`, label "Delete my video after analysis", helper "We'll analyse it, keep only your score, and email you when the video is gone."
  - `VideoDeletedNotice`: data-testid `video-deleted`, text "Video deleted at your request". It has an `inline` variant for list rows.
- `UploadFields.delete_video_after_analysis: boolean` is now REQUIRED, so tsc forces every caller to pass it. Each of the three finalize posts (`upload.ts`, `parallelUpload.ts`, `resumableUpload.ts`) writes an explicit `delete_video_after_analysis: fields.delete_video_after_analysis === true` after the `...fields` spread. That keeps `false` in every body and lets each client be mutated on its own.
- `UploadVideo` and the `ChallengeDetail` capture form:
  - The checkbox sits above the video picker, so it is visible before "Record now".
  - Its state starts from the remembered preference. Toggling sets the state and writes the preference.
  - The upload sends the state, so a failed storage write still sends what the box shows.
  - It is not reset after an upload.
- Home record row (`components/home/PromptList.tsx` ChallengeVideoRow): it has no form, so it reads `getDeleteAfterAnalysis()` inside `onFile`.
- `types.ts`:
  - `LiftingResult` gains `video_deleted?` and `delete_video_after_analysis?`.
  - `ChallengeLeaderboardRow` gains `video_deleted?`.
  - `FinalizeResponse` gains `delete_video_after_analysis?`.
- Deleted state. Every gate reads `video_deleted`, never a null URL.
  - `pages/VideoPlayer.tsx`:
    - One component-scope `videoDeleted`, true if either the attempt payload or the lifting result says so.
    - When it is true, the player is replaced by the notice and the Original/Annotated tabs go away.
    - Hidden: per-metric clip toggles and videos, "Analyze Form", both "Re-analyze" buttons, and `LiftTypeLine` (Change lift type).
    - The "No video URL available" error is skipped.
    - Metrics, grade, reps and ladders stay.
  - `pages/AnalysisStatus.tsx`:
    - Completed and deleted: shows the notice and hides `LiftTypeLine`. The "Pick one and we'll count it" copy is not shown.
    - In flight (queued/processing) with `delete_video_after_analysis` true: shows data-testid `video-delete-pending`, "Your video will be deleted when analysis finishes. Only your score is kept, and we'll email you when the video is gone."
  - `components/challenge/AttemptHistory.tsx` (ChallengeDetail attempt history) and `components/profile/LiftHistoryList.tsx` (Profile): an inline marker. In history rows it replaces the Play icon.
  - `components/VideoGallery.tsx`: the notice replaces the thumbnail `<video>`.
  - `components/challenge/LeaderboardRow.tsx`, `YouRow.tsx`: no clip `<video>`, a VideoOff icon (testid `video-deleted`) instead of Play, and aria-label "View ... result (video deleted)".
  - `pages/ChallengeDetail.tsx` and `pages/ChallengeVideos.tsx`:
    - `.filter(lift => lift.video_url)` now also keeps `lift.video_deleted`, so a deleted attempt keeps its result fetch (metrics) and its gallery card.
    - `resolveClipHref` links a deleted row that has an `attempt_id` to its result page.
- `__fixtures__/consistencyLeaderboard.ts`: added `video_deleted: false` to its 9 rows. The backend agent regenerated `backend/tests/fixtures/consistency_leaderboard_*.json` with that key, and `consistencyFixtures.test.ts` compares the two (it failed 3/3 until this sync).

## Files
- New:
  - frontend/src/lib/videoRetention.ts
  - frontend/src/components/VideoRetention.tsx
  - the 7 test files listed under "Tests added"
- Edited:
  - frontend/src/lib/{upload,parallelUpload,resumableUpload,types}.ts
  - frontend/src/pages/{UploadVideo,ChallengeDetail,ChallengeVideos,VideoPlayer,AnalysisStatus}.tsx
  - frontend/src/components/VideoGallery.tsx
  - frontend/src/components/home/PromptList.tsx
  - frontend/src/components/challenge/{AttemptHistory,LeaderboardRow,YouRow}.tsx
  - frontend/src/components/profile/LiftHistoryList.tsx
  - frontend/src/__fixtures__/consistencyLeaderboard.ts
- Existing tests updated for the new required field or their exact-match field lists:
  - frontend/src/lib/__tests__/uploadVideoCompression.test.ts
  - frontend/src/lib/__tests__/uploadVideoTiming.test.ts
  - frontend/src/components/__tests__/PromptList.test.tsx
  - frontend/src/pages/__tests__/ChallengeDetail.autoUpload.test.tsx
- Not touched: frontend/.env.production (pre-existing change), frontend/scripts/persona-walk.mjs (pre-existing untracked file), frontend/android.

## Caller table (upload clients)
| Caller | Path | Flag source |
|---|---|---|
| pages/UploadVideo.tsx handleSubmit | uploadVideo -> single-PUT / parallel / resumable (+fallback) | checkbox state |
| pages/ChallengeDetail.tsx startUpload (Submit and the Record-now auto-upload) | uploadVideo | checkbox state, initialised from the preference |
| components/home/PromptList.tsx ChallengeVideoRow.onFile | uploadVideo | `getDeleteAfterAnalysis()` |
| lib/resumableUpload.ts runUpload | uploadVideoParallel / uploadVideoResumable / uploadVideoViaSignedUrl | forwards `fields` |

**Multipart fallback:** frontend/src has no lifting multipart `POST /upload` caller (searched for FormData and `/upload`). The only multipart posts are out of scope per design decision 3:
- bowling `/bowling/upload` (BowlingUpload, BowlingChallenge)
- golf `/golf/upload`
- bowling score sheets

The backend multipart path is reached only by email upload and stale clients, which keep the save behaviour per decision 2.

## Every video_url / annotated_video_url / clip_url use
| Use | Handling |
|---|---|
| pages/VideoPlayer.tsx: original and annotated `<video>`, metric clip `<video>` | gated on `videoDeleted` |
| pages/ChallengeDetail.tsx: two lifts filters, resolveClipHref | deleted lifts kept; a deleted row with an attempt_id links to its result |
| pages/ChallengeVideos.tsx filter -> VideoGallery | deleted lifts kept; the gallery shows the notice |
| components/VideoGallery.tsx VideoThumbnail | notice when deleted |
| components/challenge/LeaderboardRow.tsx, YouRow.tsx: clip_url thumbnail | no `<video>`, deleted icon instead |
| pages/AnalysisStatus.tsx annotated_video_url | in the type only, never rendered; deleted and pending copy added |
| pages/Profile.tsx `uploaded_videos[].video_url` | only `.length` is used (the tab count), nothing renders it. Profile lifts render through LiftHistoryList, which has the marker. |
| lib/api.ts ~339 `if (lift.video_url)` (all-lifts list, `videoUrl` for playback) | no change needed: a deleted lift has nothing to play, so dropping it is correct |
| BowlingResult.debug_video_url, BowlingChallenge/BowlingResult pages | bowling, out of scope |
| components/VideoPlayer.tsx | nothing in src imports it; left alone |
| Share (VideoPlayer handleShare) | the client sends only OG text fields (title, description, stat), no frame URL; left as is |

## Tests added (58 tests in 7 files)
- **src/lib/__tests__/videoRetention.test.ts (13):** the key name, default false, round trip, 8 garbage values reading false, a throwing read giving false, and a throwing write not throwing.
- **src/lib/__tests__/uploadDeleteFlag.test.ts (13):** for true and for false, the finalize body at the axios boundary on six paths: signed-URL, parallel composite, resumable, uploadVideo small (single PUT), uploadVideo large (parallel), and uploadVideo parallel failure falling back to resumable. One more test: a runtime caller that leaves the key out still sends an explicit false.
- **src/pages/__tests__/UploadVideo.deleteAfterAnalysis.test.tsx (5):**
  - unchecked by default, with label and helper
  - unticked sends false
  - ticking sends true and writes the key
  - a remembered true is pre-ticked, and unticking sends false
  - a garbage stored value stays unchecked
- **src/pages/__tests__/ChallengeDetail.deleteAfterAnalysis.test.tsx (5):**
  - the checkbox is unchecked, inside the form, and before the Record-now input in DOM order
  - Record now while unticked sends false
  - ticking then Record now sends true and writes the key
  - a remembered true is pre-ticked and the auto-upload sends it
  - a deleted lift with a null URL stays in the feed and its result is fetched; a null-URL lift that was never deleted is not
- **src/components/__tests__/PromptList.deleteAfterAnalysis.test.tsx (2):** the home record row with the real upload client. The finalize body at the axios boundary is true when "true" is remembered and false when nothing is stored.
- **src/pages/__tests__/videoDeleted.pages.test.tsx (10, including the production-shape case added after review):**
  - VideoPlayer control: video, Re-analyze and Change are present.
  - VideoPlayer deleted through the attempt payload: no `<video>`, no Re-analyze, Analyze Form or Change, no URL error, reps kept.
  - VideoPlayer deleted through the lifting result alone.
  - Squat metric clip: the control expands and plays the clip; when deleted there are no toggles and no video.
  - AnalysisStatus: pending copy for flagged vs unflagged, completed+deleted (notice, no Change), and a control.
  - The fixtures keep stale non-null URLs, so the gates are tested on the flag and not on a null.
- **src/components/__tests__/videoDeleted.surfaces.test.tsx (10):**
  - AttemptHistory: deleted, kept and field absent
  - LiftHistoryList
  - VideoGallery: deleted vs false/absent
  - ChallengeVideos: keeps the deleted lift and drops a lift that never had a video
  - LeaderboardRow: deleted vs control
  - YouRow: deleted vs kept

## Mutation checks
How they were run: the script restores each file from an in-memory copy and asserts the sha1 matches; `git diff --stat` was identical before and after. For each mutation it asserted the anchor count, re-read the mutated file, then ran the targeted tests.

All 22 mutations made tests fail (failed/total in the targeted files):

| Guard | Failed/total |
|---|---|
| default false | 9/13 |
| flag in signed-URL body | 2/13 |
| flag in parallel body | 2/13 |
| flag in resumable body | 2/13 |
| UploadVideo sends the checkbox | 1/5 |
| UploadVideo starts unchecked | 4/5 |
| ChallengeDetail sends the checkbox | 2/5 |
| ChallengeDetail starts unchecked | 3/5 |
| ChallengeDetail keeps deleted lifts | 1/5 |
| home row reads the preference | 1/2 |
| VideoPlayer deleted state replaces the player | 3/9 |
| VideoPlayer re-analyse hidden (both buttons) | 2/9 |
| VideoPlayer Change hidden | 1/9 |
| VideoPlayer metric clips hidden | 1/9 |
| AnalysisStatus Change hidden | 1/9 |
| AnalysisStatus pending copy | 1/9 |
| AttemptHistory marker | 1/10 |
| LiftHistoryList marker | 1/10 |
| VideoGallery | 2/10 |
| ChallengeVideos filter | 1/10 |
| LeaderboardRow | 1/10 |
| YouRow | 1/10 |

Raw output: mutation-frontend.txt.

Not mutation-checked:
- the "Analyze Form" (failed or no result) gate on its own. A deleted fixture cannot reach it, because deletion only follows a completed analysis.
- the AnalysisStatus "Pick one" copy change.

## Gates
- **Baseline, measured this run before any edit:** 961 tests, 961 passed, 0 failed, 125 suites (jest-frontend-baseline.json). The gate's "0 tests" was a hook denial, not a real baseline.
- **Final:** 1019 tests, 1019 passed, 0 failed, 132 suites (jest-frontend.json; this run includes the production-shape VideoPlayer case). This count depends on the backend agent's uncommitted `backend/tests/fixtures/consistency_leaderboard_*.json`. If they regenerate those files without `video_deleted`, `consistencyFixtures.test.ts` fails again until the frontend fixture matches.
- **tsc:**
  - The documented gate `npx tsc --noEmit` exits 0 but checks nothing, because the root tsconfig.json has `"files": []` plus references. I proved it with a canary type error in src: bare tsc exited 0, and `-p tsconfig.app.json` caught it.
  - The real check is `npx tsc --noEmit -p tsconfig.app.json`. It had 43 errors before the change and the same 43 after (diffed with line numbers stripped; files tsc-app-frontend-baseline.txt and tsc-app-frontend-final.txt).
  - Making the flag required surfaced exactly the two test fixtures and no production caller.
- **Hook denials:** the guard-heavy-node-jobs hook denied two runs on memory (52-53%). Each was retried once after `memory_pressure` showed 91% free. ALLOW_HEAVY was not used.

## Contract interpretations
- History rows (attempt history, profile lift history, leaderboard rows) keep their link to the result page. That page still has the metrics and is the page the deletion email links to. Only the Play icon or clip `<video>` is replaced by the marker.
- On VideoPlayer, `video_deleted` true on either the attempt payload or the lifting result is enough.
- The AnalysisStatus pending copy reads `delete_video_after_analysis` from `GET /lifting/result/<id>`, where the contract lists it as a primary-subject field.
- On ChallengeDetail and UploadVideo the checkbox sends what it shows; the home row, which has no form, reads the stored preference.

## Open issues / handoffs
1. **Backend handoff:** an `Auto` lift-type attempt that completes with `needs_lift_type` (classifier unsure) loses its video after that first completed analysis. Re-analysis is then refused (409), so Change lift type can never count it. The frontend hides Change and the "Pick one" copy in that state, but the attempt stays uncounted forever. Suggested fix: skip deletion while `needs_lift_type` is true, or let a lift-type choice count without a re-analysis.
2. Per-metric clip URLs live in the report JSON (`report.rep_metrics[].metrics[].clip_url`). The frontend hides them when deleted either way, but the backend should confirm those objects sit under `lifting/<attempt_id>/` so they really get deleted.
3. The Android APK stays stale until it is rebuilt. It has no checkbox, and an absent flag means save.
4. The documented frontend gate `npx tsc --noEmit` checks nothing (see Gates). The CLAUDE.md gate line should become `-p tsconfig.app.json` with the 43-error baseline. Not changed here; out of scope.
5. Nothing was checked in a browser or in prod; this stage was local only.

## Corrections after review
- **Backend payloads:** read-only grep of backend/toms_gym (the other agent's uncommitted work). `services/video_retention.py` has `mask_deleted_video`, which pops `video_deleted_at`, sets `video_deleted` and nulls the footage URLs. It is imported in `competition_routes.py`, `lifting_routes.py` and `user_routes.py`. `lifting_routes.py` and `competition_routes.py` (~1068) also emit `delete_video_after_analysis`. I did not check which response each call to `mask_deleted_video` covers; the QA stage should confirm against prod JSON. If `/competitions/<id>/lifts` lacks `video_deleted`, deleted attempts drop out of the ChallengeDetail feed and ChallengeVideos, and their metrics go with them. If neither the attempt endpoint nor `/lifting/result` carries it, VideoPlayer shows "No video available" plus Re-analyze.
- **`lib/api.ts` ~339 is `getTopLifts`.** Its only caller is `components/TopLifts.tsx`, which nothing in src imports, so it is unused. Dropping deleted lifts there affects nothing.
- **VideoPlayer production shape:** added a test with `video_url: null`, `annotated_video_url: null` and `video_deleted: true`. It asserts the deleted state, no "No video available", no `<video>` and no Re-analyze. The earlier "No video URL available" assertion could not fail, because that text only renders beside a `<video>`, so I removed it.
- **Not mutation-checked, also:** the `resolveClipHref` change in ChallengeDetail (linking a deleted leaderboard row to its result). It has no test.
- **Mutation evidence:** the script records failed/total per mutation, not which tests failed, and it does not clear `mut.json` between runs. Each run overwrites that file, and every count above is non-zero, so no row reads a stale pass.
- **Hook denials, in full:** two memory denials (52-53%, each retried once), three word-match "uncapped test run" denials (an `ls`/`cat` line naming the config file, a python edit whose body contained the runner's name, and the heredoc for this notes file), and one pipe-exit guard on a tsc pipeline. None was overridden.
- **Docs not read:** `docs/reference/easy-upload-flows.md` and `docs/reference/auto-lift-type.md`. Callers are covered instead by making the field required in `UploadFields` and running the app-config tsc, which flagged every call site that did not pass the flag (only two test fixtures).
- **Type cast in a test:** `uploadDeleteFlag.test.ts` "a caller that omits the flag at runtime still sends an explicit false" casts a real object with `as Parameters<typeof uploadVideoViaSignedUrl>[1]` to simulate a stale untyped caller. It is not `{} as Type`, but it is a cast; it was kept on purpose.

# Locator: where "analysing" comes from on old videos (2026-12-05)

No code changed, nothing written to prod. The walk aborted every non-GET (16 `POST /log-error`, nothing else).
It did add load to prod: 4 challenge visits (8 navigations; only the second navigation of each was recorded) produced at least 53 real 500s. All 53 bodies were `53300`; the 54th was the local canary.

## Verdict

**Located.** The word comes from the 100 Club challenge page, in "This week's uploads"
(`frontend/src/components/challenge/ConsistencyHero.tsx:256-257`). The list starts collapsed (`useState(false)`, :207), so Tom sees the word after he taps "This week's uploads". It renders for a row whose
`GET /lifting/result/<id>` **failed with a 500**. The rows are completed on the server. The 500 is
Postgres `53300` (no connection slots left): the page fires one GET per video in the challenge at the same moment
(117 today), and the database is db-f1-micro with 25 connections.

Predicate chain:
- `ChallengeDetail.tsx:347-360` `fetchLiftingResults`: `Promise.all(videos.map(getLiftingResult))`, with `catch {}` swallowing every error. A failed id is simply missing from `liftingResults`.
- `ChallengeDetail.tsx:689-696` `clubUploads`: `lifts: report ? attemptLifts(report, rules) : null`, `failed: result?.processing_status === "failed"`.
- `ConsistencyHero.tsx:254-257`: `u.failed ? "failed" : u.lifts == null ? "analysing" : "+N"`.
- The page has **no refetch** on focus, visibilitychange or Capacitor resume. Grep: those words occur only in InAppRecorder, uploadTiming, useUploadGuard and resumableUpload, and none of those is on the challenge page. So a row that failed at mount reads "analysing" until the page remounts. In a WebView that sits resumed for days, that can mean days. This last step is from reading the code. A fresh-context walk cannot observe it.

## Evidence

1. **Server state is terminal for every row.** I fetched all 12 of Tom's this-week (Mon 11-30 →) 100 Club attempts, one at a time
   (`club-week-results-sequential.json`, 10:30 ET). All 12 returned 200 with `processing_status=completed`. Evaluating the
   :689 predicate offline gives a number for every row. When the fetch succeeds the label is never "analysing". `attemptLifts` returns null
   only for `auto`, for a plank with no `total_in_plank_s`, or for situp/pushup/squat with `total_reps` null (`boardReps`). None of these applies to these 12.
   Any of them would still pin "analysing" on a **completed** row with no failed fetch: a terminal state with a non-terminal label. That is a second path to the same word, and it is reachable because Tom uploads with Auto.
2. **Walk at 390x844 as Tom** (`walk-analysing.mjs`, results in `walk-analysing.json`/`.log`, page text in `walk-text-*.txt`). Each challenge load issued 117 result GETs. Results:
   | load | result 500s | "analysing" rows | ids |
   |---|---|---|---|
   | club-1 | 0 | 0 | none |
   | club-2 | 5 | 1 | 8185ca1b (plank 12-04) |
   | club-3 | 21 | 4 | f911dfa8 (situp 12-04), 9afb3c45 (plank 12-01), a248544f (pushup 11-30), a96614e1 (plank 11-30) |
   | canary (f911dfa8 fulfilled 500 locally) | 28 (1 local) | 4 | 8185ca1b, f911dfa8, c0a60e61, 3cd6c3a5 |
   Every "analysing" row had a 500 for its own id in the same load, and no row with a 200 said "analysing". A failed plank row also loses its "80.4 s".
   The processing banner (`ChallengeDetail.tsx:875`) and "N videos still analysing" (`ConsistencyHero.tsx:300`, `this_week.pending`) never showed. They need a successful queued/processing result or `pending>0`.
   The club-1 and club-2 `requestfailed` (48 and 44) are `net::ERR_ABORTED` from the script's first navigation being cancelled by the second. They are not server failures.
3. **Tom's phone hits exactly this.** `gcloud logging read` over the last 7 days, filtered to `/lifting/result/` with status ≥ 400, returned 1,209 500s and 45 404s (`logs-result-4xx5xx.json`).
   379 of the 500s come from UA `Android 17; SM-S926U1 … wv` with referer `https://localhost/`: the Capacitor APK on a Galaxy S24+. They fall in bursts that line up with his uploads (11-30 16:06, 12-01 15:50-15:54, 12-03 15:12-15:16, 12-04 15:27-15:31) and with this morning, 12-05 08:56-09:07 ET (77).
   All 77 backend errors in that morning window read `pg8000 … 'C': '53300' remaining connection slots are reserved` (`logs-result-errors-0856.txt`).
   Filtered to the phone's UA, 8 of his 12 this-week ids returned a 500 at least once (fdb03748 6x, 1728a226 5x, 9afb3c45 5x, a248544f 3x, cb19368f 2x, f364017d 2x, 18f0a756 1x, c0a60e61 1x). Those videos are 1 to 5 days old, which matches "days old".
   The walk's own 53 server 500s all carried the same `53300` body (`walk-analysing.json`).

## Other sites checked against prod (none shows "analysing" for Tom today)

- `components/profile/LiftHistoryList.tsx:63`: `analysis_status in (queued, processing)`. Prod `/users/<tom>/lifts` (both pages, 66 rows) has 62 rows `completed` and 4 `null`, so nothing matches. The walk rendered `/profile` (22 lift-name hits) with 0 "analysing".
  The 8 old `Attempt.status=pending` rows are not read by any predicate.
- `components/challenge/AttemptHistory.tsx:95` uses the same predicate from `/users/<id>/lifts?competition_id=`, so it is false for all of Tom's rows. On the 100 Club the toggle opens WeekHistory, not AttemptHistory.
- `components/challenge/YouRow.tsx:90` "Analysing your upload…" needs `!viewerEntered` plus a queued/processing result. Tom has entered, so it does not render.
- `pages/AnalysisStatus.tsx:131`: `status = result?.processing_status ?? "queued"`. A 404 or 500 shows "Queued for analysis" with a spinner and polls every 4 s forever.
  The walk saw `/lift/status/5a0d00a7` render "Queued for analysis" (3x 404). **But nothing Tom can tap links there.** The only links are post-upload navigations (`UploadVideo.tsx:208`, `PromptList.tsx:181`). This is latent: a fresh upload whose result GET 500s at the wrong moment would read "Queued".
- `pages/VideoPlayer.tsx:294`: a failed or 404 result shows "Analyze Form", not analysing. The walk confirmed this on 5a0d00a7. Recent and completed ones show "Re-analyze". "Analyzing your form..." (:659) needs a queued/processing result.
- `pages/BowlingResult.tsx`: all three old Bowling rows (3d796417, f6c768d0, fbd66e02) return `/bowling/result` 200 `completed`. `/bowling/status/3d796417` renders "Analysis complete!".
- Home (`PromptList.tsx`, `lib/prompts.ts`): no analysing state. `last_attempt_id` is written in 2 places and removed in 2, but **never read**, so it cannot pin a stale state.
  The walk's home page had 0 occurrences. `lib/uploadJourney.ts` has no analysing state.
- `pages/UploadChooser.tsx` / `Terms.tsx` / `UploadVideo.tsx:204`: copy only, not status.

## GET /attempts/<id> backend bug

`backend/toms_gym/routes/attempt_routes.py:45` does `return {"attempt": dict(result)}`. On a SQLAlchemy 2 Row that raises
"cannot convert dictionary update sequence element #0 to a sequence", so the route 500s for every id.
**No frontend caller.** The grep finds only `DELETE /attempts/<id>` (VideoGallery:171) and `POST /attempts/<id>/lift-type`.
VideoPlayer uses `/competitions/<c>/participants/<p>/attempts/<id>`, which returned 200 for all 4 player visits in the walk. So the bug is real but has nothing to do with "analysing". The fix is `dict(result._mapping)`.

## APK (from docs/reference/android-app.md and telemetry)

The APK bundles `dist`, so it runs whatever web build was baked in.
Boot telemetry from Tom's S24+: `build=1795815068` (web build 2026-11-27 16:31 ET) through 12-04 15:26, then `build=1796442191` (2026-12-04 22:43 ET) from 12-05 04:12 UTC. That is most likely the 12-04 23:02 APK (`/s/v1Idsl`).
The newer recorder APK (`/s/sgUyF3`, build 1796447093) appears only from emulators.
A stale bundle does not change the answer: the fan-out (since 2026-03-04, 93408d1) and the `lifts == null → analysing` predicate (since 2026-11-07, 35c6eb5) are in both builds he ran.
Any fix reaches his phone only after an APK rebuild and reinstall. I cannot see his phone, so the build attribution is inferred from the UA and build stamp in the logs.

## Proposed fix (not implemented)

1. **ChallengeDetail fetch.** Stop the fan-out. Best is one batched endpoint, e.g. `GET /lifting/results?attempt_ids=…` or results embedded in `/competitions/<id>/lifts`, in one query on one connection.
   Minimum: fetch only the viewer's this-week ids plus the ids that need it, with a concurrency cap of about 4 and retry with backoff on 5xx.
   Keep three states per id: `ok`, `missing` (404) and `error` (5xx/network).
2. **Labels (ConsistencyHero:254).** `failed` → "failed". `error` → "couldn't load · tap to retry", never "analysing". `missing` on a row older than about 1 h → "no analysis".
   Only a successful `queued`/`processing` reads "analysing", and after more than about 30 min it becomes "stuck · re-analyse" (POST `/lifting/analyze/<id>`). Never offer re-analyse when `video_deleted`, since that returns 409.
3. **Refresh.** It must **merge**: today `fetchLiftingResults` replaces the whole map, so a re-pull can flip a good row to "analysing". A failure must never overwrite a good result, and only the ids that are not terminal or that errored get re-pulled. The upload path (`ChallengeDetail.tsx:321` `fetchVideos()`) repeats the full fan-out after every upload, which explains the bursts at his upload times. Add a "Refresh" control on the uploads list, plus a refetch on `visibilitychange` → visible (WebView resume). It re-pulls the leaderboard and the results for the rows that are not terminal.
   Apply the same visibility re-pull to `LiftHistoryList`/`AttemptHistory`, which fetch once on mount.
3b. **Terminal-but-uncounted rows.** A completed result where `attemptLifts` is null (Auto, null count) gets "pick lift type" or "0 counted", never "analysing".
4. **AnalysisStatus:131.** Do not default a failed or 404 GET to "queued" forever. After N failures, or when the attempt is older than about 1 h with a 404, show "No analysis found" with re-analyse (lifting only, never Bowling, never on a deleted video). On 5xx show "Couldn't reach the server, retrying".
5. **Backend (separate, optional).** Cap the pool per instance, or raise the DB tier, so 53300 stops. Fix `attempt_routes.py:45` with `dict(result._mapping)`.

## Also noted
- `VideoPlayer.tsx:294` swallows a failed result GET (`.catch(() => {})`). On a 5xx for an analysed video it offers "Analyze Form", which would re-run analysis on a video that already has a result.
- `BowlingChallenge.tsx:345/372` "Processing..." = `processing_status !== completed`. Tom's 3 Bowling results are `completed`, so it is false. Evaluated against the predicate only; the page was not walked.

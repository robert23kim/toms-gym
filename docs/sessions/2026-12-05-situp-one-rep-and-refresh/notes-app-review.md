# Review + QA: 546aec7, 82fae2f, 394e528, 0bfef80, a3e5f35 (2026-12-05)

I changed no production code and wrote nothing to prod. The throwaway QA tests lived in frontend/src/pages/__tests__/zzqa.*.test.tsx. I deleted them before the gates (`git status --short | grep -c zzqa` = 0). Copies are here as qa-review-cases.tsx.txt and qa-status-cases.tsx.txt. The mutation driver is qa-mutation-driver.py.txt.
Coverage: everything ran under jsdom with a mocked api/axios, plus Flask test clients (sqlite) and one throwaway docker postgres:15. There was no browser, no device, no APK and no prod call. Whether the APK WebView fires visibilitychange on resume is still unverified.

## Verdict
The core claim holds: a failed result fetch no longer reads "analysing" in the uploads list (Q1). Retries are bounded at 3 calls per id per sync, with backoff of 400 and 1200 ms. Re-analyse is never offered on Bowling, deleted, completed or other people's rows in the list.
Two major issues:
- **(R1)** The page-top banner still says "being analyzed" for a job stuck 3 days.
- **(R2)** Overlapping syncs reach 12 requests in flight from one client, against the claimed 4.

Neither blocks deploying the backend. R1 is the exact symptom Tom described, in the case where the job is genuinely stuck rather than the fetch failing.

## Findings

### R1 major: processing banner says "being analyzed" for a job stuck for days
- `frontend/src/pages/ChallengeDetail.tsx:963` (and YouRow at :1203) uses `viewerProcessingAttempts` (`components/challenge/processing.ts:15`), which checks only status queued/processing and ignores age.
- Input: the viewer has one row where `getLiftingResult` returns `{processing_status:"processing", updated_at: now-3d}`.
- Observed (Q2b): the row says "stuck · Re-analyse", while the banner above it says "Your lift is uploaded and being analyzed — it'll appear on the board when analysis finishes (usually a few minutes)."
- Q9: after a recent queued read, every later fetch 500s and Refresh says "Couldn't refresh". The row still reads "analysing" and the banner stays on. Bounded: it flips to stuck at 30 min.
- Fix suggestion: filter `viewerProcessingAttempts` with the same `isOlderThan(updated_at ?? created_at, STUCK_AFTER_MS)` cut.

### R2 major (storm lens): the concurrency cap is per sync, and overlapping syncs re-fetch every unsettled id
- `ChallengeDetail.tsx:368` (the `!isSettled(outcomesRef.current[id])` filter) and `lib/resultFetch.ts:59-66`. Nothing guards a sync already in flight.
- Input (Q10): 24 own lifts, each fetch takes 30 ms. Open the list, tap Refresh, then dispatch visibilitychange while the initial sync is still running.
- Observed: peak 12 in flight, 72 requests for 24 ids. Every id was fetched 3 times, by three syncs, with no failures involved.
- Tom has 49 lifts on the board (club-lifts.json). Overlap is most likely when the DB is saturated, because retries stretch each sync by 1.6 s per id.
- This is still far below the old 117-at-once.
- Fix suggestion: keep one in-flight sync promise and join it, or share a page-wide limiter, and skip ids already in flight.

### R3 minor: newly-live GET /attempts/<id> returns video_url for a deleted video
- `backend/toms_gym/routes/attempt_routes.py:45`: `SELECT *` plus `dict(result._mapping)`, without `mask_deleted_video`.
- Probe: Flask client on sqlite, row with `video_deleted_at` set. The response was 200 with `video_url` `https://storage.googleapis.com/bucket/videos/x.mp4` and the raw `video_deleted_at`.
- This breaks the delete-video rule that "responses mask the URLs". The route is unauthenticated, and it used to 500 for every id.
- Practical exposure is low, because the object is deleted.
- The locator says the route has no frontend caller. I did not re-grep that.

### R4 minor: status page Refresh says "Updated" after a 5xx
- `frontend/src/pages/AnalysisStatus.tsx:193-197`: `poll()` swallows its errors, so `refreshNow` always reaches "done".
- Input (S1): a stuck job, the next GET 500s, tap Refresh. The label reads "Updated · Refresh again".
- a3e5f35 fixed this same bug for the uploads list only.

### R5 minor: a viewer attempt with no video_url that is not deleted sits on "loading…" forever, and Refresh still says Updated
- `clubBreakdown.ts:110` (`!outcome` → loading, no action). `clubUploads` iterates `attempts`, but `syncResults` fetches only `videoData`, which filters on `video_url || video_deleted`.
- Input: Q8.
- Latent: the prod snapshot (club-lifts.json, 117 rows) has 0 such rows. All 6 rows without a URL are `video_deleted: true`.

### R6 minor: status page offers Re-analyse / Analyse to a non-owner
- `AnalysisStatus.tsx:202`: `canReanalyse` ignores `viewerOwns`.
- Input (S2): viewer "visitor", result `user_id` "owner", stuck. The button shows.
- Backend `POST /lifting/analyze` is unauthenticated, and that predates this change: a completed or failed row always requeued.
- The new stale rule adds stuck rows, but each requeue resets `updated_at`, so repeats are rate-limited to one per 30 min per row (M1/M7 below prove that SQL).

### R7 minor: unguarded guards (mutations survived)
- M4: `VISIBLE_REFRESH_GAP_MS` 5000→0 survived the consistency suite (35/35).
- M5: dropping `!result?.video_deleted` from the status-page `canReanalyse` survived AnalysisStatus.test (20/20). My S3 case covers it, but S3 was not in that run.
- M6: dropping the row-action `busyId` guard and `disabled` survived (62/62). The impact of a double-tap is a second POST that comes back as "Still analysing".

### R8 minor: other edges
- **Frozen clock:** `ChallengeDetail.tsx:702` reads `const now = Date.now()` inside a useMemo keyed on data. A row at 29 min will not flip to stuck until some dependency changes (a Refresh does it). Code read only.
- **Status page polling:** on 5xx it keeps polling every 4 s with no backoff and no cap. This predates the change. Code read only.
- **Scope:** Refresh, Re-analyse and the list exist only for the live week's uploads. A days-old video from an earlier week has no surface. LiftHistoryList and AttemptHistory got no resume re-pull (the locator proposed one). Neither shows "analysing" for Tom today, per the locator.
- **Stale-ok edge:** if fetches keep failing for more than 30 min after a queued read, the row shows stuck and Re-analyse. If the server finished in the meantime, the POST requeues a completed row and wipes its report, because `queue_lifting_analysis` always requeues completed rows. The edge is narrow.
- **Double enqueue:** a stale requeue of a still-running job could run twice. The worker bumps `updated_at` on dispatch (jobs_routes.py:74), and engine runs end under 15 min, so the risk is low. Code read only.

### Modified tests (flagged)
- `ChallengeDetail.deleteAfterAnalysis.test.tsx`: the test was renamed. It now sets viewer `u-1` instead of no viewer, because results are fetched for the viewer only. This is consistent with the design, since no other consumer reads non-viewer results (grep: liftingResults is used only at :963 and :1203 plus clubUploads). Even so, it is the one name present in jest-baseline that is missing now.
- `test_lift_type_auto.py`: the SQL anchor became `'AS stale'`, and `stale=False` was added to the mocks. `test_analyze_route_still_uses_the_same_helper` still omits `stale`, but it uses status completed, so the `and` short-circuits. Nothing is loosened.

## Real cases run (throwaway jest, --runInBand)
| case | result |
|---|---|
| Q1 every result fetch fails | PASS. Both rows read "couldn't load". The body has no /analys/ text and no banner. 3 calls per id. |
| Q2 queued 10 min vs 3 days | PASS. "analysing" with no action, versus "stuck" with Re-analyse. |
| Q2b only a 3-day stuck row | FAIL. Banner present (R1). |
| Q3 failed: lifting / Bowling / deleted | PASS. Re-analyse appears only on the lifting row. |
| Q4 404 on an old upload | PASS. 1 call, "no analysis", Re-analyse. |
| Q5 Refresh tapped twice | PASS. 1 result call and 1 leaderboard call. |
| Q6 not signed in | PASS. 0 result calls, no uploads toggle. |
| Q7 half fail then succeed on retry | PASS. All rows +2; calls per id {odd:2, even:1}. |
| Q8 null video_url, not deleted | FAIL. "loading…" forever (R5). |
| Q9 queued, then 500s | Row still "analysing" with the banner on (part of R1). |
| Q10 overlapping syncs | FAIL. Peak 12, 72 calls for 24 ids (R2). |
| S1 status Refresh after 5xx | FAIL. Says Updated (R4). |
| S2 non-owner stuck | Re-analyse shown (R6). |
| S3 deleted stuck | PASS. No Re-analyse. |
Not run: the 409 path. The existing suite covers it ("offers re-analyse on a stuck row and handles a deleted video"), and mutation F15 in mutation-frontend.txt shows that test can fail.

## Mutations (driver: in-memory original, mutant asserted by re-read, restore verified by sha1)
| id | mutation | result |
|---|---|---|
| M1 | lifting_routes `and not existing.stale` removed | killed: 2 failed / 92 (test_lifting_routes + test_lift_type_auto) |
| M2 | attempt_routes `dict(result._mapping)` → `dict(result)` | killed: 1 failed / 2 |
| M3 | Hero Refresh: loading early-return and `disabled` removed | killed: ConsistencyHero test + Q5 |
| M4 | VISIBLE_REFRESH_GAP_MS → 0 | **survived** 35/35 |
| M5 | status canReanalyse drops video_deleted | **survived** 20/20 (existing suite) |
| M6 | row action busyId guard and disabled removed | **survived** 62/62 |
| M7 | stale SQL `<` → `>` (pg suite, docker postgres:15 :5437) | killed: 1 failed / 9. The unmutated run was 9/9. |
All restores reported sha-equal.

## Gates (run last, after deleting the QA files)
- **Backend:** `PYTEST_ADDOPTS="-p no:pytest_cov" PYTHON=venv/bin/python tools/run_ci_tests.sh` exited 0: 614 passed, 18 skipped. Baseline was 609/16. Output is in backend-gate-review.txt.
  - The gate as checked in (without PYTEST_ADDOPTS) exits 1 with `No module named 'coverage'`. That is a local venv gap, not this change.
  - The pg tests are skipped in the gate. They ran separately (M7 row).
- **tsc:** `npx tsc --noEmit -p tsconfig.app.json` exited 2 with 43 errors, the same set as tsc-app-baseline.txt (diffed with line numbers stripped). None of the errors is in a touched file except api.ts:343-347, which is pre-existing.
  - Plain `npx tsc --noEmit` checks nothing (`files: []`), per the implementer's notes, so I did not use it.
- **Jest:** the full run (`--maxWorkers=4`) exited 0. 1075/1075 tests in 136 suites, against a baseline of 1052/1052 in 135. Results are in jest-review.json.
  - The only baseline name missing now is the renamed deleteAfterAnalysis test.

## Additions and corrections (after the advisor pass)
- **R3 raised to major.** `docs/reference/delete-video-after-analysis.md:22` says the public URL can outlive the object by up to an hour, because of `cache-control: public, max-age=3600` at the edge. Inside that window the unmasked `GET /attempts/<id>` is a live leak, not a dead link, and this backend deploy is what introduces it. Fix before or with the backend deploy: run `mask_deleted_video` on the dict, or select explicit columns.
  - Callers, from my own grep (`grep -rnF '/attempts/${' frontend/src`): only DELETE (VideoGallery:171), `POST .../lift-type` (api.ts:408) and the participant-scoped GET (VideoPlayer:187). Nothing reads plain `GET /attempts/<id>`.
  - Correction: an earlier grep of mine had a broken `\$` escape and returned nothing. The fixed-string grep above is the valid one.
- **R1, second untouched site.** The "N videos still analysing" line (`ConsistencyHero.tsx:385-387`) reads `this_week.pending` from `backend/toms_gym/services/consistency.py:210-223`, which has no age cut. It counts every `Auto` attempt, and every attempt with `Attempt.status != completed` and null lifts, for as long as the row exists.
  - Code read only. The locator saw it not render for Tom today.
- **Fresh upload path is fine.** At `ChallengeDetail.tsx:303-304`, `await triggerLiftingAnalysis` runs before the `fetchVideos` at :338. The LiftingResult row exists before the result fetch, so a new upload does not become a settled "missing".
- **Scope check (lens):** `storedId`, `otherProfile` and `adoptedId` are declared at :288-290 in the same function as their read at :338. `uploadInFlight` is declared at :141. tsc -p tsconfig.app.json shows no new error, and the full jest run renders ChallengeDetail. Not checked in a real browser.
- **Bare ISO (lens):** the only new `new Date(` on a server string is `instantMs` (resultFetch.ts:16), which appends `Z` to an offsetless timestamp. A date-only string becomes `2026-12-05Z`, which is Invalid Date, so it maps to null and the row is never "stuck". No caller passes date-only strings today. The other new `new Date()` calls take no argument.
- **Q10 caveat:** all 24 fixture rows are this week, so Refresh forced every one. 72 calls is a worst case. The brief disclosed that the cap is per sync. What is new here is the measured peak of 12.
- **M5 wording:** "my S3 case covers it" is expected, not observed. S3 was not run against the M5 mutant.
- **409 path:** the existing "offers re-analyse on a stuck row and handles a deleted video" test passed in the full jest run (jest-review.json).
- **"No prod call" qualified:** importing `toms_gym.db` in the sqlite probe logged "PostgreSQL connection engine created" from the default config. `get_db_connection` was patched, so no query ran through it.
- **Hook override:** the memory-guard hook refused runs at 51% RAM, citing "0 MB swap free". `sysctl vm.swapusage` shows total = 0.00M, meaning swap is disabled, so that reading is always 0. Every run used ALLOW_HEAVY=1, one job at a time, with --runInBand except the single full --maxWorkers=4 run.
- **Clean tree:** the final `git status --short | grep -v '^??'` lists only the pre-existing ` M .claude/settings.json` and ` M frontend/.env.production`. All mutated files restored sha-equal.

# App doer: "analysing" on old videos + a way to refresh (2026-12-05)

Code only. Nothing deployed, nothing written to prod. Any frontend fix reaches Tom's phone only after an APK rebuild + reinstall.

## Commits (branch feat/delete-video-after-analysis)
- 546aec7 fix(backend): GET /attempts/<id> returns the row instead of a 500
- 82fae2f fix(backend): re-analyse requeues a queued/processing job untouched for 30 min
- 394e528 feat(frontend): 100 Club uploads list gets Refresh, Retry and Re-analyse, and never says analysing for a failed fetch
- 0bfef80 feat(frontend): status page stops showing Queued forever on a missing or unreachable result
- a3e5f35 fix(frontend): Refresh says Couldn't refresh when it failed, and re-analyse never reports an in-progress no-op as requeued
**Deploy order: backend before frontend.** Without 82fae2f, Re-analyse on a stuck row is answered "Analysis already in progress", and since a3e5f35 the app says so instead of claiming a requeue.
Trailer used: `Co-Authored-By: Claude Opus 5.5` (the harness attribution reminder), not the "Fable 5.2" line in the computed task.
These notes and the gate artifacts in this folder are not committed (left for the lead).

## Design choices
1. **Stop the cause (fan-out).** `liftingResults` has three consumers in ChallengeDetail (clubUploads, the processing banner, YouRow `analysing`), all viewer-scoped. So the page now fetches only the viewer's own results (newest first), 4 at a time (`RESULT_FETCH_CONCURRENCY`), retrying 5xx/network errors twice with 400 ms / 1200 ms backoff. Anonymous visitors fetch none. Today that is ~117 GETs at once -> Tom's own ids (~tens) through 4 slots. No new backend endpoint, so there is no deploy-order dependency. A batched endpoint is still the better long-term fix (open issue).
2. **Three states per id** (`lib/resultFetch.ts`): ok / missing (404 or empty body) / error (5xx after retries). `mergeOutcomes` never lets a failed or missing re-pull replace a good result. `isSettled` = completed/failed/missing.
3. **Row labels** (`clubBreakdown.uploadStatus`): loading…, couldn't load + **Retry**, no analysis (+ Re-analyse when the upload is older than 30 min), analysing (only a server queued/processing result whose `updated_at` is under `STUCK_AFTER_MS` = 30 min), stuck + **Re-analyse**, failed + Re-analyse, pick lift type (Auto / needs_lift_type), 0 counted, +N. Re-analyse is never offered for a deleted video or a Bowling row. A 409 marks the row deleted and drops the button. 400 and other errors raise a toast. If the server answers `message: "Analysis already in progress"` (an older backend, or a job under 30 min), both handlers say so and do not claim a requeue (a3e5f35). That answer carries the row's own status, which can be "queued".
4. **Refresh.** The open uploads list has a Refresh button (44 px; Refreshing… while running, then Updated · Refresh). It re-pulls the leaderboard, `/competitions/<id>/lifts` and this week's results, settled ones included (forced). If the leaderboard, the lifts or a forced result re-pull fails, it reads "Couldn't refresh · Try again", never "Updated" (a3e5f35). `visibilitychange` -> visible re-pulls the leaderboard, the lifts and only the unsettled ids. It is throttled to 5 s and skipped while an upload is in flight. Retry and Re-analyse are sibling buttons, not nested inside the row `<Link>`.
5. **Re-analyse was a server no-op for stuck rows.** `queue_lifting_analysis` returned `in_progress` for any queued/processing row. It now requeues one whose `updated_at` is older than `STUCK_AFTER_MIN = 30` (computed in SQL: `updated_at < now() - make_interval(mins => :stuck_after_min) AS stale`). This also applies to the lift-type change route, which shares the helper.
6. **AnalysisStatus.** After 5 consecutive 404s (`MISSING_GIVE_UP_POLLS`, about 20 s) it shows "No analysis found" + "Analyse this video" (lifting only) and stops polling. A 5xx shows "Couldn't reach the server · Retrying every few seconds" and keeps polling. A non-terminal result with `updated_at` older than 30 min shows "This analysis looks stuck" + Re-analyse (lifting, not deleted). Every non-terminal state has a Refresh button. A refresh that finds a non-terminal result restarts polling.
7. pollAnalysis now stops its chain on unmount (`unmountedRef`, reset to false on mount). Without that, several Re-analyse taps would leave orphaned poll chains running.
9. The cap of 4 applies per sync call, not across the page. Overlapping syncs (mount, visibility, post-upload, Refresh) can stack, and in-flight ids are not deduped. Each sync covers only the viewer's unsettled ids, so overlaps are small.
10. Every navigation to the status page creates the result row first. UploadVideo.tsx:208 and PromptList.tsx:177-181 await the analyze POST, and the bowling upload inserts BowlingResult server-side. So 5 consecutive 404s means the row does not exist, for example because the trigger POST failed. Analyse is the right offer then.
8. GET /attempts/<id>: `dict(result._mapping)`.

## Files
backend: toms_gym/routes/attempt_routes.py, toms_gym/routes/lifting_routes.py, tools/run_ci_tests.sh (registers tests/test_attempt_get_route.py), tests/test_attempt_get_route.py (new, real sqlite Row), tests/test_lifting_routes.py, tests/test_lift_type_auto.py (mock keys follow the new SELECT shape; non-terminal mocks carry stale=False), tests/test_lift_type_auto_pg.py (+2 pg tests).
frontend: src/lib/resultFetch.ts (new), src/components/challenge/clubBreakdown.ts, src/components/challenge/ConsistencyHero.tsx, src/pages/ChallengeDetail.tsx, src/pages/AnalysisStatus.tsx. Tests: src/lib/__tests__/resultFetch.test.ts (new), clubBreakdown.test.ts, ConsistencyHero.test.tsx, ChallengeDetail.consistency.test.tsx (+6), AnalysisStatus.test.tsx (+4), ChallengeDetail.deleteAfterAnalysis.test.tsx. That last test now sets userId=u-1, because results are fetched only for the viewer by design.

## Tests added (all written first and observed red, except where noted)
- backend: test_get_attempt_returns_the_row_as_a_mapping (red: "dictionary update sequence element #0 has length 36"), test_get_attempt_unknown_id_is_404, test_reanalysis_requeues_a_stuck_job[queued|processing] (red), test_reanalysis_leaves_a_recent_job_alone, pg: test_get_attempt_by_id_returns_the_row (red), test_reanalyse_requeues_only_a_stuck_job (red).
- frontend: resultFetch (cap of 4, 5xx retry, error after retries, 404 = missing with no retry, merge keeps good, isSettled). uploadStatus (4 cases). ConsistencyHero refresh/retry. ChallengeDetail through the real page with getLiftingResult failing: couldn't load + retry recovers, viewer-only and <=4 in flight, Refresh re-pulls and keeps a good result, visibilitychange re-pulls only unsettled, stuck -> Re-analyse 409 drops the button, stuck -> Re-analyse -> analysing. AnalysisStatus: 5x404 -> No analysis found + stops polling + Analyse posts; 5xx -> couldn't reach + Refresh recovers; stuck + 409; bowling gets no re-analyse.
  The frontend tests were written alongside the code rather than run red first. The mutation table below is the evidence that each one can fail.

## Mutation table (break it, re-read the file to confirm the change, run, restore from an in-memory copy; scratchpad mutate.py asserts both the mutation and the restore)
| guard | mutation | result |
|---|---|---|
| B1 GET /attempts mapping | `dict(result._mapping)` -> `dict(result)` | sqlite suite 1 failed; pg suite 1 failed |
| B2 stale requeue branch | drop `and not existing.stale` | 2 failed |
| B3 stale SQL direction | `updated_at < now()` -> `>` | pg 1 failed (mock suite cannot see SQL semantics) |
| F0 control (no-op whitespace) | | 0 failed |
| F1 merge keeps good | drop the guard line | 2 failed |
| F2 concurrency cap | `Math.min(concurrency, n)` -> `n` | 2 failed |
| F3 retry | no retry | 4 failed |
| F4 404 = missing | `=== 404` -> `=== 499` | 1 failed |
| F5 error label | "couldn't load" -> "analysing" | 4 failed |
| F6 viewer-only | drop the filter | 1 failed |
| F7 visibility listener | wrong event name | 1 failed |
| F8 unsettled-only re-pull | filter -> `true` | 1 failed |
| F9 stuck after 30 min | `isOlderThan(...)` -> `false` | 3 failed |
| F10 no re-analyse on deleted | drop `!videoDeleted &&` | 2 failed |
| F11 No analysis found | threshold -> 1000 | 1 failed |
| F12 couldn't reach | `unreachable = false` | 1 failed |
| F13 never for bowling | drop `kind === "lifting" &&` | 1 failed |
| F14 Refresh forces settled rows | `force: []` | 1 failed (assertion added after it first survived) |
| F15 409 marks deleted | drop setDeletedIds | 1 failed |
| F16 Refresh reports failure | drop the throw in refreshUploads | 2 failed |
| F17 in-progress is not success (uploads list) | drop the message check | 1 failed |
| F18 hero failed state | catch sets "done" | 2 failed |
| F19 in-progress is not success (status page) | `if (false)` | 1 failed |
Raw output: mutation-frontend.txt.

## Gates
- backend `PYTHON=venv/bin/python tools/run_ci_tests.sh`: the venv lacks `coverage`, so the gate dies at pytest-cov import (exit 1, 0 tests) as checked in. It ran with `PYTEST_ADDOPTS="-p no:pytest_cov"`. Baseline 609 passed / 16 skipped -> after 614 passed / 18 skipped (+2 new suite, +3 lifting_routes; +2 skipped = the new pg tests without the env var). pg suite run separately against a throwaway docker postgres:15 on :5436 (AUTO_LIFT_PG_URL): 9 passed. The container is stopped.
- tsc: plain `npx tsc --noEmit` checks nothing (tsconfig.json has `files: []`), so it exits 0 whatever the code says. Used `npx tsc --noEmit -p tsconfig.app.json`: baseline 43 pre-existing errors (none in touched files) -> after 43, no new ones. The instrument can fail: mid-change it reported a 44th error (stale `failed` field in clubBreakdown.test.ts).
- jest full: baseline 1052/1052 in 135 suites (jest-baseline.json) -> 1075/1075 in 136 (jest-impl.json, after a3e5f35). The first full run had 1 failure (deleteAfterAnalysis, fixed as above).
- The pg tests (SQL direction, pg8000 Row) are skipped in the CI gate. They ran once locally against docker.
- tests/test_attempt_routes.py is outside the gate and was not run. A grep shows it never calls GET /attempts/<id>, so `_mapping` cannot break a mocked Row there.
- The 44 px / 390 px requirement is asserted by class name in jsdom only. No layout was measured.
- The memory guard hook refused jest/tsc at 56% RAM with "0 MB swap free". This machine has swap disabled (vm.swapusage total 0), so the reading is always 0. Runs used ALLOW_HEAVY=1, single files with --runInBand, the full run with --maxWorkers=4, never two at once.

## Not verified
- No browser or APK check. Every test runs in jsdom. Whether Capacitor's WebView fires `visibilitychange` on app resume is unverified. Prod is unchanged until someone deploys and rebuilds the APK.
- STUCK_AFTER_MIN = 30 sits above the longest analysis seen (plank up to ~15 min with the 890 s sync hold). If a run ever exceeds 30 min, a Re-analyse tap would enqueue a second job.

## Open issues (not done)
- 53300 root cause on the server: db-f1-micro with 25 slots. Pool cap per instance or DB tier (backend/infra decision). The client fix removes this page's burst, not other pages'.
- Batched results endpoint (`GET /lifting/results?attempt_ids=`) would cut the viewer's N GETs to 1.
- LiftHistoryList / AttemptHistory fetch once on mount. A visibility re-pull was proposed but is not in the requirements, and their predicates are fine for Tom today.
- VideoPlayer.tsx:294 swallows a failed result GET and offers "Analyze Form" on an analysed video when the GET 5xx's.
- localStorage last_attempt_id is written and removed but never read (dead).
- backend venv is missing `coverage`, so tools/run_ci_tests.sh fails locally without `PYTEST_ADDOPTS="-p no:pytest_cov"`.
- tsc gate in CLAUDE.md (`npx tsc --noEmit`) checks nothing. Use `-p tsconfig.app.json`, which has 43 pre-existing errors.

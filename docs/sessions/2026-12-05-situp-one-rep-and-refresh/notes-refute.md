# Refute: 2026-12-05 situp one-rep and refresh (production)

Refuter run 2026-12-05 12:10-12:25 ET (17:10-17:25Z). My own evidence only; the prover's files were read to
know what was claimed, not as proof. Raw output: `refute-run/` (unmodified script, output folder changed) and
`refute-mut/` (three mutations). Scratch (cleared at reboot):
`/private/tmp/claude-502/s/920469341208/scratchpad/ref/` (curl bodies, bundle chunks, log pulls) and
`/private/tmp/claude-502/s/920469341208/scratchpad/refute-run.mjs`, `refute-mut.mjs`.

## Headline

- **The first ask is not done.** Tom's situp video f911dfa8 still reads 1 rep in production and no engine
  fix is deployed. E1-E4 are refuted; the prover says the same.
- **The refresh / "analysing forever" fix is live on the website and I could not break A1-A6.** All three
  mutations I made flipped the checks they should flip.
- **Nobody has seen it on Tom's phone.** The APK bundles its web assets, so the app on his phone is the old
  build until he installs the new APK.

## Verdicts

| id | refuted | one line |
|---|---|---|
| E1 | yes | total_reps 1, updated_at 13:56:11Z (08:56 ET), before the 10:24 ET start |
| E2 | yes | live board is byte-identical to board-before.json; delta 0 |
| E3 | yes | bowling-service still 00061-ram at 100 %, image `auto-f4d0059` |
| E4 | yes | result and player pages still read "1 rep" in my own re-run |
| A1 | no | 3 loads re-run: 12 rows counted, 0 analysing, 49 ids, all 200; server-side overlap max 4 |
| A2 | no | re-run passes; mutation (500s left in place) turns the Refresh check to FAIL |
| A3 | no | re-run passes; mutation (stuck row aged 2 min) reads analysing, no button |
| A4 | no | re-run passes; mutation (lifts not rewritten) shows Re-analyse on both rows |
| A5 | no | observation only (the script asserts nothing); my 11 page texts are byte-identical to the prover's |
| A6 | no | 200 now, 404 for a made-up id, and the request log shows the pre-fix 500s |

## Engine (E1-E4)

What I ran: `curl` of `/lifting/result/f911dfa8...`, `/competitions/<club>/leaderboard`, `/attempts/f911dfa8...`;
`cmp` against the 10:24 snapshots; `gcloud run services describe bowling-service`; `ffprobe` on the original clip.

- Result: completed, `report.total_reps` 1, one rep_metrics entry: start 4.03 s, peak 4.67 s, end 5.24 s,
  form_score 84.6 (clean, counts 1). updated_at 2026-12-05T13:56:11Z. `cmp` with
  `result-f911dfa8-before.json`: identical (exit 0).
- Board value of this attempt recomputed from rep_metrics: 1 clean x 1 = **1**. Tom's row: Situp 96.5 this
  week, 222.5 / 200, rank 2, score 1100. `cmp` of the live board with `board-before.json`: identical (exit 0),
  so the delta is 0. The response carries no `age` / `cache-control` header, so this is not a cache echo.
- bowling-service: latestReady = latestCreated = `bowling-service-00061-ram`, 100 % traffic, image
  `gcr.io/toms-gym/bowling-service:auto-f4d0059`. Seven env vars present: GCS_BUCKET_NAME, PLANK_POSE_WORKERS=8,
  NORMALIZE_BEFORE_ANALYZE=true, CLIP_UPLOAD_WORKERS=4, LIFT_POSE_WORKERS=4, SKIP_METRIC_CLIPS_FOR=pushup,situp,
  LIFT_VIDEO_ENCODER=ffmpeg. Unchanged, which is the point: nothing was deployed.
- Is the live count wrong, or is "1" right? The clip is 62.7 s, 1865 frames, 30 fps (my ffprobe). The one
  counted rep sits at 4.0-5.2 s. The engine skeptic's sheets put setup at 0-9 s and 33 crunch tops at
  9.25-59.5 s, getting up from 60.5 s. So the live result counts one setup motion and none of the real set.
  I did not watch the video myself; the 33 is the skeptic's eye count plus a pose-free second instrument.
- Over-count question for the fix (local run, not prod, not re-run by me): `skeptic2-run-head.json` has 33
  peaks, first 9.25 s, last 59.47 s, inside the 9-60.5 s window, so setup and getting up are not counted on
  this clip. Gaps between the 33 peaks: min 1.31 s, max 1.95 s, median 1.54 s, so no doubled beat and no
  skipped rep. The Linux bench read 32, not 33. On other clips the fix still counts setup motions
  (1728a226: 2.21, 3.66, 5.67 s; fdb03748: 2.48 s) per notes-engine-skeptic-2.md.
- Not covered: I ran no engine code and did not open the video.

## App (A1-A6)

### Is the new code what is served?

- `gcloud`: my-frontend 100 % on `my-frontend-00213-2jj`, my-python-backend 100 % on `my-python-backend-00201-sjf`.
- Bundle: fetched `/` (200, 1430 bytes), entry `index-B7yNux_F.js` (200, 498,551 bytes) and all 82 chunks it
  names (83 files, 1.36 MB).
  - Fetch canary, strings that exist at the pre-session commit c3f3457: `still analysing`,
    `consistency-uploads-toggle`, `scoring starts Monday`: each found once in `ConsistencyResult-Zx-MJRk1.js`.
  - New-code canaries, each 0 hits in `frontend/src` at c3f3457 and present at HEAD: `Already analysed` (from
    the last frontend commit b37be8f, 11:40 ET) and `looks stuck in analysis` in `ChallengeDetail-DG36ifLN.js`;
    `consistency-uploads-refresh` in `ConsistencyResult-...`; `Couldn't refresh`, `No analysis found` in
    `AnalysisStatus-CQIa1cQ8.js`.
- `frontend/src` and `backend/toms_gym` are clean now, and the bundle contains b37be8f's string. That does not
  prove what the tree was at build time (11:50 ET); `frontend/.env.production` is modified and feeds the build.
- Extra: a real Android Chrome visitor on `t30g.com` posted boot telemetry at 17:16:15Z with build
  1796489273 (= 16:47:53Z), so the custom domain serves the new bundle too.

### Would each assertion have failed on the old build?

- From reading the source at c3f3457 (I did not run against an old build): the old uploads rows had no
  `data-status` and no Refresh or action button. `rowsOf` and `settle()` select on `[data-status]`, so on the
  old build `settle()` would time out after 90 s and the script would throw. A crash, not a FAIL line, but not a pass. `loading` is a real status value (`STATUS_LABEL`), so `settle()` is not a no-op.
- A1 on real data, old against new. The old-build numbers are the locate stage's files (`walk-analysing.log`),
  not my run: three real loads made 117+ result GETs each, got 0, 5 and 21 real 500s (26 in all) and showed 0, 1
  and 4 rows "analysing". So the old build looked clean on 1 load of 3, and three clean new loads alone would
  prove little. The weight is on: six clean new loads (the prover's three and mine), one more as another
  athlete, and 0 5xx in 2,733 backend GETs since 16:55Z.
- Assertions that could not fail, or were never seen to:
  1. `finish()`: "every non-GET was answered locally". Both counts come from the same intercepted requests, so
     it only fails if something bypasses `page.route`. Independent evidence below.
  2. "no page errors": the `pageerror` listener never fired in any run; not shown capable of failing.
  3. `consistency-pending` ("N videos still analysing", from the backend's own count) was empty in every
     scenario, fakes included. Its testid exists in source and in the bundle, but no run ever rendered it.
  4. A5 has no `check()` at all. It records text.
- Not a hollow check: `processing-banner` and `stuck-banner` were empty in A1 and non-empty in A3
  (`extrasBefore`), in both the prover's JSON and mine.
- No service worker: `git grep -i 'serviceWorker|registerSW|workbox'` over `frontend/src`, `index.html`,
  `vite.config.ts`, `public` returns nothing (paths confirmed to exist with `git ls-tree`).

### Re-run (unmodified apart from the output folder): `refute-run/run-a1-a4.log`, `run-a5.log`

All 27 A1-A4 check lines PASS, 0 FAIL, exit 0. A1: rows 12 / counted 12 / analysing 0 on each load; unique ids 49 = Tom's
49 attempts of 117 club lifts; in-page XHR max 4. Network-level counter read 5, 3, 5 and GET counts 50, 51, 49
(leftovers from the first navigation, as the prover described). A5: 11 page texts, all byte-identical to the
prover's; `/lift/status/5a0d00a7` diffed against the pre-fix `walk-text` shows "Queued for analysis ... checking
every few seconds" replaced by "No analysis found / Analyse this video / Refresh".

**The 5-vs-4 concurrency question, settled server-side.** Cloud Run request log, 17:10:30-17:12:20Z, URL
contains `/lifting/result/`: 560 requests, all GET 200. Interval overlap from timestamp + latency: **max 4**.
The 560 matches what the run should send (6 A1 navigations x 49, 12 forced by Refresh, 49 on A2's Refresh,
4 navigations x 49 for A3/A4, 6 curls = 557). Limit: this assumes the log timestamp is the request start.

### Mutations (`refute-mut/mut-a2.log`, `mut-a3.log`, `mut-a4.log`); diff re-read before running

| Mutation | Expected | Got |
|---|---|---|
| M1, A2: never lift the fake 500 | Refresh check fails | **FAIL**: 12 rows still `error`, label "Couldn't refresh · Try again", 147 more 500s |
| M2, A3: stuck row aged 2 min, not 3 days | stuck check fails | **FAIL**: row reads `analysing`, action null; the click then times out (script exit 1) |
| M3, A4: lifts response not rewritten | deleted and Bowling checks fail | **FAIL** x2: both rows show `Re-analyse` |

The canaries in each mutated run (first two A2 checks, A3 fresh row, A4 control row) still passed, so the
flips come from the mutation and not from a broken run.

### Did any run write to production?

- Result rows read before my runs, after the mutation runs and after A5 (cb19368f, 9afb3c45, f911dfa8,
  c0a60e61, 1728a226, 3cd6c3a5): status, updated_at and LiftingResult id identical all three times (`cmp` exit 0).
  cb19368f 2026-12-03T15:13:50Z, 9afb3c45 2026-12-01T15:54:09Z.
- Cloud Run request log for my-python-backend since 16:40Z, filter "status >= 500 or method not
  GET/OPTIONS/HEAD": 3 entries. 16:51:16Z `POST /short-link` 201 (Python-urllib, the APK publish), 16:52:33Z
  `POST /log-error` (Android emulator WebView), 17:16:15Z `POST /log-error` (a real Android Chrome phone on
  t30g.com, another IP, boot telemetry). **No `POST /lifting/analyze` and nothing from the headless runs**, the
  prover's (16:59-17:05Z) or mine. The three entries show the filter can return non-GETs.
- Script read: `page.route(() => true, ...)` fulfils every method except GET, HEAD and OPTIONS before any
  handler can `continue()`; `route.fetch()` is only called on GETs.
- **Zero 5xx since the deploy.** Same filter, canary: the same query over 2026-12-04 to 16:40Z returns 400
  5xx lines (the limit I set). GETs since 16:55Z: 2733 x 200, 32 x 302, 18 x 404.

### A6

`curl /attempts/f911dfa8...` 200 with the Situp row; a made-up UUID 404 `{"error":"Attempt not found"}`. The
pre-fix 500, which the prover did not reproduce, is in the request log: 15:23:07Z and 15:24:25Z, 500 on this
exact URL.

### One load as another athlete (read-only): `refute-run/other-athlete/run.log`

Same script, viewer id swapped to the board leader's (b7bb417c, 68 attempts), one load. 16 rows this week, all
counted, 0 analysing; 68 unique result ids = that athlete's 68 attempts; 72 GETs, all 200; in-page max 4; the
one non-GET (`/log-error`) answered locally. 4 `requestfailed` events on result URLs, not looked into (most
likely the first navigation's requests aborted by the second; no row ended in error). Source read at HEAD:
`liftingResults` is used only for the viewer's banners and `clubUploads` reads the viewer's `resultOutcomes`,
so the 68 results the old page fetched for other people fed nothing on this page.
Not covered: any athlete but these two, and the attempt-history expanders.

## What nobody has verified

1. **The APK on a real phone.** Tom asked about "the app". Every app check was headless Chromium at 390 px on
   the website. The emulator screenshots (`apk-emu-*.png`) are the deploy stage's, not checked here. Refresh on
   resume (`visibilitychange`) is untested anywhere.
2. **Postgres 53300 under real concurrent users.** One viewer now makes 49 GETs at most 4 at a time and I saw
   no 5xx, but several phones at once, or phones still on the old APK (117 unbounded GETs each), were not tried.
3. **Other athletes' rows.** One read-only load as the board leader is all there is. The other athletes and
   the per-athlete attempt-history expanders were not opened.
4. **The backend requeue of a stuck job** (the 30-minute rule in SQL). It would write prod, so no one exercised it there.
5. **A real stuck, failed, deleted-video or Bowling row.** All faked; Tom's week 5 has none.
6. The per-row Retry button, the status page's "Couldn't reach the server" and stuck states, and clicking
   "Analyse this video" on `/lift/status/5a0d00a7`.
7. The "Already analysed" branch of Re-analyse (last commit): it is in the bundle, but every click ran with
   the re-read faked, so no browser run exercised it.
8. The engine fix on prod: not deployed, and after a deploy f911dfa8 needs a re-analysis (expect 32).

## Live-site issues

1. f911dfa8 shows 1 rep / "+1 lift banked" for a set of about 33; the one counted rep is setup. Engine fix not deployed.
2. `bowling-service-situpfix` (rev 00002-xil) is still deployed in the project: a leftover bench service.
3. `/bowling/status/3d796417` says "Analysis complete! Your results are ready" for an attempt with no result
   (pre-existing, outside this fix).
4. The club page fetches results for all of Tom's 49 attempts on every load, though it lists 12. Capped at 4
   in flight, so harmless today; it grows with each upload.
5. Minor: the Situp result API carries curl wording in metric descriptions ("full curl range", "lowered the
   weight"). Not in the visible page text; I did not open the "?" tooltips.

# Prove: 2026-12-05 situp one-rep and refresh (production)

Prover run 2026-12-05 ~11:55-12:15 ET. Script: `prove-app.mjs` (run from `frontend/`, one arg per claim: a1..a5). Headless Chromium, fresh context per load, 390x844, localStorage userId = Tom via addInitScript, `page.unrouteAll()` first, function-matcher `page.route`, two navigations per page (stale-chunk reload). Raw output: `prove-app-a1.json` .. `prove-app-a5.json`, logs `prove-a1.log` .. `prove-a5.log`, screenshots `prove-*.png`, page text `prove-text-*.txt`.

Bundle canary: every saved A5 page text ends `v2026-12-05 16:47 UTC`, and A1-A4 rendered the new testids (`consistency-uploads-refresh`, `data-status`);  the pre-fix walk (`walk-text-*.txt`) ends `v2026-12-05 05:18 UTC`. So the pages read were the new frontend (my-frontend-00213-2jj), confirmed by `gcloud run services describe` (100 % on 00213-2jj; backend 100 % on 00201-sjf).

## Production writes
None. Every non-GET was fulfilled by the script. The only ones seen: one `POST /log-error` (boot telemetry) per session, answered 204 locally; in A3 one `POST /lifting/analyze/cb19368f-...` answered 200 locally with a canned `queued`; in A4 one `POST /lifting/analyze/9afb3c45-...` answered 409 locally. Cross-check: `context.on('request')` non-GET/non-OPTIONS count equalled the route's fulfilled count in every session (logged as PASS lines). These two views share one interception layer, so the server-side check is: after the run, `GET /lifting/result/cb19368f...` reads completed, updated_at 2026-12-03T15:13:50Z, and `GET /lifting/result/9afb3c45...` reads completed, updated_at 2026-12-01T15:54:09Z. Both are days before this run, so neither POSTed id was requeued. The handler would let OPTIONS through, but the context saw zero OPTIONS requests in any session. GETs (including `route.fetch()` used to build fakes) went to prod.

## Engine claims E1-E4: not live, not attempted
The lead said the engine fix is not deployed. State read for the record:
- `GET /lifting/result/f911dfa8...`: processing_status completed, report.total_reps 1, updated_at 2026-12-05T13:56:11Z (08:56 ET, before the 10:24 ET session start).
- bowling-service latest ready revision: bowling-service-00061-ram (unchanged).
- Result/player page for f911dfa8 at 390 px still reads "1 rep" (`prove-text-status-f911dfa8.txt`, `prove-text-player-f911dfa8.txt`); the club row reads Situp +1 (`prove-a3-stuck.png`).
- E2 (board delta) not computed: no engine change, so no attempt changed.

## A1: real page, real data, three loads: HELD
| load | rows (this week) | row statuses | result GETs | non-200 | failed rows | max in flight (in-page XHR) |
|---|---|---|---|---|---|---|
| 1 | 12 | counted 12 | 49 | 0 | none | 4 |
| 2 | 12 | counted 12 | 50 | 0 | none | 4 |
| 3 | 12 | counted 12 | 49 | 0 | none | 4 |
- Zero rows had `data-status="analysing"`; each row's status was joined to the processing_status of its own GET in the same load (all completed). From `prove-app-a1.json` extras, all three loads: `pending: []`, `processingBanner: []`, `stuckBanner: []`.
- Result GETs go only to Tom's attempts: 49 unique ids = Tom's 49 attempts in the club's lifts list (117 lifts total). The pre-fix page fired 117. Note it fetches Tom's attempts across all weeks, not only this week's 12. Load 2 shows 50 network responses against 49 in-page sends: the extra (e18a31d1, at t=0) is a response left over from the first navigation inside the counter-reset window, not a second request from the page. Load 3's duplicates came after the summary, from the Refresh click (12 forced re-pulls).
- Concurrency: the in-page counter (XHR open/send/loadend, listener registered before axios's) peaks at 4. A first version of the counter and the network-level counter both read 5; the timeline showed each "5" was a new send in the same millisecond as the previous loadend, before my listener ran (listener-order artifact), not a 5th overlapping request.
- Load 3: pressing Refresh on real data ended in "Updated · Refresh".
- Not covered: zero "analysing" on all-completed data is the expected reading. That analysing can still render is shown by A3's two-minute-old fake row. No request failed in any load, so the real-data failure path is only covered by the fakes (A2). This is the phone-width website in headless Chromium against the current 25-slot DB with one viewer; it does not reproduce load from several clients at once, and it is not the APK.

## A2: faked 500 then Refresh: HELD
- All result GETs answered 500 locally (147 = 49 ids x 3 tries, so both backoff retries fired). All 12 rows: status error, "couldn't load", Retry button; none analysing (`prove-a2-failed.png`).
- Fake lifted; 3 s later rows still read couldn't load (no background fill), so the fill-in is attributable to Refresh.
- Refresh: 49 GETs at 200, all 12 rows counted, label "Updated · Refresh" (`prove-a2-refreshed.png`).
- Not covered: the per-row Retry button was not clicked. A real 53300 500 was not produced.

## A3: faked stuck row: HELD
- cb19368f (Situp, Thu 3 Dec) faked processing, created/updated 3 days ago: row "stuck" + Re-analyse. c0a60e61 (Pushup) faked processing 2 min ago: row "analysing", no button (`prove-a3-stuck.png`). Stuck banner rendered: "One of your uploads looks stuck in analysis. Open it to refresh or re-analyse".
- Clicking Re-analyse: exactly one POST, to `/lifting/analyze/cb19368f-53bf-4e8f-9677-57c02adcea9d`, answered locally with `{status: queued}`. Toast "Re-analysing / This row updates when the analysis finishes."; row turned "analysing" (`prove-a3-after-reanalyse.png`).
- Not covered: the backend requeue of a stuck job (STUCK_AFTER_MIN in SQL) was not exercised: it would write prod. The completion of a real re-analysis was not observed.

## A4: deleted video and Bowling: HELD
- Lifts response rewritten: 1728a226 video_deleted true, video_url null; 3cd6c3a5 lift_type Bowling. Both plus control 9afb3c45 had results faked failed.
- Control: failed + Re-analyse (canary). Deleted: failed, no button. Bowling: failed, no button (`prove-a4-rows.png`).
- Extra: Re-analyse on the control answered 409 locally showed "Video was deleted" and the button went away.
- Not covered: a real deleted-video attempt or a real Bowling attempt inside a 100 Club week (none exist in Tom's week 5).

## A5: other sites at 390 px, real data: HELD (as an observation)
Before = `walk-text-*.txt` (10:31-10:34 ET, old bundle); after = `prove-text-*.txt`.
- `/lift/status/5a0d00a7` (snatch, Jan, no LiftingResult): before "Queued for analysis ... checking every few seconds"; now, after 5 x 404, "No analysis found / We have no analysis for your lift. / Analyse this video / Refresh" (`prove-a5-status-5a0d00a7.png`). The Analyse button was not clicked.
- `/lift/status/29764a65`, `f911dfa8`, `18f0a756`: result pages, unchanged apart from the build stamp. f911dfa8 still "1 rep".
- Player pages: 5a0d00a7 "Analyze Form" (404, unchanged); the other three "Re-analyze" (unchanged).
- Home, profile lift history: no analysing/queued/stuck wording, before or after; text identical apart from the build stamp. The profile check is weak: the January attempts the locator named are not on the first page of lift history (no Snatch/Deadlift rows in `prove-text-profile.txt`), and I did not page forward. notes-app-locate.md found 0 queued/processing rows across both pages of `/users/<tom>/lifts`, so that list could not have read analysing either way.
- `/bowling/status/3d796417` (Bowling, Feb, Attempt pending, no LiftingResult): "Analysis complete!", the same before and after. That page claims complete for an attempt that has no result; pre-existing and outside this fix.
- Not covered: the "Couldn't reach the server" and "stuck" states of the status page were not faked; the challenge-page per-athlete attempt-history expanders were not walked.

## A6: GET /attempts/f911dfa8: HELD
`curl` -> 200, body attempt id f911dfa8, lift_type Situp, status completed, video_deleted_at null (`prove-a6-attempt.json`). Canary: a random UUID -> 404 `{"error":"Attempt not found"}` (`prove-a6-bogus.json`). The pre-fix 500 was not reproduced by me (only documented in notes-app-locate.md).

## Limits that apply to all app claims
Phone-width website in headless Chromium, not the APK on Tom's phone; Tom's phone has the old APK until he installs /s/FWP6Ic. visibilitychange on APK resume is unverified (not tested here either). The backend requeue path was not exercised against prod.

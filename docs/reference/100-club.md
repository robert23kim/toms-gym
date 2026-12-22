# The 100 Club (consistency challenge, shipped 2026-10-31)

Live challenge: `32ca7bad-a970-4a09-acec-02b768793063` (start 2026-10-31, end 2027-01-24T23:59:59-05:00, week 1 starts Mon 2026-11-02; extended from 8 to 12 weeks on 2026-12-20). Branch `feat/100-club`, backend `my-python-backend-00196-mtt`, frontend `my-frontend-00205-95c` (friend-feedback fixes, 2026-11-13; 00199-qfz was week-1 fixes 2026-11-07; shipped at 2026-10-31 as 00194-8wr / 00197-h8f).

Design contract: `docs/superpowers/specs/2026-10-31-100-club-design.md`. This file holds the operational notes.

## Rules

- Lifts that count: Situp, Pushup, Squat (one per rep; situps keep the clean-full / sloppy-half rule of
  `attempt_rep_score`) and Plank (`floor(held_s / 10)`). Any other lift type counts zero.
- Weeks run Monday to Sunday in `America/New_York`. Week 1 starts 2026-11-02 and there are 12 weeks (8 until 2026-12-20). To change the length, `PATCH /competitions/<id>` with `end_date` and the `description` carrying the new `rules.weeks` in one request; the board ends on `rules.weeks`, the Champions scan on `end_date`. An
  upload belongs to the week of its `Attempt.created_at` in that zone. Uploads before week 1 are warm-up:
  they show as `warmup_lifts` and score nothing.
- Quota: 100 in week 1. After a met week the next quota is +25; after a miss it resets to 100. Nobody is
  eliminated.
- Weekly points: `min(lifts, quota)` + 50 when met + 25 extra for each lift type you log that week where nobody logs more, up to +100
  (plank judged on seconds); any mix of types fills the quota. Everyone tied at the top gets the full 25, and zero never wins. The week in progress scores lifts and the quota bonus live; its
  type leaders are provisional and lock when the week ends.
- Ranking: points, then current streak, then weeks met, then this week's lifts, then name. Zero-point rows go last.
- Open design question (QA-5, 2026-10-31): a type bonus has no minimum amount, so a 9.9 s plank with 0
  lifts still earns +25 when nobody else planked.

## Data model

There is no table. The challenge is a `Competition` row whose description metadata carries
`"mode": "consistency"` and `"rules": {base_quota, ramp, weeks, quota_bonus, type_bonus,
plank_seconds_per_lift, tz, week_start}`. `create_competition` stores `rules` as given. On read,
`services/consistency.fill_rules` replaces any missing or unusable value with its default: a non-integer
or out-of-range number, an unknown `tz`, or a `week_start` that is not `YYYY-MM-DD`. A bad row therefore
never 500s the leaderboard, `GET /champions` or achievements, which build every ended board.

## Code

- `backend/toms_gym/services/consistency.py`: pure scoring (`rank_consistency`), dispatched from
  `rank_challenge(metric="consistency", rules=, now=, lift_types=)`.
- `backend/toms_gym/routes/competition_routes.py::_leaderboard_payload`: `mode == "consistency"` selects the
  metric before the lift-type inference.
- Frontend: `components/challenge/ConsistencyHero.tsx`, `ConsistencyMeta.tsx`, `ConsistencyWeekTable.tsx`,
  `lib/prompts.ts` (home pill), `components/challenge/metric.ts` (points formatting).
- The hero caption keys off `consistency.status`, not `this_week.index`. The backend sends index 0 before
  the start and `weeks + 1` after the end.

## API contract

`GET /competitions/<id>/leaderboard` keeps its shape; `metric` is `"consistency"` and the payload gains a `consistency` block (`rules`, `status` upcoming|live|ended, `week_index` 0 before the start and weeks+1 after the end, `weeks_total`, `week_start`, `week_end`, `days_left`, `type_leaders`) and per-row `streak`, `best_streak`, `weeks_met`, `this_week`, `weeks`, `warmup_lifts`. Full field list: the design doc. `GET /competitions/<id>` returns `mode` and `rules`.

## Admin preview: `as_of`

`GET /competitions/<id>/leaderboard?as_of=<ISO datetime>` with header `X-Admin-Token` (secret `admin-token`)
computes the board as of that instant. It returns 503 when `ADMIN_TOKEN` is unset, 401 on a wrong token and
400 on an unparseable value. Accepted forms: `2026-11-04T12:00:00-05:00`
(URL-encode the `+` of a positive offset as `%2B`; an unencoded `+` arrives as a space and is restored),
`2026-11-04T17:00:00Z`, and `2026-11-04 12:00:00`. A value without an offset is read as UTC. The frontend
never sends `as_of`.

## Fixtures

`backend/tests/consistency_scenario.py` generates `backend/tests/fixtures/consistency_leaderboard_{sample,
upcoming,ended}.json` through the real payload builder:
`cd backend && PYTHONPATH=. venv/bin/python tests/consistency_scenario.py`. The frontend copies live in
`frontend/src/__fixtures__/consistencyLeaderboard.ts`, and `consistencyFixtures.test.ts` deep-compares them
with the backend JSON (ids and clip URLs excepted). When the payload changes, regenerate the JSON and
update the TS file.

## Tests and suite counts at ship

- Backend gate `cd backend && PYTEST_ADDOPTS="-p no:cov" PYTHON=venv/bin/python tools/run_ci_tests.sh`: 367 passed, 8 deselected. The `-p no:cov` is needed because the local venv lacks the `coverage` package (the plain command exits 1 before any test runs). New suites: `tests/test_consistency.py`, `tests/test_register_route.py`, route and champion cases in `test_competition_routes.py` / `test_champions.py`.
- Frontend jest (`--maxWorkers=4`): 101 suites, 696 tests, 0 failed. `npx tsc --noEmit` checks no files (root tsconfig has `"files": []`); `npx tsc --noEmit -p tsconfig.app.json` reports 43 errors, all pre-existing and none in changed files.
- Guards were mutation-checked (see the fixer notes in `docs/sessions/2026-10-31-100-club/`).

## Production verification and cleanup recipe

- Round 2 (backend 00194 / frontend 00197), canary user `hundredclub-canary-2026-10-31@example.com`: `POST /auth/register` without a password returned 201 (round 1 returned 500, fixed in f5eee14); a real upload of `backend/tests/fixtures/test_video_plank_10s.mp4` (Plank, weight 0) analysed to `hold_s` 6.0; four attempts were seeded by SQL (two in week 1, one in week 2, one warm-up) and the board read with `?as_of=2026-11-12T12:00:00-05:00` passed 37 of 37 checks (week 1 = 110 lifts, 200 pts; week 2 live quota 125, 95 lifts; score 295, streak 1, `days_left` 4, `warmup_lifts` 3). A separate read-only refuter hand-checked those numbers against the design.
- Browser (Claude in Chrome, desktop and a 390 px iframe): hero pre-start state, rules line, CTA, `/challenges` "Consistency" pill and the anonymous home row render with 0 console errors.
- Cleanup order, one transaction, `DELETE ... RETURNING id`: AnalysisNotification, ShortLink, LiftingResult, Attempt, UserCompetition, User; then `gsutil rm` the video and the two `lifting/<attempt>/` objects. Connect with `cloud_sql_proxy -instances=toms-gym:us-east1:my-db=tcp:5433` and pg8000 using the `db-password` secret. Round 2 cleanup left 0 rows and 0 objects (re-listed with positive controls).

## Week-1 fixes (2026-11-07)

Bug log: `docs/sessions/2026-11-07-100-club-week1/bugs.md`; run notes in the same folder; session doc `docs/sessions/2026-11-07-100-club-week1.md`.

- B1 fixed (backend half, 5bb001f): Pushup/Situp/Plank store `weight_kg 0` on `/upload`, `/upload/finalize`, `POST`/`PUT /attempts`. Not proven in prod (no upload since deploy). The five existing weight-60 rows stay.
- B2 fixed (7db3ed9): `ConsistencyResult` replaces the rank ladder on the video and status pages.
- B3 fixed (b7b3c68): live-week type leads show as "Situp · locks Sun", hero note says +25 bonuses land Sunday.
- B4 fixed (e5b1c8e): podium tie line names the deciding tiebreak.
- B5 fixed (6710a4b): status pill reads "Ongoing · ends Sun 27 Dec".
- B6 fixed (fb6aafb): `/lift` hub leads with "The 100 Club · Log this week's lifts".
- B7 fixed (b7b3c68): week rows list per-type totals (plank seconds included).
- B8 fixed (855bdcb): no "Everyone else" header on an empty board (all boards).
- B9 fixed (764863a): lift history hides weight for plank, pushup, situp.
- B10 fixed (b7b3c68): hero eyebrow reads "Weekly quota".
- B11, B12 open, see Open follow-ups.

Details:

- Result block (`ConsistencyResult`) replaces the rank ladder on the video and status pages: "+N lifts banked" plus this week's `lifts / quota` and days left. It places the attempt in its own week from `attempt_created_at` (new on `GET /lifting/result/<id>`, read in `rules.tz` like backend `week_of`): an earlier week reads "banked in week K" with no week line, a pre-start upload reads "warm-up lifts · not scored". On someone else's video the week line is prefixed with the athlete's first name.
- Status page headline keeps the raw rep count; a situp with sloppy reps adds "C clean of T · sloppy reps count half" so it reconciles with the half-credit lifts in the block.
- Share text on a club video: "I banked N lifts in The 100 Club — L / Q this week. Join me:" (no rank). `inChallenge` drops the extra "the" for any title starting with "The".
- Podium tie line names the tiebreak (streak, weeks met, this week's lifts, name, as backend `sort_key`). Live-week type leads show as "Situp · locks Sun" in the week table, with a hero note that +25 bonuses land on Sunday.
- Status pill reads "Ongoing · ends Sun 27 Dec" from the challenge's own `mode`/`rules` on first render, not only after the leaderboard loads.
- Bodyweight weight guard: Pushup, Situp and Plank attempts store `weight_kg 0` on every write path (stale APKs posted 60). It is keyed on lift type, not challenge mode, so a bodyweight lift on a weight board would score 0 (no prod board mixes them); Squat is not zeroed. `lift_type` is mapped case-insensitively before the guard.
- `tests/conftest.py` refuses to load unless `DATABASE_URL` is a local Postgres (its `init_db` drops tables and importing the app runs migrations; with `DATABASE_URL` unset that is the Cloud SQL instance in `backend/.env`). Use `tools/run_ci_tests.sh`.

APK: `gs://jtr-lift-u-4ever-cool-bucket/apk/tomsgym-debug-20261107-111511.apk`, short link `https://my-python-backend-quyiiugyoq-ue.a.run.app/s/LSOd2h` (signed URL expires 2026-11-14). Checked by curl and sha256 only; **it still has to be installed on Tom's phone**, which runs the Sep-13 bundle until then (B1 root cause).

## Hero breakdown: ring by type, points receipt, uploads behind a tap (2026-11-07)

Tom asked to see each lift behind the score on a phone. Design options were mocked up on the canvas
https://claude.ai/artifact/RxeQSFX7riSkVfkgoDhzno; the recommended combination shipped (commit 35c6eb5,
frontend `my-frontend-00203-7gg`, APK `/s/7uv33h`).

- `components/challenge/clubBreakdown.ts` holds the pure helpers: `ringSegments` (one arc per type with
  lifts, lift-type order, denominator `max(quota, lifts)` so the ring never overflows), `pointsReceipt`
  (`min(lifts, quota)` + quota bonus when met, pending `+type_bonus` per lead, `ifLeadsHold`),
  `groupUploadsByDay` / `timeLabel` (in `rules.tz`), `typeColor` (Situp blue, Pushup green, Plank amber,
  Squat grey; anything else lavender).
- `ConsistencyHero` renders, for an entrant in a live week: the segmented ring, a legend row per lift type
  (`consistency-legend-<Type>`, plank seconds beside plank lifts, `lead` badge from `this_week.leading`),
  the receipt (`consistency-receipt`, rows `receipt-banked`, `receipt-quota` with `data-earned`,
  `receipt-lead-<Type>`, `receipt-total` with "N if the lead holds" and "S overall" when the overall score
  differs from the week), and a `consistency-uploads-toggle` (44 px, collapsed) that lists the viewer's
  uploads of the week grouped by day, newest first, each a link to its video. Anonymous visitors and
  non-entrants keep the week line and leader chips only. The old "You lead X this week" line is gone; the
  legend badge replaces it.
- Uploads need no new endpoint: `ChallengeDetail` already fetches `GET /lifting/result/<id>` for every
  video, so `clubUploads` filters `attempts` to the viewer and the live week (`attemptWeek`) and takes
  lifts from `attemptLifts(report, rules)`; null while analysing, `failed` on a failed analysis.
- Mirror assumption: `attemptLifts` floors plank seconds per attempt. If the backend floors once over the
  week's summed seconds, the upload rows can sum one short of `this_week.lifts` for an athlete with two
  plank uploads. The prod proof checks the sum; see the session doc for the result.
- Guards: `clubBreakdown.test.ts`, `ConsistencyHero.test.tsx` (segments, legend, receipt, uploads),
  `ChallengeDetail.consistency.test.tsx` (uploads from results, other weeks and athletes excluded).
  12 mutants killed (bonus always paid, banked uncapped, projection without leads, zero types in ring,
  overflow denominator, oldest-first, toggle open by default, badge never shown, receipt when ended,
  page keeping other weeks / athletes, plank seconds dropped).
- Prod proof: `docs/sessions/2026-11-07-declutter/prove-breakdown.mjs` reads the live board and lifts
  and checks every rendered number against them for the owner, another athlete and anonymous at 390 px.

## Limitations

- Not covered by the proof: the ring, flame, leader chips, week table and ranked rows were never rendered in a browser against live data (the board was empty during every browser check); the saved-`userId` home pill; the upload page lift list and Squat weight 0 in a browser; behaviour after Mon 2 Nov (live state); ties, a second athlete, tiebreaks and the reset after a miss in prod (unit tests only); Pushup and Squat lifts; situp half-credit used seeded `rep_metrics`, not an engine report. The `as_of` call with the real token ran in round 2 only.
- Cleanup was confirmed in the DB by SQL in the prover's run; the round 2 refuter could not start the SQL proxy (blocked) and confirmed through API 404s and GCS listings only.
- An analysis-ready email was sent to the example.com canary address in both rounds (round 1 bounced).

- Squat rep counting uses the engine as deployed (`EXERCISE_CONFIGS["squat"]`). It has never been validated
  on real footage in this app, so squat counts are unverified.
- The bare `/challenges/<id>/upload` page (`UploadVideo.tsx`) still hardcodes its lift list without Plank.
  The 100 Club never links to it: ResultLadder, ChallengeVideos and the home row all link `/challenges/<id>`,
  whose inline upload form lists exactly the four lifts. A typed URL still reaches the old page.
- No reminder emails, no admin UI for `mode`/`rules`.

## Friend feedback fixes (2026-11-13)

Log `docs/sessions/2026-11-13-caleb-feedback/bugs.md`; session doc `docs/sessions/2026-11-13-caleb-feedback.md`.

- C1 fixed (frontend): the board's inline upload form now stores `user_id` from the response when no id is saved (a different saved id is kept, toast says so, "Not me" undoes an adoption). No viewerId shows `you-row-unknown` linking to `/find-profile?next=/challenges/<id>` (`next` must be a challenge board); a known viewer with no row still sees "Not logged yet".
- C2 fixed (frontend): rules line and hero note share one clause in `metric.ts` (`typeBonusClause`). Live copy: "+25 extra for each lift type you log that week where nobody logs more, up to +100; any mix counts toward the quota." Prod Competition description has no bonus wording; nothing edited.
- C3 not shipped (engine): fix on `fix/squat-rep-count` (73852de, worktree `~/code/bowling-app/squat-engine`, not pushed, not deployed). His 12 reads 10 offline; the cause was two walk-in/walk-out strides counted as reps. Only one labelled squat clip exists, so the regression gate cannot fail. Live attempt still reads 12; points unchanged.
- D1 deferred: auto-detect the lift type (feature, needs Tom's design call).
- APK (not installed on any device yet): `gs://jtr-lift-u-4ever-cool-bucket/apk/tomsgym-debug-20261113-221223.apk`, short link `/s/oVzVrt` (302 verified). It has the same fixes.

## Open follow-ups

- B1b unproven in prod: after the next real bodyweight upload read the `weight_kg=` log line (gcloud logging command in `docs/sessions/2026-11-07-100-club-week1/notes-fix-2.md`).
- B1 data: five existing weight-60 rows left alone on purpose.
- B11: two unexplained 404s on `GET /lifting/result/5a0d00a7-...` (4 Nov), not chased.
- B12 / QA-5 (Tom): type bonus has no minimum (see above).
- R6: weight guard keys on lift type; a bodyweight lift on a weight board would score 0 (no such board).
- R7: partial `PUT /attempts` may fail on `lift_type` NOT NULL; live constraint not read, no client sends one.
- R8 (Tom): are club squats always bodyweight? Only symptom is the profile label.
- Decision needed (Tom): type bonus has no minimum amount (QA-5), so a 9.9 s plank earns +25 when nobody else planks (B12).
- Pre-existing: `upload_routes.py`, `golf_routes.py` and `email_upload.py` create guest users with `auth_method 'password'` and no hash, so the magic-link route issues them a JWT.
- Pre-existing: `GET /attempts/<id>` returns 500 for an existing attempt.
- Multi-category legacy challenges still show only their first lift on `/challenges`; the BottomTabBar covers the sticky CTA on phones.
- Local backend venv is missing `coverage`; `deploy.py` leaves `frontend/.env.production` dirty (build timestamp).
- Decision needed (Tom): deploy the squat fix on one clip, or collect 3+ labelled squat clips first (E1-E3). The pose fixture is the reporter's keypoints; his id and name sit in unpushed history at 589dfb3.
- Decision needed (Tom): `you-row-unknown` shows on legacy boards too; limiting it to consistency boards is a one-line change.
- Open identity gaps (backend handoff): the analysis-ready email link and the upload-by-email confirmation link are the public video URL, so they cannot set identity; needs a one-time magic token. Also open: APK WebView vs phone browser and t30g.com vs run.app (separate localStorage), Forget Me, cleared storage. The prompt to Find Profile mitigates these.
- P2-2: after an inline board upload the URL keeps `?upload=1`, so a reload reopens the form.
- Copy risk (refute round 2): the bonus line may still read as "log each type"; Find Profile says "straight to your profile" though it returns to the board.
- Podium viewers get no YOU marker (product decision).
- **Automatic lift type (2026-11-14):** the club upload form defaults to Automatic once `AUTO_LIFT_TYPE=1`; it is currently **off** because the auto-capable engine is not deployed. Auto attempts bank nothing until a type is set. See `auto-lift-type.md`.

## Rows that read "analysing" for days, and Refresh (2026-12-05, live on web, APK built)

- **Cause.** The word came from "This week's uploads" (`ConsistencyHero.tsx`): `u.failed ? "failed" : u.lifts == null ? "analysing" : "+N"`. `ChallengeDetail` fired one `GET /lifting/result/<id>` per video in the challenge (117) at once, which exhausted the 25 slots of the db-f1-micro Postgres (`53300`); the `catch {}` swallowed the 500, so a failed fetch left `lifts == null` and the completed row read "analysing". The page never refetched, so in a WebView resumed for days it stayed that way. Evidence: all 12 of Tom's week rows were `completed` on the server; the headless walk saw 0-5 "analysing" rows per load, each with its own 500; phone logs showed 379 such 500s from the Capacitor UA in 7 days.
- **Fan-out fixed.** Only the viewer's own results are fetched (anonymous visitors none), through one page-wide pool of 4 (`lib/resultFetch.ts`, `RESULT_FETCH_CONCURRENCY`), 5xx/network retried twice (400 / 1200 ms). Result per id is ok / missing (404) / error; a failed or missing re-pull never replaces a good result.
- **Row states** (`clubBreakdown.uploadStatus`): loading, couldn't load + Retry, no analysis, analysing (only a server queued/processing result touched under `STUCK_AFTER_MS` = **30 min**), stuck + Re-analyse, failed + Re-analyse, pick lift type, 0 counted, +N. A 60 s clock tick re-derives them. A stuck job from any week raises `stuck-banner` linking to `/lift/status/<newest stuck id>?challenge=<id>`.
- **Refresh** (`consistency-uploads-refresh`, 44 px): re-pulls leaderboard, `/competitions/<id>/lifts` and this week's results, settled ones forced; any failure reads "Couldn't refresh · Try again", never "Updated". `visibilitychange` to visible re-pulls unsettled ids, throttled to 5 s and skipped during an upload.
- **Re-analyse rules:** shown for stuck, failed and no-analysis (older than 30 min) rows; never for a deleted video, Bowling, or when `result.user_id` names someone else (UI only: `POST /lifting/analyze` is still unauthenticated server-side, handoff). It first re-reads the row and stops with "Already analysed" if it completed. 409 marks the row deleted. Backend: `queue_lifting_analysis` requeues a queued/processing job whose `updated_at` is older than `STUCK_AFTER_MIN = 30` (SQL `make_interval`); the lift-type change route shares it. "Analysis already in progress" is reported as such, never as a requeue.
- **Backend side:** `GET /attempts/<id>` no longer 500s (returns the row, masks a deleted video's URLs); the board's "N videos still analysing" counts only queued/processing results touched within 30 min of the board's `now` (a completed Auto attempt awaiting a pick is not pending). Ended-board fixture week-3 Ben pending 1 -> 0.
- **Status page** (`AnalysisStatus`): 5 consecutive 404s (about 20 s) give "No analysis found" + "Analyse this video"; a 5xx gives "Couldn't reach the server" and keeps polling; a non-terminal result older than 30 min gives "This analysis looks stuck" + Re-analyse; every non-terminal state has Refresh. Polling stops on unmount.
- **Tests:** frontend 1091/1091, 136 suites (`--maxWorkers=4`); backend gate 618 passed / 18 skipped (needs `PYTEST_ADDOPTS="-p no:pytest_cov"`, the venv lacks `coverage`). Mutations M1-M12 killed (M6 busy guard alone survived, so the guard and `disabled` are tested together). Tsc: `-p tsconfig.app.json` has 43 pre-existing errors, same set as before; plain `npx tsc --noEmit` checks nothing.
- **Live:** backend `my-python-backend-00201-sjf`, frontend `my-frontend-00213-2jj`; APK https://my-python-backend-quyiiugyoq-ue.a.run.app/s/FWP6Ic (7-day link). Prover and refuter re-ran A1-A6 on the website at 390 px (no prod writes, non-GETs fulfilled locally): 0 analysing rows over 3 loads, max 4 in flight, Refresh recovers a faked 500, a faked 3-day-old row reads stuck with Re-analyse.
- **Not verified:** the APK on a real phone (Tom's phone runs the old build until he installs; emulator was signed out), `visibilitychange` on APK resume, the backend requeue and the new leaderboard SQL against a real stuck job (leaderboard returned 200 after deploy), a real `53300` under multiple clients, and failed/404 rows from earlier weeks still have no list surface. `LiftHistoryList` and `AttemptHistory` got no resume re-pull.

## Every athlete's weekly uploads (2026-12-13, live on web and APK)

- Each week row in an athlete's week table opens to that week's uploads (`week-uploads`): type, time, lifts counted, link to the video (a deleted video keeps its count, no link), built from the page's `/competitions/<id>/lifts` list with `attemptWeek` and `attemptLifts`.
- A check line compares the uploads' sum with the board's weekly lifts: same, differs (after one refetch of the board and the lifts list), or "Can't compare yet" while results load or analyse. It mirrors `consistency.py` (failed attempts left out, Auto banks nothing, plank floored per attempt).
- Other athletes' results load only when a week is opened, through the shared pool of 4. Page load still fetches only the viewer's own.
- On phones the Bonuses column becomes a "Bonus: ..." line under the week so the table and its arrows fit at 360 px.
- Design, proof and open items: `docs/sessions/2026-12-13-one-tap-record/README.md`.

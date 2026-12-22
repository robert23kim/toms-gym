# Situp one-rep fix deployed and "analysing" refresh — 2026-12-05

This is the end-of-session record. The earlier file `2026-12-05-situp-one-rep-and-refresh.md` was written by the workflow before the engine went live and still says "not live" in its body; its addendum and this file are the current state. Raw notes, scripts and evidence: `2026-12-05-situp-one-rep-and-refresh/`.

## What this was
Tom asked for a dynamic workflow to look at a recent situp video scored as 1 rep, fix and deploy, and for a way to refresh rows that read "analysing" on videos that were days old. Afterwards he decided: do not re-analyse the other low sets, push all fixes.

## What changed
- **Engine (Cloud Run `bowling-service`)**: live on `bowling-service-00064-fep`, rollback `bowling-service-00061-ram`. Image digest `sha256:fd3af7b2…2959612` (`situpfix-350690f`). Branch `fix/situp-one-rep-2026-12-05` at `350690f` (commits `917725f`, `350690f` on top of `f4d0059`), worktree `~/code/bowling-app/situp-fix-engine`, pushed to `toka13902/bowling_app`, not merged to the engine's `main`.
  - `917725f`: the situp plausibility gates take arm and torso length from the segmented reps, not the first 10 frames.
  - `350690f`: the leading edge trim drops at most 3 setup cycles whose trough is more than 10 deg from the next 5 reps.
- **Attempt `f911dfa8-1c22-4f78-a4ea-227f8af99948`**: re-analysed once through `POST /lifting/analyze`; 1 rep -> 32 reps, 32 clean, grade A (two frame counts say 33). Week-5 Situp for Tom 96.5 -> 127.5, which passes the other athlete's 124, so the provisional Situp lead moved. Scores 1100 / 1275 and ranks unchanged.
- **App**: backend `my-python-backend-00201-sjf` (was `00200-2xf`), frontend `my-frontend-00213-2jj` (was `00212-77g`). Commits `546aec7..b37be8f` on `feat/delete-video-after-analysis`, pushed to `robert23kim/toms-gym` (head `68690a1` before this file), not merged to `main`, no pull request.
  - 100 Club page fetches only the viewer's results, 4 in flight page-wide, with retry; a failed fetch reads "couldn't load" with Retry, never "analysing".
  - "This week's uploads" has Refresh; a job untouched for 30 min (`STUCK_AFTER_MIN`) or failed gets Re-analyse, never on a deleted video or a Bowling row; the backend now requeues such a job instead of answering "already in progress".
  - `/lift/status/<id>` stops at "No analysis found" after five 404s instead of "Queued" forever.
  - `GET /attempts/<id>` returned 500 for every id; it now returns the row with deleted-video URLs masked.
  - The board's "still analysing" count ignores jobs untouched for 30 min.
- **APK**: `gs://jtr-lift-u-4ever-cool-bucket/apk/tomsgym-debug-20261205-115113.apk`, install link `https://my-python-backend-quyiiugyoq-ue.a.run.app/s/FWP6Ic` (7 days from 2026-12-05), footer `v2026-12-05 16:50 UTC`.
- **Decisions (Tom)**: `d3878b45` (2026-11-28, prod 12, new engine 42) and `c6f659c1` (2026-11-24, prod 19, new engine 20) are not to be re-analysed; past weeks stay as scored. The leading trim stays as deployed.
- **Docs**: `docs/reference/situp-challenge.md` (three 2026-12-05 bullets), `100-club.md`, `lift-history.md`, `challenge-attempt-history.md`, `android-app.md`, and the engine line in `CLAUDE.md`.
- **Removed**: bench service `bowling-service-situpfix`, every throwaway `lifting/situp-proof-*` and `lifting/situpfix-bench-*` object.

## What we learned
- The 1-rep score was not segmentation: 35 cycles were segmented and 34 were thrown out by the elbow-swing gate, because limb length was measured while Tom was crouched at the phone (upper arm 46 px against 272 px in the set). Any clip that opens close to the camera was exposed.
- "Analysing" on old videos was never analysis. The 100 Club page fired 117 `GET /lifting/result/<id>` at once at a 25-connection database, Postgres answered 53300, and the page worded every failed fetch as "analysing". Cloud Run logs show 379 such 500s from Tom's phone over 7 days.
- A regression gate written as "within 1 of the prod count" blocks a correct fix when prod's counts are themselves wrong. Prod's 28 on `1728a226` contained three setup cycles (tops 1.04, 3.22, 3.93 s). Gate on a frame-counted truth.
- The engine scores every athlete, so the regression set needs clips from each. The first set was Tom's clips only.
- Workflow resume is positional: adding the engine deploy to the finished run would have re-run the app deploy and the APK publish. The deploy was done inline instead.
- `.log` files are gitignored in this repo; evidence meant to be committed needs another extension.
- This machine's ffmpeg has no `drawtext` filter; contact sheets carry no burned-in timestamps (frame index x interval gives the time).
- gcloud flags held in an unquoted zsh variable arrive as one argument, so every command in the chain failed; nothing was deployed by that attempt.

## Still broken / next steps
1. **Tom's phone still shows the old behaviour** until the APK at `/s/FWP6Ic` is installed; the link expires 2026-12-12. Any phone on an older build still fires the 117 unbounded fetches and can still exhaust the database.
2. **The leading trim can cost a real first rep.** `f911dfa8` reads 32 of 33. On four of the other athlete's clips the count moved 32->30, 22->22, 36->35, 26->25; frames for three of them show two setup drops and one real first situp (`32b583ed`, top 7.46 s). A full-depth set can lose up to three leading reps. Next action: make the trim tell "sit, lie back, first rep" from setup, with labelled clips from both athletes.
3. **Both engine revisions lose real reps mid-set on `1728a226`** (six between 8 and 18 s, trunk signal 19 % NaN on Linux). Not touched by this fix.
4. **Database capacity is unchanged**: `db-f1-micro`, 25 connections. The page now stays under it; nothing caps it server-side.
5. **`POST /lifting/analyze/<id>` is unauthenticated**; the UI hides Re-analyse from non-owners but the server does not check.
6. Neither branch is merged to `main`; the engine's `main` is two revisions behind what prod runs.
7. The `situpfix` traffic tag is still on the live engine revision (harmless; `gcloud run services update-traffic bowling-service --remove-tags situpfix`).
8. Smaller, from the workflow's notes: `/bowling/status/<id>` says "Analysis complete!" for a bowling attempt with no result; `VideoPlayer.tsx` offers "Analyze Form" when its result fetch fails; situp metric descriptions carry bicep-curl wording; `npx tsc --noEmit` checks nothing (root tsconfig has `files: []`; `-p tsconfig.app.json` shows 43 older errors); the backend venv lacks `coverage`, so the gate needs `PYTEST_ADDOPTS='-p no:pytest_cov'`.

## Verification
- **Engine count**: two independent frame counts of the original clip gave 33. The fixed image gave 32 on a prod-spec Cloud Run bench, 32 on the tagged prod revision before traffic moved, and 32 stored in prod after re-analysis (`updated_at` 2026-12-05T17:40:34Z, re-read at 13:33 ET). First top 9.25 s, last 57.89 s; the old 4.03-5.24 s "rep" is gone.
- **Engine regressions**: Tom's `cb19368f` 33->33, `fdb03748` 37->37, `1728a226` 28->26 (the three setup tops removed, one real top added at 19.66 s). One pushup (23, grade D) and one plank (80.3546 s) read the same on the new revision as stored. Squat was not run. Engine suite 344 passed at base, 352 at HEAD.
- **Engine deploy**: digest equal to the benched one; seven env vars, 8 cpu / 8Gi / 880 s / concurrency 1 re-read after the traffic shift.
- **Board**: after-snapshot against `board-before.json`: only Tom's Situp and total lifts moved. Legacy situp board and `/champions` answer 200 with the documented values.
- **Live pages**, headless Chromium at 390x844 as Tom: uploads row reads "+32", result page reads "32 reps detected".
- **App fix**, headless Chromium at 390x844, no write reached prod: three real loads with 49 result fetches each, all 200, 0 "analysing"; faked 500s gave "couldn't load" and Refresh recovered them; a faked 3-day-old job offered Re-analyse and a 2-minute-old one did not; faked deleted-video and Bowling rows offered none. A refuter re-ran the script and flipped three of the checks by mutating the fakes.
- **In the APK**, emulator AVD `t36`, the published build: 12 counted rows, Refresh went "Refreshing…" then "Updated · Refresh", HOME then resume flipped `visibilityState`.
- **Gates**: backend 618 passed, 18 skipped; jest 1091/1091.
- **Pushes**: `git ls-remote` heads equal local for both branches.
- **Not verified**: anything on a real phone; a real stuck, failed, deleted-video or Bowling row (all faked); the backend requeue of a stuck job against prod; a row that is unsettled across an app resume; the connection limit under several concurrent users.

# 2026-12-05 situp one-rep undercount and stale "analysing" rows

Notes and artifacts: `2026-12-05-situp-one-rep-and-refresh/` (notes-*.md hold the detail).

## Outcome first
- **Situp video: NOT fixed in prod.** `f911dfa8` still reads 1 rep (33 real). The engine fix is built and tested but not deployed ("engine-not-shippable").
- **Analysing rows + Refresh: live on the website** (backend `00201-sjf`, frontend `00213-2jj`), APK built, **not seen on a real phone**.

## Asked
Look at the recent situp video marked "1. Fix and deploy", and give a way to refresh the "analysing" rows on old videos.

## Shipped
- App commits `546aec7..b37be8f` (12) on `feat/delete-video-after-analysis`. Deploy order backend then frontend. Prior revisions: backend 00200-2xf, frontend 00212-77g.
- APK `tomsgym-debug-20261205-115113.apk`, install link https://my-python-backend-quyiiugyoq-ue.a.run.app/s/FWP6Ic (7 days; same SHA-1 as the local file).
- Engine (not live): worktree `~/code/bowling-app/situp-fix-engine`, branch `fix/situp-one-rep-2026-12-05`, HEAD `350690f` (`917725f` + `350690f`), image `gcr.io/toms-gym/bowling-service:situpfix-350690f`. Prod engine unchanged: `bowling-service-00061-ram`.
- Docs: `reference/situp-challenge.md`, `reference/100-club.md`, plus a line each in `lift-history.md` and `challenge-attempt-history.md`. `CLAUDE.md` untouched because the engine did not go live.

## Findings
- Situp: the plausibility gate measured limb length from the first 10 frames (him crouched at the phone, arm 46 px vs 272 px), dropping 34 of 35 cycles. Detail in `reference/situp-challenge.md`.
- Analysing: Postgres `53300` from 117 simultaneous result GETs, error swallowed, no refetch. Detail in `reference/100-club.md`.

## How it was verified, and what that did not cover
- Engine: eye count 33 (two people at 4 fps) plus a pose-free signal (33); laptop and Cloud Run Linux bench (base reproduced prod on all six clips, so the bench is a fair proxy); suite 352 passed vs 344; six mutations killed. Not covered: any prod traffic, n=1 per clip on the fix revision for two clips, pushup under the changed code.
- App: frontend unit suite 1091/1091, backend gate 618 passed (with `-p no:pytest_cov`), bundle canary on prod (74 chunks, new testids present), prover and refuter re-ran six claims in headless Chromium at 390 px as Tom with every write faked locally. Not covered: the APK on a real phone, `visibilitychange` on resume, the requeue path and the new leaderboard SQL on a real stuck job, a real multi-client `53300`.
- The claim that the situp video was fixed (E1-E4) was refuted by prover and refuter: result `updated_at` 08:56 ET, board byte-identical, revision unchanged.

## Still broken
- `f911dfa8` scores 1; Tom's week is unchanged.
- Setup cycles close to the set still count (1728a226, fdb03748, d3878b45); first crunch after a long rest can be dropped by the duration rule.
- Failed or 404 rows from earlier weeks have no list surface; `POST /lifting/analyze` is unauthenticated server-side.
- `bowling-service-situpfix` bench service is still up (private, scales to zero).
- Local gaps: venv lacks `coverage`; `npx tsc --noEmit` checks nothing and `-p tsconfig.app.json` has 43 pre-existing errors.

## Decisions waiting on Tom
1. Deploy the engine fix on the Linux numbers (cb19368f 33 = 33, fdb03748 37 = 37, 1728a226 28 -> 26)? The result would read 32, not 33.
2. Then re-analyse `f911dfa8` (expected 32)? Re-analysing `d3878b45` (12 -> 42) and `c6f659c1` (19 -> 20) would change past weeks, so those stay untouched unless he says so.
3. Install the new APK from /s/FWP6Ic and confirm Refresh on the phone.

## Next steps
Scale the trough tolerance to the set's spread and add a full-depth fixture; batch result endpoint; owner check on `POST /lifting/analyze`; delete the bench service when done: `gcloud run services delete bowling-service-situpfix --region us-east1 --project toms-gym`.

## Retro
- Went well: the locator reproduced the word with a faked 500 and tied it to phone logs before any code; adversarial skeptic and refuter rounds caught the 67 -> 66 fixture shift, an unbounded trim and the claim "changes nothing else"; the Linux bench with a base-equals-prod canary turned laptop guesses into the surface that ships.
- Did not: the regression rule was set on laptop numbers and then failed on both surfaces, so the engine stalled at a lead decision; the locator walk itself caused at least 53 real 500s in prod; the engine commits carry "Opus 5.5" trailers instead of the run's "Fable 5.2" (rewording would change the image-tag SHA); a memory guard blocked a heredoc once; the first-ask outcome (situp video) was the part that did not land.
- Change next time: define the tolerance surface (Linux bench) and a truth-based rule before the doer starts; walk prod pages with a request cap; run the engine bench in parallel with the app work from the start.

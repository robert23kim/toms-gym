# 2026-12-05 situp one-rep undercount and stale "analysing" rows

**Current state lives in `2026-12-05-situp-fix-deployed-and-analysing-refresh.md`.** This file was written when the workflow stopped, before the engine deploy; below the outcome section it still says "not live" for the engine.

Notes and artifacts: `2026-12-05-situp-one-rep-and-refresh/` (notes-*.md hold the detail).

## Outcome first
- **Situp video: fixed in prod after the workflow ended** (the lead deployed inline, 12:40 ET). `f911dfa8` reads 32 reps (33 real), engine `bowling-service-00064-fep`, rollback `00061-ram`. The workflow itself stopped at "engine-not-shippable"; everything below this section was written at that point and still says "not live" for the engine. The live state and the reasoning are in the addendum at the end and in `docs/reference/situp-challenge.md`.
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

## Addendum: engine deploy and in-app check (lead, after the workflow)
- **Why the skeptic's no was overridden.** Its verdict was "the engine code needs no change; the gate as written fails". The gate ("ok clips stay within 1 of their prod count") compared against prod counts that include setup cycles. Checked before deploying: prod's stored result for `1728a226` has tops at 1.04, 3.22 and 3.93 s, before the first real crunch; the fix's first tops are 17.04, 19.66, 21.34 s.
- **Other athlete's clips** (he is scored by the same engine; four of his 15 kept situp videos, base against fix on the prod-spec bench, auto): 32 -> 30, 22 -> 22, 36 -> 35, 26 -> 25. Every drop is at the start of the set. Nobody watched those clips; on two the dropped top is one rep-spacing before the next, so the fix probably costs a real first rep there.
- **Deploy:** digest `sha256:fd3af7b2…` (equal to the bench revision's) to `bowling-service` with `--no-traffic --tag situpfix` -> `00064-fep`; tag proof f911dfa8 32 reps (first top 9.25 s, last 57.89 s), 1728a226 26; `update-traffic --to-latest`; env vars and 8 cpu / 8Gi / 880 s / concurrency 1 re-read.
- **The one prod write:** `POST /lifting/analyze/f911dfa8` -> completed 17:40:34Z, 32 reps, 32 clean, grade A. Board: Tom's Situp 96.5 -> 127.5 (= 96.5 - 1 + 32), now ahead of 124, so the provisional Situp lead moved to Tom; scores 1100 / 1275 and ranks unchanged.
- **In the APK on the emulator** (AVD t36, the published build, SHA-1 `d1ff4a4e…`, footer `v2026-12-05 16:50 UTC`, viewer id set to Tom's in the WebView, every non-GET failed locally; `prove-apk-refresh.mjs`, `prove-apk-refresh.json`, `apk-emu-uploads-*.png`): 49 result GETs all 200, 12 rows all counted, 0 "analysing"; Refresh is 69 x 44 px, reads "Refreshing…" then "Updated · Refresh", 12 result GETs all 200; HOME then resume gives `visibilityState` hidden -> visible and no re-pull, which is the design when every row is settled. Not covered: a row that is not settled across a resume, a real phone, Tom's installed build. The four blocked `POST /log-error` calls were avatar images failing on the emulator's DNS, not app errors.
- **Cleanup:** 12 throwaway `lifting/situp-proof-*` and `lifting/situpfix-bench-o-*` prefixes deleted (listing empty afterwards, the real `lifting/f911dfa8…/` still lists 2 objects); bench service `bowling-service-situpfix` deleted; emulator viewer id restored.
- **Still open:** `d3878b45` (12, bench 42) and `c6f659c1` (19, bench 20) not re-analysed; engine branch unpushed and not on the engine's `main`; phones on an older APK still fire the unbounded 117 GETs, so 53300 errors can recur until every phone has the new build; `POST /lifting/analyze` is unauthenticated on the server.
- **Retro addendum:** the regression gate should have been written against a truth count, not the prod count; it cost a second fix round and blocked a correct deploy. Resuming the workflow to add the deploy would have re-run the app deploy and APK publish (positional cache), so the deploy was done inline.
- **Checks after the deploy (lead):**
  - Other lifts on `00064-fep` (auto, throwaway ids, objects deleted): pushup `18f0a756` 23 reps grade D (stored 23, D); plank `8185ca1b` 80.3546 s (stored 80.3546). Squat was not run. `engine-live-other-lifts.txt`.
  - Other boards after the backend change to the leaderboard SQL: legacy situp board `95b60b42…` 200, metric reps, Toka 66.5 (the documented value); `/champions` 200 with rows.
  - The other athlete's dropped leading tops, looked at on 2 fps contact sheets of the first 14 s (three clips, sheets not kept): `73a3c70f` (tops 2.65 and 4.5 s dropped) and `ea123209` (3.49 s) are him sitting upright before lying back, so setup; `32b583ed` (7.46 s) is a real first situp, hands behind head, up from lying. So the leading trim costs a real first rep on one of the three clips looked at, and on Tom's `f911dfa8` (32 of 33).
  - Engine revisions `00062` and `00063` do not exist in the revision list and no note mentions them; nothing to remove. The `situpfix` tag is still on the live revision `00064-fep` (harmless; remove with `gcloud run services update-traffic bowling-service --remove-tags situpfix`).
  - AVD `t36` has the WebView DNS mapping file again (`/data/local/tmp/webview-command-line`, backend pinned to 34.143.72.2); a stale address there shows as "Network Error" in the app.
- **Tom's decisions after the report:** do not re-analyse `d3878b45` or `c6f659c1`; push all fixes. Both branches pushed (app `feat/delete-video-after-analysis`, engine `fix/situp-one-rep-2026-12-05` at `350690f`); no pull request opened, nothing merged to `main`.


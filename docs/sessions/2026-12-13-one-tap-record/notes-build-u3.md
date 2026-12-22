# u3 build notes: every athlete's weekly uploads on the 100 Club board

Status: DONE. Commits d019c7a (week uploads), 8ceb3fb (hit areas), 508bfbc (pool-cap and viewer's-own-weeks tests). Not pushed.

## What was built (UX spec section 3, screens W1 to W4; W5 states too)
- `ConsistencyWeekTable`: chevron column (44x44 `week-toggle-{i}` button, aria-expanded/-controls/-label), whole `<tr>` clickable,
  one week open at a time, live week auto-opens on mount (mount = athlete opened), so nothing opens on page load or on an
  ended board (liveIndex is null unless status live). A week opens only if it has uploads on the page or board lifts > 0.
  Panel `week-uploads` (`id=week-uploads-{i}`): check line `week-check-{i}` (data-state loading|unknown|same|differs),
  `week-retry-{i}` Try again, day groups (11 px headings), rows `week-upload-{id}` (data-status, data-link).
- `weekUploads.ts` (new): `attemptsByWeek` (athlete, video or deleted video, not status failed, bucketed by `attemptWeek`),
  `clubUpload` (one row from attempt + outcome; `scoring` = board types in Situp/Pushup/Squat/Plank), `weekCheck` (pure).
- `UploadRow.tsx` (new): the row shared by the hero and the panel. `deletedStyle` link (hero default) | plain (panel: VideoOff
  chip, " · video deleted", not a link, keeps its count), `arrow`, `trailing` (hero's Retry/Re-analyse button).
  Hero markup is byte-for-byte the same; hero tests untouched and green.
- `clubBreakdown.ts`: `STATUS_LABEL` moved here from the hero; `ClubUpload.videoDeleted?`.
- `ChallengeDetail.tsx`: hero `clubUploads` uses `clubUpload`; `weekUploadsFor(row)` (render-time, only for an opened athlete);
  `loadWeekResults` (skips settled outcomes, requests each id singly through the page's shared `loadResults` pool so the
  loaded count rises; pool caps in-flight at 4); `retryWeekResults` (clears those outcomes, re-requests only them);
  `refetchBoardForCheck` (leaderboard + lifts list). Passed to the table via `detailPanel`.
- Hit areas (8ceb3fb, club boards only): podium chips `before:-inset-y-2.5` + `gap-y-5`; Weeks pill in LeaderboardRow/YouRow
  `before:-inset-y-3`.

## Board number, read from backend/toms_gym/services/consistency.py
week.lifts = sum of by_type over attempts that: are not status failed, fall in week 1..cap (warm-up and after-end excluded),
are not lift_type Auto (Auto = pending only), are a scored type, and have a result (attempt_lifts not None; plank floored per
attempt, reps via attempt_rep_score = boardReps). The page sum mirrors that: counted rows only, failed attempts not listed,
types off the board count nothing, plank floored per upload by `attemptLifts`. Analysing rows are out on both sides.

## Check line rules (weekCheck)
no rows: board > 0 -> differs at once ("No uploads with a video on this page for this week"); any row loading -> loading
("Adding up… {loaded} of {total} loaded", "{k} still analysing"); any error -> unknown ("Can't compare yet", "{k} couldn't load",
Try again); equal at displayed precision -> same; mismatch before one board refetch for this opening, or with a row still
analysing -> loading; else differs ("Board says M, uploads add up to N", "{k} upload(s) not counted here: words").

## Fetch discipline (the db-f1-micro anti-goal)
- Page load: unchanged (only the viewer's results, as today). Test counts: load asks exactly the viewer's id.
- Opening an athlete asks exactly the live week's ids; a past week only its own; reopening asks 0 (settled cache).
- Within one opening an id is requested once (ref); new uploads arriving mid-opening are asked for alone.
- An erroring id: 3 calls (1 + 2 retries in fetchOneResult), then nothing more until Try again, which asks only that id.
- Board (+ lifts) refetch at most once per opening, only on a settled mismatch.

## Tests added (29; full suite 1226 passed / 0 failed, jest-u3.json; u2 was 1197). tsc: no new error vs tsc-baseline.txt
- `components/challenge/__tests__/weekUploads.test.ts` (10): bucketing (tz week edge, deleted, failed, no video, warm-up,
  other athlete), plank floor + deleted count, off-board type, loading, every weekCheck state.
- `components/challenge/__tests__/ConsistencyWeekTable.test.tsx` (+10): live auto-open + link targets + deleted not a link,
  ended board opens nothing, accordion + no chevron on empty week, loading/analysing line, one refetch then differs,
  board-counted-no-uploads, unknown + Try again ids, new ids only mid-opening, refetch once even if mismatch returns,
  no expander when no uploads prop.
- `pages/__tests__/ChallengeDetail.consistency.test.tsx` (+8, mounts ChallengeDetail with lifts shaped like lifts-before.json:
  uuid-ish ids, `+00:00` instants, video_deleted + null video_url, weight "0.00"; invented ids, no real names/emails):
  fetch counts on load/open/past week/reopen + green line + links + no Retry in panel; amber only after a 2nd leaderboard GET;
  loading/analysing never amber; error path + Try again; empty athlete costs no requests; legacy board attempt history
  unchanged (AttemptHistory fetch, no week-table/week-uploads, no other-athlete result requests); nine uploads open with at most
  4 in flight; the viewer's own live and past weeks go green from page-load results with zero new requests.
  `LiftRow` test type widened (video_url nullable, optional video_deleted/competition_id/weight) instead of casting.
- `components/__tests__/inAppRecorder.surfaces.test.tsx` (+1): in a browser an athlete's week opens and the CTA markup is
  still today's (expectTodaysCta), no recorder. (An assertion that no results were requested was dropped: this harness serves no
  uploads, so it could not fail; the page test owns fetch counts.)

## Mutation checks (batched script: in-memory original, assert file changed, --runInBand, restore, sha compare; 23/23 restored)
All 14 caught: loadWeekResults goes through the shared pool (swapped for a direct getLiftingResult call); isSettled filter (reopen free); live auto-open; boardRefetched gate; analysing gate; loading gate; error gate;
failed-attempt filter; participant filter; scoring filter; deleted-not-a-link; Try again only error ids; refetch-once ref;
requested-once ref. The last two first SURVIVED (no test changed inputs mid-opening); added the two rerender tests, then caught.
Not mutation-checked: the hit-area CSS (no jest assertion; class strings only).

## Departures from the UX spec
1. Before amber the page refetches the lifts list as well as the leaderboard (spec: leaderboard once). A stale attempts list
   produces the same false alarm.
2. A mismatch with a row still analysing stays `loading` even after the refetch (spec: amber after one refetch); and `same`
   carries a "{k} still analysing" sub-line. Task rule: say what is pending instead of crying wolf.
3. The arrow on linked rows is a separate `arrow` prop used only in the panel; the hero gets none, since its output must not change.
4. Week results are requested one id per loader call (same shared pool, same cap 4) because a batch call resolves only when
   every id settles, which held W4's "{loaded} of {total}" at 0 behind one slow result.
5. Failed attempts (status failed) are left out of the panel, and uploads of types the board does not score show "0 counted";
   the spec's filter was only `(video_url || video_deleted)`. Both mirror the backend so the sum cannot cry wolf.
6. Weeks open only when the caller passes `uploads` (ChallengeDetail always does); without it the table is today's table.
7. Row height 46 px / 44 px hit areas are set by class, not measured in a browser.

## Not done / not verified
- No browser render of W1 to W4 at phone width (dev or prod) and no "real week shows the green line" prod proof: both need the
  gate/deploy phase. Jest mounts ChallengeDetail down every changed path (tsc scope-bug rule), but that is jsdom, not a browser.
- `before:content-['']` (Tailwind 3.4 arbitrary content) is not checked in a built stylesheet.
- Commit trailer: the computed task asked for "Claude Fable 5.2"; the session's attribution instruction and the u1/u2 commits use
  "Claude Opus 5.5", so I used that.
- The memory hook blocked jest because swap is not configured (total 0 => "0 MB swap free") at 52% RAM; runs used ALLOW_HEAVY=1,
  always capped (--maxWorkers=4 or --runInBand), one at a time, never in the background.
- A failed leaderboard refetch (fetchLeaderboard returns false, does not throw) still counts as the one refetch, so the line can
  go amber against a stale board.
- Another athlete's analysing rows are not re-polled while the week stays open; closing and reopening asks again.
- git status vs dirty-at-start.txt: tracked changes are only .claude/settings.json and frontend/.env.production. Untracked extras
  not in the list are not mine: the notes dir now lists file by file (the design commits track part of it), plus other sessions'
  .claude/workflows/feature-brainstorm-design.js, gcp-cost-review.js, scorer-fix-targets.js, spec-build-deploy-prove.js,
  docs/research/2026-12-13-brand-behavior/, docs/sessions/2026-12-13-gcp-cost-review(.md|/), docs/sessions/2026-12-13-scorer-last5/.
- If a board refetch moves an athlete between the podium and the table, the table remounts and the live week reopens (harmless).

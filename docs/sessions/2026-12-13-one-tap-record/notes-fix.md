# Fix stage: review findings R1 to R13 (frontend only)

Commits (on feat/delete-video-after-analysis, not pushed), on top of 850129e:
- ab396e0 fix(challenge): a form upload or a new file clears a failed quick take (R11; also R1, R4, R5 guards)
- a825240 fix(challenge): the week check never goes amber on a failed board refetch (R2, R3)
- 8c74b1d test(challenge): page guards for the board-refetch failure, the lifts refetch, the time zone (R2 page, R7, R8)
- 3ae8988 test(challenge): the hero's deleted-video row stays a link (R9)
- fda2bad test(recorder): --fit observed on the timer (R10)
- cd925f6 chore(frontend): drop added comments that restate the code (R12)

## Outcomes

| id | outcome | what |
|---|---|---|
| R1 | fixed | Failed-take test asserts `mobile-upload-cta` has no `sm:hidden` and contains `quick-upload-error`. Mutant c caught. |
| R2 | fixed | `refetchBoardForCheck` returns `boardOk && got !== null`; the table keeps `refetchFailedFor`; `weekCheck(..., {boardRefetchFailed})` gives `unknown` with `unknownBecause: "board"` ("Can't compare yet · The board couldn't reload"), Try again re-runs the board refetch (not the row retry). Tests: unit, table (false, then reject, then true), page (leaderboard GET rejects once). Mutants r2a-d caught. |
| R3 | fixed (copy, no re-poll) | Mismatch after the refetch with a row analysing is `unknown` / `analysing`: "Can't compare yet · k still analysing", no spinner, no button. Before the refetch it is still the momentary `loading`. Closing and reopening the week re-requests unsettled rows. Mutants r3a (state), r3b (button hidden) caught. |
| R4 | fixed | New test drives progress 99 then 100 and asserts "Finishing up…" and aria-valuenow 100. Mutant h caught. |
| R5 | fixed | Two tests click `header-upload-more-options` in record and in retry mode; the form opens (with the kept file in retry), sticky and header return to record, the error line goes. Mutant s2 caught. |
| R6 | deferred | Unreachable today (`fetchData` always sets `categories: []`); a test would have to fabricate an impossible state. No code change. |
| R7 | fixed | Page test: first lifts list is stale (plank2 missing, sum 5 vs board 10); after opening, the second lifts GET serves the full list and the line goes `same`. Mutant s13 caught. |
| R8 | fixed | Page test moves Ben's plank to 03:30Z on 18 Nov; asserts "10:30 pm" and a "Tue 17 Nov" heading (UTC would be 3:30 am under Wed 18 Nov). Mutant z caught. |
| R9 | fixed | Hero test: a `videoDeleted` upload renders as a link to its href with no "video deleted" text. Mutant f caught; no-op baseline n0 passes. |
| R10 | fixed | Recorder test stubs `offsetWidth/Height` (600x400), `clientWidth/Height` (360x708) and a fake ResizeObserver, fires it, and asserts `--fit` = 0.86*360/600. Mutant b caught; no-op n0 passes. Prototype descriptors restored (clientWidth/Height deleted from HTMLElement.prototype since they live on Element). |
| R11 | fixed | `clearQuickFailure()` (failed -> idle, error null) in `handleUploadSubmit` and `handleFileSelect`. Tests: submit the kept take from the open form (second upload is the same File, error gone, sticky record and disabled while uploading); pick another file in the form (Try again and reason gone, no upload). Mutants r11a, r11b caught. The suggested "disable Try again while isUploading" was added, mutation-checked (r11c survived because retry mode can no longer coexist with an upload once the reset is in), and removed as unreachable. |
| R12 | fixed | 13 of 15 added comment lines removed, including the index.css doc-path comment. Kept: the readout turn convention (lib/inAppRecorder.ts) and the weekCheck rule (reworded to include the failed refetch). |
| R13 | deferred | Prove-stage work, not a fixer task: browser/WebView screenshots of the sticky row (360 wide, 4 modes; >= 640 px uploading and retry), 46 px week rows / 44 px chevron, chip and pill hit areas, W1 to W5 with a real green week, the recorder with auto-rotate on and font scale 1.3. Add to that list: the new week-check states `unknown/board` and `unknown/analysing`. |

## Mutation runs
Script: scratchpad `mut.py` (anchor must match exactly once; file re-read to confirm the mutation; restored from the in-memory
original; sha1 checked after restore). All run --runInBand on the guarding test files.
c, h, s2, r11a, r11b, r2a, r2b, r2c, r2d, r3a, r3b, s13, z, f, b: CAUGHT. r11c: SURVIVED (guard removed, see R11). n0 (no-op) x2: pass.

Side change: the "One tap to the recorder" describe in ChallengeDetail.autoUpload.test.tsx now also `mockUpload.mockReset()`s
in beforeEach. `clearAllMocks` keeps queued `mockResolvedValueOnce` values, so a test aborted by a mutant leaked its queued
upload result into the next test (seen under mutant c).

## Gates (HEAD cd925f6)
- tsc `-p tsconfig.app.json --noEmit`: exit 2, 43 errors, same set as tsc-baseline.txt with line/col stripped (0 new, 0 gone).
  tsconfig.app.json includes the test files (baseline lists errors in `__tests__`), so the new tests are type-checked.
- Full suite `--maxWorkers=4`: 139 suites, 1239 tests, 1239 passed, 0 failed (`jest-fix.json`). Review had 1226; +13 new tests.
- Tree: tracked changes are only `.claude/settings.json` and `frontend/.env.production` (not mine). Untracked: this run's
  notes dir (covered by the dirty-at-start entry `docs/sessions/2026-12-13-one-tap-record/`) and other sessions' files
  that appeared during the run (gcp-cost-review, scorer-last5, brand-behavior, workflows), not mine.

## Not covered
Everything is jsdom. Nothing ran in a browser, the WebView or on a phone (R13). The R2/R3 copy ("The board couldn't reload",
"k still analysing") is mine, not from the UX spec; the spec's `unknown` state named only "{k} couldn't load".

## Addenda (after the advisor check)
- R3 reopen claim is **read, not run**: `isSettled` (lib/resultFetch.ts:132) is false for a `processing` result, `toggle`
  clears `requested`, and `loadWeekResults` asks again for unsettled ids. No test opens, closes and reopens an analysing week.
- R11 partly not shipped: the "disable Try again while isUploading" half of the ask is not in the code, because once
  `clearQuickFailure` runs at submit and file pick, retry mode cannot coexist with a running upload (mutant r11c survived).
- R2/R3 add UI the UX spec does not have: the copy "The board couldn't reload", an `unknown` state with no button
  (analysing), and Try again refetching the board instead of rows. The prove stage should screenshot both new states.
- Mutation provenance: c, h, s2, r11a, r11b re-run at HEAD cd925f6 (after the r11c revert and the `mockReset`): all CAUGHT;
  c now fails only the failed-take test (the leak into "Finishing up" is gone).
- Commit trailer: my six commits end `Co-Authored-By: Claude Fable 5.2` as the computed task said; the harness attribution
  for this session says `Claude Opus 5.5` (the ten build commits use that). Not rewritten (would need a rebase on a dirty
  tree; stash/reset are forbidden here).
- Tree vs dirty-at-start.txt is not literally equal: four `.claude/workflows/*.js`, `docs/research/2026-12-13-brand-behavior/`,
  `docs/sessions/2026-12-13-gcp-cost-review*`, `docs/sessions/2026-12-13-scorer-last5/` are untracked and not in the list
  (the workflows and brand-behavior were already in the session's first status snapshot; I staged only explicit paths and
  touched none of them), and the notes dir, listed as one entry at start, now shows per file because `design/` was committed.

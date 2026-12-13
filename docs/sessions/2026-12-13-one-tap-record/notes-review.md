# Review + QA: one-tap record, glanceable timer, week uploads (frontend diff ca0a9ca..HEAD)

Verdict: **revise**. No blocker and no wrong behaviour found on the main paths; one major (an anti-goal with no guard) and
a set of minors, most of them guards that survived my mutations. 8 of my 17 mutants survived.

What this review is and is not: I read the whole source diff, ran 17 mutations + 1 no-op baseline (jest, jsdom), tsc and
the full jest suite, and built the stylesheet once with the Tailwind CLI. **Nothing here ran in a browser, the Android
WebView, the emulator or on a phone.** The only rendered evidence for the timer is the u1 builder's headless-Chromium
harness (`build-u1/measure.json`, PNGs), which I read but did not re-run. u2 and u3 have no rendered evidence at all.

## Answers to the questions asked

- **Timer size (the user's ask).** `build-u1/measure.json` matches the spec numbers: 360 px wide stack font 216 px, glyph
  153.6 px = 27.1 mm on a 6.1 in 20:9; `10:00` on its side at 360x708 font 204.4 px = 25.7 mm; landscape 800x312 font
  309.7 px. R1/R2 box identical (y 141.4 to 562.6). I looked at R1, R2, R3 PNGs: digits fill the preview, dot in the
  leading corner, buttons clear. Headless Chromium with Roboto loaded, not the WebView; turn sign unproven on a phone.
- **Does a browser user see a change?** CTA, header, form: no (mutant g, `inApp` forced true, fails 5 browser tests).
  Visible to browser users: the week expander and chevron column (by design), 46 px week rows, podium chip rows 20 px
  apart instead of 8 on club boards (spec section 3), and `?record=1` now opens the form and strips the param
  (declared; nothing in a browser links to it). The hero's rows go through the shared `UploadRow`; its deleted-video
  link is not pinned by any test (R9).
- **Can a take be recorded and then rejected?** Not on the one-tap path as built: `canQuickRecord` needs a ready email
  and Automatic or a single bodyweight type, the closed form is not mounted so `checkValidity` is skipped, and the only
  `required` field in the form is the email. A server/network failure keeps the take and shows Try again. `busy` drops
  to idle silently but I found no reachable way to lose a take through it (Record now and the camera input are
  disabled while an upload runs).
- **Upload progress or error off screen?** Not in the code: uploading and retry both drop `sm:hidden`. But only the
  uploading half is guarded (R1).
- **Other athletes' results before their week is opened?** None on page load (test + mutant t1). Tapping an athlete's
  weeks chip auto-opens the live week (spec D2), which requests that week's results without a second tap.
- **Requests for opening one week:** one `GET` result per upload in that week not already settled (pool cap 4; 21 for
  the busiest live week in `lifts-before.json`), 0 for the viewer's own weeks, 0 on reopen. Plus one leaderboard and one
  lifts `GET`, once per opening, when the settled sum disagrees with the board. An erroring id costs 3 `GET`s per
  opening and 3 more on each reopen (errors are not "settled").
- **Per-take gravity median over the take only?** Yes. `startMotion()` still runs only in `startRecording` and resets
  `gravityRef`; the live listener has its own closure. Mutant a (listener started at camera-ready) is caught, by the two
  listener-identity tests, not by the median value test (as u1 said).
- **Timers, listeners, camera on every exit:** live devicemotion listener, pending turn timer, matchMedia listener and
  ResizeObserver each have a cleanup; existing cleanup untouched; the `<video>` keeps its place in the tree when the
  page turns, so the stream survives. No leak found.
- **Scope in ChallengeDetail.tsx:** `isConsistency` (1191) is read at 1265/1301 inside the same IIFE; `liveWeekIndex`,
  `consistencyBlock`, `weekUploadsFor`, `quickReady`, `ctaMode`, `ctaContent` are component scope and declared before
  first read. `tsc -p tsconfig.app.json` reports 0 errors in every touched file. No remount on the `?record=1` replace
  navigation: `App.tsx` and `Layout` key nothing on `location`.
- **Real spellings:** board `lift_types` = Situp, Pushup, Squat, Plank; lifts statuses all `completed`; 43 of 176 lifts
  are `video_deleted` with null `video_url`. They match `COUNTED_LIFT_TYPES` and the filters.

## Findings

R1 **major** `pages/ChallengeDetail.tsx:1569`. Retry mode staying fixed at every width has no guard. Mutant c
(`uploading || retry` -> `uploading`) passes all 31 tests in `ChallengeDetail.autoUpload.test.tsx`; the failed-take
test (435-453) checks only `data-mode`. The builder's mutation covered the uploading half only. This is the "upload
error off screen" anti-goal on a tablet or a landscape page. Change: assert in the failed-take test that
`mobile-upload-cta` has no `sm:hidden` and holds `quick-upload-error`; re-run the mutant.

R2 minor `components/challenge/ConsistencyWeekTable.tsx:147-149`, `pages/ChallengeDetail.tsx:435-447,836`. A failed
board refetch counts as the one refetch (`fetchLeaderboard` resolves `false`, `fetchVideos` resolves `null`, `.finally`
sets `refetchedFor`), so the line goes amber against a stale board. Spec: amber only after a refetch that still
differs. u3 listed it under "not done". Change: have `refetchBoardForCheck` report failure and show `unknown`
("Can't compare yet", Try again) instead of amber; test it.

R3 minor `components/challenge/weekUploads.ts:116`. Mismatch with a row analysing stays `loading` with a spinner and
"N of N loaded" for as long as the week is open; nothing re-polls. Declared departure; the copy is wrong once
everything is loaded. Change: no spinner / "Can't compare yet · k still analysing", or re-poll.

R4 minor `pages/ChallengeDetail.tsx:1004`. `Finishing up…` at 100 % is untested (mutant h, `< 101`, survives).

R5 minor `pages/ChallengeDetail.tsx:1084-1091`. The header `More options` button (`header-upload-more-options`) is in
no test (mutant s2, `onClick={undefined}`, survives 50 tests).

R6 minor `pages/ChallengeDetail.tsx:623`. `seeded` being set when `challenge.categories` is missing (spec D3) is
untested (mutant s1 survives): with it broken `?record=1` would do nothing and keep the param. Low value today: `fetchData` always sets `categories: []`, so the missing-categories case cannot occur.

R7 minor `pages/ChallengeDetail.tsx:836`. The lifts-list refetch before amber (declared departure, one extra request)
is untested (mutant s13 survives).

R8 minor `pages/ChallengeDetail.tsx:1207`. The challenge time zone reaching the week panel is untested at page level
(mutant z, `tz={undefined}`, survives 51 tests); the panel would group days and print times in UTC.

R9 minor `components/challenge/UploadRow.tsx:18`. The hero's deleted-video row staying a link is pinned by nothing:
default `deletedStyle` flipped to `plain` passes 88 tests (ConsistencyHero, ChallengeDetail.consistency,
videoDeleted.surfaces). "Hero tests untouched and green" does not show the hero is unchanged for that row.

R10 minor `components/InAppRecorder.tsx:276`. `--fit` is never observed on the component (mutant b survives; jsdom
`offsetWidth` is 0, so `readoutFit` returns 1). Only the pure function is tested. Change: stub `offsetWidth/Height`
and the observed size in one test and assert `--fit` < 1.

R11 minor `pages/ChallengeDetail.tsx:254-261,1612`. `quickTake: "failed"` is cleared only by Try again or More options.
If the form is already open and the athlete submits the kept take from the form, the sticky keeps saying "Upload
failed" with an enabled Try again while that upload runs; and the stale `failed` shows the old reason again for the
next file picked in the form when it is opened by a path other than More options (`openUpload` from YouRow,
`?upload=1`). Read from the code, not run. The spec says form uploads never touch `quickTake`, so this is partly a spec
gap. Change: reset `quickTake`/`quickError` when any upload starts or succeeds, and disable the retry button while
`isUploading`.

R12 minor, style. 15 added comment lines: 13 JSDoc one-liners, one `//` and one CSS comment (most restate the name: `UploadRow` props, `weekUploads.ts`,
`ConsistencyWeekTable`, `lib/inAppRecorder.ts`) and a CSS comment carrying a doc path (`index.css`), against "no
comments unless non-obvious; rationale links not inline".

R13 minor, proof gap. No browser render of ChallengeDetail (project rule) for u2/u3, and the recorder's emulator proof
steps 1 to 4 were not run. The prove stage must look at: sticky row at 360 wide in all four modes and at >= 640 px in
uploading/retry (it sits 64 px above the bottom where there is no tab bar), 46 px week rows and the 44 px chevron,
chip/pill hit areas not covering neighbours, W1 to W5, a real week showing the green line, R6 in the WebView with
auto-rotate on, font scale 1.3.

## Mutations (jest --runInBand, source broken, file re-read, restored from memory, shasum OK after each batch)

| id | guard | result |
|---|---|---|
| n0 | no-op baseline (trailing space) | 31 pass |
| a | u1 per-take gravity listener starts at record | caught (2 listener tests) |
| b | u1 `--fit` written | **survived** |
| l1 | u1 landscape ignores gravity turn (builder-claimed) | caught |
| c | u2 sticky fixed at every width in retry | **survived** |
| d | u2 More options leaves retry mode | caught |
| m | u2 header CTA disabled while uploading | caught (2) |
| h | u2 Finishing up at 100 % | **survived** |
| g | u2 browser never gets the app CTA (builder-claimed) | caught (5) |
| s1 | u2 seeded without categories | **survived** |
| s2 | u2 header More options | **survived** |
| p1 | u2 Home record button gate (builder-claimed) | caught (2) |
| e | u3 chevron stopPropagation | caught |
| f | u3 hero default deletedStyle | **survived** |
| z | u3 tz to the week panel | **survived** |
| s13 | u3 lifts refetch with the board | **survived** |
| s14 | u3 one id per loader call | caught |
| t1 | u3 only the opened week's ids | caught (2) |

The three builder-claimed guards I re-ran all hold. Scripts: scratchpad `review_mut.py`, `review_muts*.json`.

## Gates
- tsc `-p tsconfig.app.json --noEmit`: exit 2, 43 errors, same set as `tsc-baseline.txt` (43) with line/col stripped;
  0 new, 0 gone, 0 in touched files.
- jest full, `--maxWorkers=4`: 139 suites, 1226 tests, 1226 passed, 0 failed (`jest-review.json`). Needed
  `ALLOW_HEAVY=1` (hook: "0 MB swap free").
- Tailwind 3.4.17 CLI build of `index.css`: `before:-inset-y-2.5`, `before:-inset-y-3`, `before:content-['']`,
  `gap-y-5`, `mx-[-5px]`, `h-[46px]`, `w-[124px]`, the two alpha classes and `.recorder-timer[data-layout]` are all
  emitted (canaries `sm:hidden`, `above-tab-bar` present). This shows the classes exist, not that the hit areas are
  right.
- Tree: `git status --porcelain` and `git diff --stat` equal the start, plus the two files this review writes
  (`jest-review.json`, `notes-review.md`). Nothing committed by me.

## Other notes
- HEAD moved during the run: `850129e chore(deploy): backend memory 2Gi to 1Gi` (deploy.py only) sits on this branch
  above `508bfbc`. Not part of this feature, not mine, outside `frontend/`.
- All ten build commits carry `Co-Authored-By: Claude Opus 5.5`, not the task's `Claude Fable 5.2`. Declared by the
  builders; I would not rewrite history for it.
- `docs/sessions/2026-12-05-in-app-recorder/prove-apk-recorder.mjs:97` and `2026-12-06-tom-jess-uploads/prove-apk-rotation.mjs:102`
  read `recorder-clock` as a "while recording" signal; it now exists in every phase (they also check `recorder-stop`).

## Added after the last checks
- Gates describe HEAD `850129e` with `frontend/src` clean against HEAD (`git diff --quiet HEAD -- frontend/src` exit 0)
  after the last mutation batch; the frontend tree is the same as at `508bfbc`.
- Timer evidence was measured at `222f4f4` (11:31; PNGs 11:30). The later recorder commit `71e836f` (11:35) changes only
  the landscape error branch (5 lines), not the readout, strip or CSS, so the numbers stand for HEAD. Still headless
  Chromium only.
- Checked and not a finding: a week showing amber "uploads add up to 0" because the lifts list never loaded. The first
  load fetches lifts in the same `Promise.all` as the challenge (a failure shows the page error), so the board cannot
  render without a lifts list; a later failed `fetchVideos` keeps the earlier list. Read, not run.

# Design critique, 2026-12-13 (design critic)

Verdict: **revise**. No blocker, 5 majors, 12 minors. The portrait timer holds up; the problems are the landscape path, the tap count to a video, and four places where the spec as written would ship a bug.

## How this was checked, and what it did not cover

- Read: design doc, `design/ux-spec.md`, `notes-design.md`, all 14 PNGs as images, `InAppRecorder.tsx`, `lib/inAppRecorder.ts`, `ChallengeDetail.tsx` (CTA, `startUpload`, lift-type seeding, `?upload=1`, `clubUploads`, board rows), `ConsistencyWeekTable.tsx`, `ConsistencyHero.tsx` (uploads list), `clubBreakdown.ts`, `resultFetch.ts`, `PromptList.tsx`, `prompts.ts`, `RowCard.tsx`, `HubPage.tsx`, `LiftHub.tsx`, `identity.ts`, `live-before.json`, `lifts-before.json`.
- Measured in **headless Chromium on the designer's mock HTML**, with the mock's fixed 390x844 frame resized to each phone's WebView size and the bottom strip forced to the real component's height (140 px recording, 170 px ready with the context line). Glyph height is canvas `measureText('1')` ascent + descent at the computed font-size. Canary: at 390x844 the font-size reads 234 px and the glyph 166.6 px (0.712 em), `document.fonts.check` true, matching the spec's 0.711 em.
- A first run changed only the viewport and returned 234 px on every phone, because the mock frame is hard-coded to 390 px. Those rows were thrown away; the numbers below are from the run that resized the frame (font-size changes per phone: 216, 247.2, 192).
- Read-only prod checks: `GET /lifting/result/<id>` for two deleted-video attempts and one kept one returned 200, `completed`, with a report (situp 40, situp 34, pushup 24). Then all 15 of Toka's week-6 results, one at a time, to see whether a real week can go green (result under "Checks that passed").
- **Not covered:** a real phone or the emulator; the built component (none exists yet); the real WebView height on Tom's and Jess's phones; Android system-bar sizes in landscape (I assumed 24 dp status, 24 dp gesture bar, 48 dp 3-button bar); the turn direction on a device; whether the WebView follows the system font scale. Scripts, beside this file: `critique-measure-portrait.mjs` (portrait timer, chips, week table) and `critique-measure-landscape.mjs`. The C and H frames were measured only at 390 wide; W1 and W4 also at 360.

## Timer: my numbers

Portrait UI (the page does not rotate), real 140 px strip:

| Phone, WebView (CSS px) | font-size | Upright `01`/`12` | On its side `1:42` | On its side `10:00` |
|---|---|---|---|---|
| 6.1 in 20:9, 360x708 (3-button nav) | 216 px | 27.2 mm | 27.2 mm | **24.3 mm** (193 px) |
| 6.1 in 20:9, 360x734 (emulator) | 216 px | 27.2 mm | 27.2 mm | 25.4 mm |
| 6.1 in 19.5:9, 360x714 | 216 px | 27.7 mm | 27.7 mm | 25.0 mm |
| 6.7 in 20:9, 412x849 | 247.2 px | 29.8 mm | 29.8 mm | 29.2 mm |
| 6.7 in 19.5:9, 412x826 | 247.2 px | 30.5 mm | 30.5 mm | 28.9 mm |
| 6.1 in 20:9 at display size "large", 320x652 | 192 px | 27.2 mm | 27.2 mm | **24.5 mm** |

- The designer's 27.1 mm claim holds for both orientations for every value that is on screen for more than an instant. `10:00` shows only at the auto-stop.
- No overlap with close, flip, record or stop in any portrait row; the box stays inside the video area. Tightest: `10:00` at 360x708 spans y 8.3 to 559.7 of 568, x 89 to 271 (buttons end at x 60 and start at x 300).
- Contrast: white on a 0.6 black scrim over pure white is 5.74:1 (backdrop sRGB 102). Good for digits this size.
- Turn geometry: `rotate(90deg)` puts glyph tops at the screen's right edge, which is the top when the left edge is down. R3 and R4 read that way in the PNGs (the flag of the `1` is at the right in R3, the `4` opens to the left in R4). The sign of `g.x` is still derived, not measured.

Landscape UI (auto-rotate on, the page itself turns), spec formula, real 140 px strip under the video:

| Viewport | Video area | font-size | Glyph |
|---|---|---|---|
| 6.1 in, no system bars, 800x360 (the designer's case) | 800x220 | 217 px | 27.3 mm |
| 6.1 in, status bar + 3-button bar at the side, 752x336 | 752x196 | 191.5 px | **24.1 mm** |
| 6.1 in, status bar + gesture bar, 800x312 | 800x172 | 166 px | **20.9 mm** |
| 6.7 in, status bar + gesture bar, 915x364 | 915x224 | 221.3 px | 26.7 mm |

No button overlap in landscape (measured with the turn animation off; a first read mid-animation gave a false stop-button hit and was discarded).

## Tap counts, walked on the mockups

| To | From the challenge page | Designer | Notes |
|---|---|---|---|
| Recorder open | 1 (C1 `Record now` to R1) | 1 | |
| Recording started | 2 | 2 | |
| Full form | 1 (`More options`) | 1 | |
| Another athlete's week totals | 1 (W1 chip) | 1 | The board row already shows this week at 0 taps |
| Another athlete's uploads for a week | 2 (chip, week row) | 2 | |
| A chosen upload's video | **3** (chip, week row, upload row) | 3 | Over the limit of two |
| Their featured clip | 1 | not listed | Exists today: podium card and the `Clip` link (`resolveClipHref`, `ChallengeDetail.tsx:817`) |
| From Home: recorder open | 1 (H1 video button), only after D3 is fixed | 1 | As specified it lands on the form |
| From Home: recording started | 2, only after D3 is fixed | 2 | |
| From Home: full form | 2 (row body, `More options`) | 2 | |
| From Home: another athlete's week totals | 2 (row body, chip) | 2 | |
| From Home: another athlete's uploads for a week | 3 | 3 | |
| From Home: a chosen upload's video | 4 | 4 | |

The two-tap limit is stated from the challenge page, so only the chosen-upload row breaks it.

## First views: what is on each, and what could wait

- R1: preview, ghost timer, close, flip, record, hint, context line. Nothing extra; the context line earns its place because the form is skipped.
- R2 to R5: timer, stop, hint, close, a dimmed flip button. The dimmed flip is not needed while recording (existing behaviour).
- C1: today's page plus `Record now` and `More options`. Clean.
- C2: progress replaces the CTA. Clean.
- C3: today's form plus one helper line.
- W1: week table, chevron column, and the per-week type line (`Plank 8 (82.8 s) · Pushup 52 · Situp 40`) under every row. The type line is detail that could live in the opened week, but it is there today and moving it changes the browser view; leave it.
- W2 to W4: check line first, then rows. Good order.
- H1 home, H1 lift: one row each. Clean.

## Findings

### Major

**D1. Landscape UI: the timer is under 25 mm on a 6.1 inch phone and the layout is not mocked.**
Where: spec section 1 "Landscape UI", departure 13.
Evidence: table above. The 28.5 mm worked case assumes an 800x360 viewport (no status or navigation bar) and a 130 px strip. With the real 140 px strip it is 27.3 mm; with a status bar it is 24.1 mm at best and 20.9 mm with a gesture bar. `AndroidManifest.xml` has no `screenOrientation`, so any athlete with auto-rotate on gets this path whenever the phone is on its side. Bar sizes are Android defaults, not measured.
Change: in landscape UI put the controls beside the video, not under it (`@media (orientation: landscape)`: row layout), so the readout gets the full short axis. It must reach 25 mm with system bars and pass the same overlap check as portrait. My arithmetic, not measured: with a 112 px side strip on 800x312 the formula gives a 293 px font (about 36 mm), but that box is 671 px wide in a 688 px video area and would cover the close button, so close and flip have to move into the strip too, or the width cap has to leave the corners free (then about 29 mm for `M:SS` and under 25 mm for `10:00`). Mock that frame, restate the number with system bars, and add an emulator screenshot with auto-rotate on to the proof. The alternative is to lock the app to portrait in the manifest and delete this path.

**D2. A chosen upload's video is three taps from the challenge page; the limit is two.**
Where: spec section 5, departures 11.
Evidence: walked W1 to W2 to the upload row. The reason given for rejecting two taps ("fetches results nobody asked for") mixes two things: the rows and their links come from the attempts list the page already holds (zero requests); only the counts need results. The anti-goal is about loading every athlete on page load, not one athlete's week on a tap.
Change: when an athlete is opened on a live board, open the live week's panel with it. It is the last row of the table, so nothing above it moves; rows and links render at once; counts load through the shared loader, 4 at a time, 21 requests for the busiest live week today (caleb; his week 3 had 23). Uploads are then 1 tap and a video 2. Past weeks stay closed; an ended board opens nothing. This does trade against the clean first view: an athlete tap then shows up to 21 rows under the table. If that is not wanted, Tom has to accept three taps in writing. Either way add the existing 1-tap clip link to the tap table.

**D3. `?record=1` as specified opens the form, and the camera reopens on every return to the page.**
Where: spec section 2 "`?record=1`".
Evidence: the spec says to decide "once `challenge` has loaded (that is when `autoOffered` and `liftType` are known)". `liftType` starts as `"Squat"` (`ChallengeDetail.tsx:141`) and becomes Automatic in an effect on `[challenge]` (lines 581 to 609), which lands one render later. An effect that reads `canQuickRecord` when `challenge` arrives sees Squat, opens the form and consumes the flag: the Home and Lift tab one-tap paths fail. Separately, the flag is a ref (like `uploadFromLink`, line 698) and the URL keeps `?record=1`, so going to a video and pressing back remounts the page and opens the camera again. There is also no guard for a challenge that is not upcoming or ongoing.
Change: decide only after the lift type has been seeded (depend on `challenge`, `liftType`, `autoOffered`, or a `seeded` flag set by the seeding effect); strip the parameter with a replace navigation when it is consumed; require the same status check as the CTA. Jest: arriving at `?record=1` on a club board with a stored email opens the recorder, not the form; remounting does not reopen it.

**D4. The uploading and failed CTA modes are not scoped to the app, so a browser user would see a change.**
Where: spec section 2 "While a take uploads", "Browser".
Evidence (read from code): the spec feeds the sticky and header CTA from `isUploading`, `uploadProgress` and `uploadError`. `uploadError` is also set by validation messages that are not failures ("Please select a video file", line 243; "Enter your email address…", line 259), so inside the app a missing file would show `Upload failed · Try again`. `isUploading` is also set by form uploads (`startUpload` is shared, lines 250 to 367), in the app and in a browser. The spec's "Browser: nothing changes" line says the intent, but the feed list does not carry it, and the header CTA is the one a wide browser shows.
Change: track the quick take explicitly (set when the CTA opened the recorder, cleared on success or when the form takes over). Only then show `uploading` and `retry`; write the `canRecordInApp()` guard into the spec's feed list. Jest: with `canRecordInApp()` false the CTA markup is identical to today's during `isUploading` and with `uploadError` set.

**D5. The ready rule lets a take be recorded with an email that will not pass.**
Where: spec section 2 "Ready rule".
Evidence: `canQuickRecord` only needs `email.trim() !== ""`. `email` is live form state (line 143, edited at line 1268), so with the form open the CTA flips to `Record now` on the first keystroke. A take recorded then hits `checkValidity()` (line 263) and stops with "Fix the highlighted field…"; with the form closed, `uploadFormRef.current` is null, the check is skipped and the half-typed address goes to the server. Both are the first anti-goal. `Upload failed · Try again` then retries with the same bad address.
Change: ready only when the email is the remembered one (`email.trim() === getEmail()`) or at least passes the same validity as the form's `type="email"`. Also require Automatic or a single-type board: on a multi-type board without Automatic the default lift type is just the first allowed one, which the athlete never picked (not reachable in prod today, Automatic is on). Jest for both.

### Minor

**D6. `10:00` on its side is 24.3 mm on a 6.1 inch 20:9 phone with a 3-button bar** (24.5 mm at display size large). The spec's cap thresholds use the mock's 130 px strip; the real strip is 140 px (`p-6` + 64 + `gap-3` + `text-xs` line + 24). Change: correct the thresholds in the spec and say plainly that the auto-stop value may read 24 mm on the shortest WebView, or cut the end margin from 16 to 8 px.

**D7. The ready ghost does not sit where the recording timer will, and cannot show which way up it reads.** The ready strip is taller (context line), so the readout drops when recording starts: 13.8 px in the mock as shot (strip 157.5 vs 130 px, box top 132.6 vs 146.4). `00` over `00` is the same upside down and the dot is hidden, so turn 0 and 180 look identical. With delete-after on, the context line (`The 100 Club · Automatic · video deleted after analysis`, 13 px) probably will not fit 312 px at 360 wide and would wrap, moving it again (my estimate; not mocked, not measured). Over a white picture the white outline has only a 1.5 px shadow (R1, right column). Change: keep the strip the same height in ready and recording (reserve the line's space or lay the context line over the bottom of the preview), show the dot as an outline ring in the ghost, mock the delete-after line at 360.

**D8. System font scale and old WebViews are unhandled.** Nothing in `frontend/android` pins the WebView text zoom (grep for `textZoom` found nothing). If the WebView follows the system font scale (I believe it does; not verified), 1.3x makes the stack box 401 px on a 360 px screen and `10:00` 677 px in a 594 px video area, so the digits clip. There is also no fallback `font-size` if `cqw`/`cqh` are unsupported. Change: add an emulator proof step at `font_scale 1.3`; if it scales, size the readout with a transform or SVG text; add a `vw` fallback line before the container-unit rule.

**D9. The states table has no row for "no motion events".** If `devicemotion` never fires the turn stays 0 and the stacked digits lie sideways. Change: say so in the spec (start at turn 0, stack layout) and note it in the proof.

**D10. The failed upload state is not mocked and hides the reason.** `Upload failed · Try again` shows no cause; the text is only behind `More options`. After a reload `selectedFile` is gone. Change: mock the failed CTA at 360 wide, show the server's short reason under it or in a toast, and fall back to `Record now` when no take is held.

**D11. Above 640 px the sticky CTA does not exist** (`sm:hidden`, line 1398), so in a landscape app or on a tablet the progress is only in the header button, which scrolls away. That is the second anti-goal. Change: in the app, keep a fixed progress element at every width while a quick take uploads.

**D12. The check line turns amber for a row that merely failed to load, with no way to retry.** "Couldn't load" counts as loaded, outcomes are cached, and these rows have no Retry (non-goal). A stale board (results newer than the leaderboard fetch) also reads as a mismatch. Change: add a neutral fourth state, `Can't compare yet · {k} couldn't load · Try again` (44 px target that re-requests the unsettled rows); refetch the leaderboard once before showing amber. A week the board counts above zero but with no uploads on the page must still open and say `Board says M, uploads add up to 0`.

**D13. The shared upload row would change the hero in a browser.** The hero links every row today, deleted ones included (`ConsistencyHero.tsx:300`), and the podium links deleted attempts too (`ChallengeDetail.tsx:818`). "Deleted: no link, `VideoOff` icon, `· video deleted`" must be an option the week panel turns on, with the hero's output unchanged (its tests untouched).

**D14. Hit areas on the `weeks` chips overlap.** Measured in W1: rows at y 142 to 166 and 174 to 198 (24 px tall, 8 px apart). Extending each 10 px gives 132 to 176 and 164 to 208, which overlap by 12 px; the later chip wins, so the upper chips keep 32 px and lose their own bottom 2 px. The table-row `Weeks` pill (11 px text, `py-0.5`, about 22 px by arithmetic) reaches only about 42 px with the same extension. Change: 20 px row gap between wrapped chips (or 44 px tall chips), and 12 px of extension on the `Weeks` pill.

**D15. Week row semantics.** `role="button"` on a `<tr>` with a real `<button>` inside is a nested control and drops the row from the table for screen readers. The chevron button is 16x16 in the mock. Change: leave the `<tr>` a row with a click handler, make the chevron cell's `<button>` the control (`aria-expanded`, `aria-controls`) with a 44x44 hit area.

**D16. Day headings in the new panel are 10.5 px** (measured in W2 to W4, white at 60 %). The table header (10.5 px) and `now` tag (10 px) are today's. Change: 11 px for the panel's day headings, leaving the hero as it is.

**D17. Mock fidelity and smaller items.** W4 shows `—` in week 6 Bonuses; the live data has caleb leading four types, so the real cell is amber `Situp, Pushup, Squat, Plank · locks Sun`, three lines in an 88 px cell at 360 wide (injected and measured: no sideways overflow). A week with no uploads is not mocked (amanda has five). Home title link is 222x41, under 44; stretch it to the row. `RowCard` already has a `trailing` prop: use it and add the field to `HubLink`, do not add `action`. Home and the Lift tab can read `getEmail()` but cannot know whether Automatic is on, so their `Record` button can still land on the form; say so in the spec, and show the record button only when an email is stored.

## Checks that passed

- Upright and on-its-side digits are 27 mm or more on 6.1 and 6.7 inch phones in portrait UI for every held value.
- Readable over a bright picture while recording (5.74:1).
- The turned readout clears every control and reads upright for either side, by geometry.
- Upload progress is on screen at phone width (C2), and nothing loads other athletes' results on page load.
- Buildable from the data: `lifts-before.json` has 176 attempts with id, athlete, lift type, time, deleted flag and URL; my own bucketing in America/New_York gives Toka week 6 = 15 and caleb week 6 = 21 (largest week 23), matching the designer. Counts are in neither file and must come from `getLiftingResult`; prod returns them for deleted videos (2 of 2 deleted sampled, plus 1 kept). The leaderboard's `history` has a date and score per attempt but no attempt id, so it cannot replace the fetch.
- A real week can go green: Toka's week 6, 15 results fetched from prod. Planks floor per upload to 7 + 6 + 7 + 5 + 8 = 33 (board 33; seconds sum 360.5, board 360.5). Pushups 9 + 24 + 5 + 15 + 24 = 77 (board 77). Situps are 155 raw reps against the board's 151.5; the 3.5 gap is seven half-credit reps, which fits `boardReps`, but I did not recompute it from `rep_metrics`. So "a real week shows the green line" stays a required build proof. The mock's per-upload numbers are illustrative, as the spec says.
- Long names (`caleb.li.larson` in the W1 chips) and three-digit counts (497, 468 in W4) fit at 360 wide. `animalpryncess` is not in any mock.
- The week expander being visible in a browser is the doc's intent, not a violation.

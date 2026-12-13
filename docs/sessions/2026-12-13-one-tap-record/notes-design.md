# Design notes, 2026-12-13 (UX designer)

> First-pass notes below. Superseded by the "Revision round" section at the end where they disagree: the live week now opens with an athlete (a live-week video is 2 taps), landscape UI has a side strip (28.6 mm minimum, not 28.5 mm with a bottom strip), and `10:00` on its side is 25.7 mm minimum (not 24.7 mm).

Output: `design/` (14 HTML frames + 14 PNGs at 390x844 @2x, `ux-spec.md`, `_src/` generator, shooter and font-measure scripts). Nothing in `frontend/` or `backend/` was touched.

## What I looked at
- Design doc, `InAppRecorder.tsx`, `VideoCaptureInput.tsx`, `ChallengeDetail.tsx` (CTA, `startUpload`, form, `detailPanel`, `?upload=1`), `ConsistencyHero.tsx`, `ConsistencyWeekTable.tsx`, `clubBreakdown.ts`, `PromptList.tsx`, `prompts.ts`, `LiftHub.tsx`, `HubPage.tsx`, `index.css` colours, `inAppRecorder.ts`.
- The 2026-12-05 emulator recorder screenshots (1080x2400, WebView about 360x734 CSS px).
- Read-only prod screenshots at 390x844 (writes fulfilled with 204): challenge page top, the board with a week table open, the Lift tab, and Home with a stored userId. Home showed today's bug: the club row's title is cut to `The 10…` by the pill.
- `live-before.json` / `lifts-before.json`: Toka week 6 = 15 uploads (all with video), caleb week 6 = 21 uploads, **all with deleted videos**, which made W4 real rather than invented.

## Measured, not recalled
Roboto Bold from `~/Library/Application Support/Google/DriveFS/Resources/roboto-700.woff2`, measured in Chromium with canvas `measureText` at 1000 px: digit advance 0.5737 em, colon 0.2822 em, flat-digit height 0.711 em, round 0.721 em. The mockups inline the same font, so the PNGs show the phone's glyphs. The shooter checks the timer box against the frame, the video area and every recorder button: all 5 R frames pass, with font-size 234 px each.

## Tried and rejected
- **One-line upright timer.** `M:SS` at 25 mm is 70.4 mm wide, wider than a 6.1 in screen (63.6 to 64.9 mm). Best single-line upright is about 20.6 mm. Rejected for the stacked `MM`/`SS` layout (27.1 mm on the narrowest 6.1 in).
- **Roboto Condensed** (`sans-serif-condensed` on Android) to fit one line: only about 10 % narrower, still short of 25 mm, and not checkable here.
- **Red dot inline before the digits.** It costs 0.24 em of the long axis: `10:00` on its side drops to 23.8 mm on the emulator geometry. Moved into the scrim's corner (25.8 mm).
- **Centering by grid `place-items`.** An item wider than the container (the turned line is 668 px against a 390 px wide box) does not centre reliably. Used `left/top 50%` with `translate(-50%,-50%) rotate()`.
- **`-webkit-text-stroke` + `paint-order` for the outline.** Unsure Chromium applies `paint-order` to HTML text; a centred stroke thins the glyph. Used a 0.6 black scrim plus a small text-shadow instead (white about 5.7:1 over a white picture).
- **Dimmed filled digits in the ready state** (the doc's idea). At this size they hide the athlete while framing. Used an outline-only ghost.
- **Opening the form on capture** (the doc). The form is below the leaderboard, so progress would be off screen. Progress went into the sticky CTA.
- **Footer check line.** Off screen under 15 to 21 rows. Moved to the top of the open week, with a loading state so a half-loaded week never claims a mismatch.
- **Auto-opening the current week when an athlete is tapped** (would make a video 2 taps). Rejected: it costs the clean first view and fetches results nobody asked for. Video stays at 3 taps, reported as a difference.
- **Moving the week type line into the opened week** for a cleaner first view. Rejected: it changes what every browser viewer sees today and drops a line Tom already uses to debug counts.
- **Whole Home row -> `?record=1`** (the doc). Rejected for a split row (body -> board, video button -> record), matching the single-lift rows.

## Checked against existing tests
`grep` over `frontend/src` tests: no test reads `recorder-clock`; `mobile-upload-cta` is asserted only on the container's classes (`fixed`, `above-tab-bar`), which stay. The lifts route (`GET /competitions/<id>/lifts`) has no LIMIT, so the week check will not report false mismatches in older weeks because of a capped list.

## Open / unproven
- Turn direction on a real phone (same caveat as the doc: swap 90 and 270 if the first sideways take shows the digits upside down).
- The real WebView height on Tom's and Jess's phones; `10:00` on its side could be 24.7 mm on a 6.1 in 20:9 phone with a 3-button nav bar. Every other value is 27 mm or more.
- The activity is not orientation-locked (`AndroidManifest.xml` has no `screenOrientation`). With auto-rotate on, the page itself turns; the spec says not to turn the readout then and sizes it by the short axis (28.5 mm worked case, not mocked). A first draft sized it `60cqh`, which gives about 17 mm on a 230 px tall landscape video area; caught in review and fixed.
- Per-upload counts in W2 to W4 are illustrative (no analysis results in the saved data); lift types, times and deleted flags are real.

## Pre-existing, not changed
The hero ring label `261.5 / 225` touches the ring at 14 px when the week passes 100 lifts (seen in C1/C2, same as prod).

## Revision round (after `notes-design-critique.md`)
All 17 findings changed in the mockups and spec; outcomes per id are in `design/ux-spec.md` section 7. New frames: `R1b` (360 wide, delete-after), `R6`/`R7` (landscape UI, 800x360 with system bars), `C4` (failed upload, 360 wide), `W5` (empty weeks, can't compare yet). Phone-size timer numbers are now measured on resized mocks (`design/_src/measure-phones.txt`), not computed: portrait minimum 25.7 mm (`10:00` at 360x708), every held value 27.1 mm or more; landscape minimum 28.6 mm.

Tried and rejected this round:
- **Manifest portrait lock** (the critic's alternative for D1): app-wide, needs an APK rebuild, and takes landscape away from the video player. Side strip instead.
- **Reserving the context line's height in the recording strip** (D7 option 1): makes the strip taller in both phases and pushes `10:00` further under 25 mm. Pill over the preview instead.
- **Leaving videos at three taps pending Tom** (D2): Tom cannot answer inside the run; auto-opening the live week matches how the viewer's own uploads work (one tap to the list). Past weeks stay three taps.
- **`Upload failed · Try again` as one button label**: about 190 px of bold text in a 196 px button at 360 wide. Reason line above, `Try again` on the button.
- A class-name collision (`.side` for the landscape strip also matched `.cam.side`) blacked out the picture in R3 to R5 on the first re-shoot; caught by reading the PNGs, renamed `.lstrip`.
- W4's loaded count first read 18 of 21; an analysing row has a known status, so it is 19.

Not verified: everything on a real phone or emulator (turn sign, WebView heights, system bar sizes, text zoom). Those are the four emulator proof steps in the spec.

# UX spec: one-tap record, glanceable timer, every athlete's weekly uploads

2026-12-13. Design contract: `docs/superpowers/specs/2026-12-13-one-tap-record-timer-week-uploads-design.md`. Where this spec and the doc's "Design" section differ, this spec wins (the doc says the mockups win, within goals and non-goals). Every difference is listed at the end with its reason.

Frames (390x844, PNG at deviceScaleFactor 2, HTML beside each): `R1`..`R5` recorder, `C1`..`C3` challenge page, `W1`..`W4` week uploads, `H1-home-row`, `H1-lift-tab-link`. They are rebuilt by `_src/gen.mjs` + `_src/shoot.mjs` (fonts: Roboto 400/500/700 woff2 from Google Drive's bundled resources, inlined as base64; Android renders Roboto natively).

Principles: clean first view, detail on request, few taps. While recording the timer beats the preview for space. A browser user sees nothing new except the week expander, which the doc makes visible to every viewer.

## 1. Recorder (`InAppRecorder`, app only)

### First view
- **R1 ready**: the camera preview, an outline-only "ghost" of the timer at the size, position and turn it will have while recording (so the athlete sees which way it will read before starting), close (top left), switch camera (top right), the red record button, `Tap to start recording.`, and a context line `The 100 Club · Automatic`.
- **R2 to R5 recording**: the timer in solid white on a dark scrim, centred on the preview, as large as the screen allows; stop button; `Tap to stop. Your video uploads straight away.`

### One tap / two taps away
- One tap: start (red button), stop, close, switch camera (ready only).
- Nothing else lives in the recorder.

### Layout of the timer
- **Upright or upside down (turn 0 / 180)**: two stacked lines, minutes over seconds, both zero-padded: `01` over `12` for 1:12, `10` over `00` for 10:00. A single line cannot reach 25 mm on a 6.1 inch phone (arithmetic below).
- **On its side (turn 90 / 270)**: one line `M:SS` (`1:42`, `10:00`) along the long axis of the screen.
- Red dot: inside the scrim at the leading top corner of the readout, in the readout's own frame (it turns with it). Not shown in the ready state.
- Only the timer turns. Close, switch-camera and record/stop stay where they are (doc rule).

### Timer CSS (exact)
The readout is a sibling of the `<video>` (never inside the mirrored element), inside a wrapper that is the video area and is a size container.

```css
/* the video area wrapper (flex:1 above the bottom strip) */
.recorder-video { position: relative; flex: 1; min-height: 0; overflow: hidden; container-type: size; }

.recorder-timer {
  position: absolute; left: 50%; top: 50%;
  width: max-content; white-space: nowrap;
  transform: translate(-50%, -50%) rotate(var(--turn, 0deg));
  transition: transform 180ms ease-out;
  font-family: Roboto, system-ui, sans-serif;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
  line-height: .86;
  text-align: center;
  color: #fff;
  padding: .06em .14em .02em;
  border-radius: .12em;
  background: rgba(0, 0, 0, .6);          /* scrim */
  text-shadow: 0 0 .03em #000;            /* edge outline */
  pointer-events: none;
  z-index: 2;
}
/* upright / upside down: two lines */
.recorder-timer[data-layout="stack"] { font-size: min(60cqw, calc((100cqh - 140px) / 1.8)); }
/* on its side: one line along the long axis; --run is 2.29 for M:SS and 2.86 for MM:SS */
.recorder-timer[data-layout="line"]  { font-size: min(60cqw, calc((100cqh - 16px) / var(--run))); }
.recorder-timer .ln { display: block; }
.recorder-timer .dot {
  position: absolute; top: .05em; left: .05em; width: .08em; height: .08em;
  border-radius: 50%; background: #ef4444; box-shadow: 0 0 0 .012em rgba(0, 0, 0, .7);
}
/* ready: outline-only ghost so the preview stays visible for framing */
.recorder-timer[data-phase="ready"] {
  background: transparent; color: transparent; text-shadow: none;
  -webkit-text-stroke: max(2px, .012em) rgba(255, 255, 255, .85);
  filter: drop-shadow(0 0 1.5px rgba(0, 0, 0, .95));
}
.recorder-timer[data-phase="ready"] .dot { display: none; }
@media (prefers-reduced-motion: reduce) { .recorder-timer { transition: none; } }
```

- `--turn`: `0deg`, `90deg` (left edge down), `180deg`, `-90deg` (right edge down).
- Where the numbers come from (Roboto Bold, measured in Chromium with canvas `measureText` at 1000 px; see `_src/measure.mjs`): digit advance 0.5737 em, colon 0.2822 em, flat-digit height (1, 4, 7) **0.711 em**, round digits 0.721 em plus overshoot. `M:SS` = 2.003 em, `10:00` = 2.577 em, `MM` = 1.147 em. `--run` = string + 0.28 em horizontal padding (2.29 / 2.86). Stack height = 2 x 0.86 + 0.08 padding = 1.80 em. The 140 px in the stack formula keeps the block clear of the 76 px top bar on both sides; the 16 px in the line formula is the margin at the ends (the turned strip passes between the corner buttons, so it may extend up past the top bar).
- The scrim at 0.6 black over a pure white picture leaves the backdrop at about sRGB 0.40, so white digits read at about 5.7:1, above the 3:1 needed for large text, over any picture.
- **Landscape UI** (the activity is not orientation-locked, so with system auto-rotate on, Android turns the whole page): when `screen.orientation.angle !== 0`, the readout is not turned (`--turn: 0deg`) and uses the `line` layout, sized by the short axis: `font-size: min(calc((100cqh - 16px) / .94), calc((100cqw - 16px) / var(--run)))` (0.94 em = line height 0.86 + vertical padding 0.08). Worked case, 6.1 in 20:9 in landscape: viewport 800x360, bottom strip about 130 px, so the video area is 800x230; font-size = min(214 / .94 = 227, 784 / 2.29 = 342) = 227 px, glyph 161 px; 800 CSS px = 141.3 mm (6.1 x 20 / 21.93 in), so 0.1766 mm/px and the glyph is **28.5 mm**. The readout then fills the short video area; that is the timer-wins rule. Not mocked; the 2026-12-06 clips (five of six stored sideways) say the page stays portrait in practice, so this is a fallback.

Class names in the mockup HTML differ (`.video`, `.rd`); the names above are the ones to build. Geometry checked in the mockups (`_src/shoot.mjs`): in R1 to R5 the timer box stays inside the 390x844 frame and the video area and does not overlap the close, flip, record or stop buttons. At 390x844 the font-size is 234 px in every frame; R5 (`10:00`, turned) spans y 23 to 691 of a 714 px video area.

### Glyph height arithmetic
Glyph = 0.711 x font-size. Font-size = 60 % of the CSS viewport width unless the height cap binds, so glyph = 0.711 x 0.60 = **0.4266 of the physical screen width**, whatever the CSS px width.

Physical width = diagonal x 9 / sqrt(9^2 + r^2) for aspect 9:r.

| Phone | CSS viewport width | Physical width | Font-size | Glyph, upright (stack) | Glyph, on its side `M:SS` |
|---|---|---|---|---|---|
| 6.1 in, 20:9 (narrowest case) | 360 px (1080 px at dpr 3) | 6.1 x 9 / 21.93 = 2.503 in = **63.6 mm** | 216 px | 153.6 px x (63.6 / 360) = **27.1 mm** | **27.1 mm** |
| 6.1 in, 19.5:9 (Galaxy S23) | 360 px | 6.1 x 9 / 21.48 = 2.556 in = 64.9 mm | 216 px | 27.7 mm | 27.7 mm |
| 6.7 in, 20:9 | 412 px (1080 at dpr 2.625) | 6.7 x 9 / 21.93 = 2.749 in = 69.8 mm | 247 px | 29.8 mm | 29.8 mm |
| 6.7 in, 19.5:9 (Pixel 7 Pro) | 412 px | 6.7 x 9 / 21.48 = 2.808 in = **71.3 mm** | 247 px | **30.4 mm** | **30.4 mm** |

When the height caps bind (video area height `H`, width `W`, in CSS px):
- Stack caps only if `H < 1.08 W + 140` (360 wide: H < 529 px). On the emulator geometry (WebView 360x734, video area 604) it does not.
- Line `M:SS` caps only if `H < 1.374 W + 16` (360 wide: H < 511 px). Does not cap at 604.
- Line `10:00` caps if `H < 1.716 W + 16` (360 wide: H < 634). At H = 604: font-size (604 - 16) / 2.86 = 205.6 px, glyph 146.2 px = **25.8 mm** on 63.6 mm. On a 6.1 in 20:9 phone with a 3-button nav bar (WebView about 360x708, H about 578) it would be 24.7 mm. `10:00` shows only at the 10-minute auto-stop (`MAX_RECORDING_MS`), so this is the one value that can dip under 25 mm, and only on the shortest WebView. The longest value held for more than an instant is `9:59` (`M:SS`), which stays at 27.1 mm or more.
- Not measured on a real phone: the WebView height on Tom's and Jess's phones, and the turn direction (below).

### Turn from gravity
- New pure function in `lib/inAppRecorder.ts`, `readoutTurn(g: Gravity): 0 | 90 | 180 | 270 | null`. Same dominance rule and flat threshold (`FLAT_BELOW = 4.9`) as `rotationFromGravity`, independent of camera facing:
  - `max(|x|, |y|) < 4.9` -> `null` (flat: keep the last turn)
  - `|y| >= |x|`: `y > 0` -> 0, else 180
  - else `x > 0` (left edge down, the same reading as `leftEdgeDown` in `rotationFromGravity`) -> 90, else -> 270
- Rendering: 90 -> `rotate(90deg)`; 270 -> `rotate(-90deg)`. A phone lying on its left edge has its screen top pointing left, so the text must run down the screen with its tops towards the screen's right edge, which is `rotate(90deg)`. Checked on the PNGs: R3 reads upright when the image is turned 90 degrees counter-clockwise (left edge down), R4 when turned clockwise. **Sign unproven on a phone** (as in the design doc); if Tom's first take on its side shows the digits upside down, swap 90 and 270 in `readoutTurn`.
- Hold: the turn changes only after the new value has held for **400 ms** of samples. Then a 180 ms rotate animation (none under reduced motion).
- The live listener runs from recorder open to close and is separate from the per-take samples that feed `video_rotation`.

### States
| State | Timer | Bottom |
|---|---|---|
| starting (camera opening) | ghost, current turn | record button disabled, `Tap to start recording.` |
| ready | ghost `00`/`00` (stack) or `0:00` (line) | record, hint, context line |
| recording | solid, red dot, ticks every 250 ms | stop, `Tap to stop. Your video uploads straight away.` |
| phone flat on its back | keeps the last turn | unchanged |
| error | hidden | existing error text + `Use the camera app` |

### Copy
- `Tap to start recording.` (existing), `Tap to stop. Your video uploads straight away.` (existing)
- Context line (ready only, only when the opener passes it): `{challenge.title} · {lift}` where lift is `Automatic` for `AUTO_LIFT_TYPE`, else the lift type (`The 100 Club · Automatic`, `The 100 Club · Plank`). When delete-after-analysis is on, append ` · video deleted after analysis`. Feeds: `challenge.title`, `liftType`, `deleteAfter` in `ChallengeDetail`. `VideoCaptureInput` and `PromptList` pass nothing, so their recorder shows no line (no change there).
- Screen-reader text: a visually hidden `role="timer"` span with `M:SS`; the big readout is `aria-hidden`.

### Test ids
- `recorder-timer` (new, fixed): the readout. Attributes `data-phase="ready|recording"`, `data-turn="0|90|180|270"`, `data-layout="stack|line"`.
- `recorder-clock` (kept): now the visually hidden `M:SS` text, so existing assertions on its text still hold. It exists in every phase.
- `recorder-context` (new): the context line.
- Kept: `in-app-recorder`, `recorder-cancel`, `recorder-flip`, `recorder-record`, `recorder-stop`, `recorder-error`, `recorder-use-camera-app`.

### Touch targets
Close and flip 44x44 (unchanged); record/stop 64x64 (unchanged). The timer has `pointer-events: none`, so it never swallows a tap on the stop button or the preview.

## 2. Challenge page (`ChallengeDetail`)

Ready rule (one place): `canQuickRecord = canRecordInApp() && email.trim() !== "" && (liftType === AUTO_LIFT_TYPE || isBodyweightLift(liftType))`. Feeds: `email` (state seeded from `getEmail()`), `liftType` (seeded to Automatic when `autoOffered`, from `GET /competitions/<id>`).

### First view (C1, app, ready)
- Page unchanged above the fold. The mobile sticky CTA becomes two buttons in one row: **`Record now`** (primary, `#2f7bf6`, flex 1, 56 px tall, white record dot) and **`More options`** (secondary, 124 px wide, 56 px tall, `rgba(255,255,255,.06)` fill, `rgba(255,255,255,.16)` border).
- The header CTA (shown from `sm` up) becomes `Record now` with the same action; `More options` sits beside it as a text button.

### One tap away
- `Record now` -> recorder (R1).
- `More options` -> the full form opens and scrolls into view (existing video, lift type, delete-after, email), exactly as today's CTA does.

### Two taps away
- Recording started (`Record now`, red button).
- `Record now` inside the form (the existing `record-in-app` button) still works.

### While a take uploads (C2)
- After stop, the recorder closes and `startUpload(file, { fromCapture: true })` runs as today. The form is **not** opened (it sits below the whole leaderboard, so its progress bar would be off screen).
- The sticky CTA row becomes one progress bar, 56 px tall: track `rgba(47,123,246,.22)` with border `rgba(47,123,246,.45)`, fill `#2f7bf6` at `uploadProgress`%, label `Uploading {n}% · keep this page open`; at 100: `Finishing up…`. `More options` is hidden while uploading. Feeds: `isUploading`, `uploadProgress`. The header CTA shows the same label and is disabled.
- Success: the existing toast (`Upload Successful!` ...), the hero's `This week's uploads` gains the new row (it refreshes via `fetchVideos`), the CTA returns to `Record now`.
- Failure (`uploadError` set, take kept in `selectedFile`): the CTA becomes `Upload failed · Try again` (same blue button, amber border `rgba(252,211,77,.6)`), which re-runs `startUpload(selectedFile, { fromCapture: true })`. `More options` reappears and opens the form, where the existing error line and the kept file are shown.
- The existing `useUploadGuard`-style leave warning applies as today (no change).

### Not ready (C3)
- Label stays what it is today (`ctaLabelFor`, e.g. `Log this week's lifts`, upload icon), one full-width button, and the tap opens the form as today. A button only says `Record` when the tap opens the recorder.
- App only (`canRecordInApp()` and empty email): a blue helper under the email field, `Add your email once. After that, Record now opens the camera in one tap.` Not shown in a browser.
- Not ready because of a weighted lift type (e.g. Squat chosen, Automatic off): same full-width form button, no helper.

### `?record=1`
- On arrival, wait until `challenge` has loaded (that is when `autoOffered` and `liftType` are known). Then, once: if `canQuickRecord`, open the recorder; otherwise open the form (as `?upload=1` does). Consume the flag (a ref, like `uploadFromLink`) so a re-render never reopens it. Closing the recorder leaves the athlete on the board.

### Browser
Nothing changes: `canRecordInApp()` is false, so the CTA label, the form and its `Record now` (camera capture) are exactly today's.

### Copy
`Record now`, `More options`, `Uploading {n}% · keep this page open`, `Finishing up…`, `Upload failed · Try again`, `Add your email once. After that, Record now opens the camera in one tap.`; existing strings otherwise.

### Test ids
- `upload-more-options` (new, fixed).
- `mobile-upload-cta` (kept, the sticky container).
- `mobile-upload-cta-button` (new): the primary sticky button, `data-mode="record|form|uploading|retry"`.
- `header-upload-cta` (new): the header button, same `data-mode`.
- `quick-upload-progress` (new): the progress bar (`role="progressbar"`, `aria-valuenow`).
- `quick-upload-retry` (new): the failure button.
- `quick-record-email-hint` (new): the app-only email helper.

### Touch targets
Both sticky buttons 56 px tall; `More options` 124 px wide.

## 3. Weekly uploads for every athlete (`ConsistencyWeekTable`)

### First view (W1)
- Unchanged opening: tap an athlete's `· weeks ▾` chip (podium) or `Weeks` pill (table row). The week table shows Week, Quota, Lifts, Met, Bonuses, Points and the existing type line under each week. New: a chevron column at the right. That is all.
- Each week row is one button (the whole row, `role="button"` on the `<tr>` with a real `<button>` in the chevron cell for keyboard and screen readers, `aria-expanded`, `aria-controls`). Row height at least 46 px.
- A week with no uploads in the page's attempt list is not expandable (no chevron).
- One week open per table (accordion), so the table never becomes a wall.

### One tap away (W2 to W4)
The opened week shows, directly under that week's type line, a panel (`week-uploads`):
1. **Check line first** (the answer before the detail):
   - all results loaded, sums match: green `#86efac`, check icon, `Uploads add up to {N}, same as the board`
   - sums differ: amber `#fcd34d`, warning icon, `Board says {M}, uploads add up to {N}`
   - still loading: muted, spinner, `Adding up… {loaded} of {total} loaded` (no comparison yet; a premature mismatch would be a false alarm)
   - sub-line (12 px, white 60 %), only when it applies, joined with ` · `: `{k} still analysing`, `{k} upload(s) not counted here: {status words}` (status words from the existing `STATUS_LABEL`, e.g. `pick lift type`, `failed`, `couldn't load`).
   - Equality is at displayed precision: `formatScoreValue(sum, "consistency") === formatScoreValue(week.lifts, "consistency")`. The board's `week.lifts` also leaves out analysing uploads (`week.pending`), so an analysing row does not make the line disagree.
2. **Day groups**, newest day first, then the rows, newest first: the hero's row look, shared component (one `UploadRow` used by the hero's `Uploads` and by this panel). Row: 40 px type-coloured chip, lift type, plank seconds (`72.4 s`) for planks, local time in the challenge's zone, right side `+{lifts}` (green) or the status word. A row with a video is a link (arrow at the right) to its video page; a **deleted video** keeps its count, shows a `VideoOff` icon in the chip and ` · video deleted` after the time, and is not a link.
- No Retry / Re-analyse on these rows (non-goal; they stay on the viewer's own uploads in the hero).

### Data (all already on the page)
- Week rows: `row.weeks[]` (`index, quota, lifts, met, bonuses, points, by_type, plank_seconds, pending`) from `GET /competitions/<id>/leaderboard`.
- Upload rows: `attempts` from `GET /competitions/<id>/lifts` (`id, participant_id, lift_type, created_at, video_deleted, video_url`), filtered to `participant_id === row.user_id` and `(video_url || video_deleted)`, bucketed with `attemptWeek(created_at, block.rules) === week.index`.
- Count and plank seconds: `attemptLifts(report, rules)` and the report's seconds, from `getLiftingResult(id)` through the page's existing `loadResults` (concurrency 4), requested **only when the week is opened**; outcomes land in `resultOutcomes`, so reopening is instant.
- Status: `uploadStatus(outcome, lifts, …)`; its `action` is ignored here.
- Link: `/challenges/${id}/participants/${row.user_id}/video/${attempt.id}`.
- Sum: lifts of rows whose status is `counted`.

### States
collapsed; opening (rows `loading…`, check `Adding up…`); loaded and same; loaded and differs; some analysing; some failed or couldn't load (counted as loaded, listed in the sub-line); deleted videos; week with no uploads (not expandable); ended challenge (same behaviour, no `NOW`).

### Mockup data
W1 to W3 open Toka's week 6 (15 uploads, board 261.5), W4 opens caleb.li.larson's week 6 (21 uploads, all with deleted videos in the live data). Times and lift types are real (`lifts-before.json`, shown in America/New_York). **Per-upload counts are illustrative**: the saved data has no analysis results, so each type's real weekly total is split across that type's uploads. W3 marks one real pushup upload as `pick lift type` to show the disagreeing line. W4's analysing and loading rows are illustrative states.

### Test ids
- `week-uploads` (new, fixed): the opened panel.
- `week-toggle-{index}` (new): the chevron button.
- `week-check-{index}` (new): the check line, `data-state="loading|same|differs"`.
- `week-upload-{attemptId}` (new): a row, `data-status` (an `UploadStatus`), `data-link="false"` when the video is deleted.
- Kept: `week-table`, `week-row-{index}`, `week-types-{index}`, `week-bonus-{index}`; the hero keeps `consistency-uploads`, `consistency-uploads-toggle`, `consistency-uploads-refresh`, `consistency-upload-{id}`, `consistency-upload-action-{id}`, `consistency-upload-day` (the shared row takes a test-id prefix).

### Touch targets
Week rows at least 46 px; upload rows at least 52 px. The podium `· weeks` chips keep their look but get a 44 px hit area (a `::before` pseudo-element extending 10 px above and below). The table-row `Weeks` pill gets the same treatment.

## 4. Home and Lift tab (app only)

### Home (H1-home-row)
- The 100 Club to-do row gets two targets, like the single-lift rows: the title area links to `/challenges/<id>` (see the board), and a 44x44 accent button with a video icon links to `/challenges/<id>?record=1` (aria-label `Record for The 100 Club`).
- The progress pill moves under the title (as `ActionRow` does), which also fixes today's truncation to `The 10…` beside the pill.
- Feeds: `prompt.to`, `prompt.pill` (`consistencyPill`), `canRecordInApp()`.
- Browser: unchanged (whole row is one link with the arrow).
- Test ids: `home-club-open-{id}`, `home-club-record-{id}` (new).

### Lift tab (H1-lift-tab-link)
- The lead row: video icon, title `The 100 Club`, action word `Record` (instead of `Open`), links to `/challenges/<id>?record=1`. `RowCard` gains an optional `action` label; default stays `Open`.
- Browser: unchanged (`The 100 Club · Log this week's lifts`, `Open`).
- Test id: `lift-club-record` (new).

## 5. Tap counts (app, email known, Automatic on)

Scrolling is not counted. "Another athlete" is any board row or podium athlete.

| To | From the challenge page | From Home |
|---|---|---|
| Recorder open | **1** (`Record now`) | **1** (club row's video button; the page loads and opens it) |
| Recording started | **2** | **2** |
| Full upload form | **1** (`More options`) | **2** (row, `More options`) |
| Another athlete's totals for a week | **1** (their `weeks` chip or `Weeks` pill; the table shows each week's lifts) | **2** |
| Another athlete's uploads for a week | **2** (chip, week row) | **3** |
| One of their videos | **3** (chip, week row, upload row) | **4** |

Browser (unchanged): form 1 tap, camera via the form's `Record now` 2 taps.

The design doc asks that nothing be more than two taps from the challenge page. Uploads are at two, but opening a video is three (the link is visible at two). Listed as a difference.

## 6. Differences from the design doc's "Design" section

1. **Upright timer is two stacked lines (`MM` over `SS`); on its side it is one line `M:SS`.** The doc says "digits as large as the screen allows". At 25 mm the Roboto Bold font-size is 25 / 0.711 = 35.2 mm and `M:SS` is 2.003 em = 70.4 mm wide, wider than a 6.1 inch screen (63.6 to 64.9 mm). Stacking is the only way to reach 25 mm upright.
2. **Ready state shows an outline-only ghost**, not dimmed digits. The ghost is just as large and shows where the digits will be and which way they will read, without hiding the picture while the athlete frames the shot.
3. **The red dot sits in the scrim's corner**, not beside the digits in the line. A dot in the line costs 0.24 em of the long axis and pushes `10:00` under 25 mm on the emulator geometry.
4. **The upload's progress lives in the sticky CTA, and the form is not opened on capture.** The doc opens the form "so the progress bar and error line are on screen", but the form sits below the whole leaderboard, so on a phone it would usually be off screen, which is the anti-goal "an upload running with nothing on screen saying so". Failure gets a one-tap `Try again`; `More options` shows the form with the error and the kept take.
5. **The recorder shows a context line** (`The 100 Club · Automatic`, plus a delete-after note when that is on). The one-tap path skips the form, so this is the only place the athlete sees where the take goes and that the video will be deleted.
6. **The check line is at the top of the opened week, not a footer**, and has a third state (`Adding up… x of y loaded`) and a "not counted" sub-line. A footer under 15 to 21 rows is off screen; the answer comes first, the detail after.
7. **Home row: the body opens the board and a video button opens `?record=1`.** The doc links the whole row to `?record=1`. Home is also where athletes check their progress, so a whole-row camera would cost a close tap every time they only want the board. The pill moves under the title.
8. **Lift tab lead: title `The 100 Club`, action word `Record`** (the doc only changes the link). `Open` before a camera opening reads wrong.
9. **App-only email hint in the form** (C3), so the first-time athlete knows the next take will be one tap.
10. **Week table: whole row is the toggle, chevron column, one week open at a time, 46 px rows, 44 px hit areas on the `weeks` chips.**
11. **Another athlete's video is three taps from the challenge page** (the doc: "nothing … more than two taps"). Uploads with their links are visible at two. Making it two would mean opening the current week automatically on every athlete tap, which costs the clean first view and loads results on a tap that did not ask for them.
12. **Quick-mode CTA label is `Record now`** on every board, instead of the board's own label (`Log this week's lifts`, `Upload your plank`). A button says `Record` only when the tap opens the recorder.
13. **Landscape UI** (system auto-rotate on; the activity is not locked): the readout does not turn and uses the line layout along the width, sized by the short axis (28.5 mm on a 6.1 in phone). The doc assumes a portrait UI.

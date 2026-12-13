# UX spec: one-tap record, glanceable timer, every athlete's weekly uploads

2026-12-13, revised after the design critique (`../notes-design-critique.md`). Design contract: `docs/superpowers/specs/2026-12-13-one-tap-record-timer-week-uploads-design.md`. Where this spec and the doc's "Design" section differ, this spec wins (the doc says the mockups win, within goals and non-goals). Every difference is listed in section 6 with its reason; section 7 answers each critique finding.

Frames (PNG at deviceScaleFactor 2, HTML beside each, rebuilt by `_src/gen.mjs` + `_src/shoot.mjs`; Roboto 400/500/700 inlined, the font Android renders; gen.mjs reads the woff2 files from a `fonts/` dir under its `S` path: copy them from `~/Library/Application Support/Google/DriveFS/Resources/roboto-{400,500,700}.woff2` and point `S` there before rerunning; the phone-size variants it writes to `S/measure` are measured with `DIR=<S>/measure node shoot.mjs`):
- 390x844: `R1`, `R2`..`R5` recorder, `C1`..`C3` challenge page, `W1`..`W5` week uploads, `H1-home-row`, `H1-lift-tab-link`.
- 360x734 (6.1 in WebView, emulator size): `R1b` (ready, delete-after on), `C4` (failed upload).
- 800x360 (6.1 in screen in landscape, system bars drawn): `R6` (status + gesture bar, WebView 800x312), `R7` (status + 3-button bar at the side, WebView 752x336, `10:00`).
- Phone-size measurements of the timer: `_src/measure-phones.txt` (gen.mjs writes the variants, shoot.mjs measures them).

Principles: clean first view, detail on request, few taps. While recording the timer beats the preview for space. A browser user sees nothing new except the week expander, which the doc makes visible to every viewer.

## 1. Recorder (`InAppRecorder`, app only)

### First view
- **R1 ready**: camera preview; the timer as a ghost at exactly the size, position and turn it will have while recording (outlined digits on a light scrim, the dot as an outline ring, so turn 0 and 180 look different); close (top left), switch camera (top right), red record button, `Tap to start recording.`; and, laid over the bottom of the preview, the context pill `The 100 Club · Automatic`.
- The existing safe-area insets stay: the bottom strip keeps `pb-[max(1.5rem,env(safe-area-inset-bottom))]` (so it is 140 px plus any inset above 24 px) and the top bar keeps `pt-[max(1rem,env(safe-area-inset-top))]`. The size formulas read the video area, so an inset shrinks the readout only through the container.
- **R2 to R5 recording**: the timer in solid white on a dark scrim, centred on the preview, as large as the screen allows; red dot in the scrim's leading corner; stop button; `Tap to stop. Your video uploads straight away.`
- The bottom strip is **140 px in both phases** (`p-6`, 64 px button, `gap-3`, one 16 px text line), so the readout does not move when recording starts. Measured: R1 and R2 timer box both y 141.4 to 562.6.

### One tap / two taps away
- One tap: start, stop, close, switch camera (ready only). Nothing else lives in the recorder.

### Layout of the timer
- **Upright or upside down (turn 0 / 180)**: two stacked lines, minutes over seconds, zero-padded: `01` over `12`; `10` over `00`. A single line cannot reach 25 mm on a 6.1 inch phone (section 6, item 1).
- **On its side (turn 90 / 270)**: one line `M:SS` (`1:42`, `10:00`) along the long axis.
- **Landscape UI** (system auto-rotate on, so Android turns the page; the activity is not orientation-locked): the controls move to a 112 px strip at the right of the video (close top, stop/record with the hint in the middle, flip bottom), the readout is not turned (`--turn: 0deg`) and is one line sized by the video area. R6, R7. Detected by `matchMedia('(orientation: landscape)')` on the recorder (the WebView's own aspect, not gravity).
- Only the timer turns; close, flip and record/stop stay where they are (doc rule). In landscape UI they sit in the strip.

### Timer CSS (exact)
The readout is a sibling of the `<video>`, inside a wrapper that is the video area and a size container. Class names in the mock HTML differ (`.video`, `.rd`, `.lstrip`); build with these.

```css
.recorder { position: fixed; inset: 0; display: flex; flex-direction: column; }
@media (orientation: landscape) { .recorder { flex-direction: row; } }
.recorder-video { position: relative; flex: 1; min-height: 0; min-width: 0; overflow: hidden; container-type: size; }
/* portrait: the existing bottom strip, fixed height */
.recorder-controls { height: calc(140px + max(0px, env(safe-area-inset-bottom) - 24px)); flex: none; }
/* landscape: 112 px strip at the right (plus env(safe-area-inset-right)), close / stop+hint / flip in a column */
@media (orientation: landscape) { .recorder-controls { height: auto; width: 112px; padding: 12px 8px; justify-content: space-between; } }

.recorder-timer {
  position: absolute; left: 50%; top: 50%;
  width: max-content; white-space: nowrap;
  transform: translate(-50%, -50%) rotate(var(--turn, 0deg)) scale(var(--fit, 1));
  transition: transform 180ms ease-out;
  font-family: Roboto, system-ui, sans-serif; font-weight: 700;
  font-variant-numeric: tabular-nums; letter-spacing: 0; line-height: .86; text-align: center;
  color: #fff;
  padding: .06em .14em .02em; border-radius: .12em;
  background: rgba(0, 0, 0, .6);      /* scrim */
  text-shadow: 0 0 .03em #000;        /* edge outline */
  pointer-events: none; z-index: 2;
}
/* each layout: a vw/vh fallback line first, for a WebView without container units */
.recorder-timer[data-layout="stack"] { font-size: 60vw; font-size: min(60cqw, calc((100cqh - 140px) / 1.8)); }
.recorder-timer[data-layout="line"]  { padding: .06em .08em .02em; font-size: 60vw; font-size: min(60cqw, calc((100cqh - 8px) / var(--run))); }
.recorder-timer[data-layout="land"]  { padding: .06em .08em .02em; font-size: 60vh; font-size: min(calc((100cqh - 16px) / .94), calc((100cqw - 16px) / var(--run))); }
.recorder-timer .ln { display: block; }
.recorder-timer .dot {
  position: absolute; top: .05em; left: .05em; width: .08em; height: .08em;
  border-radius: 50%; background: #ef4444; box-shadow: 0 0 0 .012em rgba(0, 0, 0, .7);
}
/* ready: a ghost at the same box */
.recorder-timer[data-phase="ready"] {
  background: rgba(0, 0, 0, .3); color: transparent; text-shadow: none;
  -webkit-text-stroke: max(3px, .014em) rgba(255, 255, 255, .95);
  filter: drop-shadow(0 0 2px rgba(0, 0, 0, .9));
}
.recorder-timer[data-phase="ready"] .dot { background: transparent; box-shadow: inset 0 0 0 max(2px, .012em) rgba(255, 255, 255, .95); }
.recorder-context {               /* ready only, over the bottom of the preview */
  position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%);
  width: max-content; max-width: calc(100% - 24px); z-index: 3;
  font: 600 13px/18px Roboto, system-ui, sans-serif; text-align: center;
  padding: 7px 12px; border-radius: 12px; background: rgba(0, 0, 0, .7); color: #fff;
}
@media (prefers-reduced-motion: reduce) { .recorder-timer { transition: none; } }
```

- `--turn`: `0deg`, `90deg` (left edge down), `180deg`, `-90deg` (right edge down); always `0deg` in landscape UI.
- `--run` (string width plus horizontal padding, in em): **2.17** for `M:SS`, **2.74** for `10:00`. Roboto Bold, measured in Chromium (`_src/measure.mjs`): digit 0.5737 em, colon 0.2822 em, so `M:SS` 2.003 em and `10:00` 2.577 em, plus 0.16 em padding. Stack height 2 x 0.86 + 0.08 = 1.80 em. The 140 px in the stack formula keeps the block clear of the 76 px top bar; the 8 px in the line formula is the margin at the ends (the turned strip passes between the corner buttons). Landscape line box height 0.94 em.
- **`--fit` (text zoom guard)**: in a layout effect on every size, turn or text change, read the readout's untransformed `offsetWidth`/`offsetHeight` and set `--fit = min(1, availW / offsetWidth, availH / offsetHeight)`, where (video area `W x H`) stack: `availW = 0.86 W`, `availH = H - 140`; line (turned, so the box's width runs down the screen): `availW = H - 8`, `availH = 0.57 W`; landscape: `availW = W - 16`, `availH = H - 16`. These are the formula's own limits, so `--fit` is 1 whenever the WebView honours the font-size and drops below 1 only when text zoom or a fallback font inflates the box. Nothing in `frontend/android` pins `textZoom`; whether the WebView follows the system font scale is unverified, so this is the proof step below, not an assumption.
- Contrast: 0.6 black over pure white leaves the backdrop at sRGB about 102; white digits 5.7:1 (critic measured 5.74:1).
- Geometry checked on every R frame by `_src/shoot.mjs` (transitions off): the timer box stays inside the frame and the video area, and overlaps none of close, flip, record, stop (all found on the page, so an empty hit list is a real result). R5 at 390x844: box y 31.8 to 672.3 of a 704 px video area.

### Glyph height (measured on the mock at each phone's WebView size, `_src/measure-phones.txt`)
Glyph = 0.711 x font-size (flat digits; round digits 0.721 plus overshoot). Unless a height cap binds, font-size = 60 % of the CSS width, so the glyph is 0.711 x 0.60 = **0.4266 of the physical screen width** whatever the CSS px width. Physical width = diagonal x 9 / sqrt(81 + r^2) for aspect 9:r.

Portrait UI (140 px strip):

| Phone, WebView (CSS px) | Physical width | font-size | Upright `01`/`12` | Side `1:42` | Side `10:00` |
|---|---|---|---|---|---|
| 6.1 in 20:9, 360x708 (3-button nav) | 6.1 x 9 / 21.93 = 2.503 in = **63.6 mm** | 216 px | 153.6 px x 63.6 / 360 = **27.1 mm** | **27.1 mm** | 204.4 px font, **25.7 mm** |
| 6.1 in 20:9, 360x734 (emulator) | 63.6 mm | 216 px | 27.1 mm | 27.1 mm | 26.9 mm |
| 6.1 in 20:9, display size large, 320x652 | 63.6 mm | 192 px | 27.1 mm | 27.1 mm | 26.0 mm |
| 6.1 in 19.5:9, 360x714 | 6.1 x 9 / 21.48 = 64.9 mm | 216 px | 27.7 mm | 27.7 mm | 26.5 mm |
| 6.7 in 20:9, 412x849 | 6.7 x 9 / 21.93 = 69.8 mm | 247.2 px | 29.8 mm | 29.8 mm | 29.8 mm |
| 6.7 in 19.5:9, 412x826 | 6.7 x 9 / 21.48 = 71.3 mm | 247.2 px | **30.4 mm** | 30.4 mm | 30.4 mm |

Landscape UI (112 px side strip; mm per CSS px = physical long side / CSS long side: 6.1 in 20:9 is 141.3 mm over 800 px, 6.7 in 20:9 is 155.2 mm over 915.6 px):

| 6.1 in, WebView | Video area | `1:42` | `10:00` |
|---|---|---|---|
| status + gesture bar, 800x312 (R6) | 688x312 | font min(296 / .94 = 314.9, 672 / 2.17 = 309.7) = 309.7, glyph 220.2 px = **38.9 mm** | 245.3 px font, **30.8 mm** |
| status + 3-button bar at the side, 752x336 (R7) | 640x336 | 287.6 px font, 36.1 mm | 227.7 px font, **28.6 mm** |
| no bars, 800x360 | 688x360 | 38.9 mm | 30.8 mm |
| 6.7 in, status + gesture bar, 915x364 | 803x364 | 43.7 mm | 34.6 mm |

When the caps bind (portrait, WebView height `V`, video area `H = V - 140`, width `W`):
- Stack caps if `V < 1.08 W + 280` (360 wide: V < 669). No phone above.
- Line `M:SS` caps if `V < 1.302 W + 148` (360 wide: V < 617). No phone above.
- Line `10:00` caps if `V < 1.644 W + 148` (360 wide: V < 740), which is why it is 25.7 to 26.9 mm on the 6.1 in rows. It stays at or above 25 mm while `V >= 693` at 360 wide (font-size 199 px). A shorter WebView at 360 wide would show the auto-stop value under 25 mm; none of the measured phones is that short. `10:00` is on screen only at the 10-minute auto-stop (`MAX_RECORDING_MS`); `9:59` is `M:SS`.
- Not measured on a real phone: Tom's and Jess's WebView heights, the system bar sizes (Android defaults assumed), and the turn direction.

### Turn from gravity
- New pure function in `lib/inAppRecorder.ts`, `readoutTurn(g: Gravity): 0 | 90 | 180 | 270 | null`, same dominance rule and flat threshold (`FLAT_BELOW = 4.9`) as `rotationFromGravity`, independent of camera facing:
  - `max(|x|, |y|) < 4.9` -> `null` (flat: keep the last turn)
  - `|y| >= |x|`: `y > 0` -> 0, else 180
  - else `x > 0` (left edge down, as `leftEdgeDown` in `rotationFromGravity`) -> 90, else 270
- 90 -> `rotate(90deg)`, 270 -> `rotate(-90deg)`. R3 reads upright turned 90 degrees counter-clockwise (left edge down), R4 clockwise. **Sign unproven on a phone**: if the first sideways take shows the digits upside down, swap 90 and 270.
- The turn changes only after the new value has held for **400 ms**, then a 180 ms rotate (none under reduced motion). In landscape UI the turn is ignored.
- The live listener runs from open to close, separate from the per-take samples that feed `video_rotation`.

### States
| State | Timer | Controls |
|---|---|---|
| starting (camera opening) | ghost, current turn | record disabled, `Tap to start recording.` |
| ready | ghost `00`/`00` (stack) or `0:00` (line, land), ring dot | record, hint, context pill |
| recording | solid, red dot, ticks every 250 ms | stop, `Tap to stop. Your video uploads straight away.` |
| phone flat on its back | keeps the last turn | unchanged |
| **no motion events** (`devicemotion` never fires, or no permission) | starts and stays at turn 0, stack layout; sideways digits if the phone is on its side. The take still records. | unchanged |
| landscape UI, ready | ghost `0:00` in the `land` box; the context pill sits over its lower edge (pill on top) | side strip: close, record + `Tap to start recording.`, flip (not mocked; same strip as R6 with the record button) |
| landscape UI, recording | `land` layout, turn 0 | side strip (R6, R7) |
| error | hidden | existing error text + `Use the camera app` |

In ready with the phone on its side, the turned ghost's lower end runs behind the context pill (the pill is on top); the ghost still shows position and turn. Recording removes the pill.

### Copy
- `Tap to start recording.`, `Tap to stop. Your video uploads straight away.` (existing).
- Context pill (ready, only when the opener passes it): line 1 `{challenge.title} · {lift}` (`Automatic` for `AUTO_LIFT_TYPE`, else the lift type); when delete-after is on, line 2 `Video deleted after analysis` (R1b: two lines at 360 wide, nothing moves). Feeds: `challenge.title`, `liftType`, `deleteAfter` in `ChallengeDetail`. `VideoCaptureInput` and `PromptList` pass nothing, so their recorder shows no pill.
- Screen reader: visually hidden `role="timer"` span with `M:SS`; the big readout is `aria-hidden`.

### Test ids
- `recorder-timer` (new, fixed): `data-phase="ready|recording"`, `data-turn="0|90|180|270"`, `data-layout="stack|line|land"`.
- `recorder-clock` (kept): now the visually hidden `M:SS`, in every phase.
- `recorder-context` (new): the pill.
- Kept: `in-app-recorder`, `recorder-cancel`, `recorder-flip`, `recorder-record`, `recorder-stop`, `recorder-error`, `recorder-use-camera-app`.

### Touch targets
Close and flip 44x44, record/stop 64x64 (unchanged), also in the landscape strip. The timer and pill have `pointer-events: none`.

### Proof steps on the emulator (build phase; the design has nothing to run)
Recipe `docs/sessions/2026-12-05-in-app-recorder/README.md`:
1. Portrait, gravity injected for each side: screenshot R2/R3/R4-equivalents; `data-turn` matches.
2. **Auto-rotate on** (`adb shell settings put system accelerometer_rotation 1`, emulator turned): screenshot shows the side strip, `data-layout="land"`, readout box inside the video area and clear of the strip.
3. **Font scale 1.3** (`adb shell settings put system font_scale 1.3`, restart the app): readout not clipped in all three layouts; record whether `--fit` dropped below 1 (that answers whether the WebView follows the system scale).
4. **No motion events** (no injected sensor data): readout at turn 0, stack, take records.

## 2. Challenge page (`ChallengeDetail`)

### Ready rule (one place)
```
canQuickRecord = canRecordInApp()
  && (challenge.status === "upcoming" || challenge.status === "ongoing")   // the check that shows the sticky CTA today (ChallengeDetail.tsx:1395)
  && emailReady                                // below
  && (liftType === AUTO_LIFT_TYPE || (allowedFormIds.length === 1 && isBodyweightLift(liftType)))
emailReady = email.trim() === getEmail()       // the remembered address
  || isValidEmail(email.trim())                // same validity as the form's type="email":
                                               // an <input type="email"> with that value, checkValidity()
```
- Feeds: `email` (state seeded from `getEmail()`), `liftType` (seeded to Automatic when `autoOffered`), `allowedFormIds` (the seeding effect's list, lifted to a memo), `challenge.status`.
- A half-typed address (`tom@`) keeps the CTA in form mode; a multi-type board without Automatic keeps it in form mode (the default type is one the athlete never picked; not reachable in prod today).

### Quick take (explicit state)
`quickTake: "idle" | "uploading" | "failed"`, plus `quickError: string | null`.
- Set to `uploading` only when the recorder was opened by `Record now` or `?record=1` and returns a file; that path calls `startUpload(file, { fromCapture: true })`.
- `startUpload` reports how it ended (`"ok" | "invalid" | "failed"`): `ok` -> `idle`; `failed` (the catch block: server or network) -> `failed` with `quickError` = short reason; `invalid` (a validation message such as "Please select a video file" or "Enter your email address…") -> `idle` and the form opens with that message, because the form takes over.
- `More options` while `failed` -> the form opens with the kept file and the full error, `quickTake` -> `idle`.
- Form uploads never touch `quickTake`.
- Short reason: no `err.response` -> `no connection`; 413 -> `video too large`; otherwise the server's `error` text cut to 60 characters, or `server error`.

### CTA mode (feeds, in order)
```
if (!canRecordInApp())             -> today's CTA, unchanged (label, icon, action, markup)
else if (quickTake === "uploading") -> "uploading"   (isUploading, uploadProgress)
else if (quickTake === "failed" && selectedFile) -> "retry"   (quickError)
else if (canQuickRecord)            -> "record"
else                                -> "form" (today's label and action)
```
`failed` with no `selectedFile` (after a reload) falls back to `record`/`form`.

### First view (C1, app, ready)
- Page unchanged above the fold. The mobile sticky CTA is two buttons in one row: **`Record now`** (primary `#2f7bf6`, flex 1, 56 px, white record dot) and **`More options`** (124 px wide, 56 px, fill `rgba(255,255,255,.06)`, border `rgba(255,255,255,.16)`).
- The header CTA (from `sm` up) becomes `Record now` with the same action and `More options` beside it as a text button.

### One tap away
- `Record now` -> recorder (R1).
- `More options` -> the full form opens and scrolls into view (video, lift type, delete-after, email), as today's CTA does.

### Two taps away
- Recording started. The form's own `Record now` (`record-in-app`) still works.

### While a quick take uploads (C2)
- After stop the recorder closes and the form is **not** opened (it sits below the whole leaderboard, off screen).
- The sticky row becomes one 56 px progress bar: track `rgba(47,123,246,.22)`, border `rgba(47,123,246,.45)`, fill `#2f7bf6` at `uploadProgress` %, label `Uploading {n}% · keep this page open`; at 100: `Finishing up…`. `More options` hidden. The header CTA shows the same label, disabled.
- **At every width in the app**: while `quickTake !== "idle"` the sticky container drops its `sm:hidden`, so progress and retry stay fixed on screen on a tablet or a landscape page (the header button scrolls away).
- Success: the existing toast, the hero's `This week's uploads` gains the row (via `fetchVideos`), the CTA returns to `Record now`.
- The existing leave warning applies (no change).

### Failed (C4, 360 wide)
- Above the buttons, amber `#fcd34d` with a warning icon: `Upload failed · {reason}.` then in white 75 % `Your take is kept.` (`role="alert"`). One line at 360 wide for the short reasons above; it may wrap to two for a server message.
- Buttons: `Try again` (refresh icon, primary blue with amber border `rgba(252,211,77,.6)`) re-runs `startUpload(selectedFile, { fromCapture: true })`; `More options` opens the form with the error and the kept take.
- The sticky backdrop is solid for the top 78 % in this mode so the line never sits over page text.

### Not ready (C3)
- The label stays today's (`ctaLabelFor`, e.g. `Log this week's lifts`, upload icon), one full-width button; the tap opens the form. A button says `Record` only when the tap opens the recorder.
- App only, email not ready: a blue helper under the email field, `Add your email once. After that, Record now opens the camera in one tap.`

### `?record=1` (Home and Lift tab)
- `recordFromLink = useRef(searchParams.get("record") === "1")`.
- The lift-type seeding effect sets a `seeded` flag at its end **whenever `challenge` is non-null**, including when `challenge.categories` is missing (today the body is inside `if (challenge?.categories)`).
- Effect on `[challenge, seeded, liftType, autoOffered, email]`: return unless `challenge && seeded && recordFromLink.current`. Then `recordFromLink.current = false`; remove `record` from the URL with a **replace** navigation (other params kept); if `challenge.status` is neither `upcoming` nor `ongoing`, do nothing more; else if `canQuickRecord` open the recorder (quick path), otherwise `openUpload()`.
- Closing the recorder leaves the athlete on the board. Back from a video remounts the page without `?record=1`, so the camera does not reopen.
- `autoOffered` is set from the same `GET /competitions/<id>` response, immediately before `setChallenge` (ChallengeDetail.tsx:552-559), so once `challenge` is non-null and `seeded` is true, `autoOffered` and the seeded `liftType` are final; nothing else needs to be waited for. The email comes from `getEmail()` at mount.
- `?upload=1` is unchanged.

### Browser
`canRecordInApp()` is false, so the first branch of the CTA mode applies: label, header and sticky markup, form and its camera `Record now` are today's, whatever `isUploading` and `uploadError` are.

### Copy
`Record now`, `More options`, `Uploading {n}% · keep this page open`, `Finishing up…`, `Upload failed · {reason}.`, `Your take is kept.`, `Try again`, reasons `no connection` / `video too large` / `server error`, `Add your email once. After that, Record now opens the camera in one tap.`; existing strings otherwise.

### Test ids
- `upload-more-options` (new, fixed).
- `mobile-upload-cta` (kept, sticky container).
- `mobile-upload-cta-button` (new): the primary sticky button, `data-mode="record|form|uploading|retry"`.
- `header-upload-cta` (new): header button, same `data-mode`.
- `quick-upload-progress` (new, `role="progressbar"`, `aria-valuenow`), `quick-upload-retry` (new), `quick-upload-error` (new), `quick-record-email-hint` (new).

### Jest the builders must add
1. `?record=1` on a club board with a stored email opens the recorder, not the form (wait for the seeded lift type), and the URL loses `record`.
2. Remount at the resulting URL: the recorder does not open. An ended challenge with `?record=1`: neither recorder nor form.
3. `canRecordInApp()` false: the sticky and header CTA markup equals today's while `isUploading` is true and while `uploadError` is set.
4. App, form open, email typed as `tom@`: CTA in `form` mode; with the remembered email: `record`.
5. App, multi-type board without Automatic: `form` mode.
6. Quick take fails: `retry` mode with the reason; `More options` opens the form with the kept file; a validation stop never shows `retry`.

### Touch targets
Sticky buttons 56 px tall; `More options` 124 px wide.

## 3. Weekly uploads for every athlete (`ConsistencyWeekTable`)

### First view (W1, live board)
- Tap an athlete's `· weeks ▾` chip (podium) or `Weeks` pill (table row). The week table shows Week, Quota, Lifts, Met, Bonuses, Points, the type line under each week (today's), and a chevron column.
- **On a live board the live week's panel opens with the athlete** (W1, W4, W5). It is the last row, so nothing above it moves. Rows and links render at once from `attempts`; counts load through the shared loader, 4 at a time, for that week only (21 requests for the busiest live week today, caleb). This is the same as the viewer's own uploads in the hero: one tap to the list, one tap to a video. Past weeks stay closed; on an ended board nothing opens.
- One week open per table (accordion): opening a past week closes the live one (W2).
- A week is expandable when it has uploads on the page **or** the board counts it above zero. A week with neither has no chevron and no click (W5, amanda's weeks 1 to 5).
- Semantics: the `<tr>` stays a table row with a click handler (pointer convenience). The control is the chevron cell's `<button>` (`aria-expanded`, `aria-controls="week-uploads-{index}"`, `aria-label="Uploads in week {n}"`), 44x44 (measured in W1), set into a 34 px column with `margin: 0 -5px`. Row height 46 px.

### The panel (`week-uploads`)
1. **Check line first**:
   - `loading`: muted, spinner, `Adding up… {loaded} of {total} loaded`; sub-line `{k} still analysing` when it applies. An analysing row counts as loaded (its status is known; the board leaves it out too).
   - `unknown`: muted, warning icon, `Can't compare yet`, sub-line `{k} couldn't load`, and a `Try again` button (44 px tall, refresh icon) that clears those rows' cached outcomes and re-requests only them (W5).
   - `same`: green `#86efac`, check icon, `Uploads add up to {N}, same as the board`.
   - `differs`: amber `#fcd34d`, warning icon, `Board says {M}, uploads add up to {N}`; sub-line `{k} upload(s) not counted here: {status words}` when it applies. Shown only after the leaderboard has been **refetched once** for this opening and still differs (W3); until then the line stays `loading`.
   - A week the board counts with no uploads on the page: `differs` straight away, `Board says {M}, uploads add up to 0`, sub-line `No uploads with a video on this page for this week`.
   - Equality at displayed precision: `formatScoreValue(sum, "consistency") === formatScoreValue(week.lifts, "consistency")`.
2. **Day groups**, newest day first, rows newest first, using the hero's row (one shared `UploadRow`). Row: 40 px type-coloured chip, lift type, plank seconds for planks, local time in the challenge's zone, right side `+{lifts}` (green) or the status word, an arrow when it links.
   - In this panel (`deletedStyle="plain"`): a deleted video keeps its count, shows a `VideoOff` icon in the chip and ` · video deleted` after the time, and is **not** a link. The hero keeps the default (`deletedStyle="link"`): its output and tests do not change.
- No Retry / Re-analyse per row (non-goal; those stay on the viewer's own uploads in the hero).

### Data (all already on the page)
- Week rows: `row.weeks[]` (`index, quota, lifts, met, bonuses, points, by_type, plank_seconds, pending, start`) from `GET /competitions/<id>/leaderboard`. Live-week bonus cell: today's amber `{types} · locks Sun` (W4 shows caleb's: `Situp, Pushup, Squat, Plank · locks Sun`).
- Upload rows: `attempts` from `GET /competitions/<id>/lifts` (`id, participant_id, lift_type, created_at, video_deleted, video_url`), filtered to the athlete and `(video_url || video_deleted)`, bucketed with `attemptWeek(created_at, block.rules)`.
- Count and plank seconds: `attemptLifts(report, rules)` and the report's seconds, from `getLiftingResult(id)` through the page's `loadResults` (concurrency 4) into `resultOutcomes`; reopening is instant. Never raw reps: `attemptLifts` applies the half credit for sloppy situps, which is why Toka's 155 raw situp reps are 151.5 on the board.
- Status: `uploadStatus(outcome, lifts, …)`, `action` ignored. Link: `/challenges/${id}/participants/${row.user_id}/video/${attempt.id}`. Sum: the `attemptLifts` values of `counted` rows.

### States
collapsed; live week auto-opened; loading; analysing; unknown (couldn't load, Try again); same; differs (after one refetch); board-counted-but-no-uploads; deleted videos; week with nothing (no chevron); ended board (nothing auto-opens, no `NOW`).

### Mockup data
W1 to W3 are Toka (week 6: 15 uploads, board 261.5; W2 opens week 5: 15 uploads, board 330), W4 is caleb's live week (21 uploads, all with deleted videos in the live data, his real amber bonus cell), W5 is amanda (weeks 1 to 5 empty, week 6: 8 uploads). Times, lift types and deleted flags are real (`lifts-before.json`, America/New_York). **Per-upload counts are illustrative** (the saved data has no results): each type's real weekly total is split across its uploads. W3's `pick lift type`, W4's analysing/loading rows and W5's two `couldn't load` rows are illustrative states. The critic fetched Toka's week-6 results from prod: planks 33 and pushups 77 match the board, situps 155 raw against 151.5 (consistent with half credit). **Build proof: a real week shows the green line.**

### Test ids
- `week-uploads` (new, fixed), with `id="week-uploads-{index}"`.
- `week-toggle-{index}` (new): the chevron button.
- `week-check-{index}` (new): `data-state="loading|unknown|same|differs"`.
- `week-retry-{index}` (new): the `Try again` button.
- `week-upload-{attemptId}` (new): a row, `data-status`, `data-link="false"` when deleted.
- Kept: `week-table`, `week-row-{index}`, `week-types-{index}`, `week-bonus-{index}`; the hero keeps `consistency-uploads`, `consistency-uploads-toggle`, `consistency-uploads-refresh`, `consistency-upload-{id}`, `consistency-upload-action-{id}`, `consistency-upload-day` (the shared row takes a test-id prefix).

### Touch targets
- Week rows 46 px, chevron button 44x44, upload rows at least 52 px, `Try again` 44 px tall (104 px wide in W5).
- Podium `· weeks` chips: 24 px tall with a `::before` extending 10 px above and below, and **20 px between wrapped rows**, so the 44 px hit areas meet without overlapping (W1: rows at y 142 to 166 and 186 to 210, hit areas 132 to 176 and 176 to 220).
- Table-row `Weeks` pill (about 22 px): `::before` extending **12 px** above and below, 46 px.
- Day headings in the panel 11 px (the hero's stay as they are).

## 4. Home and Lift tab (app only)

Shown only when `canRecordInApp()` and `getEmail()` is stored. Home and the Lift tab cannot know whether Automatic is on or whether the challenge is open, so `?record=1` can still land on the form (or on the board, if uploads are closed); the challenge page decides (section 2).

### Home (H1-home-row)
- The club to-do row has two targets, like the single-lift rows: the title area links to `/challenges/<id>` (the board), and a 44x44 accent button with a video icon links to `/challenges/<id>?record=1` (`aria-label="Record for The 100 Club"`).
- The progress pill sits under the title (as `ActionRow` does), which also fixes today's truncation to `The 10…`.
- The title link stretches to the row's height (66 px inside the 68 px row, measured), full width up to the button.
- Without a stored email, or in a browser: unchanged (whole row is one link with the arrow).
- Feeds: `prompt.to`, `prompt.pill` (`consistencyPill`), `canRecordInApp()`, `getEmail()`.
- Test ids: `home-club-open-{id}`, `home-club-record-{id}` (new).

### Lift tab (H1-lift-tab-link)
- The lead row: video icon, title `The 100 Club`, trailing word `Record`, links to `/challenges/<id>?record=1`. Use `RowCard`'s existing `trailing` prop; `HubLink` gains an optional `trailing?: string` that `HubPage` passes through.
- Without a stored email, or in a browser: unchanged (`The 100 Club · Log this week's lifts`, `Open`).
- Test id: `lift-club-record` (new).

## 5. Tap counts (app, email remembered, Automatic on, live board)

Scrolling is not counted. "Another athlete" is any podium or board athlete.

| To | From the challenge page | From Home |
|---|---|---|
| Recorder open | **1** (`Record now`) | **1** (club row's video button) |
| Recording started | **2** | **2** |
| Full upload form | **1** (`More options`) | **2** (row body, `More options`) |
| Another athlete's totals for a week | **0** for the live week (their board row) / **1** for any week (chip or `Weeks` pill) | **1** / **2** |
| Another athlete's uploads for a week | **1** for the live week (opens with the athlete) / **2** for a past week (chip, chevron) | **2** / **3** |
| One of their videos | **2** for the live week (chip, upload row) / **3** for a past week | **3** / **4** |
| Their featured clip (exists today) | **1** (podium card or the row's `Clip` link, `resolveClipHref`) | **2** |

Browser (unchanged): form 1 tap, camera via the form's `Record now` 2 taps.

The doc's limit (nothing more than two taps from the challenge page) holds for everything in the live week. A video in a **past** week is three; on an ended board every week is a past week. Listed in section 6.

## 6. Differences from the design doc's "Design" section

1. **Upright timer is two stacked lines (`MM` over `SS`); on its side one line `M:SS`.** At 25 mm the Roboto Bold font-size is 25 / 0.711 = 35.2 mm and `M:SS` is 2.003 em = 70.4 mm wide, wider than a 6.1 inch screen (63.6 to 64.9 mm).
2. **Ready state is a ghost** (outlined digits, light scrim, ring dot), not dimmed digits, at the exact recording box. It shows position and turn without hiding the athlete while framing.
3. **The red dot sits in the scrim's corner**, not beside the digits: inline it costs 0.24 em of the long axis, which pushes `10:00` on its side under 25 mm.
4. **Upload progress lives in the sticky CTA (fixed at every width in the app); the form is not opened on capture.** The form sits below the leaderboard, off screen. Failure shows the reason and `Try again` in place (C4).
5. **The recorder shows a context pill** over the preview (`The 100 Club · Automatic`, plus `Video deleted after analysis`). The one-tap path skips the form, so this is the only place the athlete sees where the take goes.
6. **The check line is at the top of the opened week, with four states** (`loading`, `unknown` with Try again, `same`, `differs` after one board refetch) and a "not counted" sub-line. A footer under 15 to 21 rows is off screen.
7. **Home row: body opens the board, a video button opens `?record=1`**, and only with a stored email. The doc links the whole row to `?record=1`; Home is also where athletes check progress.
8. **Lift tab lead: title `The 100 Club`, trailing `Record`**, only with a stored email.
9. **App-only email hint** in the form (C3).
10. **Week table**: the chevron button is the control (44x44), one week open at a time, 46 px rows, 44 px hit areas on chips and pills, empty weeks not expandable.
11. **The live week opens with the athlete on a live board**, so their live-week uploads are 1 tap and a video 2. A video in a past week (or on an ended board) is **3 taps**, over the doc's two. Opening every week, or a past week by default, would bury the table the athlete tapped for; the live week is the one being debugged.
12. **Quick-mode CTA label is `Record now`** on every board instead of the board's own label.
13. **Landscape UI** (auto-rotate on; the activity is not locked): controls move to a 112 px side strip and the readout stays unturned in one line, 28.6 mm or more on a 6.1 in phone with system bars (R6, R7). The doc assumes a portrait UI. Not chosen: locking the app to portrait in the manifest (app-wide: every page and the video player lose landscape, and it needs an APK rebuild to change).
14. **Ready rule is stricter than the doc's** ("stored email and Automatic"): the email must be the remembered one or valid, and a non-Automatic board must have a single bodyweight type.
15. **`?record=1` is consumed with a replace navigation** and decided only after the lift type is seeded (the doc says only "opens the recorder").

## 7. Critique outcomes

| Id | Severity | What I did |
|---|---|---|
| D1 | major | Changed. Landscape UI puts close, stop/record and flip in a 112 px side strip; readout sized by the video area. Measured on R6/R7 and variants: 6.1 in with status + gesture bar 38.9 mm (`1:42`) / 30.8 mm (`10:00`); with status + 3-button bar 36.1 / 28.6 mm; 6.7 in 43.7 / 34.6 mm. No overlap (buttons are outside the video area; shooter found all three). Emulator screenshot with auto-rotate on is proof step 2 (no component exists to screenshot at design time). Manifest lock considered and rejected (section 6, item 13). |
| D2 | major | Changed. On a live board the live week opens with the athlete (W1, W4, W5): uploads 1 tap, a video 2. Past weeks stay at 3 (section 6, item 11). Featured clip (1 tap) added to the tap table. Worst case read on the PNG: caleb's 21 rows (W4) start under the table; nothing above moves. |
| D3 | major | Changed. `seeded` flag set whenever `challenge` is non-null; decision effect depends on `challenge, seeded, liftType, autoOffered, email`; `record` removed by replace navigation; uploads-open guard; Jest 1 and 2. |
| D4 | major | Changed. Explicit `quickTake` state; `startUpload` reports `ok/invalid/failed`; CTA mode list starts with `!canRecordInApp()` -> today's CTA; Jest 3 and 6. |
| D5 | major | Changed. Email must equal `getEmail()` or pass `type="email"` validity; non-Automatic boards need a single bodyweight type; Jest 4 and 5. |
| D6 | minor | Changed. Thresholds restated for the 140 px strip (mock strip now 140 px too); end margin 8 px and line padding 0.08 em (`--run` 2.17 / 2.74). `10:00` measured 25.7 mm at 360x708 (was 24.3), 26.0 at 320x652 (was 24.5); it stays at or above 25 mm while the WebView is at least 693 px tall at 360 wide. |
| D7 | minor | Changed. Strip 140 px in both phases, context as a pill over the preview: R1 and R2 boxes identical (y 141.4 to 562.6). Ghost dot is a ring; ghost on a 0.3 scrim with a 3 px stroke (R1 reads over white). R1b mocks the delete-after line at 360 wide: two lines, nothing moves. |
| D8 | minor | Changed. `vw`/`vh` fallback line before each container-unit rule; `--fit` scale guard; emulator proof step 3 at font scale 1.3. |
| D9 | minor | Changed. "No motion events" row in States; proof step 4. |
| D10 | minor | Changed. C4 mocks the failed CTA at 360 wide with the reason line; falls back to `Record now` when no take is held. |
| D11 | minor | Changed. While a quick take is in flight or failed, the sticky container shows at every width in the app. |
| D12 | minor | Changed. Fourth state `unknown` (`Can't compare yet · {k} couldn't load`, 44 px `Try again`, W5); one leaderboard refetch before amber; board-counted week with no uploads opens and says `uploads add up to 0`; green line on a real week is a build proof. |
| D13 | minor | Changed. `UploadRow` takes `deletedStyle`, default `link` (hero unchanged), the panel passes `plain`. |
| D14 | minor | Changed. 20 px row gap between wrapped chips (hit areas meet at y 176, measured), 12 px extension on the `Weeks` pill. |
| D15 | minor | Changed. `<tr>` stays a row; the chevron `<button>` is the control, 44x44 measured. |
| D16 | minor | Changed. Panel day headings 11 px. |
| D17 | minor | Changed. W4 bonus cell is caleb's real amber `Situp, Pushup, Squat, Plank · locks Sun`; W5 mocks empty weeks; Home title link stretched (66 px in a 68 px row); `RowCard` `trailing` + `HubLink.trailing`; Home and Lift record affordances only with a stored email, and the spec says they can still land on the form. |

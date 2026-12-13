# u1 build notes: recorder timer readable at a glance, turning with the phone

**Heads-up first: two existing tests under "which way is up" were edited, against the brief's "unchanged".**
`stops listening when the take ends and when the recorder closes` and `stops listening on unmount even before
the recorder reports it has stopped` asserted *zero* devicemotion handlers after mount and compared added vs.
removed handler lists by identity. The live gravity listener the brief requires runs from open, on
`window.addEventListener("devicemotion")`, so a zero-at-mount assertion cannot hold. Hiding the live listener
from the spy (calling `EventTarget.prototype.addEventListener` directly, or `window.ondevicemotion`) would have
kept them byte-identical but only by dodging the guard, so I did not. The edit picks out the per-take handler
as "the one added by the record click" and keeps every guarantee for it: exactly one per-take handler per take,
removed on stop (while the live one stays), on cancel, and on unmount before onstop; and now additionally the
live one is removed on unmount. The other four "which way is up" tests (median over the take only, back camera
270, null axes, unknown/rotated screen) are byte-identical and green.

## Commits (branch feat/delete-video-after-analysis, not pushed)
- `6587992` feat(recorder): readout turn from gravity and timer text helpers
- `222f4f4` feat(recorder): timer readable at a glance that turns with the phone
- `71e836f` fix(recorder): show a camera error over the preview in landscape UI (also makes the turn table's
  upright row non-vacuous: each row first turns the readout away, then back)

## Follow-up after review (supersedes counts below where they differ)
- Tests: 36 new; full suite rerun after `71e836f`: 1158/1158 passed (baseline 1122/1122); tsc rerun, 43 = 43,
  diff empty.
- Mutation round 2 (`build-u1/harness/muts2.json`, `muts3.json`), all failed when broken: the two rewritten
  listener tests each fail when their `stopMotion()` is deleted (in onstop; in the unmount cleanup); the
  upright turn row fails with the live listener deleted (it passed vacuously before the fix); the landscape
  error test fails when the error overlay is removed. Total 25/25.
- Camera error render (`build-u1/harness/err.mjs`, `build-u1/error-*.png`): portrait unchanged; at 800x312 the
  error first rendered inside the 112 px strip (message 180 px tall, flip pushed off screen), so it now sits
  over the empty preview (message 602x20, button 164x36) and the strip keeps close and flip. Departure 6 below.
- Class names: `.recorder` is unique in src; `.dot` and `.ln` are only styled under `.recorder-timer`.
- Trailer is `Co-Authored-By: Claude Opus 5.5` (the session's attribution reminder), not the "Claude Fable 5.2"
  line in the computed task text.

## What changed
- `frontend/src/lib/inAppRecorder.ts`: `ReadoutTurn`, `TURN_HOLD_MS = 400`, `readoutTurn(g)` (same `FLAT_BELOW`
  and |y|-wins dominance as `rotationFromGravity`, facing-independent, `x > 0` = left edge down = 90),
  `readoutClock` (`M:SS`), `readoutLines` (`MM`,`SS`), `readoutRun` (2.17 / 2.74 em for `10:00`),
  `readoutFit(layout, area, box)` (spec's `--fit` limits; 1 when nothing measured; clamped to >= 0 so it never
  flips the box).
- `frontend/src/components/InAppRecorder.tsx`:
  - `useReadoutTurn`: one mount effect adds a live devicemotion listener; a new turn commits only after a
    400 ms `setTimeout`; the same candidate does not restart the wait, a different one does; a reading equal to
    the current turn **or a flat reading cancels a pending change** (choice: the new value has not held);
    flat/no reading keeps the last turn; starts at 0. Cleanup removes the listener and clears the pending timer.
    It never touches `gravityRef`, which still only fills between record and stop.
  - `useLandscapeUI`: `matchMedia('(orientation: landscape)')`, guarded when matchMedia is absent; listener
    removed on unmount.
  - Markup: `.recorder` root with `data-orientation`, `.recorder-video` size container holding the `<video>`
    (mirroring stays on the video only), the readout `recorder-timer` (`data-phase=ready|recording`,
    `data-turn`, `data-layout=stack|line|land`, `aria-hidden`, `--turn`/`--run` inline, `--fit` set in a layout
    effect), `recorder-clock` = visually hidden `role="timer"` `M:SS` in every phase, optional `recorder-context`
    pill (new optional prop `context?: { title, lift, note? }`, shown while starting/ready). Portrait keeps the
    top bar + 140 px bottom strip with its safe-area padding; landscape puts close / record+hint / flip in a
    112 px right strip (`recorder-controls`). Buttons are never inside the readout and carry no transform.
- `frontend/src/index.css`: the spec's CSS block, verbatim values, under `.recorder*` class names.

## Tests (35 new; full suite 1157/1157, baseline 1122/1122)
- lib: readoutTurn table (4 edges), camera independence vs rotationFromGravity, flat incl. the 4.9 boundary,
  45 degree boundary both sides; readout text 0 / 999 ms / 1:42 / 9:59 / 10:00; readoutFit.
- component: ghost 00/00 + sr clock; recording 01/42 then 10:00 at the auto-stop (fake timers); side 9:59 ->
  10:00 run 2.17 -> 2.74; rendered `data-turn` / `data-layout` / `--turn` for all four edges; ghost turns
  before recording; 399 vs 400 ms; flip-flop; different-candidate restart; flat keeps / cancels; no motion
  events -> 0 stack and the take records; buttons do not turn; hidden on camera error; live listener + pending
  timer removed on every way out (ready, after capture, error, pending turn); landscape: land / turn 0 / strip
  holds all three buttons, follows the page back to portrait, removes its media listener; context pill.
- surfaces (browser pinned): the stub recorder now registers a devicemotion listener and a `recorder-timer`
  like the real one does on open; new test: in a browser, after clicking both surfaces' Record now, there is no
  readout and no devicemotion listener at all.

## Mutation checks (21/21 failed when broken; harness `build-u1/harness/mutate.py` + `muts.json`)
Each: replace one anchor (anchor asserted unique, file re-read to confirm the change), run the named test with
--runInBand, restore from the in-memory original, re-read to confirm; shasum of all three source files checked
OK after the run. Guards: |y| wins at 45; left edge = 90 any camera; flat threshold; 10:00 run; zero-padded
minutes; fit never negative; line fit limits; hold 400; same candidate no restart; different candidate
restarts; flat cancels pending; flat keeps last; live listener removed; pending timer cleared; 270 -> -90deg;
sideways is one line; landscape turn 0; landscape listener removed; pill only before recording; readout hidden
on error; browser never mounts the recorder (VideoCaptureInput `recorderOpen` init true).
Not done: the advisor's "push a live reading into gravityRef" canary. The live hook cannot reach `gravityRef`
(it closes over its own locals), so the mutation is not expressible without restructuring; and a hand-worked
variant (per-take listener from open, no reset) still yields 90 on the existing median test, so that test
would not have caught it anyway. The listener-identity tests are what separate the two.

## Gates
- tsc `-p tsconfig.app.json --noEmit`: 43 errors, identical set to tsc-baseline.txt (43), diff empty.
- jest full, --maxWorkers=4: `jest-u1.json` 137 suites, 1157 passed, 0 failed (baseline 1122, 0 failed).
- The memory hook blocks every jest run here because swap is disabled ("0 MB swap free"); memory_pressure
  showed 89% free, so runs used `ALLOW_HEAVY=1` with --runInBand or --maxWorkers=4, one at a time.

## Render check (Chromium headless, NOT the Android WebView)
`build-u1/*.png` + `build-u1/measure.json`: the real component bundled with esbuild, the real Tailwind build of
index.css, Roboto 700 loaded before mount, transitions off, fake camera stream and MediaRecorder, Playwright
clock. Results match the spec's numbers exactly:
- R1 and R2 readout box y 141.4 to 562.6 at 390x844 (spec: 141.4 to 562.6), font 234 px.
- 360 wide: stack font 216 px, glyph 153.6 px = 27.1 mm on a 6.1 in 20:9 (spec 27.1).
- 10:00 on its side at 360x708: font 204.4 px, glyph 145.3 px = 25.7 mm (spec 25.7), box y 4.3 to 563.7 inside
  the 568 px video area.
- Landscape 800x312: font 309.7 px (spec 309.7); 752x336 with 10:00: 227.7 px (spec 227.7).
- Every case: readout inside the video area, all three buttons found, no overlap, `--fit` = 1.
- Without Roboto (macOS fallback font) `--fit` fell to about 0.91: the guard works; Android ships Roboto.
What this does not cover: the WebView itself, system bars, real text zoom, and the turn sign on a phone
(spec: "Sign unproven on a phone"). The emulator proof steps 1-4 in ux-spec section 1 were not run.

## Departures from the UX spec
1. Landscape is selected by `data-orientation` on the root (set from the same matchMedia query) instead of
   `@media (orientation: landscape)` in CSS, so CSS and JS share one decision.
2. `.recorder-controls` uses `min-height` instead of `height` for the 140 px strip, so the error state (text +
   button, timer hidden) cannot overflow; ready/recording content is exactly 140 px, so the readout box is
   unchanged (measured).
3. The context pill also shows while the camera is starting (spec says "ready"); the ghost shows then too.
4. The pill is an optional prop only; nothing passes it yet. Wiring `challenge.title`, `liftType`,
   `deleteAfter` from ChallengeDetail belongs to the challenge-page unit.
5. `recorder-clock` renders in the error phase too ("in every phase"), reading 0:00.
6. In landscape UI a camera error shows over the empty preview, not in the side strip (the error state in
   landscape is not mocked; the strip is too narrow for it, measured).

## Open
- ChallengeDetail must pass `context` for the pill (later unit).
- `--fit` is recomputed on layout/turn/text/area/phase changes, not on a late web-font load; irrelevant on
  Android (system Roboto), noted for completeness.
- `docs/sessions/2026-12-05-in-app-recorder/prove-apk-recorder.mjs` reads `recorder-clock` innerText; it is now
  a visually hidden span, so innerText should still return the text, but the emulator run should confirm.
- `git status` shows five untracked paths not in dirty-at-start.txt that are not mine (created by other
  sessions or present at session start): `.claude/workflows/scorer-fix-targets.js`,
  `.claude/workflows/spec-build-deploy-prove.js`, `docs/research/2026-12-13-brand-behavior/`,
  `docs/sessions/2026-12-13-gcp-cost-review/`, `docs/sessions/2026-12-13-scorer-last5/`.

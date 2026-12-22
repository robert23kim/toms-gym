# One-tap record, a recorder timer you can read from the floor, every athlete's weekly uploads — 2026-12-13

Detail, proof files, mockups and the slide deck: `docs/sessions/2026-12-13-one-tap-record/` (`README.md` there has the longer notes).

## What this was

Tom asked for three things in the Android app and on the 100 Club board: a recorder timer "big enough that I can look over and it is easily visible", recording in one tap instead of "Log this week's lifts" then "Record now", and a way to see other people's weekly summary with links to their videos "to help debug if it is counting everything right". He then asked for a design pass first (clean screens, more detail in few clicks), a workflow to build, test, deploy and verify, and a slide show of the result.

## What changed

- **Live:** frontend `my-frontend-00216-6m5` (rollback to before this work: `my-frontend-00214-hbt`). No backend change.
- **APK:** `gs://jtr-lift-u-4ever-cool-bucket/apk/tomsgym-debug-20261213-135121.apk`, install link `/s/o7jU5q` on the backend (7 days from 2026-12-13), build stamp 1797187867.
- **Recorder timer** (`6587992`, `222f4f4`, `71e836f`): fills the preview; minutes over seconds upright, one line on its side; an outline of it shows before the take. `readoutTurn` in `frontend/src/lib/inAppRecorder.ts` turns it from live gravity after a 0.4 s hold. The per-take gravity samples that feed `video_rotation` are a separate listener and unchanged.
- **One tap, app only** (`f618453`, `2b096a1`, `36cc886`, `f9033f9`, `ab396e0`): the challenge button reads "Record now" and opens the recorder when the app knows the email and the lift type is Automatic or the board's single bodyweight lift; otherwise it opens the form. "More options" opens the form. Progress and a failed take show in the sticky button. `/challenges/<id>?record=1` does the same from the Home row's video button and the Lift tab's "Record". A browser is unchanged.
- **Weekly uploads for every athlete** (`d019c7a`, `8ceb3fb`, `508bfbc`, `a825240`, `8c74b1d`, `c7de8b6`): each week row in an athlete's table opens to that week's uploads with counts and video links, plus a line comparing their sum with the board. Other athletes' results load only when a week is opened.
- **Design:** `docs/superpowers/specs/2026-12-13-one-tap-record-timer-week-uploads-design.md` (committed `ca0a9ca`), then `docs/sessions/2026-12-13-one-tap-record/design/ux-spec.md` and 19 mockups from the workflow's design phase.
- **Workflow:** saved as `.claude/workflows/frontend-design-build-ship-prove.js`; run `wf_fb35c322-ac7`, 13 agents, 758 tool calls, 204 minutes.
- **Slide deck:** `docs/sessions/2026-12-13-one-tap-record/slides/slides.html` (9 slides, screenshots of the shipped build, `54b6410`).
- **Reference docs updated:** `docs/reference/android-app.md`, `docs/reference/100-club.md` (`ed64fcd`).
- All commits are on `feat/delete-video-after-analysis`. Nothing was pushed.

## What we learned

- One line of `M:SS` cannot be 25 mm tall on a 6.1 inch phone (it would be 70 mm wide), which is why the upright timer stacks minutes over seconds. The design critic found this before anything was built.
- jsdom cannot see a table that is wider than its card. The week table shipped with the arrow that opens a week clipped off screen at 360 to 390 px; only the refuter's measurement on production caught it. Measure at 360 px, the smallest supported phone, not only 390.
- `deploy.py` builds remotely, so the local `frontend/dist` is stale. Find the deployed chunk from the production entry HTML, not from `dist/`.
- A local check before a deploy works: `npx vite build --outDir <scratch>`, `npx vite preview --outDir <scratch> --port 4173`, then point a Playwright script at `http://localhost:4173`. The backend accepts that origin.
- `npm run android:publish` fails on this laptop at `gcloud storage sign-url` (gcloud's Python has no `cryptography`). It runs clean with `CLOUDSDK_PYTHON=backend/venv/bin/python CLOUDSDK_PYTHON_SITEPACKAGES=1`.
- The heavy-job memory hook blocks jest with "0 MB swap free" although swap is off on this laptop; the agents and the lead ran capped jest (`--maxWorkers=4` or `--runInBand`, one job at a time) with `ALLOW_HEAVY=1`.
- The AVD `t36` still carried a stale DNS mapping file from 2026-12-05; the app prover removed it.

## Still broken / next steps

1. **Timer turn direction is unproven on a real phone.** Next action, Tom: install `/s/o7jU5q`, lay the phone on its side, record a few seconds. An upside-down timer means the sign in `readoutTurn` is wrong (one-line fix). The same take also bears on the `video_rotation` sign open since 2026-12-06.
2. **Today's APK was never launched.** The emulator proof ran on the first APK of the day (`tomsgym-debug-20261213-130000.apk`); the published one adds the week-table fix and was checked only by counting markers inside the file.
3. **The outline before the take covers the middle of the preview** while the athlete frames the shot. This was the lead's call, not Tom's; waiting on his view after using it.
4. A video in another athlete's past week is three taps from the challenge page (name, week, upload), one over the two-tap target. The current week is two.
5. One tap on the club depends on Automatic lift type being switched on; without a stored email the button opens the form.
6. Another athlete's uploads that are still analysing are not re-polled while their week stays open (close and reopen).
7. Older than this work, seen during the proof: the recorder preview has black side bars (`object-contain`), so in landscape the red dot sits on the bar; the upload form opens with its heading under the sticky header; a plank-only board without Automatic sends weight 60 with a take (backend handling not checked).
8. Home showed the streak card twice in one emulator screenshot; not reproduced.
9. The workflow script has no phone-width render between Build and Review; add one before it is reused (see "What we learned").
10. Build-agent commits carry an Opus trailer and the fixer's a Fable one; not rewritten.

## Verification

- **Tests:** full jest after the last code change (`c7de8b6`): 1241 tests, 0 failed, 139 suites. `npx tsc -p tsconfig.app.json --noEmit`: 43 errors, the same set as the baseline taken before the work.
- **Mutation checks:** the builders, the reviewer and the fixer broke guards and confirmed the tests failed (reviewer: 17 mutants, 9 caught, 8 survived; the fixer closed 7 with new tests and left 1, `s1`, because the state it guards cannot occur today). The four guards added with the week-table fix each failed when broken and the file was restored from memory.
- **Production, browser:** desktop Chromium at 390x844 and 1280x800, viewer session by `localStorage`, every non-GET fulfilled locally. Opening another athlete's week listed 21 uploads; the page's sum, the board's number and an independent sum from the results endpoint were all 360. A past week of the viewer's matched at 468. Page load requested only the viewer's own results. A browser showed no recorder and no "More options". Not covered: video playback (headless did not decode), a phone.
- **Production, after the fix:** the same measuring script that read 0 of 44 px of the arrow visible at 360 px before the fix read 44 of 44 at 360, 390 and 411 on `my-frontend-00216-6m5`, rows 46 px, no horizontal overflow. At 1280 the Bonuses column shows and the phone-only bonus line is hidden.
- **Emulator (AVD `t36`, first APK of the day):** one tap opened the recorder from Home, the Lift tab and the challenge page; digits measured 27.9 mm on that 65 mm wide screen (computed 27.1 mm on a 6.1 inch phone, 29.8 mm on a 6.7 inch); the readout turned for left edge down, right edge down and back, with gravity injected by hand. No non-GET request left the emulator. Not covered: a real camera picture, a real phone, the published APK.
- **Published APK:** contains `week-bonus-line`, `week-uploads`, `recorder-timer` and `upload-more-options` (counted inside the file, with `recorder-clock` as the canary); the publish script's own check downloaded it through the short link and matched the md5.
- **Refuter:** 2 of 20 proof claims marked refuted, both on wording (the app's own boot ping is a POST; a browser cannot open the recorder), plus the clipped arrow, which is now fixed.
- **Slide deck:** all 9 slides rendered in headless Chromium with no broken image and no overflow, and were looked at.
- **Not run at all:** anything on a physical phone.

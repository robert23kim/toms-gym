# 2026-12-13: one-tap record, a timer you can read from the floor, everyone's weekly uploads

Not done: the timer's turn direction has never run on a real phone (emulator with injected gravity only). Nothing was blocked or skipped by the workflow gate (6 of 6 targets usable).

## Asked (Tom)

- Make the Android recorder's timer "big enough that I can look over and it is easily visible"; it turns to stay upright when the phone lies on its side.
- Record in one tap instead of "Log this week's lifts" then "Record now".
- See other people's weekly summary and links to their videos, to check the board is counting right.
- A design pass first: clean screens, more detail available in few taps. Build, test, deploy and verify in a workflow.

## Shipped

- Frontend `my-frontend-00216-6m5` (rollback to before this work: `my-frontend-00214-hbt`). No backend change.
- APK `gs://jtr-lift-u-4ever-cool-bucket/apk/tomsgym-debug-20261213-135121.apk`, install link `/s/o7jU5q` (7 days), build stamp 1797187867.
- Recorder: the timer fills the preview (two stacked lines upright, one line on its side), with a ghost of it before the take. `readoutTurn` in `lib/inAppRecorder.ts` maps live gravity to the turn; the per-take samples for `video_rotation` are separate and unchanged.
- One tap (app only): the challenge button reads "Record now" and opens the recorder when the app knows the email and the lift type is Automatic or the board's single bodyweight lift; "More options" opens the form. Progress and a failed take live in the sticky button. `?record=1` does the same from the Home row's video button and the Lift tab's "Record". A browser is unchanged.
- Board: each athlete's week opens to its uploads with counts and video links, and a line comparing their sum with the board ("Uploads add up to 360, same as the board"). Other athletes' results load only when a week is opened.
- Design: `design/ux-spec.md` and 19 mockups; the critic sent it back once (5 major).

## Verified, and what that did not cover

- Jest 1241 tests, 0 failed; `tsc -p tsconfig.app.json` 43 errors, the same set as before the work.
- Production, desktop Chromium at phone widths, viewer session with writes blocked: opening another athlete's week listed 21 uploads, the sum matched the board (360) and an independent sum from the results endpoint; a past week of the viewer's matched too (468). Page load requested only the viewer's own results. Not covered: video playback (headless did not decode), a real phone.
- Emulator (AVD t36, APK of the first deploy): one tap to the recorder from Home, the Lift tab and the challenge page; digits 27.9 mm tall on that screen (65 mm wide), computed 27.1 mm on a 6.1 in phone and 29.8 mm on a 6.7 in; the readout turned for left edge down, right edge down and back. No upload left the emulator. Not covered: a real camera picture, the gravity sign on a real phone.
- After the run its refuter measured the week table wider than its card on phones: the arrow that opens a week was 0 of 44 px visible at 360 px wide and 17 of 44 at 390. Fixed in `c7de8b6` (bonus on its own line on phones, 44 px arrow cell) and re-measured on production with the same script: 44 of 44 at 360, 390 and 411, rows 46 px. The second APK carries the fix (marker `week-bonus-line` present) but was **not** run on the emulator.

## Still open

- Timer turn direction on a real phone. Wrong shows as an upside-down timer when the phone is on its side; the fix is the sign in `readoutTurn`.
- A video in another athlete's past week is three taps from the challenge page (chip, week, row), one over the two-tap target. The live week opens with the athlete, so that is two.
- One tap on the club depends on Automatic lift type being on; without a stored email the button opens the form.
- Another athlete's uploads that are still analysing are not re-polled while their week stays open (close and reopen).
- Recorder preview keeps its black side bars (`object-contain`, older than this work); in landscape the red dot sits on the bar.
- The upload form opens with its heading under the sticky header (older than this work).
- Home showed the streak card twice in one emulator screenshot; not reproduced.
- A plank-only board without Automatic sends weight 60 with a take (older than this work; whether the backend ignores it was not checked).
- `npm run android:publish` fails at `gcloud storage sign-url` on this laptop (gcloud's Python has no `cryptography`). It works with `CLOUDSDK_PYTHON=backend/venv/bin/python CLOUDSDK_PYTHON_SITEPACKAGES=1`.
- The AVD still had a stale DNS mapping file from 12-05; the prover removed it.

## Retro

- Went well: the design critic and the refuter both earned their place. The critic caught that `M:SS` on one line cannot be 25 mm tall on a 6.1 in phone (hence the stacked upright layout); the refuter measured the clipped arrow at 360 px, which the prover had only seen at 390.
- Did not: jsdom could not see the table overflow, so it reached production before anyone measured it. The builders' brief had no browser render step.
- Did not: the deploy brief told the agent to grep a local `dist/` that `deploy.py` never builds; it worked round it by fetching the chunks.
- Next time: add a phone-width render of each changed page on a local build between Build and Review (a `vite build` to a scratch folder, `vite preview`, the prover's script pointed at localhost; the backend accepts that origin). Take the widths from the smallest supported phone (360), not only 390.
- Cost: 13 agents, 758 tool calls, 204 minutes; the workflow's own token label reads 2.59M and is not a meter.
- Commits from the build agents carry an Opus trailer and the fixer's a Fable one; not rewritten.

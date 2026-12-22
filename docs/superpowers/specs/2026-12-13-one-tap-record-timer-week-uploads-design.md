# One-tap record, a readable timer, and every athlete's weekly uploads

Date: 2026-12-13. Approved by Tom in conversation the same day (timer turns with the phone).

## Why

- Recording a 100 Club take in the Android app takes two taps on the challenge page ("Log this week's lifts", then "Record now") before the recorder opens, three from the Lift tab.
- The recorder's timer is a 14 px pill. With the front camera the athlete watches the screen from across the room and cannot read it.
- Tom can check his own week upload by upload, but for anyone else he only sees weekly totals, so he cannot tell whether the board is counting their takes right.

## Goals

1. In the app, one tap opens the recorder from the challenge page CTA, the Lift tab link and the Home row.
2. The timer is readable from several metres and stays upright when the phone lies on its side.
3. Any athlete's week on a 100 Club board opens to that week's uploads with counts and video links.

## How it should feel (Tom, 2026-12-13)

- **Clean first, detail on request.** Each screen shows the one thing you came for. More information is there when you want it, and reaching it takes few taps: nothing asked for here should be more than two taps from the challenge page.
- **The timer is read at a glance.** "Big enough that I can look over and it's easily visible": mid-plank or mid-pushup, head turned, phone propped a few metres away. On a 6.1 to 6.7 inch phone the digits are at least 25 mm tall in both orientations, with enough contrast to read over any camera picture. The preview may sit behind the timer while recording; the timer wins.
- A design pass comes before the build: phone-size mockups of the recorder (ready, recording upright, recording on its side), the challenge page's top and upload entry, and an athlete's week opened to its uploads, checked against these three lines. The build follows the mockups; where they differ from the Design section below, the mockups win, within the goals and non-goals.

## Non-goals

- No change in a browser: the recorder stays app-only (`canRecordInApp()`), and the CTA there opens the form as today.
- Recording does not start by itself: the red button still starts the take.
- No backend change.
- Retry / Re-analyse stay on the viewer's own uploads in the hero card.

## Anti-goals

- A take recorded and then rejected because the form was missing something. The one-tap path opens the recorder only when the upload can go without asking.
- An upload running with nothing on screen saying so.
- Loading every athlete's analysis results on page load (the database is a db-f1-micro and this page has exhausted its connections before).

## Approaches

**One tap**
- *Picked: the challenge page owns it.* The CTA opens the recorder when the page already has an email and a lift type that needs no weight (Automatic or a bodyweight lift); otherwise it opens the form. Other surfaces link to `/challenges/<id>?record=1`, which presses the same path on arrival. One upload path, one place that decides readiness.
- *Rejected: a recording Home row for the club like the single-lift rows.* Home does not know whether Automatic is on (only `GET /competitions/<id>` carries the switch), so it would need a backend change and a second copy of the readiness rules.

**Timer orientation**
- *Picked: turn the readout from live gravity.* Tom and Jess record with the phone on its side. Uses its own small mapping from gravity to a screen turn; a wrong sign shows as an upside-down timer on the first real take and is a one-line flip.
- *Rejected: fixed to portrait.* Sideways digits whenever the phone is on its side.

**Other athletes' uploads**
- *Picked: each week row in the existing week table opens to that week's uploads,* built from the attempts the page already has, with analysis results fetched only when a week is opened. Works for the viewer's own past weeks too.
- *Rejected: a new backend endpoint returning per-week uploads with counts.* More accurate by construction but a backend change for something the page can already compute, and the mismatch between the page's sum and the board's number is exactly what Tom wants to see.

## Design

### One tap (app only)

- `ChallengeDetail`: `canQuickRecord = canRecordInApp() && email is set && (liftType is Automatic or bodyweight)`. When true, the header CTA and the mobile sticky CTA open `InAppRecorder`; a "More options" link beside the mobile CTA opens the form (existing video, lift type, delete-after-analysis). When false the CTA toggles the form as today.
- The take goes through the existing `startUpload(file, { fromCapture: true })`. On capture the form section is opened so the existing progress bar and error line are on screen.
- "Use the camera app" inside the recorder falls back to the capture input, so the form is opened first and its input clicked.
- `?record=1` on the challenge URL opens the recorder once the challenge has loaded and `canQuickRecord` is true; otherwise it opens the form (as `?upload=1` does).
- `LiftHub` lead link and the Home 100 Club row link to `?record=1` in the app. Builder's call whether the Home row shows a camera icon.
- Applies to any challenge where the rule holds (a plank-only board too), not just the club. My call.

### Timer

- While recording: digits as large as the screen allows (at least 25 mm tall on a phone, see above), white with a dark outline or scrim, a red dot beside them, `tabular-nums`. In the ready state the same readout shows `0:00` dimmed with no dot, so its position and orientation are visible before the take. My call.
- A live gravity listener runs from recorder open to close, separate from the per-take samples that feed `video_rotation` (those must stay "over the take only"). New pure function in `lib/inAppRecorder.ts`: gravity to a readout turn of 0 / 90 / 180 / 270, `null` when the phone is flat (keep the last turn). Same dominance rule and flat threshold as `rotationFromGravity`; independent of camera facing.
- The turn changes only after the new reading has held briefly, so the digits do not flip at 45 degrees.
- Only the timer turns. Buttons stay put.

### Weekly uploads for every athlete

- `ConsistencyWeekTable` rows become expandable; an open week lists its uploads with the same row look as the hero's "This week's uploads": day heading, lift type, plank seconds, time, `+lifts` or a status word, link to the video page. A deleted video keeps its count and has no link.
- A footer line compares the sum of counted uploads with the week's `lifts`: "Uploads add up to N, same as the board" or "Board says M, uploads add up to N". My addition.
- Data: attempts come from the page's `/competitions/<id>/lifts` list, bucketed with `attemptWeek`; counts from `attemptLifts`. Results for the opened week load through the page's existing result loader, on open, a few at a time.
- Visible to every viewer, as on other boards.
- The list row component is shared with the hero rather than copied.

## Left to the builder

- Exact sizes, the outline treatment, the hold time before the timer turns.
- Where the shared upload-row component lives.

## Proof

- Jest for the new pure functions, the recorder readout, the CTA readiness rule and the week expander; each new guard mutation-checked.
- `npx tsc -p tsconfig.app.json --noEmit` shows no new errors.
- Browser: the challenge page renders at phone width with a week opened for another athlete (prod, read-only).
- Emulator (recipe in `docs/sessions/2026-12-05-in-app-recorder/README.md`): one tap to the recorder, a screenshot of the recording phase, the timer turned by injected gravity.
- Not provable here: the timer's turn direction on a real phone. Tom's first take on its side settles it.

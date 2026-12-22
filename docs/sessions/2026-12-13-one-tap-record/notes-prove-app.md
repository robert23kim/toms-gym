# App prover: one-tap record + glanceable timer on the Android emulator (2026-12-13)

APK: `frontend/tomsgym-debug.apk`, md5 `0f0d6ff34096c5cd0cb473e6c8980316` (= the published object `gs://jtr-lift-u-4ever-cool-bucket/apk/tomsgym-debug-20261213-130000.apk`, per notes-deploy.md), `adb install -r` -> Success, `lastUpdateTime` 2026-12-06 19:30 -> 2026-12-13 13:05:30.
AVD `t36` (Android 16), `wm size` 1080x2400, `wm density` 420, `dumpsys display` 420.0 x 420.0 dpi. WebView 411.4 x 838 CSS px, DPR 2.625.
Physical: 1080/420 = 2.571 in = 65.3 mm wide, 5.714 in tall, diagonal 6.27 in. **1 CSS px = 2.625 / 420 x 25.4 = 0.15875 mm.**
Note: this AVD is NOT the spec's "360x734 emulator" row; it is 411 CSS px wide.

Scripts (in this dir): `prove-app-daemon.mjs` (long-lived CDP attachment, Fetch interception for the whole run, HTTP control on 127.0.0.1:9555) and `prove-app-drive.mjs <phase>` (phases canary, identity, home, lift, challenge, noemail, record, landscape). Node 22 (`~/.nvm/versions/node/v22.17.1/bin/node`; Node 20 has no global WebSocket).
Logs: `proof/app-request-log.jsonl` (every non-localhost request, every tap), `proof/app-request-log-final.json` (snapshot at the end, with counts), `proof/app-drive.jsonl` (every measurement below).

## Setup, in order (commands)
1. Boot: `emulator -avd t36 -no-window -no-audio -no-boot-anim -gpu swiftshader_indirect -camera-front emulated -camera-back emulated` (background). `adb get-state` = device, `sys.boot_completed` = 1.
2. AVD state found: `accelerometer_rotation` 1, `user_rotation` 0, `font_scale` 1.0, CAMERA granted (from 12-06), airplane off (DNS resolved from the emulator), and **`/data/local/tmp/webview-command-line` PRESENT** with a stale map `MAP my-python-backend... 34.143.78.2` (the 12-05 README says it was removed; it was not). Saved to `proof/avd-webview-command-line-at-start.txt`, then `adb shell rm` it (DNS works in this emulator; backend GET from the WebView returned 200 without it).
3. `adb shell settings put system accelerometer_rotation 0` (portrait UI for A4/A5).
4. Boot telemetry guard: `initTelemetry` beacons POST /log-error on every fresh app start, before CDP can attach. So: `adb shell cmd connectivity airplane-mode enable` -> `am force-stop` + `am start -n com.tomsgym.app/.MainActivity` (pid 4399) -> `adb forward tcp:9333 localabstract:webview_devtools_remote_4399` -> daemon attached, `Fetch.enable` on `*` at 18:06:12Z -> canary -> `airplane-mode disable` -> `Page.reload`. The app was started exactly once in the run; the sessionStorage flag `tg:boot-pinged` = "1" was already set at attach, so reloads sent no ping.
5. Interception rule (daemon): GET/HEAD continue; OPTIONS preflight continues only for a GET (none happened); **every other request is failed (`Fetch.failRequest BlockedByClient`) and logged**, any host.
6. Canary that the instrument sees writes: `navigator.sendBeacon('https://canary.example.invalid/beacon')` and `fetch(..., {method:'POST'})` -> both logged as BLOCKED POST (bodyBytes 1); fetch rejected "Failed to fetch".
7. Identity: localStorage found `userId` 7844e26d... + `userEmail` prove-recorder@example.com (12-06 leftovers). Set `userId` = b7bb417c-9407-42c5-9cee-be7816d03f13, `userEmail` = prove-app-viewer@example.invalid, `Page.reload`; re-read: both set. Backend GET from the WebView: `200 {"competition":{"auto_lift_type_enabled":true,...`.

## Results
| Id | Result | Evidence |
|---|---|---|
| A1 Home | HELD | `home-club-record-<C>`: `<a href="/challenges/<C>?record=1">`, aria "Record for The 100 Club", 44x44; open part "The 100 Club \| 497 / 225 · 1 day left". Tap #1 (one trusted `Input.dispatchTouchEvent`) -> `in-app-recorder` present; URL became `/challenges/<C>` (record param removed). Front camera Device 1 open by com.tomsgym.app. Context pill "The 100 Club · Automatic". |
| A1 Lift tab | HELD | `lift-club-record`: href `/challenges/<C>?record=1`, text "The 100 Club \| Record". Tap #3 -> recorder open. |
| A1 Challenge | HELD | `mobile-upload-cta-button` data-mode=record "Record now" + `upload-more-options` "More options". Tap #5 -> recorder open. |
| A2 | HELD | Tap #7 on `upload-more-options` -> no recorder; `form` present with email (prefilled prove-app-viewer@example.invalid), lift select (Automatic, Squat, Plank, Pushup, Situp), delete-after checkbox, Video with `record-in-app` and "Choose existing". Form absent before the tap (checked in the A3 phase). |
| A3 | HELD | `localStorage.removeItem('userEmail')` + reload; re-read: email null, userId kept. CTA data-mode=form "Log this week's lifts", no More options. Tap #8 -> form opened, no recorder, no camera opened; hint `quick-record-email-hint` "Add your email once. After that, Record now opens the camera in one tap." Email restored after. |
| A4 | HELD | Gravity 0:9.81:0 (devicemotion read back x 0, y 9.8). Tap #9 Record now, tap #10 record; polled `recorder-clock` until "0:03" (no sleep). Timer: phase recording, layout stack, text 00/03, font-size 246.853 px (= 60 % of 411.43), --fit 1, box x 29.5 y 127.1 w 352.4 h 444.3 inside the 411x698.5 video area; overlaps none of cancel/flip/stop. Glyph: flat digit 0.711 em = 175.5 CSS px = **27.9 mm**; round digit ink measured (canvas measureText on the computed font: ascent 179 + descent 2 = 181 px) = 28.7 mm; read off the screenshot: "0" spans y 540..1012 device px = 472 px = 28.5 mm. Side layout (same font-size): same 27.9 mm. Landscape (extra): font 338.465 px, flat glyph 38.2 mm. |
| A5 | HELD on the emulator | left edge down `emu sensor set acceleration 9.81:0:0` -> devicemotion x 9.8 -> data-turn 90, --turn 90deg, transform matrix(0,1,-1,0) (rotate +90), layout line "0:04", box x 89.7 y 82.3 w 232.0 h 533.9, inside viewport and video area, overlaps []. right edge down `-9.81:0:0` -> x -9.8 -> data-turn 270, --turn -90deg, matrix(0,-1,1,0), "0:06", same box, overlaps []. upright `0:9.81:0` -> turn 0, stack "00/07", box back to the A4 box. Screenshots match R3/R4/R2 digit direction. |
| A6 | HELD | Ready (before record): phase ready, stack "00/00", color transparent, -webkit-text-stroke 3.46 px rgba(255,255,255,.95), scrim rgba(0,0,0,.3), ring dot (screenshot), pill "The 100 Club · Automatic"; box identical to the recording box (x 29.53 y 127.07 w 352.36 h 444.33). Landscape ready: "0:00" layout land with the pill. |
| A7 | HELD | Every take ended with `recorder-cancel` (taps #2 #4 #6 #11 #14). After each: `in-app-recorder` gone, `dumpsys media.camera` "Device 0 is closed", "Device 1 is closed"; after the X during recording: CTA back to record, no `quick-upload-progress`. Request log over 18:06:12Z..18:09:46Z: 774 requests continued, all GET (762 backend, 10 api.dicebear.com, 2 storage.googleapis.com annotated.mp4); **BLOCKED = 2, both the canaries; 0 non-GET from the app.** |
| A8 | HELD | Footer text "v2026-12-13 17:59 UTC" = `VITE_BUILD_TIMESTAMP=1797184772` (`date -u -r 1797184772` = Sun Dec 13 17:59:32 UTC 2026). |
| Extra: landscape UI (spec proof step 2) | HELD | With recorder open, `accelerometer_rotation 1` + gravity 9.81:0:0 -> screen.orientation.angle 90, `data-orientation=landscape`, layout land, turn 0, WebView 862x359, video area 750.5x359.2, box x 9.2 y 20.5 w 732.1 h 318.1 inside the area; side strip cancel/record(stop)/flip at x 774-838, overlaps []. |

Taps sent in total: 14 (one trusted touch each). Start pages were reached by `location.href` (scripted navigation, not counted). System permission dialog: none (CAMERA already granted on this AVD from 12-06).

## Same CSS on real phone sizes (computed from the CSS, not measured)
Uncapped, the glyph is 0.711 x 0.60 x physical screen width (round digits about 0.733 em on this device's Roboto).
- 6.1 in 20:9 (63.6 mm wide, WebView 360x708..734): font 216 px; upright and side `M:SS` **27.1 mm** (round 28.0); side `10:00` caps at a 708 px WebView: 25.7 mm (at 734: 26.9). Stack cap needs V < 669, not reached.
- 6.7 in 20:9 (69.8 mm, 412x849): **29.8 mm**; 19.5:9 (71.3 mm): 30.4 mm.
- This AVD (65.3 mm wide, 6.27 in): 0.4266 x 65.3 = 27.86 mm, matching the measured 27.9 mm, so the formula and the device agree.
UX spec figure: 27.1 mm on a 6.1 in phone, floor 25 mm. Met: every measured or computed figure is at or above 25 mm; the lowest is a computed 25.7 mm (`10:00` on a 6.1 in phone with a 708 px WebView, shown only at the 10-minute auto-stop). The built CSS matched the spec formula in all three layouts here: 246.85 = 60cqw of 411.43; landscape 338.47 = (750.48 - 16) / 2.17.

## Live data re-GET (end of run)
Board: viewer b7bb417c week 6 lifts 497 (unchanged). Other athlete 7844e26d week 6 **261.5 -> 360** (moved). /lifts 176 -> 182 attempts: all 6 new are 7844e26d's, created 16:03Z..16:36Z, before this run (18:05Z on). Nothing from this run.

## Visible differences vs the mockups
- R2/R3/R4/R1: match (layout, turn direction, ghost, ring dot, pill, strip). The preview is pillarboxed: the visible picture is 393 CSS px wide in portrait (698 x 9/16) and 638 in landscape (359 x 16/9), i.e. the 1280x720 the code requests under `object-contain`, so a 20:9 phone should show the same bars; `object-contain` is already at ca0a9ca (pre-existing): black bars at both sides; in landscape the scrim's left part and the red dot sit on the black bar, so the dot looks outside the grey scrim (`app-R6-landscape-recording.png`). Mock R6 is full-bleed.
- R3/R4: Android's rotation-suggestion button (system UI, shown because auto-rotate is off and the phone turned) floats at the bottom-left of the recorder strip (CSS ~x 20-72, near the hint, clear of stop).
- C3/A2: after the form opens, its heading "Upload Your Lift" is scrolled under the sticky top header (form top at y 78 CSS, header to ~116); the mock shows the heading and a focused email field. The scroll behaviour is today's `openUpload`.
- H1 Home: matches (bowling/golf rows absent: owner-only gating, viewer is not the owner). First screenshot (`app-H1-home-row.png`) shows the streak card twice ("Four weeks. A month of showing up." x2, the second cut off); cause NOT established; a fresh load about 2 min later: one `streak-card` (DOM count 1).
- C1, H1 Lift tab: match.

## Observation (pre-existing, not this change)
762 backend GETs in 3.5 min: 689 are `/lifting/result/<id>`; each challenge-page visit refetches every one of the viewer's own results (~100; viewer has 94+ attempts). `syncResults` is identical at ca0a9ca.

## Cleanup (done)
localStorage put back to the 12-06 identity found (7844e26d / prove-recorder@example.com); daemon stopped; `am force-stop`; `adb forward --remove tcp:9333`; `accelerometer_rotation` back to 1 (as found); webview-command-line left removed (it was stale; content saved); airplane off; sensor left upright; `adb emu kill` -> OK.
Gap: the daemon was stopped a few ms before `am force-stop` in the same command; a force-stop runs no page JS, but that window was not intercepted.

## Not covered
A real phone, a real camera picture, whether the gravity sign matches a real phone (left edge down = +x was injected, and the turn follows the code's convention), font scale 1.3 and the no-motion-events state (spec proof steps 3, 4), the `10:00` readout on screen (computed only), the boot ping on first start (suppressed by airplane mode, so not observed either way), Android hardware back, and the week-uploads panel (not in this prover's claims).

## Added after review
- All 15 screenshots were opened and read: app-H1-home-row, app-H1-home-row-recheck, app-A1-home-recorder, app-H1-lift-tab-link, app-C1-challenge-one-tap, app-A2-more-options-form, app-C3-before-tap, app-C3-challenge-no-email, app-R1-recorder-ready, app-R2-recording-upright, app-R3-recording-left-edge-down, app-R4-recording-right-edge-down, app-R2b-recording-upright-again, app-A7-after-close, app-R6-landscape-ready, app-R6-landscape-recording.
- `app-A2-more-options-form.png` (1.5 s after More options): the form is painted only down to the delete-after option; the Video block and Upload button are not drawn and the rest is blank, although the DOM read at the same moment had them. In `app-C3-challenge-no-email.png` (2.5 s after the tap) the whole form is drawn. Probably an opening transition caught mid-way; not established. The sticky row stays `Record now` / `More options` while the form is open.
- `app-R6-landscape-ready.png`: ghost `0:00` in the land box, ring dot, pill "The 100 Club · Automatic" over the ghost's lower edge (pill on top), side strip close / record + "Tap to start recording." / flip. Matches the spec's landscape-ready row (not mocked).
- A7 scope: interception covers 18:06:12Z (Fetch.enable) to 18:09:46Z. The app's one start (pid 4399) ran under airplane mode before that; whether airplane mode really cut the boot beacon was not observed.
- Boot-window check in prod logs (read-only): `gcloud logging read` on my-python-backend, `textPayload:"FRONTEND_ERROR"` since 12:00Z -> 6 `action=boot` lines (canary: the query does return boots, incl. two `platform=capacitor` from a real Android 17 phone at 15:09Z and 16:33Z); newest is 18:00:53Z build 1797184566 (web). None after 18:00:53Z and **0 lines containing build 1797184772** since 17:50Z (exit 0). So the APK's boot ping did not reach prod during this run. Covers only what the backend logs (the /log-error route); other routes write no build stamp.

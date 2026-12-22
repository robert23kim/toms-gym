# Prove, 2026-11-27 (frontend my-frontend-00209-6rt, APK md5 47fe896d…, branch feat/100-club @ 8747fb2)

## Verdicts
| id | claim | verdict | mechanism | not covered |
|---|---|---|---|---|
| P1 | Prod web: "Record now" uploads on capture, "Choose existing video" does not | **proven** | Routed headless Chromium 390x844 on prod, `setInputFiles` on the two inputs, 4 upload requests counted | A real camera capture on a phone (the file was injected); real backend/GCS responses (all faked); the Home row's upload-on-capture (attribute only) |
| P2 | capture="user" on the two video capture inputs, photo input still "environment" | **proven** (Home row with a patched read) | DOM attribute read on prod in the same script | Home row is not rendered by live data today |
| P3a | APK: tapping Record now opens a camera | **failed** on the emulator | AVD t30g (Android 15), APK installed, tap via WebView devtools, logcat + `dumpsys media.camera` | A real phone; a fix was not attempted |
| P3b | APK: the capture intent carried the front-camera extras | **failed / never fired** | Same run: no VIDEO_CAPTURE intent was started by the app | - |
| P3c | Front-camera extras make a camera app open the front lens | **unverified** (back lens opened with the extras delivered from adb) | `am start` VIDEO_CAPTURE with and without the 3 extras, `dumpsys media.camera` | The front device was never seen open under any condition, so this cannot separate "hints ignored" from "this camera app cannot use the emulated front lens"; any real phone camera app |
| P4 | Android Chrome / iOS Safari honour capture="user" | **unverified: needs a real phone** | none | everything |

## P1 detail (script: prove-auto-upload.mjs, output: prove-auto-upload-results.json, 28 checks / 0 failed)
- Session: fake identity in localStorage (`userId` 00000000-…c0de, `userEmail` prove-canary@example.invalid), page `/challenges/32ca7bad-…?upload=1`, `page.unrouteAll`, goto / 1.5 s / goto, function matcher on every request, service workers blocked, `sendBeacon` stubbed so telemetry goes through the routed fetch.
- Counter before any input: **0**. `#challenge-video-upload` (library) set with the 6.8 MB fixture: file name shown, **0** upload requests after 3 s, "Upload Video" button still offered.
- `#challenge-video-camera` set, no click: `POST /upload/signed-url` -> `PUT <fake gcs>` -> `POST /upload/finalize` -> `POST /lifting/analyze/<fake>` in that order, toast "Upload Successful! Analyzing your form automatically...". Finalize payload: competition 32ca7bad…, lift_type Auto, weight 0, the seeded email (the form's own values, nothing invented). The app's own timing event reports sentBytes 6826224 = fixture size (Playwright does not expose a File body, so the PUT length is read from that event, not from the request).
- Rule 4 (no email): camera pick -> 0 upload requests, "Enter your email address, then tap Upload Video. Your video is kept.", file name still shown.
- Rule 5 (forced 500 on signed-url): error shown, file still selected, then one click on Upload Video sends the full 4-request sequence with no re-pick.
- First run had 3 red checks, all instrument bugs in my script (PUT body length unreadable; I reset a counter the write-accounting check depended on). Fixed and rerun; the app behaviour was identical in both runs.

## P2 detail
- `#challenge-video-camera`: capture=user, accept=video/*. `#challenge-video-upload`: no capture attribute.
- Home: with live data the record input count is **0** (the only ongoing challenge is the 100 Club, which renders as a link row). With `GET /competitions` patched in the browser so the Situp challenge is ongoing, the deployed bundle renders `home-challenge-95b60b42…-record` ("Record your situps now") with capture=user; its sibling upload input has no capture.
- Photo: `/golf/upload` `#golf-scorecard-camera` capture=environment, accept=image/*.

## P3 detail: the APK does not open a camera at all on the emulator
- Booted `t30g` headless with `-camera-front emulated` on the command line (config.ini still says `hw.camera.front=none`, untouched). `dumpsys media.camera`: 2 devices, id 1 = Front, id 0 = Back. Installed `frontend/tomsgym-debug.apk` (md5 47fe896d…, same as the published /s/3mEMUr), CAMERA + RECORD_AUDIO pre-granted.
- In the WebView (devtools socket, raw CDP: prove-apk-cdp.mjs): native=true, `#challenge-video-camera` capture="user". Trusted touch on "Record now", twice. Both times (prove-apk-logcat.txt, prove-apk-record-now-picker.png):
  - `AppsFilter: interaction: com.tomsgym.app -> com.android.camera2 BLOCKED`
  - `Capacitor/FileChooser: Media capture intent could not be launched. Falling back to default file picker.`
  - `START u0 {act=android.intent.action.GET_CONTENT typ=video/* cmp=…photopicker.PhotoPickerGetContentActivity}`
  - `dumpsys media.camera`: device 0 closed, device 1 closed.
- Cause, read from the code after the observation: Capacitor's `showVideoCapturePicker` calls `resolveActivity(ACTION_VIDEO_CAPTURE)` first; with targetSdk 35 and no `<queries>` in the merged manifest (aapt2: 0 `queries` elements) Android hides the camera app, so it returns null and Capacitor opens the file picker. `FrontCameraHints` sits behind that check and never runs.
- Not caused by this change: the log shows the fallback happens before the patched `startActivityForResult` is reached. That older APKs behave the same is INFERRED, not run: the 2026-11-07 APK also has 0 `queries` and the manifest has one commit (f06586f). This conflicts with `docs/reference/android-app.md` line 8, which lists the capture-to-file-picker fallback as fixed on this emulator by adding the CAMERA / RECORD_AUDIO permissions; both were granted here and the fallback still happened.
- Control (does this camera app honour the hints?): `am start -a android.media.action.VIDEO_CAPTURE` bare -> device 0 (Back) open; with `CAMERA_FACING=1`, `LENS_FACING_FRONT=1`, `USE_FRONT_CAMERA=true` -> **still device 0 (Back)**; bare again -> device 0. Device 1 is listed as Front but was never observed open, so this shows only that the extras did not move this camera app off the back lens, not why.
- Never completed a recording (the APK talks to prod unrouted). Backed out of the picker; form showed no file.

## Decision needed
1. APK: add `<queries><intent><action android:name="android.media.action.VIDEO_CAPTURE"/></intent>` (and IMAGE_CAPTURE) to `frontend/android/app/src/main/AndroidManifest.xml` so "Record now" opens a camera in the app at all. Whether Tom's phone shows the same fallback is unverified, but the rule is Android 11+ platform behaviour, not emulator-specific.
2. After that, the front lens still depends on the phone's camera app. The emulator's stayed on the back lens with the hints delivered (cause not isolated). If the phone's does too, the only reliable route is an in-app recorder (getUserMedia + MediaRecorder), which the brief excluded.

## Cleanup / writes
- Playwright: every non-GET request (boot telemetry, upload sequence) carried my `x-prove-fake` response header; seen == fulfilled in all 6 sessions; fake PUT host is `gcs-prove.invalid`. Prod after the run: `/users/by-email/prove-canary@example.invalid` 404 (control: owner email 200), fake user profile 404, fake attempt 404, 0 lifts on the 100 Club referencing the fake object.
- Emulator run was NOT routed, so "zero real writes" holds for the Playwright sessions only. The app boots twice and posts boot telemetry to prod `POST /log-error`, which is a `logger.warning` line (`backend/toms_gym/routes/telemetry_routes.py`), no DB row. Not observed on the wire. No identity, no file, no upload.
- Emulator killed (`adb emu kill`, 0 qemu processes left), port forwards removed. AVD config unchanged.
- Files: prove.md, prove-auto-upload.mjs, prove-auto-upload-results.json, prove-auto-upload-success.png, prove-apk-cdp.mjs, prove-apk-logcat.txt, prove-apk-record-now-picker.png.

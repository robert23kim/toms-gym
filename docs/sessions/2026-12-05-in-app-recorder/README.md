# In-app front-camera recorder for the Android app (2026-12-05)

Tom's ask: in the APK, Record now does not open the front camera. Build an in-app recorder, Android app only; the browser must behave as it does today.

Shipped: commit `41e501d`, frontend `my-frontend-00211-frc`, APK `gs://jtr-lift-u-4ever-cool-bucket/apk/tomsgym-debug-20261205-000457.apk`, install link `https://my-python-backend-quyiiugyoq-ue.a.run.app/s/k7HLGz` (7 days). The published APK is the file tested on the emulator (md5 `d8d27da0…`).

## What changed
- `lib/inAppRecorder.ts`: `canRecordInApp()` is true only inside the app (`Capacitor.isNativePlatform()`) and only when the WebView has a camera API and can record MP4.
- `components/InAppRecorder.tsx`: full-screen recorder. Front camera by default, flip button, no microphone, MP4 at 2.5 Mbps, 10 minute cap, stops and keeps the take if the app is backgrounded, "Use the camera app" when the camera cannot be opened.
- `VideoCaptureInput` (challenge capture form) and the home record row (`PromptList`): in the app, Record now is a button that opens the recorder; the take goes down the same path as a camera capture (auto-upload). In a browser the markup is the old label + capture input.

## Calls I made (not asked for, easy to change)
- **MP4 only.** A WebM recording reads back from OpenCV with a garbage frame count (`-276424736369274016`), and the engine times lifts from frame count and fps. If the WebView cannot record MP4 the app keeps today's camera-app handoff.
- **No audio**, so the app asks for the camera only, not the microphone.
- **Stop uploads straight away**, matching today's capture behaviour. There is no review or retake step.
- **Preview is mirrored, the saved video is not.**
- **No countdown.** You tap record and get into position, as with the camera app.
- **Web frontend was deployed too**, so the site and the repo stay in step. The recorder is off there.

## Proof
| Claim | Result | How | Not covered |
|---|---|---|---|
| In the app, Record now opens the front camera | Held on the emulator | AVD `t36` (Android 16, WebView 134), fresh install, trusted tap through WebView devtools: system camera prompt shown and accepted; `dumpsys media.camera` shows Device 1 (Front) open by `com.tomsgym.app`, Device 0 (Back) closed; track `camera2 1, facing front`, 720x1280, 0 audio tracks (`prove-apk-recorder.json`, screenshots 1-3) | A real phone and its real front camera |
| Recording, then stop, uploads an MP4 | Held | Same run: 8 s recorded, upload sequence signed-url, PUT, finalize, analyze; body `recording-20261205-000310.mp4`, `video/mp4`, 575 KB. Every write was fulfilled by the script, nothing reached prod | A real upload from the app to prod |
| The camera is released afterwards | Held | Both devices closed after stop | |
| The engine can time a recorder-made MP4 | Held locally | OpenCV on the emulator clip: 104 frames at 11.42 fps = 9.11 s, ffprobe 9.17 s. Engine `analyze_lift.py --lift-type plank` run locally on a Chrome-recorded MP4 of the plank fixture: 5.23 s in plank, form 0.82 (the original file gives 5.87 s; the recording is an 8 s window of a looping, cropped feed, so the two are not the same footage) | The prod engine. A canary upload of a recorder-made file was blocked by the permission check and not run |
| Old WebView falls back to the camera app | Held | AVD `t30g` (Android 15, WebView 124, no MP4 recording): label "Record now", `capture="user"`, no recorder button (`old-webview-fallback.json`) | |
| Browser unchanged | Held for the challenge form | Prod, headless Chrome that could run the recorder (MP4 + fake camera): Record now is a label for the capture input, tapping it opens the file chooser, no overlay, `getUserMedia` never called (`prove-browser-unchanged.json`, 6 of 7) | The home record row: it does not render for the account I used, so that check had nothing to read. Unit tests only |
| Tests | 1048 of 1048 jest (21 new), 13 of 13 mutations killed, tsc error set unchanged (43, none in these files) | | |

## Not done, not proven
- **Nothing ran on a real phone.** Whether Tom's phone's WebView records MP4 (needs roughly Chrome 126 or newer; it had not in 124) is unknown until he installs the build. If it cannot, Record now behaves exactly as before.
- The emulator recorded at about 11 fps (software camera and encoder). Real phones should be near 30; untested.
- The home record row inside the app was not tapped on the emulator. Same component path, unit-tested.
- Recordings above the compression threshold go through the existing WebCodecs compressor first; whether it handles a recorder-made MP4 or falls back to the original bytes was not exercised.
- Android hardware back while the recorder is open was not tested.

## Emulator recipe that worked
- `t30g`'s WebView is 124 and cannot record MP4. Use AVD `t36` (`system-images;android-36.1;google_apis;arm64-v8a`, installed for this run).
- Boot: `emulator -avd t36 -no-window -no-audio -no-boot-anim -gpu swiftshader_indirect -camera-front emulated -camera-back emulated`.
- An emulator started from a background task has no working DNS. Map the backend by address: `adb shell "echo '_ --host-resolver-rules=\"MAP my-python-backend-quyiiugyoq-ue.a.run.app <ip>\"' > /data/local/tmp/webview-command-line"`, then restart the app.
- Attach: `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`, raw CDP with Node 22 (`prove-apk-recorder.mjs`). Start the app with `am start -n com.tomsgym.app/.MainActivity`.

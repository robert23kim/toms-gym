# Implement: front camera + auto-upload on capture (2026-11-27)

Branch feat/100-club. Commits (local, not pushed):
- e348258 test(challenge): point the Submit-path upload tests at Choose existing video
- ff62b07 feat(upload): Record now asks for the front camera and uploads on capture
- 43c2b7c feat(android): ask the camera app for the front camera on video capture

## What changed
### Web
- `frontend/src/components/challenge/VideoCaptureInput.tsx`: camera input `capture="user"`.
  `onFileSelect(file, source)` where source is `"camera" | "library"`; a cancelled picker
  (no file) calls nothing; inputs reset `value` after a pick so the same clip can be re-picked;
  new `disabled` prop disables both inputs and dims both labels.
- `frontend/src/components/home/PromptList.tsx`: the to-do record row (`home-challenge-<id>-record`)
  is `capture="user"`; the bowling photo rows stay `"environment"`. That row already uploaded on capture.
- `frontend/src/pages/ChallengeDetail.tsx`:
  - `handleFileSelect(file, source)` sets the file and, for `source === "camera"` only, calls
    `startUpload(file, { fromCapture: true })`.
  - `handleUploadSubmit` now only checks a file is selected and calls `startUpload(selectedFile, …)`.
  - `startUpload(file, …)` takes the File as an argument (rule 3), so the capture path never reads
    stale state. `uploadVideo` and `reportUploadError` get that argument.
  - Validation in `startUpload` (both paths): email non-empty, and for a weighted lift a non-empty
    weight. Message: "Enter your email address, then tap Upload Video. Your video is kept."
    Auto path only: `form.checkValidity()` (keeps parity with the browser checks Submit runs:
    `type="email"`, `min`), then `reportValidity()` and "Fix the highlighted field, then tap
    Upload Video. Your video is kept." Defaults already shown in the form (lift type, weight)
    are used as-is; nothing is invented.
  - `uploadInFlight` ref, set synchronously, blocks a second upload (capture then Submit, or a
    second capture) while one runs. Pickers get `disabled={isUploading}`.
  - Failure path unchanged apart from the ref: the file stays selected, the Submit button stays
    enabled, so Submit retries the same File.
- Behaviour change on Submit too: an empty weight on a weighted lift is now stopped client-side
  (before, it posted `weight: ""`).
- Photo inputs untouched: `GolfUpload.tsx` and `BowlingSheetUpload.tsx` keep `capture="environment"`;
  their existing tests (`GolfUpload.test.tsx`, `BowlingSheetUpload.test.tsx`) assert it and pass.

### Android (`frontend/android`, committed project; node_modules untouched)
- Chose a `MainActivity.startActivityForResult(Intent, int, Bundle)` override instead of a
  `BridgeWebChromeClient` subclass. Reason: `showVideoCapturePicker`, the permission flow and both
  `ActivityResultLauncher`s are private in Capacitor 7.6.9, so a subclass would have to re-implement
  `onShowFileChooser` + permissions + launcher registration. Verified the launch path lands in that
  overload: `Bridge.registerForActivityResult` uses the activity (fragment is null for
  BridgeActivity) -> androidx.activity 1.9.2 `ComponentActivity$activityResultRegistry$1.onLaunch`
  calls `ActivityCompat.startActivityForResult(activity, intent, code, options)` (javap), and
  `ComponentActivity.startActivityForResult(Intent,int,Bundle)` is not final.
- `FrontCameraHints.apply(intent)` adds, only when the action is `ACTION_VIDEO_CAPTURE`:
  `android.intent.extras.CAMERA_FACING=1`, `android.intent.extras.LENS_FACING_FRONT=1`,
  `android.intent.extra.USE_FRONT_CAMERA=true`. No other extras. Image capture is untouched.
- Limits (do not overclaim):
  - WebView `FileChooserParams` exposes only `isCaptureEnabled()`, not `user` vs `environment`, so
    the hint applies to every in-app video capture. Today the only video capture inputs are the two
    above, both `user`, so this matches the web contract; a future `capture="environment"` video
    input would still get the front-camera hint in the APK.
  - The extras are hints; the camera app may ignore them. Not exercised on a device or emulator
    (the AVD t30g has `hw.camera.front=none`).
- If the hints prove insufficient on Tom's phone, the alternatives (an in-app recorder via
  getUserMedia/MediaRecorder, or a native capture plugin) are a decision for the user; not built.

## Tests
- Updated: `VideoCaptureInput.test.tsx` (capture `user`), `PromptList.test.tsx` line 100 (record row
  `user`; bowling rows still `environment`).
- Retargeted (commit e348258): 7 call sites (3 + 4, one inside `submitInlineUpload`) in `ChallengeDetail.autoLiftType.test.tsx` and
  `ChallengeDetail.consistency.test.tsx` used `form.querySelector('input[type="file"]')`, which is the
  camera input. They now use `#challenge-video-upload` so they keep testing Submit.
- New `VideoCaptureInput.test.tsx` cases: File identity + source tag per input, cancelled picker,
  disabled.
- New `src/pages/__tests__/ChallengeDetail.autoUpload.test.tsx` (7): empty weight on a weighted lift keeps the file and asks for the weight (canary: `weight.value === ""`); capture uploads that File
  (`calls[0][0] === file`) with the form's shown values and no Submit; Choose existing does not
  (canary: file name rendered and Submit enabled before asserting no call), then Submit uploads it;
  missing email keeps the file + message, then Submit uploads that File; malformed email (`sam@`)
  blocked by checkValidity on the auto path; failed auto-upload keeps file, Submit retries with the
  same File (`calls[0][0]` and `calls[1][0]` both `=== file`); never-resolving upload + Submit +
  second capture = exactly one call, pickers disabled.
- Android JVM test `FrontCameraHintsTest` (2): `appliesTo` true for VIDEO_CAPTURE only; extra names.
  `apply(Intent)` itself is not unit-tested (android.jar stubs throw on the JVM; no Robolectric).

## Mutation checks (all killed, all restored from in-memory copy, sha verified)
Evidence: `mutations-frontend.json`, `mutations-android.txt`. Each mutation re-read after write
(applied=true) and anchors matched exactly once.
| id | mutation | killed by |
|---|---|---|
| M1 | VideoCaptureInput capture user->environment | VideoCaptureInput capture test |
| M2 | home record row capture user->environment | PromptList record/upload pickers test |
| M3a | camera capture does not auto-upload | all 6 autoUpload tests |
| M3b | library pick also auto-uploads | "Choose existing … until Submit" |
| M4 | upload reads stale `selectedFile` state | capture test + retry test |
| M5 | missing-email guard removed | missing email test |
| M6 | auto path skips checkValidity | malformed email test |
| M7 | in-flight ref guard removed | second-upload test |
| M8 | failed upload clears the file | retry test |
| M9 | pickers not disabled while uploading | second-upload test |
| M10 | cancelled picker still calls onFileSelect | cancelled picker test |
| M11 | weight guard removed (`false && ...`) | empty-weight test only |
| M12 | `uploadInFlight.current = false` removed from finally | retry test (Submit dead after a failure) |
| A1 | Android appliesTo also matches IMAGE_CAPTURE | FrontCameraHintsTest (1 of 2 failed, gradle exit 1) |

Not guarded by any test: the `putExtra` calls in `FrontCameraHints.apply` and the `MainActivity` override itself (deleting either fails nothing). The override is verified by javap only.

## Gates
- tsc (`npx tsc --noEmit -p tsconfig.app.json`; bare `npx tsc --noEmit` checks 0 files): exit 2,
  43 errors, same set as `tsc-baseline.txt` (line/col stripped), none in changed files.
  `--listFilesOnly` confirms all 8 changed/new frontend files are in the program. Output: `tsc-implement.txt`.
- jest full, `--maxWorkers=4`: exit 0, 961 tests, 0 failed, 125 suites (baseline 950 / 124).
  Output: `jest-implement.json` (left untracked, like earlier sessions' result JSON).
- Android: `./gradlew compileDebugJavaWithJavac :app:testDebugUnitTest assembleDebug` with
  JAVA_HOME=/opt/homebrew/opt/openjdk@21, ANDROID_HOME=/opt/homebrew/share/android-commandlinetools:
  BUILD SUCCESSFUL; javap shows `MainActivity.startActivityForResult(Intent,int,Bundle)` calling
  `FrontCameraHints.apply` then `BridgeActivity.startActivityForResult`.
  The `app-debug.apk` built here carries whatever web assets were last cap-synced (stale); it is a
  compile check only, not a shippable APK. The deploy phase needs `npm run android:build`
  (vite build + cap sync) before publishing.

## Decisions for the user (consequences of the contract as written)
- A capture uploads with whatever lift type and weight the form shows at that moment. On a weighted
  multi-lift challenge that is Squat / 60 unless changed before tapping Record now; there is no
  chance to change it between capture and upload.
- On desktop, Record now is a plain file dialog, and a pick from it now uploads at once.

## Reference docs updated
- `docs/reference/easy-upload-flows.md`, `docs/reference/android-app.md` (one bullet each).

## Not covered
- No deploy, no browser run, no device/emulator run. Whether Chrome on Android / iOS Safari honour
  `capture="user"` for video, and whether the phone's camera app honours the intent extras, is unverified.
- Nothing pushed.

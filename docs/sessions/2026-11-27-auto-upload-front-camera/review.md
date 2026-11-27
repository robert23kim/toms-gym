# Review: front camera + auto-upload on capture (2026-11-27)

Reviewed (git show): e348258, ff62b07, 43c2b7c, 1c608ee, 101488f, fee2820 on feat/100-club (all unpushed).
Verdict: no blocker or major found. Four minor items below.

## What I ran, and what it did not cover
- jest, 5 affected suites, `--maxWorkers=4 --json`: exit 0, 5 suites / 59 tests / 0 failed
  (ChallengeDetail.autoUpload 7, .consistency 27, .autoLiftType 7, PromptList 12, VideoCaptureInput 6).
  Output: scratchpad jest-review.json. NOT run: the full suite, tsc, gradle, any mutation (read-only reviewer).
- javap on androidx.activity 1.9.2 (gradle cache) `ComponentActivity$activityResultRegistry$1`: onLaunch
  calls `ActivityCompat.startActivityForResult(Activity, Intent, int, Bundle)`; permissions go through
  `ActivityCompat.requestPermissions` instead. `ComponentActivity.startActivityForResult(Intent,int,Bundle)`
  is public and non-final. So the MainActivity override is reached by Capacitor's private activityLauncher.
- NOT done: no browser run, no device or emulator run, no deploy check.

## Checked against the contract, no issue found
- Rule 1: capture="user" only on #challenge-video-camera (VideoCaptureInput.tsx:29) and the home record row
  (PromptList.tsx:180). GolfUpload.tsx:149 and BowlingSheetUpload.tsx:189 stay "environment". No other capture= in src.
- Rule 2: handleFileSelect (ChallengeDetail.tsx:193-197) auto-starts only for source "camera"; library input tagged
  "library" (VideoCaptureInput.tsx:35). Test "does not upload a clip picked with Choose existing video" asserts no call
  after the synchronous path would already have called uploadVideo.
- Rule 3: startUpload(file, ...) (ChallengeDetail.tsx:221) gets the File as an argument; uploadVideo and
  reportUploadError use it (249, 323). email/liftType/weight are read from the render closure the handler came from,
  which is current at capture time.
- Rule 4: email / weight / checkValidity guards (224-238) keep the file and show what is missing. Auto lift type is in
  isBodyweightLift (line 76), so no weight check and weight "0" is posted (253).
- Rule 5: catch keeps selectedFile; finally releases uploadInFlight (333) so Submit retries (test covers it).
- Double submission: uploadInFlight ref set synchronously (240) before any await; Submit is disabled by isUploading
  (1235) and both pickers by disabled={isUploading} (1209). Test fires submit + a second change: one call.
- Block-scoped name from component scope: startUpload only reads component-level names (same set the old handler read)
  plus uploadFormRef/uploadInFlight; nothing from the lift-options IIFE (1140-1202).
- Android rule 6: override only adds extras then calls super; Capacitor's permission launcher and activityListener
  file callback are untouched. Extras applied only for ACTION_VIDEO_CAPTURE. node_modules not edited.
- Retargeted tests (e348258): no remaining ChallengeDetail test selects the first `input[type="file"]`; no e2e/prove
  script does either (only docs/sessions/2026-11-13-caleb-feedback/prove-c1.mjs:158, which already uses #challenge-video-upload).

## Minor items
R1. Input reset untested. VideoCaptureInput.tsx:20 `e.target.value = ""` lets the same clip be re-picked; no test
    references the input value (grep "value" in VideoCaptureInput.test.tsx: 0 hits) and M1-M12 has no reset mutation.
    Scenario: line deleted, re-picking the same library file after a dismissed form fires no change; every test stays green.
    Ask: assert the input value is "" after a pick (jsdom reports C:\fakepath\... otherwise).
R2. Android half has no guard and no device proof. MainActivity.java override and FrontCameraHints.apply putExtra calls:
    deleting either fails nothing (implement.md says so); FrontCameraHintsTest only checks appliesTo and string constants.
    AVD t30g has hw.camera.front=none, so the deploy phase cannot prove it on the emulator either. Whether the phone's
    camera app honours the extras is unverified; need a real-phone check (front camera opens from "Record now" in the APK
    built with `npm run android:build`) or report it as unverified.
R3. Capture path on an Auto lift type board is untested. Every autoUpload test waits for select.value "Squat"
    (ChallengeDetail.autoUpload.test.tsx settledForm). Low risk because startUpload is shared with the Submit path the
    autoLiftType tests cover, but a capture-on-Auto test (lift_type "Auto", weight "0", no weight prompt) is missing.
R4. 2.2 MB jest JSON in unpushed history. 1c608ee added docs/sessions/2026-11-27-auto-upload-front-camera/jest-implement.json
    (blob 2,200,852 bytes); fee2820 removed it from tracking. Pushing keeps it in the repo forever. Removing it needs a
    history rewrite of unpushed commits, which this workflow forbids: decision for the user.

## Decisions already flagged by the implementer (agree, not defects)
- A capture uploads with whatever lift type/weight the form shows (e.g. Squat/60 or 100 Club Squat/0).
- On desktop, Record now is a plain file dialog and its pick uploads at once.
- The APK hint applies to every in-app video capture (WebView does not expose user vs environment).

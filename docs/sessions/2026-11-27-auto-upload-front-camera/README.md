# Front camera + auto-upload on capture (2026-11-27)

## What changed
- Two video capture inputs are `capture="user"`: ChallengeDetail "Record now" and the Home "Record your <lift>s now" row. Photo inputs stay `environment`.
- ChallengeDetail: a camera capture uploads at once; "Choose existing video" still waits for Submit. Upload takes the File as an argument (no stale state). Incomplete form keeps the file and says what is missing. A failed upload keeps the file; Submit retries.
- Android: `MainActivity.startActivityForResult` + `FrontCameraHints` add three front-camera extras to video-capture intents (hints only).
- Shipped: frontend rev my-frontend-00209-6rt; APK https://my-python-backend-quyiiugyoq-ue.a.run.app/s/3mEMUr. Commits e348258, ff62b07, 43c2b7c, 1c608ee, 101488f, fee2820.

## Proof per surface
| Surface | Verdict | Mechanism / limit |
|---|---|---|
| Prod web, Record now uploads on capture, library does not | Proven (refute rerun: 32 checks, 0 failed) | Playwright, non-GETs faked, file injected via setInputFiles. Not a real camera, real backend or GCS. No real write reached prod (request log: 0 hits on signed-url/finalize/analyze). |
| `capture="user"` on the two video inputs | Proven as attribute | Bundle grep: `user` twice, `environment` three times (all image). Home row only renders with a patched /competitions response. Attribute is not lens behaviour. |
| APK: Record now opens a camera | FAILED | Emulator opened the photo picker. No `<queries>` in the manifest at targetSdk 35, so the camera app is hidden and Capacitor falls back. |
| APK: front-camera extras on the intent | FAILED / not observed | No VIDEO_CAPTURE intent was ever started. |
| Extras make the camera app use the front lens | Unverified | Emulator camera stayed on the back lens with and without extras; front device never opened (AVD front camera emulated, cause not isolated). |
| Phone Chrome / iOS Safari front lens | Unverified | No real phone. |

Other qualifiers: tsc is not green (`tsc -p tsconfig.app.json`: 43 pre-existing errors, none in changed files; bare `npx tsc --noEmit` checks 0 files). Jest 961/961. Android Java override has only a predicate test.

## Still unverified
Front lens on any real device, browser or APK. The emulator run talked to prod directly (one `/log-error` POST, no DB row); it was not routed.

## Next
1. Decision: add `<queries>` (VIDEO_CAPTURE, IMAGE_CAPTURE) to AndroidManifest.xml, rebuild with `npm run android:build`, republish, re-run the emulator tap. Without this the APK never opens a camera, so the feature does not work in the app.
2. Test on a real phone (APK and browser). If the camera app ignores the hints, an in-app recorder is the only route: decision for you, not built.
3. Decision: capture uploads with the form's current lift type/weight (Squat/60 on weighted multi-lift challenges). Add a confirm step?
4. Decision: desktop file-dialog picks via Record now now upload at once.
5. Behaviour change: empty weight on a weighted lift is now blocked before upload.

## Retro
- Good: mutation checks on 14 guards; refuter reran the prove script independently.
- Bad: the APK shipped without being tapped on an emulator first; the missing `<queries>` would have been caught by a deploy-step smoke test. The reference doc's "fixed" claim about camera permissions was never re-verified.
- Change: smoke-test the APK capture path before publishing the link.

Files: gate.md, implement.md, deploy.md, prove.md, refute.md, review.md, prove-* scripts and logs.

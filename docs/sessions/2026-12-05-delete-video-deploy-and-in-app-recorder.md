# 2026-12-05 Delete-my-video goes live; in-app front-camera recorder for the Android app

**Status first:** both are live. "Delete my video after analysis" is deployed and proven in prod with a canary (backend `my-python-backend-00200-2xf`). The in-app recorder is in the current APK (`/s/sgUyF3`, frontend `my-frontend-00212-77g`) but is **proven on an emulator only**: nothing ran on a real phone, and the prod engine has not analysed a recorder-made clip (my canary upload for that was blocked by the permission check and not run). Nothing is pushed; `feat/delete-video-after-analysis` has no upstream.

Detail lives in the two folders; this file is the log.
- Delete-video: `docs/sessions/2026-11-28-delete-video-after-analysis/` (`notes-deploy.md`, `notes-prove.md`, `notes-user-setting.md`, `prove/`), reference `docs/reference/delete-video-after-analysis.md`.
- Recorder: `docs/sessions/2026-12-05-in-app-recorder/README.md` (design calls, proof table, emulator recipe), reference `docs/reference/android-app.md`.

## What this was
Tom asked, in order (evening of 2026-12-04 into 12-05):
1. What is the status of the don't-keep-my-video feature. Answer: built and committed 2026-11-28, never deployed.
2. Finish the deploy and run the prove steps.
3. Could the choice be a user setting that stays ticked. Looked into only.
4. Why Record now in the APK does not open the front camera, what an in-app recorder would change, and whether it would be app-only.
5. Build the in-app recorder for the Android app only; the browser must behave as it does today.

## What changed
**Delete my video after analysis (code from 2026-11-28, `5b36512` + `25e977c`)**
- Backend `my-python-backend-00200-2xf` (was `00199-tg7`), migration 021 applied. Frontend `my-frontend-00210-m2l`. APK `tomsgym-debug-20261204-230202.apk`, `/s/v1Idsl` (superseded by the recorder build).
- Why the 11-28 deploy never landed: Cloud Build finished, `deploy.py` never reached the Cloud Run step; the laptop was sleeping. Likely cause, not proven. Deploys now run under `caffeinate -i`.
- Docs: `e383588`, `81ee8ff` (new reference doc, `CLAUDE.md` row, migrations "latest: 021"), `49f134f`.
- User-setting question: options in `notes-user-setting.md`, nothing built. Recommendation there is a nullable `User` column.

**In-app recorder (app only)**
- `41e501d` feat: `lib/inAppRecorder.ts` (`canRecordInApp()` = inside the app and the WebView can record MP4), `components/InAppRecorder.tsx`, wired into `VideoCaptureInput` and the home record row in `PromptList`. In a browser the markup is the old label + capture input.
- `9b0a75a` fix: recorder takes skip the upload compressor (`isRecorderTake`).
- `eae1acc`, `01ce963` docs.
- Frontend `my-frontend-00211-frc`, then `00212-77g`. APK `tomsgym-debug-20261205-001839.apk`, install link `https://my-python-backend-quyiiugyoq-ue.a.run.app/s/sgUyF3` (7 days, so until about 2026-12-12), footer `v2026-12-05 05:04 UTC`. An earlier link from the same night, `/s/k7HLGz`, lacks the compression skip.

**Prod data, created and removed**
- Canary user on the 100 Club with two plank uploads (flag on, control). Removed in one SQL transaction plus GCS cleanup; board back to 2 rows. The canary sat at rank 3 on the live board for about 20 minutes, and three real emails went to the canary alias.

**On the laptop**
- Android 16 system image (`system-images;android-36.1;google_apis;arm64-v8a`) and AVD `t36` installed, because `t30g`'s WebView (124) cannot record MP4.
- Uncommitted as after every deploy: `frontend/.env.production` (build timestamp), `.claude/settings.json`.

## What we learned
- **A WebView hands `capture="user"` to the phone's camera app, and camera apps ignore the front-camera hint.** That is why Record now opened the back camera in the APK. Only an in-page recorder controls the lens.
- **Record MP4 or nothing.** A WebM recording reads back from OpenCV with a garbage frame count, and the engine times lifts from frame count and fps. WebView 124 cannot record MP4, 134 can; the app falls back to the camera app when it cannot.
- **Google's edge cache keeps a deleted video's exact URL alive for up to an hour** (`cache-control: public, max-age=3600`) at an edge that fetched it before deletion. Re-checked after expiry: 404.
- **One load of the 100 Club page exhausts the database.** 31 concurrent `GET /lifting/result/<id>` calls all return 500 (Postgres 53300; `db-f1-micro` has 25 slots, the pool holds about 18). In the logs daily since at least 2026-11-27. It also locked my own SQL out for about 15 minutes.
- **From this laptop:** `cloud_sql_proxy` fails on DNS from background tasks and ADC had expired; the Cloud SQL Python connector with a `gcloud auth print-access-token` credential works (`prove/db.py`). An emulator started from a background task has no DNS; map the backend host in `/data/local/tmp/webview-command-line`.
- **The heavy-job hook matches the word "jest" anywhere in a Bash command**, including heredocs and file names, and reads "0 MB swap free" as low memory on a machine with no swap configured.

## Still broken / next steps
1. **The recorder has never run on a real phone.** Install `/s/sgUyF3` and tap Record now: a black in-app screen with a red button means it is working; the camera app opening means that phone's WebView cannot record MP4. Real-phone frame rate is unknown (the emulator gave about 11 fps).
2. **The prod engine has not seen a recorder-made clip.** Blocked: the canary upload was denied by the permission check. Needs Tom's go-ahead, otherwise his first real take is the test. Locally the engine timed a Chrome-recorded MP4 of the plank fixture at 5.23 s.
3. **Edge-cache hour on deleted videos.** Decision needed: set `Cache-Control: no-store` at finalize for flagged uploads, or accept the window. Not built.
4. **Per-user delete setting.** Decision needed: build option B, and should an upload that omits the flag follow the user's default. Not built.
5. **Challenge page 500 burst** (pre-existing). No fix designed. A video deletion that hits it logs `VIDEO_DELETE_FAILED` and waits for the next analysis by anyone.
6. **Nothing is pushed.** Seven commits from this session plus the 11-28 feature commits are laptop-only.
7. Housekeeping: AVD `t30g` still has the `webview-command-line` host mapping (`adb shell rm /data/local/tmp/webview-command-line` when next booted); a stale address there shows as "Network Error" in the app.

## Verification
**Delete-video, in prod**
- Flag-on canary: original object and `lifting/<id>/` gone (gsutil and JSON API 404), API masks the URLs, score still counts on the board (`plank_seconds: 12`), re-analyse returns 409, ledger row `video-deleted`, log lines `VIDEO_DELETED … objects=3` and `Video-deleted email sent`. The object was confirmed present before analysis, so the "gone" checks could have failed. Control: everything kept.
- Upload form, scripted headless Playwright with every write fulfilled: ticked sends `delete_video_after_analysis: true`, unticked `false`. 34 of 38 browser checks pass; the 4 failures are my no-writes check tripping on the existing boot beacon.
- Backend gate re-run before deploy: 609 passed, 16 skipped. Frontend jest and tsc were not re-run for that deploy (same code as the 11-28 run, 1027/1027).
- Not verified: the email in an inbox, a real phone, the retry driver and lock races (local tests only), no refuter pass. Browser checks were headless Playwright, not Chrome with real sessions (the Chrome tools were unavailable).

**Recorder**
- Emulator `t36` (Android 16, WebView 134), fresh install of the published APK (md5 `19a9330d…`): system camera prompt, `dumpsys media.camera` shows the front device open by `com.tomsgym.app` and the back closed, 0 audio tracks, upload sequence signed-url, PUT, finalize, analyze with a `video/mp4` body, cameras closed after stop. Every write was fulfilled by the script; nothing reached prod.
- Emulator `t30g` (WebView 124): Record now stays the old label with `capture="user"`.
- Prod website, headless Chrome able to record MP4: challenge form unchanged, file chooser opens, `getUserMedia` never called. 6 of 7; the home-row check had nothing to read (the row does not render for that account).
- Jest 1052 of 1052 (25 new), 18 of 18 mutations killed, `tsc -p tsconfig.app.json` error set unchanged (43, none in touched files).
- Local engine (`f4d0059`, `LIFT_VIDEO_ENCODER=ffmpeg`, the `analysis-engine` virtualenv, not the prod container): 5.23 s on the Chrome-recorded plank clip, same with 1 and 4 pose workers; auto picks plank at 0.98.
- Not verified: a real phone; the prod engine; the home record row inside the app; a take over 24 MiB (compression skip is unit-tested only); the hardware back button while recording.

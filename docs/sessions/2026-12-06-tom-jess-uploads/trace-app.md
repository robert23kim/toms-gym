# App and recorder trace (recovered from the workflow journal)

The trace agent could not write this file during the run: the disk filled (ENOSPC). This is its returned result, unedited.

## summary

BLOCKED: the notes file was not written. My read-only `docker pull` of the prod engine image `gcr.io/toms-gym/bowling-service:situpfix-350690f` (about 1.7 GB) filled the disk, and every Bash call since fails with ENOSPC. To free it: `docker rmi gcr.io/toms-gym/bowling-service:situpfix-350690f`, and delete /private/tmp/claude-502/s/549965500756/scratchpad/rot. The full trace is in the fields above. No production writes and no SQL were made.

**Why sideways:**
- **Where it happens:** the activity is not orientation-locked (`AndroidManifest.xml:12-18`), and `MediaRecorder` has no orientation option and writes no tag (`InAppRecorder.tsx:124`).
- **Inferred mechanism (not tested on a phone):** with rotation locked the display stays portrait, so a phone on its side records portrait frames with the room turned 90 degrees.
- **Per clip:** five of six are sideways and need the same 90-degree clockwise turn: Tom situp, pushup and plank, and Jess situp and plank. Jess's squat is upright.
- **Nothing between upload and engine handles rotation,** but the engine honours a rotation tag. I tagged a copy with `ffmpeg -display_rotation:v:0 -90 -i in.mp4 -c copy -movflags +faststart out.mp4`; it read upright in OpenCV 4.13 on macOS and in 5.0.0 in an older Linux engine image, with frame count 1447 against 1447 read.
- **Not verified:** the prod image itself. Its run failed when the disk filled.
- **Separate finding:** orientation is not shown to be why Jess's situps were counted as squats. The classifier uses only joint angles, and b3217061's video is gone.

**Best fixes:**
- **Stored clips:** rewrite the five originals (tag or pixel rotate) and re-analyse. No deploy is needed. The overwrite is irreversible; local copies are in clips/.
- **Future clips:** the recorder reads gravity from `devicemotion` during the take (no native plugin needed) and writes a rotation tag. Needs a new APK only.
- **Phones still on the old APK:** only engine self-detection helps, and it is the option that risks today's upright camera-app uploads.

**b3217061:** the API returns 409 for both Change and re-analyse because the video is deleted, so SQL is the only route. `UPDATE "Attempt" SET lift_type='Situp', lift_type_source='user', lift_type_confidence=NULL WHERE id='b3217061-…' AND lift_type='Squat' AND video_deleted_at IS NOT NULL` takes Jess from 58.5 to 46.5 (this attempt scores 30 instead of 42). The pages keep showing squat unless `report.lift_type` is also patched. Decision needed (Tom): credit 30 or the raw 42.

**Re-analyse:** POST /lifting/analyze/<id>. It nulls the report until the run completes, does not reclassify, sends no second email, and deletes nothing for these six.

## whySideways

BLOCKED: the notes file was not written. The disk filled up partway through, after my read-only `docker pull` of the prod engine image `gcr.io/toms-gym/bowling-service:situpfix-350690f` (about 1.7 GB, digest fd3af7b2…2959612). Every Bash call now fails with ENOSPC, and the brief rules out using Write instead. To free the space: `docker rmi gcr.io/toms-gym/bowling-service:situpfix-350690f`, and delete /private/tmp/claude-502/s/549965500756/scratchpad/rot (about 16 MB). Check `df` afterwards, because Docker Desktop's disk image may not shrink straight away. All findings are below.

WHAT I READ IN CODE:
- The activity has no fixed orientation. `frontend/android/app/src/main/AndroidManifest.xml:12-18` sets no `android:screenOrientation`, so it uses the default "unspecified" and follows the sensor only when the phone's auto-rotate is on.
- Rotation does not restart the activity. Line 13 `configChanges` includes `orientation`, so the WebView just resizes.
- `MainActivity.java:7-16` only adds front-camera hints to the camera-app intent. There is no orientation code anywhere in the Android project.
- `InAppRecorder.tsx:73` asks `getUserMedia` for a landscape size (`width ideal 1280, height ideal 720`). Every recorder file is still 720x1280, and constant across all frames (ffprobe, per frame, all six clips).
- `InAppRecorder.tsx:124` is `new MediaRecorder(stream, {mimeType, videoBitsPerSecond})`. The MediaRecorder API has no orientation option, and the code reads no sensor (`:115-149`).
- The file is built from the raw chunks (`:134`). The mirroring is CSS on the preview only (`:164`).
- Recording starts on the tap, with no countdown (`:199-208`). So the phone is put down after recording has started.
- None of the six files has a rotation tag (lead's measurement; I saw no tag in the container tags either).

WHAT I AM INFERRING ABOUT ANDROID AND THE WEBVIEW (not verified on a phone):
- Chromium on Android rotates camera frames to match the display's rotation. A portrait display therefore gets portrait frames, which is why the landscape request came back 720x1280.
- With auto-rotate off (or locked), a phone lying on its side keeps a portrait display. The frames stay portrait, so the room is turned 90 degrees inside them.
- Every clip being 720x1280, sideways or not, fits a display that stayed portrait.
- Held upright (Jess's squat), portrait frames are simply upright.
- The phone's own camera app writes upright pixels or a rotation tag based on the accelerometer, whatever the rotation lock says (Android's `setOrientationHint`). That is why camera-app uploads come out upright. Web MediaRecorder has no equivalent.
- All five sideways clips have the floor at the right edge, which means the phone's top was pointing left.

PER CLIP (from the contact sheets I viewed):
- Sideways, needing a 90-degree clockwise turn (ffmpeg `transpose=1`, or a display rotation of -90): tom-situp 192f142f, tom-pushup 51d98a80, tom-plank 050d27e1 (the lead had not listed this one), jess-situp 4c12887b, jess-plank 09dcef4f.
- Upright, needing nothing: jess-squat 4b1051dc.

KEEP THIS SEPARATE FROM "SITUPS COUNTED AS SQUATS". Nothing shows orientation caused the Squat pick on b3217061:
- The classifier uses joint angles only (`lift_type_classifier.py:1-9`), and a test runs it at 0, 90 and 180 degrees (`tests/test_lifting/test_lift_type_classifier.py:23-33`).
- b3217061's orientation can no longer be known: `gsutil ls` finds neither its original nor anything under `lifting/<id>/`, while the 192f142f canary still lists.
- Jess's surviving sideways situp was still typed Situp, though only at 0.171.
- A squat score needs knee and hip cycles plus "stands": both the knee's and the hip's 90th-percentile angle at 150-165 degrees or more (`lift_type_classifier.py:180-195`). Real situps have bent knees, so a squat score of 0.506 means the pose saw the legs nearly straight in at least 10% of frames. Sideways footage degrading the pose is a plausible cause, but it is unmeasured.

WHAT SIDEWAYS DOES BREAK in the engine (read, not measured):
- `camera_view` is chosen from horizontal spreads only, shoulder versus hip x-distance (`src/lifting/pose/camera_view.py:4-37`).
- The front-view rep signal is `abs(shoulder.y - wrist.y)` in image coordinates (`rep_segmenter.py:20-29`, `:187-189`).
- `analyze.py:298-312` tries both views and keeps whichever finds more reps. That plausibly explains Tom's side-on sideways pushup being stored as `front`.
- `compute_back_angle` measures against the image vertical (`joint_angles.py:87-103`) and is one of squat's primary angles (`config.py:126-128`).
- Situp is `side_view_only` (`config.py:194`), so its rep counting does not depend on the view.

## orientationAtCapture

What the recorder could know about which way is down:
- **`screen.orientation`:** reports the display's orientation. With rotation locked it stays portrait-primary, so it is blind in exactly the failing case (inference).
- **Track settings:** `MediaStreamTrack.getSettings()` gives the frame size (720x1280), not gravity.
- **Gravity:** `devicemotion` `accelerationIncludingGravity`, or `deviceorientation`. These are plain web APIs that read the accelerometer whatever the rotation lock says, and Android WebView normally exposes them with no permission prompt. That is inference; it has not been checked on Tom's or Jess's phone, nor on emulator t36. Gravity along the device's x-axis tells 90 from 270 degrees.
- **No code reads any of these today.** grep for `devicemotion`, `deviceorientation` and `screen.orientation` in `frontend/src` finds nothing.
- **Installed Capacitor plugins:** app, preferences, splash-screen, status-bar (`frontend/package.json:6-10`, `android/capacitor.settings.gradle`). None of them gives motion or screen orientation.
- **No new native plugin is needed** to read gravity, since `devicemotion` is a web API. Locking the activity to landscape while recording would need `@capacitor/screen-orientation` (new plugin plus a new APK); `screen.orientation.lock()` usually fails outside fullscreen (inference).
- **When to sample:** during the take, not at the tap. The user taps and then puts the phone down (no countdown). Take the dominant gravity axis over the recording, or from the first few seconds after the phone settles, and refuse to tag if gravity points mostly along the device's z-axis (phone lying flat).
- **Any recorder change needs a new APK.** `capacitor.config.ts:7-9` sets no `server.url`, so the APK bundles its web assets, and the installed sgUyF3 build keeps producing sideways clips until it is replaced.

## existingRotationHandling

There is none between upload and analysis.

**Upload path**
- The upload page calls `ChallengeDetail.tsx:277-291` with compression `off` for recorder takes.
- `lib/upload.ts:62-66` asks for a signed URL with only `{filename, content_type}`.
- The PUT sends the raw bytes.
- `lib/upload.ts:91-96` finalizes with `{object_name, public_url, competition_id, lift_type, weight, email, delete flag}`.
- `upload_routes.py:594-668` and `_create_attempt_record` (`:108-166`) store no orientation.

**Dispatch**
- `ChallengeDetail.tsx:310` calls `triggerLiftingAnalysis`, which POSTs to `/lifting/analyze/<id>` (`lifting_routes.py:77-120`).
- `queue_lifting_analysis` (`:19-74`) runs, then Cloud Tasks hits `jobs_routes.py:64-85`, which calls `lifting_processor._process_job`.
- The payload is only `{video_url, attempt_id, lift_type[, candidates]}` (`lifting_processor.py:230-241`). It never sends `camera_view` or any rotation.

**Engine**
- `/analyze-lift` accepts `camera_view`, `no_overlay`, `lift_type` and `candidates` only (`service/app.py:337-352`). There is no rotation parameter and no normalize step.
- It downloads by GCS API (`:89-105`), then calls `analyze_lift` directly (`:380-388`).
- **What does exist:** `open_video` sets `CAP_PROP_ORIENTATION_AUTO=1` (`src/bowling/video/io.py:21-22`), so a rotation tag would be honoured. Every lifting reader uses it (`pipeline.py:73,128,298,386,515`; `pose/parallel.py:61,276`; `pose/estimator.py:306,354`; `hybrid_backend.py:138`) except `plank_analyzer.py:201,282,634`, which call `cv2.VideoCapture` directly.
- The recorder files carry no tag, so none of this applies to them today.

**Measured: would a tag work?**
- I tagged a copy with `ffmpeg -display_rotation:v:0 -90 -i tom-situp-192f142f.mp4 -c copy -movflags +faststart out.mp4`. ffprobe reports rotation -90.
- **macOS, engine venv (OpenCV 4.13):** the default orientation-auto is already 1, so even plain `VideoCapture` returns 1280x720 frames. I viewed them and they are upright. Width and height props agree. The remux also fixes the frame count: 1447 reported and 1447 read, against 1456 reported for the fragmented original. fps reads 23.94.
- **Older Linux engine image `situp-13b49b5`, local (cv2 5.0.0):** default auto 1, frames 1280x720, count 1447.
- **Not verified:** the prod digest `situpfix-350690f`. It was pulled, but the run failed when the disk filled. `requirements-service.txt:4` is unpinned (`opencv-python-headless>=4.5.0`).
- Only a stream-copy remux was tested, not a tag written into a fragmented MP4.

## relabelDeletedAttempt

THE API CANNOT DO IT
- `POST /attempts/<id>/lift-type` returns 409 because `video_deleted_at` is set (`attempt_routes.py:243-244`). The check comes before the "unchanged" path (`:246-256`), so even the Yes button on "Is this a squat?" returns 409. The retention doc says the same at line 18.
- `/lifting/analyze` also returns 409 (`lifting_routes.py:95-96`).
- So SQL is the only way, run by the lead. I did not run it.

STATEMENT 1, attempt row only (minimum):
`BEGIN; UPDATE "Attempt" SET lift_type = 'Situp', lift_type_source = 'user', lift_type_confidence = NULL WHERE id = 'b3217061-94da-4e3d-a0af-55100b9e0642' AND lift_type = 'Squat' AND video_deleted_at IS NOT NULL; -- expect UPDATE 1, else ROLLBACK
COMMIT;`
- `source='user'` with confidence NULL is what the Change endpoint writes (`attempt_routes.py:263`). The frontend only knows user or auto (`lib/types.ts:196`).
- It also removes the 0.261 confirm prompt, whose buttons both return 409.
- weight_kg (0) and status (completed) stay as they are.

WHAT THE BOARD WOULD SHOW
- The board reads `a.lift_type` from Attempt, plus `report->>'total_reps'` and `rep_metrics[].form_score` (`competition_routes.py:433-447`).
- Situp is quality-scored (`challenge_leaderboard.py:32-34`, `:51-66`): 42 reps, 18 of them at form 70 or higher, gives 18 + 0.5 x 24 = 30.0 (Squat gave 42).
- I recomputed Jess's row with `rank_challenge` from the frozen rows. The "before" run reproduced the live 58.5, so the recompute is sound.
- Before: score 58.5 (Situp 3.5, Squat 52, Plank 3, Pushup 0).
- After: score 46.5 (Situp 33.5, Squat 10, Plank 3); history becomes 30 / 3 / 10 / 3.5.
- She stays rank 3 of 3, quota 100 not met, no type bonus (the leaders are Toka on Situp at 166 and caleb on Squat at 110).
- The leaderboard is computed on every read, so it changes at once. The champions cache only covers ended challenges.

WHAT THE PAGES WOULD SHOW AFTER STATEMENT 1
- The result and status pages key off `report.lift_type`, which stays "squat" (`VideoPlayer.tsx:444,783,797,811,932`; `AnalysisStatus.tsx:287-313`).
- They would keep saying squat and 42 reps with squat metrics, while the type line says Situps.

STATEMENT 2, optional, makes the pages agree:
`UPDATE "LiftingResult" SET report = jsonb_set(jsonb_set(report, '{lift_type}', '"situp"'), '{detected_lift_type}', '"situp"') WHERE attempt_id = 'b3217061-94da-4e3d-a0af-55100b9e0642';`
- report is JSONB (`migrations/007_lifting_result.sql:9`).
- The page then shows the situp layout with clean 18 of 42. The situp metric filter (`liftCoaching.ts:55`) keeps only rom, control and tempo.

FIELDS MISSING because a squat analysis made the report:
- Each rep's metrics are rom, control, elbow_stability, shoulder_swing, tempo. A situp report has hips_planted and feet_planted, and its reps are segmented on the trunk-lift angle (`config.py:174`); this one was segmented on knee-angle cycles (`config.py:127`).
- `lift_type_scores` stays squat 0.506 / situp 0.477.
- Both 30 and 42 come from a squat analysis of a situp video. The form scores behind the half-credit rule are squat or arm metrics, not situp quality.

DECISION NEEDED (Tom)
- Credit 30, which is what statement 1 gives.
- Or credit raw 42: also strip the per-rep scores (`report - 'rep_metrics'`). `attempt_rep_score` then falls back to raw reps (`challenge_leaderboard.py:62-64`), the board shows Situp 45.5 and total 58.5, and the page loses its per-rep detail.
- The true situp count cannot be recovered.

BACKUP
- The pre-change row is frozen in evidence/prod-rows-before.json.

## reanalyseRecipe

THE CALL
- `curl -X POST https://my-python-backend-quyiiugyoq-ue.a.run.app/lifting/analyze/<attempt_id>`, with no body and no auth (`lifting_routes.py:77-120`).
- Expect 200 `{status: queued, message: "Re-queued for analysis"}` when the existing result is completed or failed, or stale for 30 minutes or more.
- 409 if the video was deleted; 200 "Analysis already in progress" while it is queued or processing.

WHAT IT OVERWRITES
- At once, the LiftingResult row (`:46-59`): processing_status becomes queued, and annotated_video_url, summary_url, report, processing_time_s and error_message become NULL.
- From then until completion, the board scores the attempt as pending (`attempt_lifts` returns None, `consistency.py:150-160`).
- **A failed re-run leaves status failed with no report, so the score is lost.** The only backup is evidence/prod-rows-before.json; restoring it means SQL.

HOW IT RUNS
- In prod (tasks mode) Cloud Tasks calls `jobs_routes.py:64-85`, which calls `_process_job` (`lifting_processor.py:208`).
- **It re-runs as the attempt's current explicit type, with no reclassification.** Auto is sent only when `Attempt.lift_type = 'Auto'` (`:234-241`, `:303`). To re-test the classifier, the lead would first have to run `UPDATE "Attempt" SET lift_type = 'Auto' ...` by SQL, because the API refuses Auto. The attempt then sits as pending on the board until the run finishes.

ON COMPLETION
- The report is written, and Attempt.status is set to completed (`:270-294`). lift_type is not touched unless it is Auto.
- The engine overwrites the same `lifting/<id>/annotated.mp4` and `summary.json` (`app.py:399-421`). Old clips whose names differ stay behind.
- The objects have no Cache-Control set (`gsutil stat`), so viewers may get the old annotated video for up to an hour.

EMAIL AND DELETION
- **No second email.** `notify_analysis_complete` reserves `(result_type, attempt_id)` with `ON CONFLICT DO NOTHING` (`analysis_notify.py:120-122`, `:233-236`).
- **No deletion for the six.** All have `delete_video_after_analysis = false`, and retention returns "kept" (`video_retention.py:144-146`).
- The retention sweep may still delete up to 5 other pending attempts' videos (`lifting_processor.py:187-196`).

ORDER FOR THE STORED CLIPS (option E)
1. Rewrite the object.
2. POST analyze.
3. Poll `GET /lifting/result/<id>` until completed.
4. Compare with the board and evidence.

Option B instead: deploy, set `capture_rotation` by SQL, then POST analyze.

## options

- **E-rewrite-stored** (storage (no code)): Fix only the five sideways originals (192f142f, 51d98a80, 050d27e1, 4c12887b, 09dcef4f); leave 4b1051dc as it is. Two ways to make each upright copy: (1) tag only, the verified command `ffmpeg -display_rotation:v:0 -90 -i <orig> -c copy -movflags +faststart <out>`, which needs prod OpenCV to honour the tag (proven on 4.13 and 5.0.0, not on the prod digest); or (2) rotate the pixels, `ffmpeg -i <orig> -vf transpose=1 -c:v libx264 -crf 18 -preset veryfast -an -movflags +faststart <out>` (untested here; it does not depend on tag handling but re-encodes). Upload over the same `videos/...` object, keeping Content-Type video/mp4, then POST /lifting/analyze/<id>. The bucket write and the re-analyse are the lead's call. Fixes stored clips: True; future clips: False. Cost: No migration, APK, backend or engine deploy. Five uploads and five re-analyses. Risk: The overwrite is irreversible (bucket versioning is suspended); the originals are kept in docs/sessions/2026-12-06-tom-jess-uploads/clips. Each re-analysis nulls the report until it completes. The public URL may serve the sideways copy for up to an hour (default max-age 3600). Tag variant: prod OpenCV unverified, and plank_analyzer bypasses open_video (defaults on in 4.13 and 5.0).
- **A-tag-in-recorder** (frontend recorder (APK)): InAppRecorder samples gravity from devicemotion during the take, then patches the MP4's tkhd display matrix in the Blob before upload (moov is at the front of Chromium's fragmented MP4). Never rewrite pixels. Fixes stored clips: False; future clips: True. Cost: Frontend only plus a new APK. No migration. No backend or engine deploy if prod OpenCV honours the tag. Risk: Patching tkhd in a fragmented file in JS is untested. devicemotion in the WebView is unverified. Phones on the old APK keep producing sideways clips. Camera-app uploads and the browser are untouched (canRecordInApp is native-only, inAppRecorder.ts:15-19). If the tag is wrong (phone flat, ambiguous gravity), the clip comes out worse, so write no tag when unsure.
- **A-canvas** (frontend recorder (APK)): Draw camera frames rotated onto a canvas and record canvas.captureStream() instead of the camera track, so the file is upright pixels. Fixes stored clips: False; future clips: True. Cost: New APK. No backend or engine work. Risk: Phone CPU and frame rate (frame timing is already variable at about 24 fps), and more code in the preview path. Upright everywhere with no dependence on tags.
- **B-rotation-column** (APK + backend + engine): The recorder sends rotation 0/90/180/270 in finalize. Migration 022 adds Attempt.capture_rotation SMALLINT NULL. The processor adds `rotation` to the payload only when it is non-null and non-zero, so other payloads stay byte-identical. The engine, right after download (service/app.py:369), remuxes input.mp4 with -display_rotation (or rotates the pixels) so every reader, including plank_analyzer, sees upright frames. Optionally return the field to the API and rotate the original player with CSS. Fixes stored clips: True; future clips: True. Cost: Migration 022, backend deploy, engine deploy, new APK. Stored clips: one SQL UPDATE per attempt for capture_rotation, then a re-analyse; no object rewrite. Risk: Low for camera-app uploads (null means unchanged). The original video still plays sideways in VideoPlayer's fallback and in attempt history unless the frontend rotates it. The most moving parts of any option.
- **C-object-metadata** (engine (+ backend signing for future clips)): The engine reads x-goog-meta-rotation from the blob it already downloads (app.py:103-104) and applies it at intake. Stored clips: `gsutil setmeta -h x-goog-meta-rotation:270` per object. Future clips: the signed URL has to sign that header, which means upload_routes.py:195-213 plus the recorder. Fixes stored clips: True; future clips: True. Cost: Engine deploy only for stored clips (no migration). Backend and APK changes for future clips. Risk: The rotation is invisible to the backend and frontend. Setting metadata is a bucket write.
- **D-engine-detects** (engine): At intake, when the file has no rotation tag, run pose on about 8 sampled frames at 0/90/270 degrees and pick the rotation with clearly better keypoint confidence and coverage (like the 0/90/180/270 retry on bowling sheets), then apply it as in B. Fixes stored clips: True; future clips: True. Cost: Engine deploy only: no APK, no migration. Adds a few seconds of pose work per clip. The only option that also covers phones still on the old APK. Risk: Highest risk to today's upright camera-app uploads. Body direction cannot decide it: an upright squat has a vertical body, an upright situp, pushup or plank a horizontal one. Needs a large-margin rule and must re-pass the 51-clip auto eval with identical results, plus these six clips.
- **ops-auto-rotate** (user behaviour): Turn phone auto-rotate on before recording, or keep the phone upright. Inferred to give landscape upright frames, because the activity is not orientation-locked and handles rotation in place. Fixes stored clips: False; future clips: True. Cost: Zero code. Risk: Untested. Rotating mid-take may change the frame size mid-stream. Test first with a 5-second clip and check the dimensions with ffprobe.

# Judge notes: 2026-12-06 in-app recorder clips (Tom + Jess)

Every engine number below is a macOS laptop run of engine 350690f (CPU, prod env flags, lift candidates as prod sends them). Docker was down, so nothing here ran on Linux or on Cloud Run. No production writes, no SQL, nothing pushed. Three read-only `gcloud storage` calls (bucket describe, `ls -a`, `ls --soft-deleted`).

Scratch: `judge-work/` (runner `jrun.py`, queue `jq.sh`, manifests `m1.txt` `m2.txt`, per-run JSON in `runs/`, timestamp scorer `match.py`, in-place MP4 rotation tagger `mp4_rotate.py`, frame strips in `frames/`).

## 0. Headline

Not verified by anything below: the prod image's OpenCV (Docker was down), Cloud Run's host, and any phone or emulator run of the recorder.

- The recorder does store sideways pictures (5 of 6 clips), but that broke one clip, not six: **c2, Tom's pushups, 10 for 29**. Turned upright with no re-encode the laptop counts 28.
- **c4 (39 of 39) and c6 (103.9 of 105.0 s) are good as stored.** Turning them upright makes them slightly worse.
- **"Jess's situps counted as squats" is attempt b3217061**: a 0.26-confidence guess that was credited at once and whose video was deleted with the result. Orientation as its cause is not shown; the footage is unrecoverable; 42 is not a situp count.
- A second wrong type: **c5 (4c12887b) is Jess's 5 pushups stored as 4 situps** (confidence 0.17). Upright it classifies as nothing, so rotation does not fix it.
- **c1 (Jess's squats, 10 for 12, only 6 real)** is an upright clip; nothing tried gets closer. **c3 (Jess's plank)** is credited 39.6 s for 16.3 s on her toes because the kneeling part counts; that is a rule question, not the recorder.
- Plan: one contract, `video_rotation` (0/90/180/270 clockwise), measured by the recorder from gravity, stored on the attempt, sent to the engine, which tags its temp copy. Absent = today's behaviour. An admin override on re-analyse repairs c2.
- The plan does not touch lift-type guessing or delete-after-analysis. Those are named as decisions in section 7.

## 1. Truth: where the two blind counters differ

They agree on every exercise, every floor edge and every rep count (c1 12, c2 29, c4 39, c5 5). The differences are plank edges and two descriptions.

| item | A | B | settled | how |
|---|---|---|---|---|
| c3 hold end | 22.4 s | 22.9 s | **22.5 s** | 5 fps upright strip 21.8-23.4 s (`judge-work/frames/c3-end-21.8-23.4-5fps.jpg`): straight at 22.2, leg bending at 22.4, knees down at 22.6. B timed the feet lifting, which is later. |
| c3 hold start | 6.0 s | 6.3 s | 6.2 s (+-0.2) | not re-cut; the two are inside each other's error bar. Toe plank = **16.3 s**. |
| c6 hold start | 2.0 s | 2.6 s | **2.0 s** | 5 fps strip 1.2-2.8 s (`c6-start-1.2-2.8-5fps.jpg`): knees off at 1.6, on forearms with hips high at 1.8, straight from 2.0-2.2. |
| c6 hold end | 107.1 s | 106.8 s | 107.0 s | within error. Hold = **105.0 s**. |
| c2 rep 29 | counted | counted, "strict 28" | 29 (28 defensible) | both describe the same 0.1 s lockout. |
| c4 torso angle | 30-45 deg | 50-60 deg | not settled | does not change the count (39 both). |
| c5 stance | knee pushups, medium | probably knees, low | knees not visible | does not change the count (5 both). |

Rep instants used for scoring (bottoms for squat/pushup, tops for situp) are the mean of A and B; they agree within 0.2 s.

## 2. How each clip was scored

A count can match by accident, so every rep clip is also scored by matching rep instants to truth one-to-one. Tolerance fixed before looking: min(0.5 s, 0.4 x the median truth period) = 0.34 s for c2, 0.5 s for the rest (`judge-work/match.py`).

One trap found: on a sideways clip analysed in the engine's "front" view, the stored `peak_s` falls on the TOP of each pushup, half a cycle from the bottom, so prod's c2 reps match the truth tops, not the bottoms. Counted that way prod's 10 reps on c2 are 9 real reps plus 1 phantom at 3.1 s (the settle into the start position).

| clip | truth | prod stored | prod reps that are real | phantom | real reps missed |
|---|---|---|---|---|---|
| c1 Jess squat | 12 | 10 | 6 | 4 (2.3, 3.0, 4.2 s setup; 14.7) | 6 |
| c2 Tom pushup | 29 | 10 | 9 (in antiphase) | 1 | 20 |
| c4 Tom situp | 39 | 39 | 38 | 1 (1.7 s, sitting up after pressing record) | 1 (the last, 57.3 s) |
| c5 Jess pushup | 5 pushups | 4 "situps" | 2 (in antiphase) | 2 | 3 |
| c3 Jess plank | 16.3 s on toes | board credits 39.57 s (`total_in_plank_s`); forearm 18.91 + high 1.58 | | | |
| c6 Tom plank | 105.0 s | board credits 103.89 s; forearm 103.22 | | | |

The board credits planks from `report.total_in_plank_s` (`competition_routes.py:440`), not from `forearm_s`.

## 3. Reproduce gate, re-checked on rep instants (not totals)

| clip | prod | laptop as stored (my run) | same mode? |
|---|---|---|---|
| c1 | 10 reps front/both: 6 real, 4 phantom | 14 front/both: 7 real, 7 phantom; shares 2.3, 3.0, 4.1-4.2, 6.27, 11.2, 18.1, 28.39 s with prod | yes in mode (same view, same setup phantoms, same sparse hits), not in count. The prior Linux container run matches prod on 9 of 10 instants. |
| c2 | 10 front/both: 9 real in antiphase, 1 phantom | 8 front/both: 6 real in antiphase, 2 phantom; 4.73, 5.48, 6.31, 7.19, 8.06-8.10 s identical to prod | yes in mode: same view and arm, same five instants, the same half-cycle phase offset that only the sideways front-view signal produces, and the same collapse after 8 s. Count 8 vs 10. |
| c3 | forearm 18.91 / high 1.58 / total 39.57 | 18.83 / 1.66 / 39.16 | yes |
| c4 | 39: 38 real, 1 phantom, last rep missed | 40: 39 real, 1 phantom | yes within 1 |
| c5 | situp 0.236, 4 reps, same four instants (9.08, 12.53, 14.06, 19.83) | situp 0.124, 4 reps (9.08, 12.57, 14.02, 19.83) | reps yes, score no |
| c6 | forearm 103.22 / total 103.89 | 102.73 / 103.39 | yes |

The prior summary's "c1 and c2 do not reproduce" is true for the totals and false for the mode. c2's laptop arms are usable evidence. c1's are not: 7 of its 14 laptop reps are phantoms, so any arm moves the total.

## 4. What breaks c2 (measured, no re-encode anywhere)

Arms on `clips/tom-pushup-51d98a80.mp4`; "tag90" is a byte copy with only the 36-byte display matrix changed, which OpenCV 4.13 reads pixel-identical to `cv2.rotate(frame, ROTATE_90_CLOCKWISE)` on frames 1, 100 and 700, 746 of 746 frames read.

| arm | segmented reps side / front | view chosen | reps kept | real / phantom / missed (truth 29) |
|---|---|---|---|---|
| as stored (auto, forced pushup, 1 worker: identical) | 30 / 31 | front, arm "both" -> left | **8** (23 dropped by the valid-frame filter) | 6 / 2 / 23 |
| keypoints turned upright after pose, pixels untouched | 30 / 32 | front | **8** (24 dropped) | 8 / 0 / 21 |
| pixels turned upright by tag (auto and forced pushup) | 30 / 31 | front | **28** (3 dropped) | 27 / 1 / 2 |
| as stored, front view disabled (side view, right arm) | 30 / - | side | **30** | 29 / 1 / 0 |
| tag90, front view disabled | 30 / - | side | **30** | 29 / 1 / 0 |
| prior Linux container, as stored (picked side by itself) | - | side | 30 | 29 / 1 / 0 |

Reading:
- The rep segmenter finds all the reps in either orientation (30-31). The loss happens after it: `analyze.py` picks whichever view segmented more (front 31 beats side 30), switches the arm to "left", then drops every rep whose left-arm angle is valid on under half its frames (`MIN_VALID_FRAME_RATIO = 0.5`).
- On sideways pixels the left arm's keypoints are below confidence on most frames, so 23 of 31 reps go. On upright pixels 3 go.
- It is the pixels, not the image axes: turning only the keypoints leaves it at 8.
- Orientation is not the only lever. The side view on the same sideways pixels gives 30. That route changes view selection for every upload, which the "camera-app numbers stay the same" requirement rules out, so it is not in the plan.
- Not covered: what prod's host does with upright pixels. Hosts already disagree on this clip (prod 10, laptop 8, container 30).

## 5. Other clips: arms and controls (my runs)

| clip | arm | result | against truth |
|---|---|---|---|
| c4 Tom situp | as stored | 40 (39 real, 1 phantom) | truth 39 |
| c4 | tag90 (upright) | 38 (38 real, 0 phantom, 1 missed) | no better |
| c4 | keypoints turned only | 40 | same as stored |
| c4 | CFR 24 fps re-encode / same-timing re-encode (prior agent's files) | 39 (39 real) / 40 | frame rate does nothing |
| ref camera-app situp | as stored / turned sideways by tag | 33 / 32 | truth 33; sideways costs 1 |
| c1 Jess squat (upright as recorded) | as stored | 14 (7 real, 7 phantom) | truth 12 |
| c1 | side view only | 5 (5 real) | worse |
| c1 | wrongly turned 90 (mutation) | 18 (8 real, 10 phantom) | worse: a blanket "turn every recorder clip" would damage this clip |
| c5 Jess pushup | as stored, auto | situp 0.124, 4 reps (2 real in antiphase) | truth 5 pushups |
| c5 | tag90, auto | nothing detected (all scores 0), no reps | type not found either way |
| c5 | forced pushup, as stored | 5 (1 real, 4 phantom: 2.2, 3.6, 7.3 s are setup, 20.5 s is getting up) | right total by luck |
| c5 | forced pushup, tag90 | 4 (1 real) | |
| c5 | forced pushup, side view only | 3 (3 real) | |
| c3 Jess plank | as stored / tag90 | total 39.16 / 39.99 (forearm 18.83 / 19.58) | 16.3 s on toes; 38.4 s if the kneeling part counts |
| c6 Tom plank | as stored | total 103.39 (forearm 102.73) | truth 105.0 |

Classifier features (visible side) explain c5: the elbow is seen cycling once as stored and three times upright (truth 5), while the knee, which is outside the frame, "cycles" 6 times. With knee cycles above elbow cycles the pushup score is 0 in both orientations. As stored the hip rests at 147 deg, just inside the "folded" band, so situp gets 0.124; upright it reads 150 deg and nothing scores. That is framing and light, not orientation.

On c2 the same classifier counts 29 elbow cycles, exactly the truth, on the sideways pixels.

## 6. b3217061 (deleted video; the stored row is all there is)

- Prod wrote Squat at confidence 0.261 (squat 0.506, situp 0.477). The app's own confirm threshold is 0.6 (`lift_type_auto.py:12`); below it the page only shows a question, the board credits the guess at once (`lifting_processor.py:297-305`).
- The video was deleted in the same instant the result was stored (`video_deleted_at` and the result's `updated_at` are both 17:49:33.246761Z), so Change and re-analyse both answer 409. The bucket has soft-delete retention 0 and no versioning (read-only `gcloud storage buckets describe` + `ls -a`): the footage is unrecoverable.
- The stored "42 reps" do not look like a set of anything: gap between reps has a coefficient of variation of 1.38 (Tom's real situps 0.08, Jess's real squats 0.09), 11 gaps are at or under 1.0 s (the detector floor is 0.5 s), 9 gaps are 4 s or more, and three holes are 12, 20 and 19 s long. ROM scores run from 0.27 to 100.
- Forced squat on a real situp set does not track the situps: c4 gives 18 "squats", 6 of them at a real situp and 12 not, against 39 real situps.
- Tom's sideways situp clips score squat 0.0 in every arm (c4 stored 0.0, c4 upright 0.0, ref turned sideways 0.0). So "sideways made it a squat" is not shown, and cannot be tested without the footage.
- Board arithmetic if the row is relabelled Situp with the report untouched: 18 reps have form >= 70 and 24 do not, so 18 + 12 = 30 (the half-credit rule is inferred from c5: 4 reps, one under 70, credited 3.5). Jess goes 58.5 -> 46.5. She is under the week's quota of 100 either way and leads no type, so no bonus moves.

## 7. Fix plan (one item per target)

### Shared contract (identical in both items)

```
Name:     video_rotation
Type:     integer, one of 0, 90, 180, 270. Missing, null, or anything else = "not known", treated exactly like 0.
Meaning:  degrees the STORED picture must be turned CLOCKWISE to stand upright (floor at the bottom).
          90  = floor at the RIGHT edge of the stored picture (today's five sideways clips) = ffmpeg transpose=1 = cv2.ROTATE_90_CLOCKWISE
          270 = floor at the LEFT edge;  180 = upside down;  0 = already upright.
Wire:     app backend -> engine: POST <bowling-service>/analyze-lift, JSON body key "video_rotation" (integer).
          The backend sends the key ONLY when the value is 90, 180 or 270. Key absent (or 0): the engine runs exactly today's code path.
          A non-zero value replaces any rotation tag already in the file (recorder clips have none).
```

### engine: honour `video_rotation` on /analyze-lift
Worktree `/Users/toka/code/bowling-app/recorder-fix-engine`, branch `fix/recorder-clips-2026-12-06`, clean at 350690f.

1. New `src/lifting/video_rotation.py`:
   - `set_display_rotation(path, cw_deg)`: patch the video track's `tkhd` matrix in place. Copy `judge-work/mp4_rotate.py::set_rotation` (36 bytes change, no re-encode, no remux, works on the recorder's fragmented MP4; `cw_deg=0` on a recorder clip leaves the file byte-identical, checked with `cmp`). My copy reads the first 64 MiB to find `moov`; walk the top-level boxes by seeking instead so a large file with `moov` at the end also works.
   - `apply_video_rotation(path, cw_deg)`: return at once for 0. Otherwise read the first CODED frame (`cv2.VideoCapture` with `CAP_PROP_ORIENTATION_AUTO` set to 0), call `set_display_rotation`, read the first frame again with `open_video` (the lifting code's opener, `src/bowling/video/io.py`), and raise `RuntimeError("video_rotation not applied")` unless the new frame equals `cv2.rotate(old, ROTATE_90_CLOCKWISE | ROTATE_180 | ROTATE_90_COUNTERCLOCKWISE)` for 90 | 180 | 270. A build of OpenCV that ignores the tag must fail loudly, not analyse sideways.
2. `service/app.py`, the `/analyze-lift` handler (line 341 on): read `data.get('video_rotation')`. None or 0 -> do nothing. 90/180/270 -> call `apply_video_rotation(input_path, value)` right after `_download_from_gcs(video_url, input_path)` and before `stages.mark('analyze')`. Any other value -> 400 `{"error": "video_rotation must be 0, 90, 180 or 270"}`. Log one line `VIDEO_ROTATION attempt=<id> cw=<value>`. Add `"video_rotation": <value>` to the response only when it was applied.
3. Change nothing else: no classifier, rep counter, view selection or plank change.

Why a tag on the temp copy: every reader (pose estimator, the 4 pose worker processes, plank workers, the annotated-video writer) then sees upright frames with no change at any of the 12 `VideoCapture` sites, and the annotated video comes out upright.

Acceptance (engine venv, prod env flags `LIFT_POSE_WORKERS=4 SKIP_METRIC_CLIPS_FOR=pushup,situp LIFT_VIDEO_ENCODER=ffmpeg`; laptop reference values are in `judge-work/runs/*.json`):
- No-op: with the key absent and with 0, each of the seven clips in `clips/` gives the same `total_reps` and the same `peak_s` list as 350690f: c1 14, c2 8, c4 40, c5 situp 4, ref 33; planks c3 total 39.16, c6 total 103.39.
- c2, lift_type pushup, video_rotation 90: 27-30 reps (my run 28; truth 29), with at least 26 reps within 0.34 s of a truth bottom (`judge-work/match.py`; my run 27).
- c4, auto, 90: 37-40 (my run 38; truth 39).
- Regression reference, not truth: c3, auto, 90 gives a total within 1.5 s of 39.99 (the truth on toes is 16.3 s; rotation does not address that).
- Rendered runs (prod always renders): c2 tag90 forced pushup and c3 tag90 plank, each with an output path, finish without error and write a 1280x720 annotated video (my runs: 746 and 618 frames; stills in `judge-work/frames/*-annotated-12s.jpg` are upright with the overlay in place).
- Unit tests: tagging a fixture with 90, 180 and 270 makes the frames equal `cv2.rotate(orig, ROTATE_90_CLOCKWISE / ROTATE_180 / ROTATE_90_COUNTERCLOCKWISE)` (all three matrices checked that way here on 11 sampled frames of c5, 535 of 535 frames read, none equal to a wrong rotation); an invalid value returns 400; absent and 0 leave the file's sha256 unchanged.
- The unit test must also pass inside the built image before `gcloud run services update`. OpenCV is unpinned (`opencv-python-headless>=4.5.0`) and the prod image was never tested with a tag (Docker was down); I verified only OpenCV 4.13 on macOS.

### app: carry the orientation from the recorder to the engine, plus an admin override for stored clips
Frontend (Android app recorder only; the browser path and camera-app picks never set the field):
1. `frontend/src/lib/inAppRecorder.ts`: add `export type VideoRotation = 0 | 90 | 180 | 270` and a pure `rotationFromGravity(g: {x: number; y: number; z: number}, facing: "user" | "environment", screenAngle: number): VideoRotation | null`.
   - Return null (not known) when `screenAngle !== 0`, or when `max(|x|, |y|) < 4.9` (phone lying flat).
   - Otherwise the edge that is down is: bottom if `|y| >= |x|` and `y > 0`; top if `|y| >= |x|` and `y < 0`; left if `x > 0`; right if `x < 0` (Android Chrome reports +9.8 on the axis that points up).
   - Bottom -> 0, top -> 180. Left edge down -> 90 for the front camera ("user", stored picture is not mirrored) and 270 for the back camera. Right edge down -> 270 front, 90 back.
   - This table is DERIVED, not measured: nobody has run it on a phone. The proof below decides; if it disagrees, change the table in this one function.
   - Change `markRecorderTake(file, rotation)` to remember the value (WeakMap) and add `recorderRotation(file): VideoRotation | null`.
2. `frontend/src/components/InAppRecorder.tsx`: listen to `devicemotion` from `startRecording` to `recorder.onstop`, keep `accelerationIncludingGravity`, take the per-axis median over the take (people press record, then set the phone down), and pass `rotationFromGravity(median, facing, screen.orientation?.angle ?? 0)` to `markRecorderTake` at line 134. No samples -> null.
3. `frontend/src/lib/upload.ts`: `UploadFields` gets `video_rotation?: VideoRotation`. The three finalize bodies (`upload.ts:91`, `parallelUpload.ts:183`, `resumableUpload.ts:165`) already spread `...fields`. Callers `pages/ChallengeDetail.tsx:279-285` and `components/home/PromptList.tsx:163-170` add `video_rotation` only when `recorderRotation(file)` is not null.

Backend:
4. Migration 022 in `backend/toms_gym/app.py`, same guarded shape as 021 (lines 122-141): `ALTER TABLE "Attempt" ADD COLUMN IF NOT EXISTS video_rotation SMALLINT` (NULL = not known).
5. `routes/upload_routes.py`: parse the field in `finalize_upload` (line 610) and `upload_video` (line 235) with one pure helper `parse_video_rotation(value) -> Optional[int]` (0/90/180/270 or None); pass it through `_create_attempt_record` (line 108) and the second INSERT (line ~425).
6. `integrations/lifting_processor.py::_process_job` (payload at lines 230-241): read `Attempt.video_rotation`; add `payload["video_rotation"] = value` only for 90/180/270. For every other row the payload must equal today's.
7. `routes/lifting_routes.py::trigger_analysis` (line 77): optional JSON body `{"video_rotation": 0|90|180|270}`. Only when that key is present: require `X-Admin-Token` (`ticket_routes._require_admin`, as `competition_routes.py:598` does), 400 on a bad value, `UPDATE "Attempt" SET video_rotation = :v` in the same transaction, then the existing requeue. Without the key the route behaves exactly as today and needs no token.

Acceptance:
- Frontend unit tests: the `rotationFromGravity` table (4 edges x 2 cameras, flat -> null, screenAngle 90 -> null); a recorder take with rotation 90 puts `video_rotation: 90` in the finalize body; a picked file sends no such key.
- Backend (DB-free, registered in `backend/tools/run_ci_tests.sh`): `parse_video_rotation`; engine payload has the key for 90 and lacks it for NULL and 0; `POST /lifting/analyze/<id>` with the key and no token -> 401, without the key -> as today.
- Proof on the emulator's virtual sensors or a real phone, auto-rotate OFF, before the APK ships: front camera, one take each with the phone upright, on its left edge and on its right edge; for each, look at one frame of the stored clip and confirm the stored `video_rotation` is the turn that makes it upright (expected 0, 90, 270). Repeat one sideways take with the back camera. A wrong sign turns a clip upside down, so this is not optional.
- After deploy: stored c2 re-analysed with 90 gives 27-30 (truth 29); a new recorder pushup take with the phone on its side lands within 2 of a hand count.
- Needs a new APK (android:build + android:publish). Phones on the old APK keep sending nothing and keep today's behaviour.

### What the plan does not fix
- Lift type. Both wrong types today were low-confidence guesses (0.171, 0.261; the five right ones were 0.806-1.0). Rotation does not change that: upright c5 is "nothing detected". The plan leaves the classifier and the credit-before-confirm behaviour alone.
- Delete-after-analysis removing the footage of a guess the app itself marks as needing confirmation. Decision needed (Tom): hold the delete until the type is confirmed when confidence is under 0.6? It trades privacy for a way back.
- c1's count and the c3 kneeling question (sections 8 and 9).

Late arms: c6 tag90 total 101.40 (forearm 100.82) against 103.39 as stored and a truth of 105.0, so turning c6 upright makes it 2 s worse. c1 CFR re-encode 8 reps, same-timing re-encode 15, as stored 14: on a clip where half the reps are phantoms the total moves with any change, so this says nothing about frame rate. Forced squat on the camera-app situp clip: 59 "squats" for 33 real situps.

## 8. Verdict per clip

| clip | attempt | truth | prod | verdict | cause | arm closest to truth (laptop) |
|---|---|---|---|---|---|---|
| c1 Jess squat | 4b1051dc | 12 squats | Squat, 10 | **bad** | Not the recorder's orientation (the clip is upright) and not frame rate. Prod has 6 real reps and 4 phantoms (three while she sets up, before 4.3 s). The phantoms come from the front-view wrist-height signal the engine picked (front view: 14 reps, 7 phantom; side knee-angle view: 5 reps, all real, 0 phantom); the misses come from the knee signal losing her (5 of 12). Why the pose is lost (head and shoulders out of frame when standing, backlit silhouette) is an inference, no arm isolates it. | none: stored 14 (7 real), side view 5 (5 real), CFR 8 |
| c2 Tom pushup | 51d98a80 | 29 pushups | Pushup, 10 | **bad** | Sideways pixels: the left arm's keypoints fall under confidence, and the per-rep valid-frame filter drops 23 of the 31 reps the segmenter found on the laptop (prod kept 10, and its 9 real ones carry the same sideways phase offset). | upright by tag: 28 (27 real). Side view only: 30 (29 real) but needs a selection change that would touch every upload. |
| c3 Jess plank | 09dcef4f | 16.3 s on toes, then 21.7 s kneeling | Plank, 39.57 s credited | **bad under the knees-off rule the counters used; right (38.4 s) if a kneeling plank counts** | The plank analyzer has no knee rule: a body line of 150 deg or more passes, and the kneeling phase reads 155-157. Her lower legs are out of frame. Not orientation (upright: 39.99). | none; both orientations credit the kneeling part |
| c4 Tom situp | 192f142f | 39 situps | Situp, 39 | **good** (38 real + 1 setup phantom, last rep missed) | none | as stored 40; upright 38 |
| c5 Jess pushup | 4c12887b | 5 pushups | Situp, 4 | **bad** (wrong exercise) | Classifier, at confidence 0.171, credited without confirmation. The elbow bend is not visible to the pose model (1 elbow cycle seen of 5; knees out of frame "cycle" 6 times; dim, backlit, a chair leg at her hands). Not orientation: upright gives no type at all. | forced pushup as stored: 5, but only 1 of the 5 is a real rep |
| c6 Tom plank | 050d27e1 | 105.0 s | Plank, 103.89 s | **good** (1.1 s short) | none | as stored 103.39; upright 101.40 |
| (no video) Jess | b3217061 | situps per Tom; count unknown | Squat, 42 | **bad** (wrong exercise), count unknowable | 0.261-confidence guess credited, then the video was deleted with the result. Why the classifier leaned squat: not shown. | none possible |

## 9. Stored clips after deploy

Repair (in this order, checking each before the next):
1. **c2, 51d98a80-63fe-4bc4-804a-7bd8a38fd9bc**: `POST /lifting/analyze/51d98a80-63fe-4bc4-804a-7bd8a38fd9bc`, header `X-Admin-Token`, body `{"video_rotation": 90}`. It stays Pushup (re-analyse does not reclassify), sends no second email, deletes nothing (its delete flag is false). Accept 27-30 reps. Outside that band it is not repaired: report it; the old row is in `evidence/prod-rows-before.json`.
2. **c5, 4c12887b-7cb6-4439-926c-20d0de0391fd**. Decision needed (Tom): this is Jess's own Change button pressed on her behalf. If yes: `POST /attempts/4c12887b-7cb6-4439-926c-20d0de0391fd/lift-type`, body `{"user_id": "f98ae820-a245-4b5b-8554-7c58727206b3", "lift_type": "Pushup"}`. No rotation. It needs no deploy. Accept 4-6 (truth 5). Know that the laptop's 5 contains one real rep; the number is roughly right, the per-rep detail is not.

Leave alone:
- **c4 192f142f** (39 = truth; upright would give 38).
- **c6 050d27e1** (103.9 vs 105.0; upright would give 101.4).
- **c3 09dcef4f**: re-analysis changes nothing (39.2 vs 40.0). Decision needed (Tom): does a kneeling plank count? If not, no code path here removes the kneeling 21.7 s.
- **c1 4b1051dc**: no arm gets closer to 12; it is upright, so rotation must stay 0.
- **b3217061**: cannot be re-analysed (409).

Do not set `video_rotation` on c3, c4 or c6 "for tidiness": a later re-analyse would then move good numbers.

## 10. b3217061 recommendation

42 is not a situp count: it is the squat counter's knee-angle peaks on footage that, per Tom, was situps (spacing statistics in section 6; forced squat on real situp sets gives 18 for 39 and 59 for 33). The true count cannot be recovered.

Recommendation: relabel the row so the board stops showing 42 squats, and treat the number as an unverified stand-in.
- `"Attempt"`: `lift_type='Situp', lift_type_source='user', lift_type_confidence=NULL` where `id='b3217061-94da-4e3d-a0af-55100b9e0642' AND lift_type='Squat' AND video_deleted_at IS NOT NULL`; and `report.lift_type` on its `LiftingResult` set to `situp` so the pages agree.
- The board then credits 30 (18 full + 24 half), Jess 58.5 -> 46.5. No quota or bonus changes for anyone this week.
- This is SQL on production, which I did not run. Decision needed (Tom): credit the stand-in 30, or void the attempt and have Jess redo the set.

## 11. Not fixable by code

- **c1**: phone on the floor 1.5-2 m away pointing up, head and shoulders out of frame whenever she stands, strong window backlight. Needs the whole body in frame and light on the athlete.
- **c3**: lower legs and toes out of frame, backlit; knees-down cannot be seen.
- **c5**: knees and lower legs out of frame, dim and backlit, a chair leg beside her hands; the elbow bend is not visible to the pose model.
- **c2, c4, c6**: feet (c2, c6) or head at the top of each rep (c2, c4) leave the frame. It did not stop a correct count.
- **b3217061**: the footage is gone; the bucket keeps no deleted objects.
- **Recorder clips already stored, and clips from phones on the old APK**: the orientation was never recorded. The pose model cannot recover it from pixels (0 of 6 recorder clips, prior probe re-run here with the same result). Someone has to look at the clip and pass the rotation by hand.

## 12. Claims, each attacked

| claim | survived? | test (macOS laptop unless said) |
|---|---|---|
| The recorder stores sideways pictures with no tag on 5 of 6 clips; c1 is upright | yes | ffprobe (720x1280, no side data), both blind counters, my upright strips of c3 and c6, tag90 turning c2 upright |
| Sideways recording makes the analysis bad in general | **no** | c4 39 of 39 and c6 103.9 of 105.0 in prod on sideways clips; upright arms are no better (c4 38, c6 101.4, c3 unchanged) |
| Sideways pixels caused c2's undercount | yes, narrowed | no-re-encode A/B 8 -> 28 (truth 29); prod and laptop share view, arm, five instants and the phase offset. Not image axes (keypoints-only turn: 8). Not the only lever (side view on sideways pixels: 30). Not shown on prod's host. |
| Frame rate / fragmented container hurts | **no** | c4 CFR 39, same-timing re-encode 40, stored 40 (truth 39); prod's c4 instants drift 0.26 s over 55 s. c1 CFR 8 vs 15 is on a clip that is half phantoms. |
| Pose workers matter | **no** | c2 with 1 worker: same 8 reps, same instants |
| c5's wrong type comes from the sideways recording | **no** | upright c5: all scores 0; elbow cycles 1 (stored) and 3 (upright) of 5; knee cycles 6 from knees outside the frame |
| Forced pushup "fixes" c5 (5 = 5) | **no** as a measurement | 1 of its 5 reps is real; the rest are setup and getting up |
| Jess's situps became squats because the clip was sideways | **not shown** | video deleted, bucket keeps nothing; Tom's sideways situp clips score squat 0.0 in three arms |
| b3217061's 42 can stand in for a situp count | **no** | stored-row spacing (CV 1.38 vs 0.08); forced squat on real situps: 18 for 39, 59 for 33 |
| c1 is wrong because of framing | inference only | upright clip, not frame rate; same phantom pattern on prod, laptop and container; no arm isolates the framing |
| c3's extra 23 s comes from the recorder | **no** | stored 39.16, upright 39.99; the plank analyzer has no knee rule; prod's per-second body line is 170-172 on toes and 155-157 kneeling, both over the 150 gate |
| A rotation tag is enough for the engine, no re-encode | yes on macOS OpenCV 4.13 only | tagged frames equal the expected `cv2.rotate` for 90, 180 and 270 and no wrong one; all frames read; 4-worker runs; rendered runs for a rep lift and a plank write upright 1280x720 video. Not tested in the prod image. |
| Orientation cannot be read from pixels (pose-visibility rule) | yes | re-ran the prior probe on the six recorder clips (`judge-work/orient_probe_rerun.py`): 0 of 6 right, same numbers as before. My c1 mutation shows the cost of guessing: c1 turned 90 gives 18 reps, 10 phantom. Other pixel cues (floor region) were not tried; the plan does not depend on this. |

Not covered anywhere in these notes: Cloud Run's host, the prod image's OpenCV, any phone or emulator run of the recorder, and the gravity sign table in the app item.

# Recorder video rotation (2026-12-06)

The Android app's in-app recorder stores the picture as the phone's portrait sensor sees it and writes no rotation tag. A phone lying on its side therefore gives a 720x1280 file with the scene on its side. Measured on six real clips from 2026-12-06: five were sideways (floor at the right edge), one upright.

## What it does to the analysis (frame-counted truth, two blind counters)
- Sideways pixels broke one clip: Tom's pushups `51d98a80` counted 10 for 29. Upright it reads 28 on prod's host.
- Sideways did not break situps or planks: Tom's situp `192f142f` 39 = 39, plank `050d27e1` 103.9 s of 105.0 s. Upright those read slightly worse (38, 101.4 s).
- Frame rate (about 24 fps, variable), the fragmented container and the pose-worker count change nothing.
- The engine cannot tell upright from sideways from the pixels: "pick the rotation with the best pose" chose the true upright on 0 of 6 clips. The orientation has to come from capture.

## How it works
- **Recorder** (`frontend/src/lib/inAppRecorder.ts`, `components/InAppRecorder.tsx`): reads `devicemotion` gravity during the take and maps the median to a clockwise turn (`rotationFromGravity`): upright 0, front camera left edge down 90, right edge down 270, back camera mirrored, flat or a rotated screen gives no value. Sent as `video_rotation` in `/upload/finalize`. Browser uploads and camera-app captures send nothing.
- **Backend**: migration 022 `Attempt.video_rotation SMALLINT` (nullable). Finalize stores it and logs `VIDEO_ROTATION_STORED attempt=<id> cw=<n>`. `_process_job` adds `video_rotation` to the engine request when the row has a non-zero value.
- **Admin override** for clips already stored: `POST /lifting/analyze/<attempt_id>` with header `X-Admin-Token` and body `{"video_rotation": 90}` stores the value and re-queues in one commit. Without the key the route behaves as before and needs no token. Undo with `{"video_rotation": 0}`.
- **Engine** (`src/lifting/video_rotation.py`, `/analyze-lift`): rewrites the display matrix in its temp copy of the file (36 bytes, no re-encode) and fails with `video_rotation not applied` if OpenCV does not then return turned frames. Key absent or 0 is today's code path. The annotated video comes out upright; the stored original is untouched, so the player's Original tab still shows it sideways.

## Rules
- Do not set a rotation on a stored attempt whose number is already right: a later re-analyse moves it (`192f142f` would go 39 -> 38, `050d27e1` 103.9 -> 101.4 s).
- Old APKs send nothing and behave as before. Their sideways clips need a person to look at the clip and pass the turn by hand.
- The sign table is derived on paper and proven only with injected gravity on an emulator. A wrong sign is silent (an upside-down video, HTTP 200). If a phone check disagrees, change only `rotationFromGravity`.

## Proof and gaps
- Prod host, engine rev `bowling-service-00066-duz` before traffic moved: `51d98a80` with 90 -> 28, without the key -> 10 (prod's stored number); camera-app pushup `18f0a756` -> 23 and situp `f911dfa8` -> 32, both equal to prod.
- Live: `51d98a80` re-analysed through the override, 10 -> 28; board diff shows only Tom's Pushup 107 -> 125 and lifts 312 -> 330.
- Emulator AVD `t36`, the published APK, gravity injected with `adb emu sensor set acceleration`: 9.81:0:0 -> 90, 0:9.81:0 -> 0, -9.81:0:0 -> 270, 0:0:9.81 -> key absent. Every write was intercepted.
- Not proven: anything on a real phone (the sign, whether the saved front picture is mirrored, what is stored with auto-rotate on); the override and migration SQL only ran on prod itself (dry run with rollback hit 1 row, then the real call).
- Notes, truth tables, scripts: `docs/sessions/2026-12-06-tom-jess-uploads/`.

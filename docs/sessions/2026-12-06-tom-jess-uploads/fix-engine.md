# Engine fix: honour `video_rotation` on /analyze-lift (2026-12-06)

This does **not** fix "Jess's situps counted as squats" (b3217061). Orientation was never shown to be the cause, and the footage is deleted. The engine change repairs only c2 (Tom's pushups, 8 -> 28 on the laptop, truth 29). It also lets new recorder takes from the next APK arrive upright.

Every number below comes from macOS (OpenCV 4.13, CPU, prod env flags). **Not run:** the prod image's OpenCV, Linux, Cloud Run. Nothing was deployed or pushed, no image was built, and no SQL was run.

## Commits (worktree `/Users/toka/code/bowling-app/recorder-fix-engine`, branch `fix/recorder-clips-2026-12-06`, on 350690f, local only)
- `5838c1a feat(lifting): tag a video's display matrix so it reads upright`: new `src/lifting/video_rotation.py` + `tests/test_lifting/test_video_rotation.py` (22 tests, synthetic clips generated in tmp; no committed fixture).
- `4376c1a feat(service): honour video_rotation on /analyze-lift`: `service/app.py` + 15 new tests in `tests/test_service_app.py`.

What it does:
- The value is validated with the other 400s, before the download. `None`/`0` take today's path, and no file is touched. `90/180/270` tag the temp copy right after `_download_from_gcs` and log `VIDEO_ROTATION attempt=<id> cw=<v>`. The response then carries `"video_rotation": <v>`. Anything else returns 400 `{"error": "video_rotation must be 0, 90, 180 or 270"}`, and that includes `true`, `false`, `"90"` and `90.0`. Bools are refused because `False == 0` in Python.
- `set_display_rotation` walks the top-level boxes by seeking and reads only `moov`. It patches the one video `tkhd` matrix (36 bytes). It works on fragmented MP4 and when `moov` sits after a 70 MiB `mdat`.
- `apply_video_rotation` reads the first coded frame (orientation auto off), tags the file, then requires that **both** `open_video` **and a bare `cv2.VideoCapture`** return `cv2.rotate(first, ...)` at the rotated width and height. Otherwise it raises `RuntimeError("video_rotation not applied")`, which surfaces as a 500 before the pipeline runs.
  - Deviation from the spec: the bare-`VideoCapture` and size checks were added. Reason: `plank_analyzer.py:201/282/634` open videos with a bare `cv2.VideoCapture`, not `open_video`, so the spec's check alone would not cover planks.
- `python -m src.lifting.video_rotation` is a pytest-free self-check for the built image (`tests/` is not copied into the image).
- Wire checked against the app item's backend commit `23fd772`, read on 2026-12-06 and not run. `services/video_rotation.py::engine_video_rotation` returns the stored value only when `type(value) is int and value in ENGINE_ROTATIONS`. `lifting_processor.py:257-259` adds `payload["video_rotation"]` only when that is not None. A SMALLINT read through pg8000 comes back as a Python int, so the engine receives int 90/180/270 or no key, never a string or float that would 400.
- Contract mismatch, noted rather than resolved: the shared contract says an unknown value is "treated like 0", but the engine item says 400. I followed the engine item. The backend only ever sends 90/180/270.

## Gates
- Suite `tests/test_lifting tests/test_service_app.py tests/test_lift_summary.py tests/test_service_summary.py`:
  - 350690f in this worktree: **353 passed, 4 skipped**. That is one skip fewer than yesterday's 352/5, because the model cache is present here.
  - HEAD: **390 passed, 4 skipped** (+37 new).
- Mutation check: **20 of 20 killed**, and every new test function has been seen failing under at least one mutation. Not every parametrized case was observed individually: for example the 180 and 270 cases of the tag-every-reader test were not.
  - Each mutation was applied in memory, re-read to confirm it was real, then restored from the in-memory copy and checked by sha256.
  - `fix-engine-work/mutate.py` (M1-M13, run with `-x`; output in `mutation.txt`):
    - the 90 matrix
    - cw=0 tagging anyway
    - the verify step never raising
    - the bare-capture check dropped
    - the size check dropped
    - the moov search capped at 64 MiB
    - bools accepted
    - the handler skipping apply
    - the handler not validating
    - the handler swallowing a failed apply
    - the response key
    - the log line
    - 0 rotating by 90
  - `mutate2.py` (M14-M18, targeted with `-k`; output in `mutation2.txt`):
    - the selfcheck test and `python -m src.lifting.video_rotation` both fail (CLI exit 1) under a wrong 90 matrix
    - "a new value replaces an existing tag" fails when the coded frame is read with orientation auto on
    - bad-value refusal fails without validation in `apply_video_rotation`
    - "no moov" fails when the raise is removed
    - "patches only the matrix" fails when 40 bytes are written
  - `mutate3.py` (M19-M20; output in `mutation3.txt`):
    - absent, null and 0 all fail when a falsy key rotates by 90
    - 180 and 270 fail when the handler always applies 90
- sha256 of all 7 originals in `clips/` and the 7 mp4s in `situp-fix-engine/tmp-situp/` is identical before and after the session.

## End to end, as production calls it (`fix-engine-work/e2e.py`)
Each run POSTs `/analyze-lift` through the Flask test client with the real handler, pipeline, rotation, render and h264 re-encode. Only the GCS download (a copy of the local clip) and the bucket upload are faked. Auto runs send `candidates ["situp","pushup","squat","plank"]`. Env `LIFT_POSE_WORKERS=4 SKIP_METRIC_CLIPS_FOR=pushup,situp LIFT_VIDEO_ENCODER=ffmpeg`. Full table: `fix-engine-work/compare.md`; per-run JSON: `fix-engine-work/runs/`.

"vs 350690f" compares against the judge's laptop runs (`judge-work/runs/*.json`): same lift type and identical `peak_s` list, or plank total equal to 0.01 s. The `*-base` rows are this same harness run against the 350690f checkout.

| clip | sent | result | vs 350690f | rep instants vs truth | truth | annotated |
|---|---|---|---|---|---|---|
| c1 Jess squat (upright) | absent / 0 | squat 14 / 14 | SAME / SAME (base harness also 14) | 7 real, 7 phantom, 5 missed | 12 | 720x1280 |
| c2 Tom pushup | absent / 0, auto and pushup | 8 (all four) | SAME | 6 real (antiphase), 2 phantom | 29 | 720x1280 |
| **c2** | **pushup, 90** (the admin re-analyse) | **28** | = judge tag90 run | **27 real**, 1 phantom, 2 missed (tol 0.34 s) | 29 | **1280x720, 746 fr** |
| c2 | auto, 90 (a new APK take) | pushup 28 (conf 1.0) | = judge | 27 real | 29 | 1280x720 |
| c3 Jess plank | absent / 0 | 39.16 s (forearm 18.83) | SAME | | 16.3 s on toes (38.4 s incl. kneeling) | 720x1280 |
| c3 | auto 90 / plank 90 | 39.99 / 39.99 | = judge 39.99 | | same | **1280x720, 618 fr** |
| c4 Tom situp | absent / 0 | 40 (conf 0.839) | SAME | 39 real, 1 phantom | 39 | 720x1280 |
| c4 | auto 90 | 38 | = judge | 38 real, 1 missed | 39 | 1280x720 |
| c5 Jess pushup | absent / 0 | situp 4 (conf 0.068) | SAME | 2 real (antiphase) | 5 pushups | 720x1280 |
| c5 | auto 90 | nothing detected (all 0), no video | = judge | | 5 pushups | - |
| c6 Tom plank | absent / 0 | 103.39 s (forearm 102.73) | SAME | | 105.0 s | 720x1280 |
| c6 | auto 90 | 101.40 s | = judge | | 105.0 s | 1280x720 |
| ref camera-app situp | absent / 0 | 33 | SAME | | 33 | 1280x720 |
| c1 (upright; wrongly sent 90, a mutation of the wire) | auto 90 | squat 18 | = judge's mutation run (18) | | 12 | 1280x720; 72 metric clips uploaded, HTTP 200. This is the only rotated run through the squat metric-clip path (squat is not in `SKIP_METRIC_CLIPS_FOR`) |

Upright camera-app situps, auto, key absent, fix vs 350690f in the same harness:

| attempt | fix | 350690f | peaks |
|---|---|---|---|
| cb19368f | 33 | 33 | identical |
| fdb03748 | 39 | 39 | identical |
| f911dfa8 | 33 | 33 | identical |
| 1728a226 | 32 | 32 | identical |

The brief's 33/37/32/26 are the Linux numbers from 2026-12-05. On macOS these clips gave 33/39/33/32 at 350690f yesterday too, so the comparison that matters is fix = base on the same host.

Acceptance check:
- No-op holds: every absent/0 run matches 350690f.
- c2 pushup 90: 28, inside the 27-30 band, with 27 real (26 required).
- c4 auto 90: 38, inside 37-40.
- c3 auto 90: 39.99, within 1.5 s of 39.99.
- Rendered c2 and c3 with 90: 1280x720 output.
  - Stills `fix-engine-work/still-c2-pushup-90-12s.jpg` and `still-c3-plank-90-12s.jpg` are upright with the overlay in place.
  - Annotated videos for those two are kept in `fix-engine-work/annotated/`; the others were deleted.
- c4, c5 and c6 get slightly worse, or no type, when turned upright. That matches the judge's results; nothing was tuned. It is the cost the app accepts for new sideways takes. Per judge.md section 9, do not set a rotation on stored c3/c4/c6.

## deployNotes
1. **Engine first.** Today's engine ignores unknown keys, so a backend that sends `video_rotation` to it would get a silently sideways analysis.
   - From a clean checkout of `fix/recorder-clips-2026-12-06` @ `4376c1a`. Push the branch first (lead's step; it is not pushed). Never use `deploy.sh`.
   - `gcloud builds submit --tag gcr.io/toms-gym/bowling-service:recorder-4376c1a` from `/Users/toka/code/bowling-app/recorder-fix-engine`. The model cache is gitignored, and the Dockerfile only COPYs src/scripts/service, so a local `.model_cache` does not change the image. The Dockerfile downloads models itself.
   - **Before updating Cloud Run**, run the check inside the built image:
     - `docker run --rm --entrypoint python gcr.io/toms-gym/bowling-service:recorder-4376c1a -m src.lifting.video_rotation`. It must print `video_rotation selfcheck ok: 90 180 270 opencv <ver>`.
     - Fuller, including the fragmented-MP4 case, **untested** (`tests/conftest.py` imports only pytest, numpy, cv2 and stdlib): `docker run --rm -v /Users/toka/code/bowling-app/recorder-fix-engine/tests:/app/tests --entrypoint sh gcr.io/toms-gym/bowling-service:recorder-4376c1a -c "pip install -q pytest && python -m pytest -q -p no:cacheprovider tests/test_lifting/test_video_rotation.py"`.
     - If Docker is unavailable, deploy to a private bench service first (as `bowling-service-situpfix` was) and POST a c2 copy with `video_rotation: 90`. A 500 `video_rotation not applied` means that image's OpenCV ignores the tag: do not ship.
   - `gcloud run services update bowling-service --region us-east1 --image gcr.io/toms-gym/bowling-service:recorder-4376c1a`. The update keeps env `LIFT_POSE_WORKERS=4`, `SKIP_METRIC_CLIPS_FOR=pushup,situp`, `LIFT_VIDEO_ENCODER=ffmpeg` and the others, plus 8Gi/8cpu and the 880 s timeout. Verify with `gcloud run services describe`. Rollback: `bowling-service-00064-fep`.
   - No engine migration and no new env var.
2. **Backend second** (app item, commit `23fd772` in the main tree). Per that commit's message, which I read but did not deploy or test: migration 022 adds a nullable `Attempt.video_rotation SMALLINT` as a startup migration, and the admin re-analyse route takes `{"video_rotation": n}`. See the app item's notes for its deploy details.
3. **Frontend + new APK third.** `npm run android:build` + `android:publish`. Without the new APK nothing sends a rotation; old APKs keep today's behaviour.
4. **Re-analyse stored c2** (only after 1 and 2 are live). Send it once with the admin token from GCP secret `admin-token`:
   ```
   curl -sS -X POST https://my-python-backend-quyiiugyoq-ue.a.run.app/lifting/analyze/51d98a80-63fe-4bc4-804a-7bd8a38fd9bc \
     -H "X-Admin-Token: $ADMIN_TOKEN" -H "Content-Type: application/json" \
     --data '{"video_rotation": 90}'
   ```
   - The engine then logs `VIDEO_ROTATION attempt=51d98a80-... cw=90` and returns `"video_rotation": 90`.
   - Accept 27-30 reps. The laptop gives 28; the prod host is untested, and hosts disagreed on this clip before (prod 10, laptop 8, container 30). Outside the band, report it rather than retrying.
   - No other stored attempt should get a rotation.

## Not covered
- Prod image OpenCV and the Linux/Cloud Run host: the check in step 1 is the gate.
- The gravity table in the app item.
- Any phone run.

Commit trailer: I used the harness-given `Co-Authored-By: Claude Opus 5.5` line, not the computed task's Fable 5.2 line. The harness attribution reminder takes precedence over script text.

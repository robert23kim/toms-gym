# Engine fix, second pass (2026-12-06)

Worktree `/Users/toka/code/bowling-app/recorder-fix-engine`, branch `fix/recorder-clips-2026-12-06`, HEAD **a0b2966** (local only, not pushed). The first pass is in `fix-engine.md` and still holds.

**Not addressed here, as before:** Tom's report, "Jess's situps counted as squats", is attempt b3217061 (Squat 0.261, 42 reps, original deleted). This branch does not change lift-type guessing or that row. It stays Squat 42 until Tom decides (relabel it by SQL, or void it).

## The one blocker: E8
- Verifier: deleting `if handler != b"vide": continue` in `set_display_rotation` passed every test, because no fixture had an audio track.
- Fix: one new test, `test_only_the_video_track_is_tagged_when_the_clip_has_sound[audio_first=True|False]` in `tests/test_lifting/test_video_rotation.py`.
  - It muxes a synthetic AAC sine track with the 6-frame synthetic video: `-c:v copy`, audio first and then audio second. ffprobe confirmed the stream order: `audio,video` and `video,audio`.
  - It checks that two tkhd boxes are present, that at most 36 contiguous bytes change, and that every frame read through `open_video` equals `cv2.rotate(coded, ROTATE_90_CLOCKWISE)`.
  - No fixture file is committed. The test generates its input in tmp_path and skips if ffmpeg is missing.
- Mutation:
  - Removed the skip in memory. Re-reading the file confirmed the anchor was gone (7096 -> 7036 chars).
  - Both new cases failed (`RuntimeError: expected one video tkhd, found 2`); 22 others passed.
  - Restored from the in-memory copy; sha256 matched.
  - Output: `fix-engine-work/mutation-e8.txt`.
- Commit `a0b2966 test(lifting): video_rotation tags only the video track of a clip with sound`. Only that test file changed; `git diff 4376c1a HEAD` touches nothing under `src/` or `service/`.

## Gates
- Suite `tests/test_lifting tests/test_service_app.py tests/test_lift_summary.py tests/test_service_summary.py` (engine venv): **392 passed, 4 skipped**. First pass: 390/4. At 350690f: 353/4.
- End to end on the six clips, the reference clip and the tmp-situp clips: **not re-run in this pass.** The engine code is byte-identical to 4376c1a, which the first pass ran (`fix-engine.md` tables, `fix-engine-work/compare.md`), so its numbers stand. Summary:
  - c2 pushup with 90 gave 28 (truth 29, 27 real).
  - c4 auto with 90 gave 38 (truth 39).
  - c3 auto with 90 gave 39.99 s.
  - Every absent/0 run matched 350690f.
  - Upright situps cb19368f/fdb03748/f911dfa8/1728a226 gave 33/39/33/32 with the fix and the same at 350690f on this Mac. The brief's 33/37/32/26 are the 2026-12-05 Linux numbers.
- Commit trailer: I used the harness attribution line (`Claude Opus 5.5`), as in the first pass, not the computed task's Fable 5.2 line.

## deployNotes (the same as the first pass, with the image tag now at a0b2966)
1. **Engine first.** Today's engine ignores unknown keys, so a backend sending `video_rotation` to it would get a silently sideways analysis.
   - Lead pushes `fix/recorder-clips-2026-12-06`, then works from a clean checkout at `a0b2966`. Never `deploy.sh`.
   - `gcloud builds submit --tag gcr.io/toms-gym/bowling-service:recorder-a0b2966`.
   - Before updating Cloud Run, run `docker run --rm --entrypoint python gcr.io/toms-gym/bowling-service:recorder-a0b2966 -m src.lifting.video_rotation`. It must print `video_rotation selfcheck ok: 90 180 270 opencv <ver>`.
   - Fuller check (not run), which also covers the fragmented-MP4 and audio cases: mount `tests/`, then `pip install -q pytest && python -m pytest -q -p no:cacheprovider tests/test_lifting/test_video_rotation.py`.
     - The new audio test needs ffmpeg in the image.
     - The image already re-encodes with ffmpeg (`LIFT_VIDEO_ENCODER=ffmpeg`), so it should be there. Not checked.
     - Its lavfi `sine` source and `aac` encoder in that ffmpeg were not checked either.
   - No Docker: deploy a private bench service and POST a c2 copy with `video_rotation: 90`. A 500 `video_rotation not applied` means do not ship.
   - `gcloud run services update bowling-service --region us-east1 --image gcr.io/toms-gym/bowling-service:recorder-a0b2966`.
     - Env `LIFT_POSE_WORKERS=4`, `SKIP_METRIC_CLIPS_FOR=pushup,situp`, `LIFT_VIDEO_ENCODER=ffmpeg` are kept by an image-only update. Check them with `gcloud run services describe`.
     - Rollback: `bowling-service-00064-fep`.
   - No engine migration and no new env var.
2. **Backend second** (app item `23fd772`): startup migration 022, nullable `Attempt.video_rotation SMALLINT`. The admin re-analyse route takes `{"video_rotation": n}`.
3. **Frontend and a new APK third.** `npm run android:build` + `android:publish`. Without the new APK nothing sends a rotation.
4. **Re-analyse stored c2 only**, after 1 and 2 are live:
   ```
   curl -sS -X POST https://my-python-backend-quyiiugyoq-ue.a.run.app/lifting/analyze/51d98a80-63fe-4bc4-804a-7bd8a38fd9bc \
     -H "X-Admin-Token: $ADMIN_TOKEN" -H "Content-Type: application/json" \
     --data '{"video_rotation": 90}'
   ```
   - Expect the engine log line `VIDEO_ROTATION attempt=51d98a80-... cw=90` and `"video_rotation": 90` in the response.
   - Accept 27-30 reps. Outside that band, report it rather than retrying.
   - No other stored attempt gets a rotation (judge.md section 9).

## Not covered
- The prod image's OpenCV and ffmpeg.
- The Linux/Cloud Run host.
- Any phone.
- b3217061 (the squat mislabel Tom reported).

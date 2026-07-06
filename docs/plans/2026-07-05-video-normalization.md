# Video Normalization Contract — backend ⇄ analysis engine

**Status:** frozen 2026-07-05 (per analysis-pipeline-hardening plan Item 2); implemented starting 2026-07-06.
**Owners:** toms_gym backend (this repo) and bowling-service engine (`bowling-app/analysis-engine`).
**Decision (ratified):** normalization runs **inside the engine**, as step 0 of every analysis, writing the normalized copy to GCS. It travels unchanged whether analysis runs as a Cloud Tasks push (today) or a Cloud Run Jobs execution (Item 3).

## Contract

- **Naming:** `normalized/{original_object_path}.720p15.mp4` in bucket `jtr-lift-u-4ever-cool-bucket`. Deterministic — idempotency needs no DB.
- **ffmpeg:**
  ```
  ffmpeg -y -i src -vf "scale=-2:'min(720,ih)':flags=bicubic,fps=15" \
    -c:v libx264 -preset veryfast -crf 23 -an -movflags +faststart out.mp4
  ```
  15 fps matches the analyzer's existing subsample rate; `-an` because analysis is visual-only; `-2` keeps width even.
- **Idempotency:** before encoding, HEAD the normalized blob; reuse iff its custom metadata `source-generation` equals the source blob's **current** GCS generation. Re-uploads get new generations and correctly re-normalize.
- **Skip condition:** source already ≤ 720p AND ≤ ~50 MB → use the original URL (don't re-encode Item-1 client-compressed output).
- **Response:** `/analyze` and `/analyze-lift` gain a nullable `normalized_video_url` field.
- **Flag:** `NORMALIZE_BEFORE_ANALYZE` env var in bowling-service. `false` at first deploy; flipped `true` after soak. Rollback is config-only.
- **Cleanup:** GCS lifecycle rule deletes `normalized/` objects after 30 days (`matchesPrefix: ["normalized/"]` — prefix-scoped so it can never touch originals). Objects are pure derivatives, re-created on demand.

## Backend persistence (this repo)

- Migration 013: nullable `normalized_video_url` on `LiftingResult` + `BowlingResult` (startup-migration pattern like ShortLink/Ticket 012). Additive.
- `lifting_processor.py` / `bowling_processor.py` persist `result.get("normalized_video_url")` in their success UPDATEs; tolerate absence (older engine).

## Accuracy guard (Task 2.6 — before enabling the flag)

Run the analyzer on `backend/tests/fixtures/test_video_plank_10s.mp4` + one bowling + one squat fixture pre/post normalization; diff rep counts / entry boards. Guards against 15fps-input × 15fps-subsample double-decimation — if the engine's subsampler assumes 30fps input timing, fix it to read container fps.

### Result 2026-07-06: **FAILED — flag must stay `false`**

Local A/B (engine venv, contract ffmpeg command) on the plank fixture + `videos/input/sample_input.mp4` (bowling; no squat fixture exists anywhere local — still an open gap):

| Metric | Original | Normalized |
|---|---|---|
| bowling `final_board` | 15.0 | **39.0** |
| bowling `detection_rate` | 48.3 | 57.3 |
| plank `total_in_plank_s` | 5.87 | **8.73** |
| plank `longest_run_s` | 3.87 | **7.67** |
| plank `overall_form_score` | 0.85 | **0.61** |

Not the feared fps bug — `plank_analyzer.py` reads container fps and its stride math is correct for 15fps input (stride=1, sample_fps=15). The drift is genuine CV sensitivity to the 1080×1920 → 406×720 downscale and 30→15fps trajectory sampling: borderline pose/detection frames classify differently, and the bowling trajectory fit lands on a different board with half the samples. Note the A/B has no ground truth — the normalized plank numbers might even be *more* accurate — but "results unchanged" is the gate and it fails decisively. Enabling normalization requires an engine-side accuracy investigation (fixture set with ground truth, then either tune the normalize recipe — e.g. keep native fps, cap only resolution — or recalibrate the analyzers).

## Applying the lifecycle rule (Task 2.5 — run by Tom)

Staged at `backend/tools/gcs_lifecycle_normalized.json` (Delete, age 30, `matchesPrefix: ["normalized/"]` — prefix-scoped, cannot touch originals). Verified 2026-07-06: the bucket currently has **no** lifecycle config, so this sets rather than merges.

```bash
gcloud storage buckets update gs://jtr-lift-u-4ever-cool-bucket \
  --lifecycle-file=backend/tools/gcs_lifecycle_normalized.json --project=toms-gym
# verify:
gcloud storage buckets describe gs://jtr-lift-u-4ever-cool-bucket --format="json(lifecycle_config)" --project=toms-gym
```

## Engine-owner ack

Pending Tom's ack (engine owner). Work proceeds on branches; the flag stays `false` until ack + fixture A/B pass.

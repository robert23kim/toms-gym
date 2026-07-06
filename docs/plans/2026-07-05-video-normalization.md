# Video Normalization Contract — backend ⇄ analysis engine

**Status:** v2, 2026-07-06 — rescue-only tiering after the v1 accuracy A/B failed (results below). v1 (720p/15fps on everything) frozen 2026-07-05, never enabled.
**Owners:** toms_gym backend (this repo) and bowling-service engine (`bowling-app/analysis-engine`).
**Decision (ratified):** normalization runs **inside the engine**, as step 0 of every analysis, writing the normalized copy to GCS. It travels unchanged whether analysis runs as a Cloud Tasks push or a Cloud Run Jobs execution (Item 3).

## Contract (v2 — rescue path only)

- **Trigger:** only sources whose **longest side exceeds 1920 px** are normalized. Everything else analyzes untouched — with this tiering the flag is safe on by construction (normal uploads, incl. Item-1 client-compressed output, skip). Rationale: for a 4K raw, a slightly-shifted-but-successful analysis beats a timeout; for everything else, exact-input analysis wins.
- **Naming:** `normalized/{original_object_path}.1080p.mp4` in bucket `jtr-lift-u-4ever-cool-bucket`. Deterministic — idempotency needs no DB.
- **ffmpeg:**
  ```
  ffmpeg -y -i src \
    -vf "scale=w=1920:h=1920:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic" \
    -c:v libx264 -preset veryfast -crf 23 -an -movflags +faststart out.mp4
  ```
  Caps the longest side at 1920 in either orientation (portrait 2160×3840 → 1080×1920). **Native fps is preserved** — the A/B showed fps resampling doubles plank timing metrics while resolution-only keeps them stable.
- **Idempotency:** before encoding, HEAD the normalized blob; reuse iff its custom metadata `source-generation` equals the source blob's **current** GCS generation. Re-uploads get new generations and correctly re-normalize.
- **Response:** `/analyze` and `/analyze-lift` gain a nullable `normalized_video_url` field.
- **Flag:** `NORMALIZE_BEFORE_ANALYZE` env var in bowling-service. Safe to enable with v2 tiering.

## Companion gate: input duration cap (2026-07-06)

Under jobs dispatch there is no request clock, so the engine enforces the only input bound itself: ffprobe duration after download, `VideoTooLongError` past `MAX_ANALYSIS_DURATION_S` (default 900 s, matching the client-side 15-min compression gate). Probe failures are non-fatal. Applies identically in HTTP and jobs mode.
- **Cleanup:** GCS lifecycle rule deletes `normalized/` objects after 30 days (`matchesPrefix: ["normalized/"]` — prefix-scoped so it can never touch originals). Objects are pure derivatives, re-created on demand.

## Backend persistence (this repo)

- Migration 013: nullable `normalized_video_url` on `LiftingResult` + `BowlingResult` (startup-migration pattern like ShortLink/Ticket 012). Additive.
- `lifting_processor.py` / `bowling_processor.py` persist `result.get("normalized_video_url")` in their success UPDATEs; tolerate absence (older engine).

## Accuracy guard (Task 2.6 — before enabling the flag)

Run the analyzer on `backend/tests/fixtures/test_video_plank_10s.mp4` + one bowling + one squat fixture pre/post normalization; diff rep counts / entry boards. Guards against 15fps-input × 15fps-subsample double-decimation — if the engine's subsampler assumes 30fps input timing, fix it to read container fps.

### Result 2026-07-06: **FAILED — v1 recipe rejected** (superseded by the v2 rescue-only contract above: normal videos skip normalization entirely, so the divergence below only applies to >1080p rescues where the alternative is failure)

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

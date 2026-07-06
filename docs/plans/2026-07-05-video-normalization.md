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

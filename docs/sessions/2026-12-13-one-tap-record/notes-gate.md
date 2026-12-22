# Gate notes 2026-12-13

HEAD (baseline.head_sha): ca0a9ca2bf1f514ddbafdb482c61aa09d622f7e0. dirty-at-start.txt written (279 lines).

1. gcloud: writable. `gcloud config get-value project` -> toms-gym; `gcloud auth print-access-token >/dev/null` exit 0.
2. cloudrun: writable (read OK). `gcloud run services describe my-frontend --region=us-east1 --format='value(status.latestReadyRevisionName)'` -> my-frontend-00214-hbt. Deploy itself not attempted.
3. gcs: writable. Bucket jtr-lift-u-4ever-cool-bucket (from publish-apk.sh). `gsutil cp gate.txt gs://.../gate/gate.txt` exit 0, `gsutil rm` exit 0.
4. android_build: ok. Script SDK candidates: ~/Library/Android/sdk (absent), /opt/homebrew/share/android-commandlinetools (exists, used). Script forces JAVA_HOME=/opt/homebrew/opt/openjdk@21 (java 21.0.10 answers; default PATH java is 11.0.26, so build only via the script or with JAVA_HOME set). android/gradlew exists, executable. Build not run.
5. emulator: ok. adb and emulator are NOT on PATH; use /opt/homebrew/share/android-commandlinetools/platform-tools/adb and .../emulator/emulator. AVDs listed: t30g, t36. df -g /: 74 GB available. Not booted.
6. playwright: ok. gate-playwright.mjs, headless chromium 390x844, title "Tom's Gym". (First write of the script was blocked by a pipe-exit hook before it ran; re-written and run clean.)

## Baselines
- types (npx tsc -p tsconfig.app.json --noEmit): exit 2, 43 "error TS" lines, in tsc-baseline.txt.
- jest full run (--maxWorkers=4): 1122 tests, 0 failed, 0 failed suites (jest-baseline.json).

## Live data (live-before.json, lifts-before.json; both valid JSON, 5 rows / 176 lifts)
Week in progress: index 6, 2026-12-07..2026-12-13 (days_left 1).
- viewer_id: b7bb417c-9407-42c5-9cee-be7816d03f13 (94 attempts, the most; 21 uploads this week).
- other_id: 7844e26d-e65c-4e9e-a4f6-9678041e61b4 (67 attempts, 15 uploads in week 6); most recent week with lifts > 0 is week index 6 with lifts 261.5.

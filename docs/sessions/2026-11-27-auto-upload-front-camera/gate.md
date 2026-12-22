# Gate, 2026-11-27 (branch feat/100-club @ 57b63e9)

All six targets writable. Each was exercised with a real no-op.

| id | writable | evidence | not covered |
|---|---|---|---|
| git-commit | yes | `git commit --dry-run --allow-empty` exits 1 (prints status, nothing staged) so it is not proof. `git write-tree` + `git commit-tree` wrote a dangling commit object (c072b26) OK; no index.lock; `git ls-remote origin feat/100-club` exit 0; no custom hooks in .git/hooks | real commit and push not attempted |
| frontend-deploy | yes | gcloud active acct toka778@gmail.com; `gcloud run services describe my-frontend` (us-east1, toms-gym) = revision **my-frontend-00208-pgq**, image gcr.io/toms-gym/my-frontend:latest; `gcloud builds list` works (last SUCCESS). deploy-config.json maps services to my-frontend / my-python-backend; build uses frontend/cloudbuild.yaml via `gcloud builds submit` | no deploy attempted |
| apk-build | yes | JAVA_HOME=/opt/homebrew/opt/openjdk@21 and ANDROID_HOME=/opt/homebrew/share/android-commandlinetools exist (neither is set in the shell; scripts/build-android.sh sets them). `./gradlew --version` = Gradle 8.11.1, JVM 21.0.10 | no assembleDebug run |
| apk-publish | yes | `gcloud storage ls gs://jtr-lift-u-4ever-cool-bucket/apk/` lists 3 objects; backend/credentials.json (signing key) exists | no upload |
| emulator | yes, with a catch | AVD t30g in ~/.android/avd; emulator and adb binaries exist under the commandlinetools dir. **config.ini has `hw.camera.front=none`** | not booted |
| playwright | yes | chromium 145.0.7632.6 launched headless from frontend/node_modules/playwright, rendered a data: page | prod URL not loaded |

## Hazards for later phases
- **deploy.py `deploy_frontend` overwrites `frontend/.env.production`**, which carries the user's uncommitted change (VITE_BUILD_TIMESTAMP). Never stage it.
- Emulator front camera: `hw.camera.front=none`, so the APK front-camera hint cannot be exercised on this AVD. Changing the AVD config (or a copied AVD with `hw.camera.front=emulated`) is a decision for the lead.
- Bare `npx tsc --noEmit` checks **0 files** (solution tsconfig, `files: []`). The real gate is `npx tsc --noEmit -p tsconfig.app.json`.

## Baseline
- tsc (tsconfig.app.json): exit 2, **43 errors** pre-existing (api.ts 6, data.ts 4, ui/*.tsx, MomentumLine/Podium/StandingCard tests, etc.), none in PromptList, VideoCaptureInput or ChallengeDetail. List: tsc-baseline.txt. Canary: `--listFilesOnly` shows 343 src files. Gate for changes = no new errors beyond these 43.
- jest full, --maxWorkers=4: exit 0, **950 tests, 0 failed, 124 suites, 0 failed suites**.

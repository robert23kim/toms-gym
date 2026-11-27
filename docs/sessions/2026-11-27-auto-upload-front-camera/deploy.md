# Deploy, 2026-11-27 (branch feat/100-club @ fee2820)

## Result
- Frontend deployed: **my-frontend-00208-pgq -> my-frontend-00209-6rt**, 100% traffic (`gcloud run services describe`). deploy.py exit 0.
- Bundle on prod carries the feature; canaries present in the same chunks.
- APK built (stamp 1795813782) and published: **https://my-python-backend-quyiiugyoq-ue.a.run.app/s/3mEMUr** (7-day signed URL), object `gs://jtr-lift-u-4ever-cool-bucket/apk/tomsgym-debug-20261127-161007.apk`.
- None of this is on-device proof (details under "Not covered").

## Gates at HEAD fee2820 (before deploy)
- `npx tsc --noEmit -p tsconfig.app.json`: exit 2 with **43 errors, all pre-existing**. Per-file counts are identical to tsc-baseline.txt, and none are in PromptList, VideoCaptureInput or ChallengeDetail. A bare `npx tsc --noEmit` exits 0 but checks 0 files (solution tsconfig), so it is not a gate.
- jest `--maxWorkers=4 --json`: **125 suites / 961 tests, 0 failed** (jest-deploy.json; baseline was 950/124).

## What was shipped
- `gcloud builds submit` uploads the working tree. The only tracked difference from HEAD under frontend/ was `.env.production`, which deploy.py overwrites anyway. The only untracked file was `frontend/scripts/persona-walk.mjs`, which is not in the bundle.
- `.env.production`: backed up (sha 0c4db6b6...) before the deploy. deploy.py rewrote it (VITE_BUILD_TIMESTAMP=1795813625), and it was restored from the backup copy (`cp -p`, not git). The sha matches the original, and `git diff` still shows the user's 1794643327 edit. It was checked again after the APK build: unchanged.
- `git status --short` was identical before the deploy, after the deploy and after the APK build (117 lines). `frontend/android/local.properties` (written by the build script) is gitignored.

## Bundle check (prod, all 73 JS chunks followed from index.html, content-type checked per file)
| chunk | before (00208) user/env | after (00209) user/env | canary in same chunk |
|---|---|---|---|
| ChallengeDetail | 0 / 1 | **1 / 0** | "Choose existing video" x1, id challenge-video-camera x2 |
| Index (PromptList) | 0 / 2 | **1 / 1** (record row user, photo row env) | record-row canary x2 ("Record your" + "s now`" counter) |
| GolfUpload | 0 / 1 | 0 / 1 | photo stays environment |
| BowlingSheetUpload | 0 / 1 | 0 / 1 | photo stays environment |
- The check is able to fail: the pre-deploy prod bundle read 0 for `capture:"user"` in every chunk, with the canaries present. Source at e348258 had `capture="environment"`.
- Auto-upload path in the new ChallengeDetail chunk: "then tap Upload Video. Your video is kept" x2, "your email address" x1.
- Build stamp 1795813625 (from deploy.py) found in the served index chunk, so the fetch read the new build.

## APK
- `export VITE_BUILD_TIMESTAMP=$(date +%s)` (1795813782) and `npm run android:build` in one call: exit 0, 4,819,485 bytes.
- Unzipped before publishing: the assets/public ChallengeDetail chunk has `capture:"user"` x1 and "Your video is kept" x2. The Index chunk has user x1 and env x1. Stamp 1795813782 is present in 1 chunk. classes4.dex has 5 hits for FrontCameraHints and the front-camera extra names; classes1-3 have 0.
- `npm run android:publish`: exit 0. The script's own md5 check passed. Independent fetch of /s/3mEMUr: HTTP 200, application/vnd.android.package-archive, 4,819,485 bytes, md5 47fe896d... matches the local APK.

## Not covered
- No phone or emulator run. Whether the camera app honours the front-camera extras (CAMERA_FACING / LENS_FACING_FRONT / USE_FRONT_CAMERA) is unverified. They are hints that the camera app may ignore, and the AVD t30g has `hw.camera.front=none`, so it cannot exercise them.
- No browser walk of the deployed Record now -> auto-upload flow in this step. Proof is the bundle grep plus the unit suites only. A routed Playwright session (fulfil the upload and PUT requests in page.route) can exercise it without writing to prod.
- The installed APK on Tom's phone goes stale until he installs from the link above.

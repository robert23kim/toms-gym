# Deploy: one-tap record, glanceable timer, week uploads (2026-12-13)

## Pre-flight
- The literal porcelain check FAILED: status shows untracked paths not in dirty-at-start.txt (.claude/workflows/{feature-brainstorm-design,gcp-cost-review,scorer-fix-targets,spec-build-deploy-prove}.js, docs/research/2026-12-13-brand-behavior/, docs/sessions/2026-12-13-gcp-cost-review*, docs/sessions/2026-12-13-scorer-last5/, and this session dir now listed file by file). Proceeded because none is under frontend/ or backend/ and none is tracked, so none can reach the build.
- `git log ca0a9ca..HEAD`: 22 commits, b802f76 .. cd925f6 (HEAD), incl. 222f4f4 timer, f618453/2b096a1/36cc886 one-tap record, d019c7a week uploads.
- Tracked changes: only `.claude/settings.json`, `frontend/.env.production` (pre-existing). Untracked additions vs dirty-at-start.txt are other sessions' files (.claude/workflows/*, gcp-cost-review, scorer-last5, brand-behavior) and this run's session dir files; nothing in source.
- Fix-stage test JSON (the -fix.json in this dir): 1239 tests, 0 failed, 139 suites (baseline 1122 / 0 failed). Written 25 s after HEAD commit cd925f6.

## Frontend
- `caffeinate -i python3 deploy.py --frontend-only --skip-iam` -> exit 0, log `deploy-frontend.log`.
- Revision: `my-frontend-00214-hbt` (rollback) -> `my-frontend-00215-2h7`, 100% traffic (gcloud run services describe).
- deploy.py builds remotely; local `frontend/dist` was from Dec 6, so chunks were located from prod itself: fetched `/` -> entry `assets/index-C0aQr_3M.js`, then every chunk the entry references (77 files, none an HTML fallback).

| marker | prod chunk | occurrences (grep -o, wc -l) | in src at ca0a9ca |
|---|---|---|---|
| week-uploads | ChallengeDetail-CGeoiQPp.js | 3 | no |
| upload-more-options | ChallengeDetail-CGeoiQPp.js | 2 | no |
| recorder-timer | InAppRecorder-ClRlO97O.js | 2 | no |
| recorder-clock (fetch canary) | InAppRecorder-ClRlO97O.js | 1 | yes |
| consistency-uploads-toggle (fetch canary) | ConsistencyResult-BJEHA57q.js | 1 | yes |

## APK
- `VITE_BUILD_TIMESTAMP=1797184772 npm run android:build` -> exit 0, `/Users/toka/code/toms_gym/frontend/tomsgym-debug.apk` (4,820,183 bytes). Log `apk-build.log`.
- Inside the APK (`unzip -p ... 'assets/public/assets/*.js' | grep -o <m> | wc -l`): week-uploads 3, upload-more-options 2, recorder-timer 2, recorder-clock 1, consistency-uploads-toggle 1; build stamp 1797184772 present. Entry is `index-B4ltqtmQ.js` vs prod `index-C0aQr_3M.js` (different hash; CSS `index-PfLRR2xK.css` identical; marker occurrence counts identical). Cause of the entry difference not verified (likely the build timestamp).
- `npm run android:publish` uploaded the object then FAILED at `gcloud storage sign-url`: "requires the cryptography library" (gcloud runs Homebrew python 3.14, no cryptography). Finished the remaining script steps (sign, POST /short-link, download + md5 check) for the same object with `CLOUDSDK_PYTHON=backend/venv/bin/python CLOUDSDK_PYTHON_SITEPACKAGES=1` (cryptography 44.0.2): script `/private/tmp/claude-502/s/033500178142/scratchpad/finish-publish.sh`, log `apk-publish-finish.log`.
- Object: `gs://jtr-lift-u-4ever-cool-bucket/apk/tomsgym-debug-20261213-130000.apk`, 4820183 bytes, 2026-12-13T18:00:03Z.
- Link (7 days): https://my-python-backend-quyiiugyoq-ue.a.run.app/s/IghuYV - downloaded through the link: 4,820,183 bytes, md5 0f0d6ff34096c5cd0cb473e6c8980316 = local APK.
- Not installed on a phone or emulator.

## Not covered
- No browser render of the new pages in prod and no on-device check; this proves the code is served/bundled, not that it behaves on a phone.
- `publish-apk.sh` will keep failing on this laptop until gcloud gets a Python with cryptography (e.g. export CLOUDSDK_PYTHON to the backend venv); not changed here.

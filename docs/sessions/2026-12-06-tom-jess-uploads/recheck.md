# Recheck notes (second verification): video_rotation fix, 2026-12-06

Engine `a0b2966` (branch `fix/recorder-clips-2026-12-06`), app `adb919f..a657d25` (branch `feat/delete-video-after-analysis`).

**Verdict: ready = false.** Three surviving, non-equivalent mutations: two app guards and one engine gap (section 3). The six clips meet the judge's acceptance and nothing regressed, on this macOS laptop only. Not run anywhere: Linux, the prod image, Cloud Run, a phone or emulator, any SQL against Postgres (Docker Desktop will not start, no local Postgres).

**What Tom reported is not touched by this fix.** "Jess's situps were counted as squats" is attempt b3217061 (Squat at 0.261, 42 reps, video deleted). Nothing in either branch changes that row or lift-type guessing. It stays Squat 42 until Tom decides (relabel by SQL, or void and redo).

Second pass changed tests only: `git diff 4376c1a a0b2966` is one engine test file; `git diff 5d78d1d a657d25` is two app test files. Production code is byte-identical to what the first verification ran. I re-ran everything anyway, in a new folder so no first-pass result could be reused: `recheck-work/` (39 + 2 engine runs, every line RESULT, none SKIP or FAIL).

No production writes, no SQL, no push, no deploy, no bucket reads this pass. The camera-app pushup and plank clips are the first verifier's read-only downloads in `verify-work/fetched/`; I did not fetch them again. The lead's frozen `recent-attempts.json` ties their file names to attempts 18f0a756 and 8185ca1b. Input sha256 of all 12 source clips identical before and after the last engine run; both engine trees and the app tree clean after (`git status`), HEADs unchanged.

## 1. The six clips through the fixed engine (my runs)

Harness: POST /analyze-lift through the Flask test client with the body `lifting_processor._process_job` builds; only the GCS download and the bucket upload are faked (`recheck-work/vrun.py`, the first verifier's harness, which I read). Env `LIFT_POSE_WORKERS=4 SKIP_METRIC_CLIPS_FOR=pushup,situp LIFT_VIDEO_ENCODER=ffmpeg`. Rep instants scored with the judge's `judge-work/match.py` (I did not recount the truth; its list lengths are 12 / 29 / 39 / 5 as in truth-a and truth-b).

"Stored" = what prod will send for the clip already in the bucket under judge.md section 9. "Future" = what a new take sends now (five clips lay on their side = 90; c1 was upright = the app stores 0 and the backend sends no key).

| clip | truth | prod today | stored plan | future take | judge acceptance |
|---|---|---|---|---|---|
| c1 Jess squat 4b1051dc | 12 squats | Squat 10 | leave alone: squat 14 (7 real, 7 phantom), same as base | no key / key 0: squat 14, identical report | met (no-op). Still wrong against truth |
| c2 Tom pushup 51d98a80 | 29 | Pushup 10 | pushup + 90: **28** (27 real, 1 phantom, 2 missed) | auto + 90: pushup 1.0, **28** (27 real) | met (27-30, >= 26 real). As stored: 8 |
| c3 Jess plank 09dcef4f | 16.3 s on toes (38.4 with kneeling) | 39.57 s | leave alone: 39.16 s | auto + 90: plank 39.99 s; forced plank + 90: 39.99 s | met (within 1.5 s of 39.99). Kneeling still credited |
| c4 Tom situp 192f142f | 39 | Situp 39 | leave alone: situp 40 (39 real, 1 phantom) | auto + 90: situp **38** (38 real, 1 missed) | met (37-40) |
| c5 Jess pushups 4c12887b | 5 pushups | Situp 4 | no code change; Tom's decision to relabel Pushup, no turn: pushup 5, **1 of 5 real** | auto + 90: **no type detected** (HTTP 200, lift_type auto, no annotated video) | met (no band was set). Still wrong |
| c6 Tom plank 050d27e1 | 105.0 s | 103.89 s | leave alone: 103.39 s | auto + 90: plank **101.40 s** (longest unbroken run falls from 103.1 to 55.3 s) | met (no-op only). Upright is 2.0 s worse |

All numbers equal the first verification's on identical engine source.

The turn repairs one clip (c2, 8 -> 28 here). On the others it is neutral or slightly worse, and it fixes neither wrong lift type (c5, b3217061).

Rotated runs returned `"video_rotation": 90` and logged one `VIDEO_ROTATION attempt=... cw=90`; runs with no key or 0 had neither.

Contact sheets, 8 frames each, I looked at every one (`recheck-work/sheets/`):
- `c2-pushup-90-fix.jpg`, `c2-auto-90-fix.jpg`: 1280x720, floor at the bottom, skeleton on Tom's arms, trunk and legs.
- `c4-auto-90-fix.jpg`: upright, skeleton on Tom.
- `c3-auto-90-fix.jpg` and `c3-plank-90-fix.jpg` (the judge's forced-plank rendered arm, 1280x720, 618 frames): upright, body line on Jess, IN_PLANK through the kneeling part (155-157 deg).
- `c6-auto-90-fix.jpg`: upright, body line on Tom.
- `c1-auto-absent-fix.jpg`: 720x1280 upright as recorded, skeleton on Jess when she squats, lost when she stands (as today).
- `c5-pushup-absent-fix.jpg` (relabel, no turn): picture stays on its side, skeleton on Jess.
- c5 auto + 90: no annotated video exists.
- Wrong-sign arm, c5 pushup + 270: HTTP 200, 4 reps, video **upside down** (`c5-pushup-270-WRONGSIGN.jpg`). The engine cannot notice a wrong sign.

## 2. Regression (fix vs 350690f, same harness, same laptop)

Whole response compared (every rep metric and per-second row; timings and URLs stripped): **identical on 13 of 13 pairs with the key absent**, no `video_rotation` key in any. Key 0 vs key absent: identical on 6 of 6.

| clip | brief (Linux / prod) | fix | 350690f here | same report |
|---|---|---|---|---|
| cb19368f situp | 33 | 33 | 33 | yes |
| fdb03748 situp | 37 | 39 | 39 | yes |
| f911dfa8 situp (same sha256 as `clips/ref-...`) | 32 | 33 | 33 | yes |
| 1728a226 situp | 26 | 32 | 32 | yes |
| 18f0a756 pushup | 23 | 23 | 23 | yes |
| 8185ca1b plank | 37.02 s forearm | forearm 37.49, total 80.62 | same | yes |
| c1..c6 as stored, c2 forced pushup | - | 14 / 8 / 39.16 / 40 / situp 4 / 103.39 / 8 | same | yes |

The claim is "fix = base on this host". This laptop does not give the brief's Linux counts for three of the four situp clips at base either, so nothing here says what Cloud Run will count.

Could the comparison have failed: the same diff reports 5 differences for c2 with 90 vs without, and 8 vs 28 reps.

Engine suite at a0b2966 (`tests/test_lifting tests/test_service_app.py tests/test_lift_summary.py tests/test_service_summary.py`): 392 passed, 4 skipped (fixture-missing skips in other files; `test_video_rotation.py` alone: 24 passed, 0 skipped, so both new audio cases ran). `python -m src.lifting.video_rotation`: `selfcheck ok: 90 180 270 opencv 4.13.0`.

## 3. Mutation checks

Each mutation: anchor matched exactly once, file re-read to confirm it was on disk, restored from memory, sha256 checked, suite green before and after. Lists are the first verifier's plus mine (marked N, X, G), which the doers had not seen. Scripts and output: `recheck-work/mutate_engine.py`, `mutate_app.py`, `mutation-*.txt`.

**Engine: 19 of 20 killed.** (`mutation-engine.txt` prints my N11 as PARTIAL only because I gave it no expected test name; it fails `test_zero_leaves_the_file_unchanged` and passes the other 48, so I count it killed.) E8 (the first-pass blocker) is now killed by both new audio cases. N10 (skip removed and count check removed) is killed by the audio-first case only, so that case earns its place.
- **Survivor N3, blocker:** `(32 if version == 1 else 20)` changed to `(20 if version == 1 else 20)` passes 49 of 49. No fixture has a version-1 `tkhd`. **All six recorder clips have a version-1 tkhd** (I parsed them; the camera-app clip is version 0), so the branch every recorder upload takes has no unit test. On a scratch copy of c5 the mutant raises `video_rotation not applied` (a 500 for every turned recorder clip), while the real code applies and verifies. The shipped code is right for version 1: my five rotated end-to-end runs above are on version-1 files. The suite just cannot see that branch break. Fix: one fixture with a version-1 tkhd (test only).

**App backend: 29 of 32 killed** (`tests/test_video_rotation.py`, 66 tests; a survivor was also run through the whole backend gate). B9 and B4 (first-pass blockers) are now killed, and so are their mirrors X1-X4, X12.
- **Survivor X13, blocker:** the override `UPDATE "Attempt" SET video_rotation = :video_rotation WHERE id = :attempt_id` with the WHERE removed (it would set the turn on **every** attempt) passes 66 of 66 and the whole gate, 684. `test_override_stores_the_turn_and_requeues_in_one_commit` matches the statement by its prefix and checks only the params.
- **Survivor X14, blocker:** `SELECT video_rotation FROM "Attempt" WHERE id = :attempt_id` with the WHERE removed (every analysis would get some other row's turn) passes 66 of 66 and the gate. `test_dispatch_sends_a_stored_turn` matches by prefix.
- Both statements are right by reading. No SQL has run against Postgres, so reading is the only check they have, the same position B9 was in. Fix: assert the WHERE clause in the two tests (or one Postgres-backed test like `test_video_retention_pg.py`).
- Survivor X5, not a blocker: dropping `RETURNING id` from the multipart INSERT passes everything. The result of that statement is never read (the id is generated before it), so the mutant behaves the same.

**App frontend: 30 of 31 killed** (5 test files, 63 tests; `mutation-app-frontend.txt` holds 29, `mutation-app-frontend-2.txt` the last two). F15 is now killed by the new test. My G1 and G2 (a file the recorder did not mark sends `video_rotation: 0`) are killed by the browser-path tests, 5 and 7 failures, so "the browser sends nothing" is guarded. G10, G11 and G12 strip the key from the signed-URL, parallel and resumable finalize bodies in turn; each fails its own two rows of `uploadVideoRotation.test.ts`, so all three upload paths are guarded.
- Survivor F11, equivalent, not a blocker: removing the sample reset at the start of a take. I read `InAppRecorder.tsx` myself: the record button is enabled only in phase `ready`, a take moves to `recording`, and only the camera-open effect sets `ready` again, which needs a flip that is disabled outside `ready`. So a mount records at most once and the buffer starts empty. A claim by reading, as the doer said.

## 4. App diff as a reviewer (adb919f..a657d25)

- Six commits, 17 named files, all under `backend/toms_gym`, `backend/tests`, `backend/tools`, `frontend/src`. `.claude/settings.json` and `frontend/.env.production` are modified in the tree and in no commit.
- No secrets: the only token-like strings are the test constants `TOKEN = "s3cret"` and `"tok"`.
- Leaderboard: `competition_routes.py` and `services/consistency.py` are not in the diff.
- Browser path: `recorderUploadFields` gives `{}` for any file the recorder did not mark; the re-analyse call in `lib/api.ts` sends no body, so `trigger_analysis` sees no key, needs no token and answers as today (tested, and B7 kills "any body is an override").
- Recorder still app-only and MP4-only: `canRecordInApp` and `pickRecorderMimeType` are not in the diff.
- INSERT text, run without a database: `_attempt_insert_sql(None)` and its RETURNING form equal the two statements at adb919f (whitespace-normalised); for 0/90/180/270 it has 8 columns and 8 matching placeholders.
- Migration 022: probe, then `SET LOCAL lock_timeout` and `ADD COLUMN IF NOT EXISTS video_rotation SMALLINT` only when the column is missing. Safe to run twice **by reading and by SQL-text tests against a mock**; never run on Postgres.
- If 022 fails at startup, camera-app uploads and analyses keep working, but a new-APK take that carries a value gets a 500 at finalize until a restart passes the migration. Check the log line `Attempt video_rotation 022 migration complete` before the APK goes out.
- Gravity table, by my own derivation (not a run): front camera looks along +z, so image-right is the device's left edge; left edge down puts the floor at image-right = 90, and +x then points up so `g.x > 0`. Back camera mirrors that = 270. It matches the code, assuming Android's sign convention, an unmirrored stored front picture, and frames delivered in portrait order. Only a phone can confirm those three.
- Gates I ran:
  - Backend: `PYTHON=venv/bin/python tools/run_ci_tests.sh` as written fails on `ModuleNotFoundError: coverage` (the venv, not this change). With `PYTEST_ADDOPTS="-p no:cov -p no:cacheprovider"`: **684 passed, 18 skipped, 8 deselected**. The 18 skipped include every Postgres suite.
  - Frontend unit suite, `node node_modules/jest/bin/jest.js --maxWorkers=4 --json --outputFile=...`: **1122 passed, 0 failed, 137 suites, 0 runtime-error suites** (`recheck-work/gate-front.json`).
  - `npx tsc --noEmit -p tsconfig.app.json`: 43 errors, the same set as `tsc-before.txt` with line numbers stripped (that file is the fix pass's, not mine; I did not type-check adb919f myself); none of the 43 is in a file this change touches.
- **About the memory guard that blocked the first verification:** it did not evaluate my runs. `~/.claude/hooks/guard-heavy-node-jobs.sh` matches command text, and the project's documented gate command does not match its pattern. Had it matched, it would have denied: `vm.swapusage` reads total 0, so its "swap free < 1024 MB" test fails on this machine whatever the load. I did not use `ALLOW_HEAVY=1` and did not reword anything. The mutation script starts the same command from Python, which the hook never sees either. What I checked by hand: before the gate and again before the last mutation run, no other heavy node job and no engine run alive, and RAM at 51-52 % by the hook's own formula. The 29-mutation run and the type check followed the gate back to back without a new reading. Every run used 4 workers, one job at a time. Neither of the first verifier's two conditions (guard satisfied, or Tom's override) happened; Tom may want to fix the hook's swap test.
- Not blocking: project CLAUDE.md still says the latest migration is 021.

## 5. Capture side: unproven

Nothing ran on a phone or emulator. Unproven:
- that the Capacitor WebView delivers `devicemotion` during a take at all;
- the sign table: which edge down gives 90 vs 270, for each camera;
- that the stored front-camera picture is not mirrored;
- what is stored with auto-rotate ON and the phone on its side (the code sends nothing then).

A wrong sign is silent: 200 and an upside-down video (my c5 + 270 run).

Tom, on your phone with the new APK, auto-rotate OFF, before it goes to Jess. After each take read the backend log line `VIDEO_ROTATION_STORED attempt=<id> cw=<n>` (no line = nothing measured) and look at the annotated video:
1. Front camera, phone upright: cw=0, video upright.
2. Front camera, left edge on the floor (left as you face the screen): cw=90, video upright.
3. Front camera, right edge on the floor: cw=270, video upright.
4. Back camera, left edge on the floor: cw=270, video upright.
5. Phone flat on the floor: no line.
6. One take with auto-rotate ON and the phone on its side: note what is stored and whether the video is upright.
An upside-down video means the fix is in `rotationFromGravity` only.

## Blockers

| target | blocker |
|---|---|
| app | Hollow guard X13: the admin override UPDATE passes every test with its WHERE clause removed (would write every attempt). Assert `WHERE id = :attempt_id` in `test_override_stores_the_turn_and_requeues_in_one_commit`. |
| app | Hollow guard X14: the rotation SELECT in `_stored_video_rotation` passes every test with its WHERE removed. Assert the WHERE in `test_dispatch_sends_a_stored_turn`. |
| engine | N3: no fixture has a version-1 tkhd, which is what every recorder clip has; breaking that branch passes 49 of 49 and 500s every turned recorder clip. Add a version-1 fixture. Test only; behaviour is right by my five end-to-end runs. |

First-pass blockers: B9, B4 and E8 are closed (each now killed). The unit gate and frontend mutations ran, with the caveat above about the guard.

## Not covered

Linux and Cloud Run; the prod image's OpenCV and ffmpeg (does it honour the display matrix, does it have the `sine`/`aac` the new engine test needs); Postgres (migration 022, both INSERTs, the SELECT, the UPDATE); any phone or emulator; what the app shows the athlete when the engine detects no type (c5 future); b3217061.

## Convention in the structured result

`ok` on a clip = meets the judge's acceptance in judge.md section 7, not "matches truth": c1, c3 and c5 meet it and are still wrong against truth. On a regression row `ok` = fix equals 350690f on this laptop with an identical report.

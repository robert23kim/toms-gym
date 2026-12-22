# Verifier notes: video_rotation fix (engine 4376c1a, app adb919f..5d78d1d), 2026-12-06

**Verdict: ready = false.** Three reasons, all on the app side plus one small engine gap:
1. BLOCKED: the frontend jest gate and my 19 frontend mutation checks did not run. The machine's PreToolUse memory guard (`~/.claude/hooks/guard-heavy-node-jobs.sh`) denied the run ("52% of RAM, 0 MB swap free": no swap file is allocated, so swap-free reads 0 < 1024). I did not use the `ALLOW_HEAVY=1` override.
2. Two backend guards are hollow (mutations B4, B9 below survive).
3. One engine line has no test at all (E8).

**This fix does not touch what Tom reported.** "Jess's situps counted as squats" is attempt b3217061 (Squat 0.261, 42 reps, video deleted). Nothing here changes that row or lift-type guessing. It stays Squat 42 until Tom decides (relabel by SQL, or void).

Everything below is my own run on the macOS laptop (OpenCV 4.13, CPU, env LIFT_POSE_WORKERS=4 SKIP_METRIC_CLIPS_FOR=pushup,situp LIFT_VIDEO_ENCODER=ffmpeg). **Not run: Linux, the prod image, Cloud Run, any phone or emulator, any SQL against Postgres** (Docker is down). No production writes, no SQL, no push. Three read-only GETs to the public bucket (two camera-app originals, one prod metric clip).

Work folder: `verify-work/` (harness `vrun.py`, `queue.sh`, `manifest*.txt`, per-run JSON with the whole response in `runs/`, annotated outputs in `annotated/`, contact sheets in `sheets/`, `analyze.py` -> `analyze.out`, mutation scripts and outputs `mutate_engine.py`, `mutate_app.py`, `mutation-*.txt/json`, `backend-gate.txt`).

## 1. The six clips through the fixed engine

Harness: POST /analyze-lift through the Flask test client with the body `lifting_processor._process_job` builds (auto = `lift_type: auto` + candidates situp/pushup/squat/plank; a stored Pushup row = `lift_type: pushup`; `video_rotation` only for 90/180/270). Only the GCS download and the bucket upload are faked. Rep instants scored against the judge's reconciled truth instants (`judge-work/match.py`, tolerance fixed there).

"Stored" = what prod will send for the clip already in the bucket under the judge's section 9 plan. "Future" = what a new take sends once the app measures the turn (five of the six were on their side = 90; c1 was upright = 0 = no key).

| clip | truth | prod today | laptop, no key (= today) | stored plan | future take | meets judge acceptance |
|---|---|---|---|---|---|---|
| c1 Jess squat 4b1051dc | 12 squats | Squat 10 | squat 14 (7 real, 7 phantom) | leave alone | no key: squat 14 | yes (no-op). Still wrong against truth; not addressed |
| c2 Tom pushup 51d98a80 | 29 | Pushup 10 | pushup 8 (6 real, antiphase) | pushup + 90: **28** (27 real, 1 phantom, 2 missed) | auto + 90: pushup conf 1.0, **28** (27 real) | yes (band 27-30, >= 26 real) |
| c3 Jess plank 09dcef4f | 16.3 s on toes (38.4 with kneeling) | 39.57 s | 39.16 s | leave alone | auto + 90: plank 39.99 s | yes (within 1.5 s of 39.99). Still credits the kneeling part |
| c4 Tom situp 192f142f | 39 | Situp 39 | situp 40 (39 real, 1 phantom) | leave alone | auto + 90: situp **38** (38 real, 1 missed) | yes (band 37-40). Upright is 2 lower than as stored |
| c5 Jess pushups 4c12887b | 5 pushups | Situp 4 | situp 4, conf 0.068 (2 real, antiphase) | Tom's decision: relabel Pushup, no turn: pushup 5, **only 1 of the 5 is a real rep** | auto + 90: **no type detected** (HTTP 200, lift_type auto, no annotated video; by reading `lifting_processor.py` the backend then leaves `Attempt.lift_type` as Auto. What the app shows the athlete then was not checked) | yes (no-op only; the judge set no band). Still wrong |
| c6 Tom plank 050d27e1 | 105.0 s | 103.89 s | 103.39 s | leave alone | auto + 90: plank **101.40 s** | yes (no-op only). Upright is 2.0 s worse |

Plain reading: the turn repairs one clip (c2, 8 -> 28 on the laptop). On the other sideways clips it is neutral or slightly worse (c4 40 -> 38, c6 103.4 -> 101.4, c3 +0.8 s, c5 from a wrong type to no type). That matches the judge's plan; it is the price accepted for new sideways takes.

Rotated runs carried `"video_rotation": 90` in the response and one `VIDEO_ROTATION attempt=... cw=90` log line; runs without a turn had neither.

Contact sheets (8 frames across each annotated output, I looked at each):
- `sheets/c2-pushup-90-fix.jpg` (c2-auto-90 is byte-identical in size): 1280x720, floor at the bottom, skeleton on Tom's arms, trunk and legs, "Rep n/28" counter.
- `sheets/c3-auto-90-fix.jpg`: upright, body line on Jess; IN_PLANK during the kneeling part (156, 155 deg), as the judge said. Forced `plank` + 90 (the judge's rendered-run arm, `sheets/c3-plank-90-fix.jpg`): 39.99 s, 1280x720, 618 frames, upright.
- `sheets/c4-auto-90-fix.jpg`: upright, skeleton on Tom, "Rep n/38".
- `sheets/c6-auto-90-fix.jpg`: upright, body line on Tom, IN_PLANK throughout.
- `sheets/c1-auto-absent-fix.jpg`: stays 720x1280 upright, skeleton on Jess's legs where found, lost on several frames (as today).
- `sheets/c5-pushup-absent-fix.jpg` (the relabel plan, no turn): picture stays on its side, skeleton on Jess.
- c5 auto + 90 produces no annotated video (no type).

Two extra arms:
- c5 pushup + **270** (the wrong sign on a real recorder clip): HTTP 200, 4 reps, annotated video **upside down** (`sheets/c5-pushup-270.jpg`). The engine cannot notice a wrong sign; only the phone check can.
- c1 auto + 90 (upright clip wrongly turned; the only rotated run through the squat metric-clip path): HTTP 200, squat 18, 72 clips, annotated 1280x720. The first-clip copies my harness took do not decode cleanly (15-31 ffmpeg error lines), at 350690f and at the fix alike, with and without a turn, while prod's `rep1_rom.mp4` for c1 decodes with 0 errors. The cause is not established; it is not introduced by the fix, and I did not judge metric-clip pixels.

## 2. Regression

Fix vs 350690f (`/Users/toka/code/bowling-app/situp-fix-engine`) in the same harness, key absent: the whole response (report with every rep metric and per-second row; timings and URLs stripped; NaN = NaN) is **identical on 14 of 14 pairs**, and the response has no `video_rotation` key. Sending 0 is identical to sending nothing on 8 of 8.

| clip | brief (Linux / prod) | fix | 350690f on this laptop | same report |
|---|---|---|---|---|
| cb19368f situp | 33 | 33 | 33 | yes |
| fdb03748 situp | 37 | 39 | 39 | yes |
| f911dfa8 situp (also `clips/ref-...`) | 32 | 33 | 33 | yes |
| 1728a226 situp | 26 | 32 | 32 | yes |
| 18f0a756 pushup (fetched read-only, ffprobe 1280x720 30 fps 886 frames) | 23 | 23 | 23 | yes |
| 8185ca1b plank (fetched read-only, 87.8 s) | 37.02 s (`forearm_s`) | forearm 37.49, total 80.62 | forearm 37.49, total 80.62 | yes |
| c1..c6 as stored, c2 forced pushup | - | 14 / 8 / 39.16 / 40 / situp 4 / 103.39 / 8 | same | yes |

The claim is "fix = base on the same host". The laptop does not reproduce the Linux counts for fdb03748, f911dfa8 and 1728a226 at base either, so nothing here says what prod's host will count.

Could it have failed: the same diff shows c2 8 -> 28 and a `video_rotation` response key when 90 is sent, and my first pass flagged 71 differences (NaN != NaN) before I made NaN equal. Input sha256 of all 13 originals identical before and after; `situp-fix-engine` and `recorder-fix-engine` trees clean after.

Engine suite at HEAD (`tests/test_lifting tests/test_service_app.py tests/test_lift_summary.py tests/test_service_summary.py`): 390 passed, 4 skipped. `python -m src.lifting.video_rotation`: `selfcheck ok: 90 180 270 opencv 4.13.0`.

## 3. Mutation checks (my own lists; anchor matched exactly once, file re-read, restored from memory, sha checked, suites green before and after)

**Engine: 16 of 17 killed** (`mutation-engine.txt`). Includes the cases the doer had not seen fail one by one: 180 and 270 wrong in the matrix alone, and wrong in the matrix AND the code's own verify table together (the self-check then passes and only the tests' independent table catches it), the handler rotating after the pipeline, a swallowed failure, a falsy key rotating.
- **Survivor E8:** deleting `if handler != b"vide": continue` in `set_display_rotation` passes 47 of 47. No fixture has an audio track. By hand the real code is right: c5 remuxed with an AAC track and tagged 270 reads as `ROTATE_90_COUNTERCLOCKWISE`. Recorder clips have no audio, so this bites only an admin override on a clip with sound.

**App backend: 16 of 18 killed** (`mutation-app-backend.txt`, `tests/test_video_rotation.py`, 66 tests).
- **Survivor B9:** `rotation_col = ", video_rotation" if video_rotation else ""` (the column name dropped for 0 while `:video_rotation` stays in VALUES: 7 columns, 8 values, a broken INSERT for every upright take) passes 66 of 66. `test_upload_stores_the_rotation` asserts `"video_rotation" in sql and ":video_rotation" in sql`; the first half is implied by the second, so nothing checks the column list. No SQL ran against Postgres anywhere, so this INSERT is unguarded. The shipped code is right by reading.
- **Survivor B4:** removing `session.rollback()` from `_stored_video_rotation`'s except branch passes 66 of 66. `assert session.rollback.called` in `test_dispatch_without_the_column_still_analyses_as_today` is satisfied by another rollback on the path. What Postgres does without that rollback was not run. The assertion guards nothing.

**App frontend: 0 of 19 run. BLOCKED** by the memory guard (list is in `mutate_app.py`, `FRONT`). By reading only: the gravity table test covers 4 edges x 2 cameras, flat, screen angle, the tie; the component tests cover median over the take only, back camera, no samples, listener removal on stop / cancel / unmount.

## 4. App diff as a reviewer

- Commits 23fd772, fae5b8f, 426991e, 5d78d1d touch 17 named files only. `.claude/settings.json` and `frontend/.env.production` are modified in the tree and are in none of them.
- No secrets: the only token-like string is the test constant `TOKEN = "s3cret"`.
- `competition_routes.py` (leaderboard) is not in the diff.
- Browser path: `recorderUploadFields` returns `{}` for anything the recorder did not mark; `canRecordInApp` and `pickRecorderMimeType` are untouched, so the recorder is still app-only and MP4-only. The frontend's analyse call sends no body; `request.get_json(silent=True)` gives None, so no token is needed and the route is today's. All of this by reading; the tests that assert it did not run here.
- Re-analyse of stored c2: the job reads `Attempt.lift_type` ('Pushup') and sends `lift_type: pushup` + `video_rotation: 90`, which is the arm I ran.
- `_stored_video_rotation`'s rollback cannot undo a write: the claim/"processing" update is committed in another session before `_process_job` opens its own, and only reads precede it.
- Migration 022: probe, then `SET LOCAL lock_timeout` + `ADD COLUMN IF NOT EXISTS ... SMALLINT` only when missing. Safe to run twice **by reading and by SQL-text tests against a mock only**; never run against Postgres.
- If 022 fails at startup (lock timeout), camera-app uploads and analyses keep working, but a new-APK take that carries a value 500s at finalize until an instance restarts and the migration passes.
- Backend gate: `PYTHON=venv/bin/python tools/run_ci_tests.sh` as written fails here on `ModuleNotFoundError: coverage` (pytest-cov plugin, not this change). With `PYTEST_ADDOPTS="-p no:cov -p no:cacheprovider"`: **684 passed, 18 skipped, 8 deselected**.
- Jest gate: not run (BLOCKED, above). tsc not run.
- Not blocking: project CLAUDE.md still says the latest migration is 021; the contract says an unknown value is "treated like 0" while the engine answers 400 (the backend only ever sends 90/180/270).

## 5. Capture side: unproven

Nothing here ran on a phone. Unproven:
- that the Capacitor WebView delivers `devicemotion` at all during a take;
- the sign table (`rotationFromGravity`): which edge down gives 90 vs 270, for each camera;
- that the stored picture from the front camera is not mirrored;
- what the recorder stores with auto-rotate ON and the phone on its side (the code sends nothing then).

A wrong sign is silent: the engine returns 200 and an upside-down video (my c5 + 270 run).

Tom, on your phone with the new APK, auto-rotate OFF, before it goes to Jess. After each take read the backend log line `VIDEO_ROTATION_STORED attempt=<id> cw=<n>` (no line = nothing measured) and look at the annotated video:
1. Front camera, phone upright: expect cw=0, video upright.
2. Front camera, phone on its left edge (the edge on your left as you face the screen is on the floor): expect cw=90, video upright.
3. Front camera, phone on its right edge: expect cw=270, video upright.
4. Back camera, phone on its left edge: expect cw=270, video upright.
5. Phone flat on the floor: expect no line.
6. One take with auto-rotate ON and the phone on its side: note what is stored and whether the video is upright.
If any video comes out upside down, the fix is in `rotationFromGravity` only.

## Blockers

| target | blocker |
|---|---|
| app | BLOCKED: jest gate and frontend mutation checks not run (memory guard denied; swap-free 0 because no swap file exists). Needs a run with the guard satisfied or Tom's override. |
| app | Hollow guard B9: `test_upload_stores_the_rotation` does not check the INSERT column list. Assert the column list and the VALUES list separately (and for 0). |
| app | Hollow guard B4: `assert session.rollback.called` passes with the rollback removed. Assert the rollback happens before the next statement, or drop the claim. |
| engine | Untested guard E8: add a fixture with an audio track so removing the non-video skip fails a test. Behaviour is right by a hand run. |

Engine acceptance, regression and engine guards are otherwise met on this laptop.

## Late addition: the INSERT text, run without Postgres

Because B9 is hollow and the frontend unit suite is blocked, I ran `_attempt_insert_sql` directly (backend venv, no statement executed; importing the module builds the lazy DB engine object, as the backend gate does):
- `_attempt_insert_sql(None)` and the `RETURNING id` variant equal, whitespace-normalised, the two INSERT statements in `adb919f:backend/toms_gym/routes/upload_routes.py`. An upload with no turn runs today's statement.
- For 0, 90, 180 and 270: 8 columns, 8 placeholders, the last of each `video_rotation` / `:video_rotation`.
- Control: the B9 mutation applied to a copy of the function gives 7 columns and 8 placeholders for 0, so this check can fail.
This is the SQL text only. Whether Postgres accepts it, and migration 022 itself, remain unrun.

## Convention used in the structured result

`ok` on a clip means "meets the judge's acceptance in judge.md section 7", not "matches truth". c1, c3 and c5 meet it and are still wrong against truth. On a regression row `ok` means "fix = 350690f on this laptop with an identical report"; the brief's Linux numbers are not reproduced by this laptop at base for three of the four situp clips.

# Engine diagnosis: situp attempt f911dfa8 scored 1 rep (2026-12-05)

Engine worktree `/Users/toka/code/bowling-app/situp-fix-engine`, branch `fix/situp-one-rep-2026-12-05` off prod `f4d0059`.
Commits: `e94dbbd` (plausibility reference from the set) and `ddc8082` (trough edge trim, test, fixture). Not pushed, not deployed.
They were first committed as `a1b141d`/`d5ea226` with the task's "Claude Fable 5.2" trailer, then reworded with `git filter-branch --msg-filter` to the harness attribution "Claude Opus 5.5". `git diff d5ea226 ddc8082` is empty, so the trees are identical.
Python `/Users/toka/code/bowling-app/analysis-engine/.venv/bin/python` with `PYTHONPATH=<worktree>`. Every run printed
`module: /Users/toka/code/bowling-app/situp-fix-engine/src/lifting/...`, so the worktree code ran.
Scratch (untracked, never committed): `situp-fix-engine/tmp-situp/` holds the videos, candidates npz, scripts, sheets and logs.

## 1. Original upload
- Prod SQL, read-only (`docs/sessions/2026-11-28-delete-video-after-analysis/prove/db.py`, ROLLED BACK):
  `SELECT id, video_url ... FROM "Attempt" WHERE id IN (f911 + 5 regression ids)`.
  f911dfa8 -> `videos/20261204_152740_20261204_102620.mp4`. That matches the bucket listing (19,927,550 B, 2026-12-04T15:27:43Z).
- ffprobe: 1280x720, 30 fps (29.74 by OpenCV), 1865 frames, 62.70 s, no rotation tag.
- All 6 originals downloaded via `gsutil cp`.

## 2. True count, read from frames
- Contact sheets: `ffmpeg fps=2,tile=6x5` for the whole clip, then `fps=4` with the head region cropped, `tile=10x4` (10 s a sheet).
  This ffmpeg build has no drawtext, so times come from the tile index. I read all 7 four-fps sheets.
- Timeline: 0-2 s crouched at the phone (only legs and arm in frame); 2-3.5 s sits; 3.5-4 s lies back;
  4-5.5 s puts hands behind head; 5.5-8.75 s lies still; crunches from ~9.25 s, one every ~1.5 s, last top ~59.5 s;
  60 s on, he gets up.
- Tops by 10 s window, each matched to a segmenter top within ~0.5 s: 9-10: 1 (9.25); 10-20: 7; 20-30: 7; 30-40: 6; 40-50: 6; 50-60: 6.
  **TRUE COUNT = 33**, high confidence. Every window was read at 4 fps and the cadence is regular.
  The segmenter's cycle list (35 cycles) is exactly those 33 plus 2 setup cycles (tops 3.03 and 4.71 s).
- Not covered: frame-exact top times. My visual tops run ~0.3-0.5 s earlier than the signal minima (the elbow rises first).

## 3. Reproduction and signal dump
Scripts in `tmp-situp/scripts/`: `extract.py` (raw candidates -> npz), `analyze_npz.py` (track + clean + `_score_skeletons`),
`cycles.py` (per-cycle table + gate verdicts), `troughs.py`, `refs.py`.
- 4 workers vs 1 worker: candidate arrays **byte-identical** (`np.array_equal`), both 1 rep at 4.03-5.24 s.
  **The chunk splice is ruled out.**
- Segmenter: signal nan 5 %, 36 peaks, **35 cycles**; edge trim keeps 35.
- What dropped reps 2..N: **the elbow-swing plausibility gate in `analyze_from_skeletons`**, 34 of 35, each at 586-815 %
  against the 500 % limit. Only cycle 1 (the hands-behind-head setup motion) survived, and that was the "1 rep".
- Why: `upper_arm_ref` and `torso_ref` are medians over `skeletons[:10]`. Frames 0-9 are the lifter crouched at the phone,
  where the pose ghost has elbow y ~ 0. Upper arm there is **46.2 px against 272.4 px over the set**; torso is 309 against 523.
  Swing measured against the set's arm is median 113 %, max 138 %.
- Good clip cb19368f (2026-12-03): ua first-10 135.9 against set 240.2; the gate drops 1 cycle (c02, the first real crunch).
  It is the same bug, just milder, because its first frames show more of the body.
- Same picture on the others: fdb03748 ua 68 vs 129 (3 dropped), **d3878b45 ua 69 vs 113 (21 dropped; prod 12)**,
  c6f659c1 130 vs 139 (5 dropped by elbow swing even with the set reference: open).
- Second issue: every clip opens with sit-down / lie-back cycles that the duration-only edge trim keeps (set-length cycles).
  Their trough (rep top) is 15-103 deg off the set's median trough. The first and last set reps are within 6.5 deg on all six clips.

## 4. Fix (root cause, situp-scoped)
1. `a1b141d`: the situp config key `plausibility_ref_from_set`. The gate reference lengths become medians over the
   segmented reps' frames instead of the first 10 frames. The 500 % / 150 % limits are unchanged.
   Scoped to situp because pushup and curl share the code, and there are no labelled pushup clips in this run.
2. `d5ea226`: `trim_edge_outlier_reps(..., troughs, max_trough_dev)`. An edge rep is also odd when its trough is
   further than `min_prominence_deg` (10) from the set's median trough. Edge-only: mid-set reps are never dropped.
   Wired only where `trim_edge_reps` is on (situp only).
   The threshold reuses the existing minimum rep swing rather than a new tuned number. Margins on the data:
   kept edge set reps <= 6.5 deg; trimmed setup cycles 14.7-103 deg.
   Known misses: a 5.4 deg lie-back cycle on 1728a226 and an 8 deg one on fdb03748 stop the trim, so the setup cycles behind them still count.
   Also, the first crunch after a long rest (f911 9.25 s, 4.9 s cycle) is still dropped by the old duration rule. That is why it reads 32, not 33.

## 5. Tests
`tests/test_lifting/test_situp_setup_footage.py` + `tests/fixtures/lifting/situp_crunch_setup_real_keypoints.npz` (185 KB, tracked
keypoints of f911, setup frames kept): count within 1 of 33; first top > 8.5 s and last < 60 s; a unit test for the trough trim.

Mutation table (`tmp-situp/scripts/mutate.py`: edit in memory, re-read to confirm, pytest, restore from the in-memory copy, sha1 check):

| guard mutated | mutation real | result | restored |
|---|---|---|---|
| remove `plausibility_ref_from_set` from situp config | yes | 2 failed (count, setup) | yes |
| `max_trough_dev=None` in analyze | yes | 2 failed (count, setup) | yes |
| trough test in `trim_edge_outlier_reps` -> `return False` | yes | 3 failed | yes |

Suite `tests/test_lifting`: f4d0059 **326 passed, 5 skipped**; fix **329 passed, 5 skipped** (+3 new). Also on the fix:
`tests/test_service_app.py tests/test_lift_summary.py tests/test_service_summary.py` 18 passed.

## 6. End to end
`analyze_lift(..., lift_type='situp')` on the original mp4 with `LIFT_POSE_WORKERS=4 SKIP_METRIC_CLIPS_FOR=pushup,situp LIFT_VIDEO_ENCODER=ffmpeg`
gave **32 reps**, tops 10.93-59.47 s, grade A, all form scores >= 73 (31 of 32 at 84 or above), 17 s on the laptop, annotated video 62.7 s.
Not covered: Linux/Cloud Run MediaPipe (host-class differences are documented in the perf deploy doc), deploy, backend re-queue.

## 7. Regression (laptop pose, 4 workers, `_score_skeletons` on tracked candidates)

| attempt | date | kind | prod | local before (f4d0059) | local after | truth by eye at the edges |
|---|---|---|---|---|---|---|
| f911dfa8 | 12-04 | target | 1 | 1 | 32 | 33 (whole clip read at 4 fps) |
| cb19368f | 12-03 | ok | 33 | 34 | 32 | ~33 (start: 2 setup cycles + gate-dropped 1st crunch) |
| 1728a226 | 12-01 | ok | 28 | 33 | 32 | ~29 (start: c00-c03 are all setup, 1st crunch ~8.5 s) |
| fdb03748 | 11-30 | ok | 37 | 37 | 39 | 37-38 (start: c01 setup, c03 ambiguous; end top 65.28 s is a real crunch) |
| d3878b45 | 11-28 | suspect | 12 | 19 | 39 | not counted |
| c6f659c1 | 11-24 | suspect | 19 | 19 | 19 | not counted |

The truth column checks only the start (4 fps sheet of the first 10 s) and, for fdb03748, the last 6 s.
The middles rest on the segmenter, which I matched 1:1 against the frames on f911 only.

**The "ok within 1" rule fails under either reading. This is a lead decision.**
- Against prod: 1728a226 is 28 -> 32 (+4) and fdb03748 is 37 -> 39 (+2); cb19368f passes (-1).
- Against local before: cb19368f is 34 -> 32 (-2) and fdb03748 is 37 -> 39 (+2); 1728a226 passes (-1).
- By the eye check, the after count is closer to or equal to the truth than the before count on cb19368f (32 vs 34, truth ~33) and on f911.
  It is about as far off as before on 1728a226 (32 vs 33, truth ~29: three lie-back / hand-placement cycles at troughs 98/115/139 are untrimmed because the first, at 5.4 deg, stops the edge trim).
  It is 1-2 high on fdb03748 (one setup cycle at 8 deg untrimmed, plus the first real crunch the gate used to drop).
- Prod 1728a226 = 28: its summary tops jump from 3.93 to 17.04 s with no reps at a ~1.6 s cadence.
  That is consistent with the first-frames gate dropping ~8 reps on Linux pose, not proven (no prod pose).
  Prod = 28 is near the truth by cancellation: setup cycles counted, real reps dropped.
- I did not add a discriminator for the 5 and 8 deg setup cycles; that would be tuning to these clips.
- Suspects, reported only:
  - d3878b45 12 -> 39: the same gate bug (21 drops before, ua first-10 69 vs set 113).
  - c6f659c1 unchanged at 19. Its 6 dropped cycles (1 valid_ratio, 5 elbow swing at 538-675 %) are exactly the 6 mid-set cycles whose trough collapses to 2-21 deg (tops 28.1, 29.5, 39.1, 40.7, 41.7, 44.6 s).
    That is the pose losing the body mid-set (elbow travelling 750-935 px), so these are likely real reps lost to tracking, not a gate bug.

## Open
- Lead decision: the ok-within-1 rule fails under both readings (prod: 1728a226 +4, fdb03748 +2; local before: cb19368f -2, fdb03748 +2). Eye-checked edges say after is closer to or equal to truth on f911/cb19368f, about the same on 1728a226 (setup cycles still counted) and 1-2 high on fdb03748.
- Setup cycles whose trough is within 10 deg of the set (1728a226 c01 5.4 deg, fdb03748 c01 8 deg) still count, and they stop the edge trim.
- The first crunch after a long pre-set rest is still dropped by the duration edge rule (-1 on f911 and cb19368f).
- Pushup shares the first-10-frames gate reference. It is not changed here because there are no labelled pushup clips; handoff.
- c6f659c1: 6 mid-set reps lost where the pose collapses (trough 2-21 deg, elbow 750-935 px swing). This is tracking, not the gate.
- Not deployed. Engine deploy recipe: `docs/perf/2026-11-14-engine-perf-deploy.md` (base is f4d0059, so the perf path is kept).

# Engine fix skeptic notes: situp attempt f911dfa8 (2026-12-05)

Verdict: **ship = false.** The fix does count 32 on the clip and the root cause is real, but
"changes nothing else" is false, the within-1-of-prod rule fails on 2 of 3 ok clips, setup cycles now
count as reps on three clips, and the new edge rule has an unbounded under-count mode.
Not covered: Linux/Cloud Run (so prod numbers are unverified), the auto lift-type path, and the
1-worker vs 4-worker identity claim (I ran 4 workers only).

Fix under test: `/Users/toka/code/bowling-app/situp-fix-engine`, branch `fix/situp-one-rep-2026-12-05`,
HEAD `ddc80827f100449a844dd198d5bb33b1d763f7b7`. Base: `f4d0059` via `git archive` into the scratchpad
(no checkout in the worktree). Worktree left clean: `git diff --quiet` exit 0, status `?? tmp-situp/` only.

## 1. My own count of the original clip: 33

- Clip md5 `7356e88c...70ea` equals the bucket object's MD5 (`c1bojCcEsypWW5VyhThw6g==`), 19,927,550 bytes.
- Eye count on my own 4 fps sheets (9 sheets, 6x5 tiles, timestamps burned in with OpenCV; I did not open
  the doer's `sheet/` or `sheet4/`): tops at 9.25, 10.9, 12.4, 14.0, 15.4, 17.0, 18.5, 20.0, 21.5, 22.9,
  24.3, 25.6, 27.1, 28.6, 30.0, 31.4, 32.9, 34.4, 36.0, 37.6, 39.3, 40.9, 42.5, 44.4, 46.1, 47.75, 49.6,
  51.2, 53.1, 54.6, 56.2, 57.9, 59.4 = **33**. 0-9 s is setup (crouched at the phone, sit, lie back,
  hands behind head, ~3.5 s still); 60 s on is getting up.
- Second instrument, pose-free: first principal component of 80x45 grey frames in 8.0-60.3 s, peaks at
  0.5 sd prominence = **33 maxima**, times within 0.1 s of the eye tops (9.24 ... 59.5).
  A first cruder skin-pixel ROI signal gave 43 or 21 depending on prominence; I discarded it as unusable.
- Doer says 33. Difference 0.

## 2. Does the fixed engine count the right 32? Yes

`analyze_lift(video, lift_type="situp")`, env `LIFT_POSE_WORKERS=4 SKIP_METRIC_CLIPS_FOR=pushup,situp
LIFT_VIDEO_ENCODER=ffmpeg`, python `analysis-engine/.venv`, macOS. Proof of which code ran: the runner
printed `MODULE .../situp-fix-engine/src/lifting/analysis/analyze.py`, `HAS_FIX_IN_SOURCE True CONFIG_KEY True`
(base run: `.../scratchpad/base/...`, `False`, `None`).

- HEAD: 32 reps, grade A, peaks 10.93 ... 59.47. They match my tops 2-33 one for one. The missing rep is
  the first crunch (9.25 s).
- Base: 1 rep, the 4.03-5.24 s hands-behind-head cycle, with 34 `elbow_swing` skips in the log. The
  diagnosis is confirmed. Same gate dropped 21 on d3878b45, 1/0/3 on the ok clips.
- Not covered: Linux/Cloud Run. Auto lift type. The annotated video and summary card (I passed no outputs).

## 3. The diff

- **Commit 1 (e94dbbd) is a root-cause fix.** The reference lengths move from `skeletons[:10]` to the frames
  of the segmented reps; limits unchanged; situp-only (`plausibility_ref_from_set` is set only in the situp
  block). Side effect: at the real arm length the elbow gate is inert on situp (0 rejections on 4 of 6 clips),
  so cycles it used to drop by accident now count.
- **Commit 2 (ddc8082) is a heuristic fitted to this clip.** Edge reps are dropped while their trough is
  more than `min_prominence_deg` (10) from the set median trough. `trim_edge_reps` is situp-only too.
  - On f911 the lie-back cycle is rejected with a 4.7 deg margin (dev 14.7 against 10). On 1728a226 and
    fdb03748 the same kind of cycle passes (dev -5.9, +8.2) and is counted.
  - The loop stops at the first passing edge cycle, so setup cycles behind it survive: 1728a226 scores
    cycles peaking at 2.21, 3.66, 5.67 s (troughs 97.6, 115.3, 139.2). My sheet of 0-10 s shows lie back,
    hands behind head, adjusting clothes; the first crunch tops at ~8.75 s. **3 false reps.**
  - fdb03748 scores the lie-back at 2.48 s. **1 false rep.**
  - The loop is unbounded. Probe on `trim_edge_outlier_reps` with 30 equal-length reps and troughs drifting
    85 -> 115 deg: HEAD keeps **20 of 30**, base keeps 30. (90 -> 110 keeps 30.) Troughs of the scored
    edge cycles on Tom's clips sit within about +-6 deg, but one scored mid-set cycle on 1728a226 is at
    -11.5 (I did not check by eye that it is a real rep).
  - It cannot see setup at all on d3878b45: trough std there is 1.0 deg, and the cycles peaking at 1.17 and
    2.82 s are scored. My sheet shows setup until ~5.3 s and the first crunch at ~5.8 s. Base scored
    neither. **2 false reps, a third clip where setup now counts.**
    Full-depth situps have never been validated on real footage (open follow-up in situp-challenge.md).
  - The first real rep after the lie-back rest is one long cycle (4.9 s on f911, 4.1 s on cb19368f). Once
    the trough rule removes the cycles in front of it, the old duration rule drops it. Systematic -1.
- Over-count inputs asked about: rest mid-set is not over-counted (never trimmed, merges into one long rep);
  setup and a lying person adjusting are counted on 1728a226, fdb03748 and d3878b45 (above); a trailing
  get-up cycle is trimmed on cb19368f, 1728a226 and fdb03748, by the old duration rule; on f911 and d3878b45
  the last scored peak is the last real top on my sheets; the end of c6f659c1 was not looked at;
  **pushup or plank mislabelled as situp: not run**, there is no such fixture.

## 4. Test and mutation check

`tests/test_lifting/test_situp_setup_footage.py`: 3 passed unmutated. Each mutation was confirmed by
re-reading the file, restored from an in-memory copy, and the restored file compared equal.

| Mutation | Result |
|---|---|
| M1 `plausibility_ref_from_set: False` in config.py | 2 failed (`assert 33 <= 1`) |
| M2 trim call without `troughs` in analyze.py | 2 failed (count 35, first peak 3.03 s) |
| M3 trough rule returns False in rep_segmenter.py | 3 failed |

After restore: 3 passed. The count assert is `abs(n - 33) <= 1`, so it passes at 32, 33 or 34.

## 5. Regression, my own runs (local macOS, both trees, same runner)

| Attempt | Kind | Prod | Base local | HEAD local | Pose-free count | Note |
|---|---|---|---|---|---|---|
| f911dfa8 | target | 1 | 1 | 32 | 33 (eye 33) | first crunch lost to the duration rule |
| cb19368f | ok | 33 | 34 | 32 | 38 (36-38) | HEAD drops 2 false sit-down cycles; 5 mid-set tops missing in both, 3 of them eye-confirmed |
| 1728a226 | ok | 28 | 33 | 32 | 31 | HEAD = 3 false setup reps + 29 real |
| fdb03748 | ok | 37 | 37 | 39 | 38 | HEAD = 1 false + 38; base dropped 3 by the gate and kept the sit-down |
| d3878b45 | suspect | 12 | 19 | 39 | 47 | head out of frame; HEAD = 31 matched + 2 setup + 6 mid-set peaks more than 0.45 s from any top |
| c6f659c1 | suspect | 19 | 19 | 19 | not counted | 5 elbow skips remain at HEAD (pose junk, troughs 2-20 deg) |

- My six HEAD and base numbers equal the doer's table exactly.
- **"ok" clips that moved by more than 1:** against prod, 1728a226 (+4) and fdb03748 (+2); against the local
  base, cb19368f (-2) and fdb03748 (+2). Only one of three stays within 1 under either reading, so the
  stated rule (two of three within 1 of prod) fails.
- Against the pose-free count the picture is different: prod is off by 5, 3, 1 on the ok clips and HEAD by
  6, 1, 1. The prod counts are not ground truth. How far the pose-free counter was checked by eye: all of
  f911 (33 of 33); d3878b45 0-16 s (8 of 8) and 64-75 s (set ends ~74 s, so its 75.6 s maximum is the
  get-up and the count is 47, not 48); cb19368f 0-10 s, 11-15 s and 44-49.75 s, where the tops at 13.22,
  45.18 and 48.1 s that the engine lacks are real crunches (20.23 and 27.84 s unchecked, hence 36-38);
  1728a226 and fdb03748 0-10 s only, mid-set not eye-checked.
- Peak-by-peak match of engine peaks to pose-free tops (0.45 s tolerance), HEAD: f911 32 matched, 0 extra,
  1 lacking (9.24); cb19368f 32, 0, 6; 1728a226 28, 4 extra (2.21, 3.66, 5.67, 52.0), 3 lacking;
  fdb03748 38, 1 extra (2.48), 0; d3878b45 31, 8 extra (1.17, 2.82, 11.3, 35.2, 40.4, 43.41, 46.36, 69.66),
  17 lacking. On d3878b45 some of the six mid-set extras are probably the same rep located late, so the
  split between doubles and misplaced peaks is not established.
- Local base differs from prod on 3 of 6 clips (34 vs 33, 33 vs 28, 19 vs 12), so a local HEAD count does
  not predict what prod will score.
- Log artefact: the forked pose workers re-flush the parent's stdout buffer, so `[ANALYZE]` lines repeat in
  `head.log`. Counts above come from the JSON the main process wrote.

Suite `tests/test_lifting`: base 326 passed / 5 skipped, HEAD 329 passed / 5 skipped. Compared by test id
from junit XML: none missing at HEAD, none changed status, 3 new.

Existing fixtures, exact counts (base -> HEAD):
- `situp_crunch_real_candidates.npz` (tracked path, what prod runs): 68 -> 68. Documented 68. Holds.
- `situp_crunch_real_keypoints.npz` (older selector path): **67 -> 66**. Last peak 98.99 -> 96.58 s; the
  hand-marked last top is 97.75 s, so the dropped cycle may hold the real last rep. The test's 66-70 band
  hides the shift. Documented 67. Does not hold exactly.
- `situp_crunch_setup_real_keypoints.npz` (new): 1 -> 32.

## 6. What would flip ship to true

1. A decision from the lead on the tolerance rule: it fails as written. Either accept the truth-based
   reading (HEAD within 1 of the pose-free count on 1728a226 and fdb03748, 6 under on cb19368f where prod
   is 5 under), or send it back. Making HEAD match prod on 1728a226 would mean matching a count that is 3 low.
2. Bound the trough rule in `trim_edge_outlier_reps`: a cap on how many cycles it may remove per edge
   (setup is 2-3 cycles on every clip here), plus a test that a 30-rep set with troughs drifting
   85 -> 115 deg loses none.
3. Run the fixed engine on Linux before it takes prod traffic (a cloned Cloud Run service or the built
   image) on f911dfa8 and the three ok clips, with the lift type each attempt was submitted with (I ran
   `lift_type="situp"` only; the auto path has its own rep-count guard), and gate on those numbers.
4. Correct the claim: list the count changes on the other clips, the setup cycles now scored on 1728a226
   (3), fdb03748 (1) and d3878b45 (2), and the 67 -> 66 fixture shift; tighten or explain the 66-70 band.

Not required but worth saying: the first rep after the lie-back rest is lost on every clip of this shape,
and segmentation misses 5 mid-set tops on cb19368f and about 15 on d3878b45. Both are older than this fix.

## Files

Kept next to this note: `skeptic-run-head.json`, `skeptic-run-base.json` (per-clip rep times, pre-trim cycles
and troughs from my runs), `skeptic-posefree-tops.json`. The rest is in the scratchpad, cleared at reboot:

`/private/tmp/claude-502/s/920469341208/scratchpad/` : `runs/head.json`, `runs/base.json`, `runs/head.log`,
`runs/base.log`, `runs/suite-base.xml`, `runs/suite-head.xml`, `sheets/*.jpg`, `scripts/{e2e,sheet,pca_count,mutate,fixtures,show}.py`,
`base/` (f4d0059 tree).

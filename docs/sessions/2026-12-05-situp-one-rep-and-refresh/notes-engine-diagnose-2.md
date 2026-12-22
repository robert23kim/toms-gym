# Engine diagnosis round 2: situp f911dfa8 (2026-12-05)

Status: **PARTIAL**. The fix is committed and has run on Linux. On Linux the "ok within 1 of prod" gate passes on
cb19368f and fdb03748 but fails on 1728a226 (28 -> 26). That needs a lead decision; see section 5.
Not deployed. `bowling-service` was read back after the bench: still `00061-ram` at 100 %.

Engine worktree `/Users/toka/code/bowling-app/situp-fix-engine`, branch `fix/situp-one-rep-2026-12-05`, HEAD **`350690f`**:
- `917725f` fix(lifting): situp plausibility gates measure limbs over the set, not the first frames
  (was `e94dbbd`; the tree is unchanged, and the message now lists this commit's own count changes)
- `350690f` fix(lifting): situp edge trim drops up to three setup cycles by trough
  (replaces `ddc8082`, amended; then the two-commit range was reworded with `git filter-branch --msg-filter`.
  `git diff --quiet 78b5aa0 350690f` exits 0)
- The trailer stays "Claude Opus 5.5", like the existing commits. No push.

Python `/Users/toka/code/bowling-app/analysis-engine/.venv/bin/python` with `PYTHONPATH=<worktree>`. Every script printed
`module: /Users/toka/code/bowling-app/situp-fix-engine/src/lifting/...`.

## 1-2. Clip and true count (reused from round 1 and the skeptic)
- The local clip's md5 `7356e88c2704b32a565b9572853870ea` equals the bucket object's MD5 for
  `videos/20261204_152740_20261204_102620.mp4` (19,927,550 B). 1280x720, 30 fps, 62.70 s.
- **True count 33**, from two independent eye counts at 4 fps (doer and skeptic) plus a pose-free PCA signal (33 maxima).
  Tops run 9.25 ... 59.4 s. I did not redo the sheets this round.
- Prod SQL, read-only (`prove/db.py`, rolled back): all six attempts have `lift_type_source = auto`, confidence 1.0.
  The 100 Club `lifttypes` from the API are `[Situp, Pushup, Squat, Plank]`, so engine candidates are `situp,pushup,squat,plank`.

## 3. Root cause (unchanged from round 1)
The elbow-swing gate normalised by the upper-arm length over `skeletons[:10]`. On f911 those frames show him crouched at the
phone: 46 px against 272 px in the set. That dropped 34 of 35 cycles. 4 workers and 1 worker give byte-identical candidates,
so the chunk splice is ruled out. On Linux, the base revision's log shows 104 `elbow_swing` skips across its runs; f911 base gives 1 rep.

## 4. Changes this round (skeptic items 2 and 4)
`trim_edge_outlier_reps(reps, low, high, troughs, max_trough_dev, max_trough_trims=3, trough_window=5)`:
1. The **duration pass runs first**, both ends, as at f4d0059.
2. Then a **trough pass on the leading end only**. It drops at most **3** reps, and only while a rep's trough is more than
   `min_prominence_deg` (10) from the **median of the next 5 reps' troughs**. Before, it compared against the set-wide median.

Why each part (evidence: simulation of five variants on the 6 clips + 2 fixtures, `tmp-situp/scripts/sim_trim.py`):
- **Local reference:** the set-wide median dropped 10 of 30 reps on a set whose troughs drift 85 -> 115. The local reference drops 0.
  On the six clips it trims the same setup cycles as the global version.
- **Cap of 3:** setup is 2-3 cycles on every clip here. Mutating the cap away makes `test_trough_trim_removes_at_most_three_reps` fail.
- **Duration first:** the first crunch after lying still is one long rep with a set-level trough (f911 9.25 s, 4.87 s long;
  cb19368f 5.53 s, 4.13 s). Round 1 handed it back to the duration rule after the trough trim and lost it.
  Measured on the laptop: f911 32 -> 33, cb19368f 32 -> 33.
- **Leading only:** on `situp_crunch_real_keypoints.npz` the last cycle (98.99 s, around the hand-marked 97.75 s top) has an 8 deg
  collapsed-pose trough. A trailing trough rule took it (**67 -> 66**, the skeptic's finding). Leading-only gives 67 again.
  The trailing get-up cycles on cb19368f, 1728a226 and fdb03748 are already dropped by the duration rule.
- The real-footage band `66 <= n <= 70` is now `n == 67`, the documented prod count. Mutation M6 shows the exact pin catching a trailing trough rule.

## Claims corrected (skeptic item 4)
Laptop, explicit situp, f4d0059 -> HEAD: f911 1 -> 33, cb19368f 34 -> 33, 1728a226 33 -> 32, fdb03748 37 -> 39,
d3878b45 19 -> 39, c6f659c1 19 -> 19. The gate commit alone gives 35/35/33/40/39/19.
Fixtures: keypoints 67 -> 67, candidates 68 -> 68, setup (f911) 1 -> 33.
**Setup cycles still scored on the laptop** (their trough is within 10 deg of the set): 1728a226 3 (2.21, 3.66, 5.67 s),
fdb03748 1 (2.48 s), d3878b45 2 (1.17, 2.82 s). On Linux pose these differ: see the next section.
Both commit messages now carry these numbers.

## 5. Linux (skeptic item 3)
- Image `gcr.io/toms-gym/bowling-service:situpfix-350690f` (digest `sha256:fd3af7b2…2959612`), built by Cloud Build
  from a `git archive 350690f` copy.
- Bench service `bowling-service-situpfix` (private, created with `gcloud beta run deploy`):
  - tag `base` = revision 00001, the prod digest `sha256:0d799fed…bdd587`;
  - tag `fix` = revision 00002.
  - Both revision specs equal `bowling-service-00061-ram` (env, 8 cpu / 8Gi, 880 s, concurrency 1, SA, cpu boost) apart from the fix image.
- Calls `POST /analyze-lift` with the original upload URL, throwaway ids `situpfix-bench-<id>-<mode>-<tag>`, and either
  `lift_type: auto` with candidates `situp,pushup,squat,plank` (how all six were submitted) or `situp` (the re-analyse path).
- Afterwards the 79 bench objects were deleted. The listing then matched nothing, while the real `lifting/f911dfa8.../` prefix still listed.
- Instances: base `…d1c6a6b6`, `…f15f0dc2`; fix `…4237f654`, `…f29af849`. The host class is unlabelled, but the base reproduced prod exactly and the per-clip signal lines match across revisions (below).

| attempt | kind | prod | Linux base auto / situp | Linux fix auto / situp | laptop f4d0059 | laptop HEAD | pose-free / eye |
|---|---|---|---|---|---|---|---|
| f911dfa8 | target | 1 | 1 / 1 | **32 / 32** | 1 | 33 | 33 (eye 33) |
| cb19368f | ok | 33 | 33 / 33 | 33 / 33 | 34 | 33 | 38 (36-38) |
| 1728a226 | ok | 28 | 28 / 28 | **26 / 26** | 33 | 32 | 31 |
| fdb03748 | ok | 37 | 37 / 37 | 37 / 37 | 37 | 39 | 38 |
| d3878b45 | suspect | 12 | 12 / - | 42 / - | 19 | 39 | 47 |
| c6f659c1 | suspect | 19 | 19 / - | 20 / - | 19 | 19 | not counted |

- **Canary:** Linux base equals prod on all 6 auto runs and all 4 explicit runs, so the bench is prod-like.
- The auto path detected situp at 1.0 on every fix run. No `lift_type_rejected`, so the rep-count guard did not fire.
- f911 on Linux: 34 cycles, 2 setup trimmed -> 32. Peaks run 9.25 ... 57.89. The first crunch is counted; the last top (59.47 on the laptop)
  is not in the Linux cycle list. 32 is within 1 of 33.
- cb19368f and fdb03748: **peak lists identical** base vs fix on Linux. The Linux pose shows no setup cycles there, so the laptop's +2 on fdb03748 does not occur.
- **1728a226, 28 -> 26.** Per-rep diff, from the Linux logs (`[ANALYZE]` lines) and the report peaks:
  - base peaks `1.04, 3.22, 3.93, 17.04, 21.34, ...`. The first three are setup: the skeptic's 0-10 s sheet shows lie back, hands behind head, first crunch ~8.75 s.
  - The fix trims those 3, and keeps a real mid-set rep at 19.66 s that base dropped for `hip_sway=158%` (first-frames torso).
  - Both revisions drop the same 4 cycles between ~8 and 17 s for `valid_ratio` 0.16-0.31. The `[REP_SEG]` line reads `nan%=19` on
    both Linux revisions, against `nan%=6` from a laptop run of `tmp-situp/1728a226.npz`. This predates the fix and comes from the Linux pose.
  - Peaks matched to the skeptic's 31 pose-free tops (`skeptic-posefree-tops.json`, 0.45 s tolerance):
    - base: 24 matched; 4 extra (1.04, 3.22, 3.93 setup, plus 17.04, which sits between the tops at 16.23 and 18.01); 7 lacking (8.78-19.72).
    - fix: 25 matched (19.66 matches 19.72); 1 extra (17.04); 6 lacking (8.78-18.01).
    - So the fix removes 3 false reps and adds 1 real one.
- **Host evidence:** on f911 and 1728a226 the `[REP_SEG]` lines (n, nan%, min/max, peak count) and the 1728a226 `valid_ratio` skips are
  identical on the base and fix revisions, which ran on different instances. The 28 -> 26 therefore comes from the code, not the host class.
- **Decision needed (lead): the gate fails under both readings on Linux.**
  - Against prod, 1728a226 is 2 under (26 vs 28).
  - Against the pose-free 31, the fix is 5 under where prod is 3 under. The skeptic's truth-based fallback was written from laptop numbers.
  - Per rep the fix is strictly better (3 false reps out, 1 real rep in). The total moves away from both references only because 6
    real reps are lost to the Linux `valid_ratio` gap, which both revisions share. I did not tune toward 28.
- The commit messages carry laptop numbers and say so. The Linux numbers are only here. I left the commits unamended so the image tag's SHA stays valid.

## 6. Tests and mutation
New in `tests/test_lifting/test_situp_setup_footage.py`:
- `test_the_first_crunch_after_lying_still_is_counted`
- `test_a_set_whose_depth_drifts_loses_no_rep` (85 -> 115 and 115 -> 85, 30 reps, 30 kept)
- `test_trough_trim_removes_at_most_three_reps`
- `test_trough_trim_leaves_the_last_rep_alone`
- `test_a_long_first_rep_behind_the_setup_cycles_is_kept`

Changed: `test_situp_real_footage.py::test_setup_and_getting_up_are_not_reps`, band -> `== 67`.

`tmp-situp/scripts/mutate2.py`: each mutation is applied in memory, re-read and compared to the expected text, then pytest runs on both files,
the file is restored from the in-memory copy, and the sha1 is checked (copy: `mutation-engine-2.txt`).

| mutation | real | failed tests | restored |
|---|---|---|---|
| M1 remove `plausibility_ref_from_set` | yes | count, setup, first crunch (3) | yes |
| M2 `max_trough_dev=None` in analyze | yes | count, setup, first crunch (3) | yes |
| M3 no cap (`range(10**6)`) | yes | at_most_three (1) | yes |
| M4 set-wide median reference | yes | drift (1) | yes |
| M5 re-run duration rule after trough pass | yes | first crunch, long first rep (2) | yes |
| M6 trough pass on the trailing end too | yes | last_rep_alone, real-footage `== 67` (2) | yes |

Unmutated: 12 passed.

Suite `tests/test_lifting tests/test_service_app.py tests/test_lift_summary.py tests/test_service_summary.py`:
f4d0059 (git archive in the scratchpad) **344 passed, 5 skipped**; HEAD **352 passed, 5 skipped**, i.e. 8 new tests (3 from round 1, 5 this round).

## Not covered
- A laptop run of the auto path failed: a multiprocessing spawn guard in my runner script, not the engine. Linux auto covers that path.
- Host-class nondeterminism: each Linux number is n=1 on an unlabelled instance class.
- Mid-set accuracy rests on the pose-free counts (skeptic) except f911, which was matched 1:1 by eye.
- Pushup still uses the first-10-frames reference (handoff, no labelled pushup clips).

## Left running
- Bench service `bowling-service-situpfix` (private, scales to zero), kept for a re-check. Delete with
  `gcloud run services delete bowling-service-situpfix --region us-east1 --project toms-gym`.
- Image `situpfix-350690f` kept for the deploy (`gcloud run services update bowling-service --image gcr.io/toms-gym/bowling-service:situpfix-350690f`; never `deploy.sh`).

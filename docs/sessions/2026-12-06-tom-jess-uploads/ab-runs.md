# One-variable A/B on the 2026-12-06 in-app recorder clips (engine 350690f)

Raw per-run JSON: `ab-runs.json` (47 runs: 44 laptop + 3 container, the orientation probe, notes; regenerate with `ab-work/compile.py`). Scratch: `ab-work/` (runner `run_one.py`, queue `queue.sh`,
manifests, arm videos in `ab-work/vids/`, per-run engine logs in `ab-work/runs/`).
No production writes. The only bucket access was two read-only `gsutil cp` downloads (18f0a756 pushup, 8185ca1b plank). No SQL.

## How the runs were made
- Engine: `/Users/toka/code/bowling-app/situp-fix-engine` @ `350690f` (clean, read-only), python `analysis-engine/.venv`, CPU delegate,
  `LIFT_POSE_WORKERS=4 SKIP_METRIC_CLIPS_FOR=pushup,situp LIFT_VIDEO_ENCODER=ffmpeg`, `lift_type=auto`, candidates `situp,pushup,squat,plank`
  (prod's payload: the backend sends no camera_view). Step 1 runs rendered the annotated video like prod; step 2 runs did not (counts are fixed before rendering).
- Model files md5-identical to the prod image (full `83879689…`, heavy `453dec4d…`).
- Noise floor: c4 and c5 re-run unchanged gave byte-identical results (40 / 4 reps, same scores). So run-to-run noise on this laptop is zero.
  That does not by itself make the named variable the cause: a re-encode also moves some counts (see the controls).
- **Linux container route: BLOCKED / abandoned.** The local amd64 image `bowling-service:situp-13b49b5` (same Dockerfile and requirements as 350690f)
  ran under emulation with the 350690f tree mounted. It did 3 runs (raw in `ab-work/runs-linux/`): c1 9 reps, c2 auto 30 reps side, c2 forced pushup 30 side.
  A c5 auto test run gave 4 reps, situp 0.199 / plank 0.101 (seen in session, raw not kept). During the first heavy-model plank run, Docker Desktop stopped responding ("Docker Desktop is unable to start").
  It is not Cloud Run either: c2 30 vs prod 10. No cloud resource was created, and yesterday's bench service was not called.
  **Machine state:** Docker Desktop was still down at the end ("Docker Desktop is unable to start"). I did not restart it.
  The Splunk and Grafana MCP servers disconnected in the same window.
  One attempt to kill all running containers was denied by the permission classifier; my own run was stopped through its task instead.
  The engine tree is unchanged: `git status` shows only `?? tmp-situp/`, HEAD `350690f`.

## Step 1: reproduce gate (macOS laptop vs what prod stored)

| clip | athlete, visibly doing | prod stored | laptop as stored | pose frames prod/local | reproduces? |
|---|---|---|---|---|---|
| c1 4b1051dc | Jess squat (upright) | squat 1.0, **10** reps, front | squat 1.0, **14** reps, front | 962/962 | **no** (container: 9) |
| c2 51d98a80 | Tom pushup (sideways) | auto pushup 1.0 (first run); stored row = explicit-pushup re-run **10** reps, front | auto pushup 1.0, **8** reps front; forced pushup 8 front | 746/746 | type yes, **reps no** (container: 30 side) |
| c3 09dcef4f | Jess plank (sideways) | forearm 18.91 / high 1.58 s, det 0.981 | forearm 18.83 / high 1.66 s, det 0.958 | 384/384 | yes (within 0.1 s) |
| c4 192f142f | Tom situp (sideways) | situp 0.879 / pu 0.08, **39**, side | situp 0.893 / pu 0.057, **40**, side | 1447/1447 | yes within 1 |
| c5 4c12887b | **Jess PUSHUPS** (sideways; the file name follows prod's label) | situp 0.236 / plank 0.089, **4**, side | situp 0.124 / plank 0.102, **4**, side | 535/535 | reps and type yes, scores no |
| c6 050d27e1 | Tom plank (sideways) | forearm 103.22 / high 0.17 s | forearm 102.73 / high 0.33 s | 288/288 | yes (within 0.5 s) |
| ref f911dfa8 | Tom situp, camera app | 32 (Linux) | 33 forced and auto (situp 1.0) | – | as yesterday: laptop +1 |

c5 is not a situp clip. An upright 1 fps sheet (`ab-work/sheets/c5-upright-1fps.jpg`) shows Jess on hands and feet/knees doing pushups for the whole 22 s.
Prod scored 4 "situps" on a pushup set.
**c1 and c2 arms are weaker evidence.** Their rep count moves with the host (c2: 8 laptop, 10 prod, 30 container) and, below, with a CFR re-encode.

## Step 2: arms (laptop; one change each from "as stored")

| clip | arm | type (scores si/pu/sq/pl) | value | view | raw pose det | wall s |
|---|---|---|---|---|---|---|
| c1 | as stored | squat (0/0/1/0) | 14 reps | front | 0.575 | 13.0 |
| c1 | re-encode control (same timing) | squat (0/0/1/0) | 15 | front | 0.566 | 9 |
| c1 | CFR 24 fps | squat (0/0/1/0) | **8** | front | 0.452 | 6.6 |
| c1 | WORKERS1 | squat | 14 | front | 0.575 | 16.4 |
| c2 (weak) | as stored | pushup (0/1/0/0) | 8 | front | 0.941 | 7.9 |
| c2 | re-encode control (same timing, sideways) | pushup (0/1/0/0) | **11** | front | 0.942 | 7 |
| c2 | UPRIGHT | pushup (0/1/0/0) | **27** | front | 0.942 | 6.5 |
| c2 | UPRIGHT+FORCED pushup | pushup | 27 | front | – | 5.8 |
| c2 | CFR | pushup | **13** | front | 0.941 | 6.5 |
| c2 | WORKERS1 | pushup | 8 | front | 0.941 | 16.0 |
| c3 | as stored | plank 1.0 | forearm 18.83 / high 1.66 | – | 0.948 / plank det 0.958 | 41.9 |
| c3 | UPRIGHT | plank 1.0 | 19.63 / 1.59 | – | 0.945 / 0.951 | 41.5 |
| c3 | CFR | plank 1.0 | 19.00 / 2.00 | – | 0.956 / 0.976 | 40.8 |
| c3 | WORKERS1 | plank 1.0 | 18.83 / 1.66 | – | same | 40.5 |
| c4 | as stored | situp (0.893/0.057/0/0) | 40 | side | 0.925 | 14.1 |
| c4 | UPRIGHT | situp (0.859/0.008/0/0) | 38 | side | 0.850 | 12.3 |
| c4 | UPRIGHT+FORCED situp | situp | 38 | side | 0.850 | 11.2 |
| c4 | CFR | situp (0.894/0.092/0/0) | 39 | side | 0.926 | 12.9 |
| c4 | re-encode control (same timing, sideways) | situp (0.910/0.069/0/0) | 40 | side | 0.929 | 13.0 |
| c4 | WORKERS1 | situp | 40 | side | 0.925 | 31.8 |
| c5 | as stored | situp (0.124/0/0/0.102) | 4 | side | 0.910 | 5.7 |
| c5 | re-encode control (same timing, sideways) | situp (0.163/0/0/0.125) | 5 | side | 0.897 | 6 |
| c5 | UPRIGHT | **nothing detected** (0/0/0/0), no reps, no rejection | – | – | 0.974 | 4.7 |
| c5 | UPRIGHT+FORCED pushup | pushup | 5 | front | – | 4.3 |
| c5 | FORCED pushup, as stored (sideways) | pushup | 5 | front | – | 4.2 |
| c5 | CFR | situp (0.185/0/0/0.086) | 5 | side | 0.909 | 4.8 |
| c5 | WORKERS1 | situp (0.124/0/0/0.102) | 4 | side | 0.910 | 11.6 |
| c6 | as stored | plank 1.0 | 102.73 / 0.33 | – | 0.958 / 0.992 | 78.6 |
| c6 | UPRIGHT | plank 1.0 | 100.67 / 0.00 | – | 0.958 / 0.998 | 76.6 |
| c6 | CFR | plank 1.0 | 103.42 / 0.17 | – | 0.962 / 0.991 | 77.3 |
| c6 | WORKERS1 | plank 1.0 | 102.73 / 0.33 | – | same | 74.6 |
| ref | as stored, forced situp | situp | 33 | side | 0.990 | 16.2 |
| ref | re-encode control | situp | 33 | side | 0.988 | 12.9 |
| ref | **REVERSE** (720x1280, floor at right edge), auto | situp 1.0 | **31** | side | 0.978 | 14.5 |
| ref | REVERSE, forced situp | situp | 31 | side | 0.978 | 12.9 |

Arm notes:
- UPRIGHT = `transpose=1` (90 deg clockwise; floor to the bottom, checked by eye on a frame per clip). Timestamps passed through, x264 crf 12, still fragmented.
  Re-encode controls use the same settings without rotation: c1 15 (stored 14), c2 **11** (stored 8), c4 40 (= stored), c5 situp 5 (stored 4).
  The re-encode alone moves c2 by +3 and c1/c5 by +1, so compare UPRIGHT with the control, not with "as stored":
  - c2: 11 -> 27 from rotation;
  - c4: 40 -> 38;
  - c5: situp 5 -> nothing detected.
  OpenCV reads the re-encodes at ~23.93 fps against 24.08 for the originals; frame counts are equal.
- CFR = `fps=24`, non-fragmented, +faststart. It adds 1-7 frames. Against the control: c1 15 -> 8, c2 11 -> 13, c4 40 -> 39, c5 5 -> 5.
- WORKERS1: identical results to 4 workers on all six clips. Only wall time changes (situp 14 -> 32 s).
- REVERSE: rotating the good camera-app clip into the recorder's shape costs 2 reps (33 -> 31; re-encode control 33). The count does not collapse.
  **Orientation alone is not sufficient to break a good situp clip.**

## SITUP-AS-SQUAT probe (for deleted b3217061: auto squat 0.261, squat 0.506 / situp 0.477, 42 "squats", side, 3385 pose frames)

| clip | orientation | auto picks (si/pu/sq/pl) | forced situp | forced squat |
|---|---|---|---|---|
| c4 Tom situp | sideways (as recorded) | situp (0.893/0.057/**0.0**/0) | 40 | **18** (side) |
| c4 | upright | situp (0.859/0.008/**0.0**/0) | 38 | **24** (side) |
| ref f911 | upright (camera app) | situp (1.0/0/**0.0**/0) | 33 | **59** (front) |
| ref f911 | sideways (REVERSE) | situp (1.0/0/**0.0**/0) | 31 | **41** (front) |

- The classifier scored squat 0.0 on every situp clip, in both orientations. **On these two clips (both Tom's), sideways framing alone does not reproduce b3217061's squat 0.506.**
  Jess's own situp framing is untested: her only situp original is the deleted one.
  Something else in that clip drove it (unknown; it was ~140 s at 24 fps by its frame count, more than twice these clips). Without the original that cannot be tested.
- A forced squat analysis of a situp set counts 18, 24, 59 and 41 against situp counts of 40, 38, 33 and 31, a ratio of 0.45 to 1.8.
  **b3217061's "42 squats" cannot be read as a situp count.** It is neither a fixed multiple nor an offset of the situp count.

## Step 3: can the pixels tell upright from sideways?
`ab-work/orient_probe.py`: 12 frames per clip (5-95 %), the engine's full model in IMAGE mode (same `.task`, 0.5 thresholds, num_poses 5), at 0/90/180/270 deg clockwise.
The rule was fixed before looking: pick the rotation with the highest mean top-pose visibility (0 for no pose), ties broken by detection rate.

| clip | true cw rot | det/vis at 0 | 90 | 180 | 270 | picked | right? | margin (true - picked) |
|---|---|---|---|---|---|---|---|---|
| c1 Jess squat (rec) | 0 | .25/.224 | .17/.159 | .25/.236 | .25/.233 | 180 | no | -0.012 |
| c2 Tom pushup (rec) | 90 | 1.0/.812 | .92/.745 | .92/.733 | .83/.681 | 0 | no | -0.067 |
| c3 Jess plank (rec) | 90 | .92/.734 | .92/.725 | .92/.724 | .92/.729 | 0 | no | -0.009 |
| c4 Tom situp (rec) | 90 | .50/.334 | .33/.234 | .50/.331 | .42/.272 | 0 | no | -0.100 |
| c5 Jess pushup (rec) | 90 | .83/.621 | .83/.629 | .75/.574 | .83/.634 | 270 | no | -0.005 |
| c6 Tom plank (rec) | 90 | 1.0/.805 | 1.0/.804 | 1.0/.819 | 1.0/.805 | 180 | no | -0.015 |
| ref f911 situp (cam) | 0 | 1.0/.750 | 1.0/.742 | 1.0/.719 | .83/.621 | 0 | yes | +0.008 |
| cam situp 11-24 | 0 | .58/.388 | .42/.266 | .67/.411 | .58/.411 | 180 | no | -0.024 |
| cam situp 11-28 | 0 | .25/.175 | .17/.117 | .17/.123 | .17/.122 | 0 | yes | +0.053 |
| cam situp 11-30 | 0 | 1.0/.714 | 1.0/.753 | 1.0/.683 | 1.0/.746 | 90 | no | -0.039 |
| cam situp 12-01 | 0 | .58/.336 | .25/.165 | .42/.275 | .58/.370 | 270 | no | -0.034 |
| cam pushup 18f0a756 | 0 | .92/.721 | .92/.716 | .92/.713 | .92/.711 | 0 | yes | +0.005 |
| cam plank 8185ca1b | 0 | 1.0/.783 | 1.0/.773 | 1.0/.770 | 1.0/.773 | 0 | yes | +0.009 |
| control: ref rotated sideways | 90 | .83/.619 | 1.0/.753 | .92/.693 | 1.0/.715 | 90 | yes | +0.038 |

- **"Pick the best rotation" fails.** It is right on 5 of 14 clips and **0 of 6 recorder clips**, and every margin is under 0.10 visibility (12 frames a clip).
  The model is close to rotation-invariant on these scenes. On the stored sideways frames it usually scores as well as or better than upright.
- Detection rate alone also fails: on the six recorder clips it ties or favours a wrong rotation every time.
- All-frames corroboration from the Step 2 runs (raw-candidate detection rate / mean keypoint confidence, stored sideways vs upright):
  - c2 .941/.803 vs .942/.811
  - c3 .948/.753 vs .945/.754
  - c4 **.925**/.677 vs .850/.684
  - c5 .910/.741 vs **.974**/.747
  - c6 .958/.818 vs .958/.825
  Confidence is up only 0.001-0.008 when upright, and detection goes either way. That is no usable signal.
- Head above ankles (nose y < mean ankle y) reads ~1 at the true rotation on 12 of 14 clips, but it reads ~1 at one wrong rotation too:
  - the other 90 deg for most clips;
  - 180 deg on c4;
  - c3 reads 1.0 at 0 deg and only 0.55 at the truth.
  It removes about half the candidates and cannot pick between the two that remain.
- Container: every recorder clip carries the same signature (720x1280, no rotation tag, encoder tag `AVC1 Coding`, handler `VideoHandler`,
  brands `isomiso6iso2avc1mp41`, colour bt470bg, fragmented, ~24.1 fps VFR, r_frame_rate 60000/1 on four of six).
  Camera-app clips are 1280x720, handler `mp4-muxer-hdlr`, 30 fps. So the file shows **which recorder** made a clip, but **not its orientation**.
  Upright c1 has exactly the same signature as the five sideways clips.
- Observed, not a rule: all five sideways recorder clips need the same `transpose=1`. "Recorder clip -> rotate 90 cw" would be right on 5 of 6, and would turn upright c1 on its side.
  The orientation at record time is not in the file.
- Not tested: scene cues such as a large uniform floor region at one edge.

## What this does and does not say (for the lead)
- Situps (c4, ref) are robust to orientation, frame-rate mode and workers: within 2 reps.
- Planks are robust: within 2.6 s forearm.
- Pushups (c2) and the upright squat (c1) are not stable under any change. On c2, rotation moves 11 -> 27 against its re-encode control
  (as stored 8, prod 10, Linux container 30). On c1, CFR moves 15 -> 8.
  Those two counts should not be trusted from either orientation until the blind count lands.
- c5 is a pushup set that prod scored as 4 situps. Upright, the classifier finds nothing at all. A forced pushup gives 5 in either orientation.
- WORKERS1 changes nothing but time.
- Not covered: Cloud Run's host class (yesterday's bench showed laptop vs Linux differences; the local container did not reproduce prod either).
  Every number here is laptop pose, n=1 per arm. That is enough because reruns were byte-identical here, but it is not prod.

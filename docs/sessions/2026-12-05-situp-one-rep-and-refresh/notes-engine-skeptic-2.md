# Engine fix skeptic notes, round 2: situp attempt f911dfa8 (2026-12-05)

Verdict: **ship = false under the gate as written; the code needs no change.** Two things flip it, both
decisions, neither code (section 7). The tolerance gate was set on my own runs, and on the laptop only 1 of 3
"ok" clips stays within 1 of prod. On Linux, the surface that ships, 2 of 3 do, but one "ok" clip moves by 2
(1728a226, 28 -> 26), and I did not run the Linux bench myself (it writes to the prod bucket): the Linux numbers
are my read of the Cloud Run logs of the doer's bench calls. The fix reads **32** there on a 33-rep set, not 33.

Fix under test: `/Users/toka/code/bowling-app/situp-fix-engine`, branch `fix/situp-one-rep-2026-12-05`,
HEAD `350690f005e601c917c96cc6f2b3fc2419729482`. Base `f4d0059` from a fresh `git archive` into
`scratchpad/skeptic2/base` (round-1 leftovers not used). Worktree after my work: `git status --short` =
`?? tmp-situp/` only, `git diff --quiet` exit 0. Prod `bowling-service` read back at the end: `00061-ram`, 100 %.

## 1. My count of the original clip: 33 (doer 33, difference 0)

- Clip md5 `7356e88c2704b32a565b9572853870ea` (the task says this matches the bucket; I did not re-fetch the bucket hash).
- Eye count on my own 4 fps sheets (OpenCV, timestamps burned in, 7 sheets of 8x5; the Homebrew ffmpeg has no
  `drawtext`). Tops: 9.25, 11.0, 12.5, 14.0, 15.5, 17.0, 18.5, 20.0, 21.5, 23.0, 24.25, 25.75, 27.25, 28.5,
  30.0, 31.5, 33.0, 34.5, 36.0, 37.75, 39.4, 41.0, 42.6, 44.4, 46.25, 48.0, 49.7, 51.25, 53.25, 54.75, 56.25,
  58.0, 59.5 = **33**. 0-9 s is setup (crouched at the phone, sits, lies back ~3.5 s, hands behind head,
  still 6-8.75 s). From 60.5 s he gets up.
- Second instrument, pose-free and not the round-1 method: share of blue pixels in the box where the weight
  plate shows only when his head is up. Peaks inside 8.0-60.3 s: **33** at prominence 0.05, 0.1 and 0.2.
  The check could have said otherwise: the whole-clip peak count moved 37 / 36 / 35 across those settings.

## 2. Does the fix count it? Laptop 33, Linux 32

Laptop (macOS, `analysis-engine/.venv`, `LIFT_POSE_WORKERS=4 SKIP_METRIC_CLIPS_FOR=pushup,situp
LIFT_VIDEO_ENCODER=ffmpeg`). Proof of which code ran: each run printed the module path and the signature of
`trim_edge_outlier_reps` (HEAD has `troughs, max_trough_dev, max_trough_trims, trough_window`; base has
neither, and its situp config key is `None`).

- Base, full run: **1** rep (4.03-5.24 s), 34 skips, all 34 with reason `elbow_swing`. The diagnosis holds.
- HEAD, explicit situp: **33**, grade A, peaks 9.25 ... 59.47, one for one with my 33 tops.
- HEAD, `lift_type=auto` with candidates situp,pushup,squat,plank: detected situp 1.0, no rejection, **33**.
  (The doer's laptop auto run had failed; this covers it.)

Linux, from `gcloud logging read` on `bowling-service-situpfix`, split by revision, counting `ACCEPTED` lines
per run:

- Base revision `00001-nay`: two f911 runs, pre-gate 34, **1** accepted, 33 `elbow_swing` skips each.
- Fix revision `00002-xil`: two runs with pre-gate 32, **32** accepted, 0 skips, on two instances
  (`...4237f654`, `...f29af849`).
- Provenance: fix revision digest `sha256:fd3af7b2...2959612` = tag `situpfix-350690f` in the registry = the
  digest in the Cloud Build log; `diff -rq` of the build tree against my own `git archive 350690f` exits 0.
  Base revision digest `sha256:0d799fed...bdd587` = prod revision `00061-ram`'s digest.
- Not covered: which top Linux misses (the logs carry no rep times; the doer says the last one, 59.47 s).
- How the logs map to clips: a run's stdout is only flushed when the next request reaches that instance, or at
  shutdown. Matching each flush to the request before it on the same instance gives a consistent mapping
  (10 `analyze-lift` requests per revision in the request log). One run per revision never flushed into the
  logs I pulled (base: fdb03748 explicit; fix: cb19368f explicit and fdb03748 explicit), so **cb19368f and
  fdb03748 are n=1 on the fix revision**; f911 and 1728a226 are n=2.

## 3. The diff

- **917725f is a root-cause fix.** Reference limb lengths come from the frames of the segmented reps instead
  of `skeletons[:10]`; limits unchanged; situp-only config key. Side effect: at the true arm length the 500 %
  elbow gate is inert on situp, so cycles the broken gate used to drop by accident now count.
- **350690f is a bounded heuristic, not a fit to one clip.** Duration trim first (unchanged), then a leading-only
  trough pass: at most 3 reps, each more than 10 deg from the median of the next 5. Situp is `side_view_only`,
  so the trough signal is the same masked trunk-lift signal the segmenter used (I checked the view switch cannot run).
  - Evidence it generalises: on `situp_16b6ca35` (another person, full-depth situps, perf fixtures of 2026-11-13)
    it drops one cycle, 3.58-7.71 s, and my sheet shows that is walking in, sitting and lying back.
  - **Threshold limit:** 10 deg is the crunch prominence. Treating every scored mid-set rep as if it led the set,
    the rule would drop 0 % on f911, cb19368f, fdb03748, c9dec98b; 4 % on 667a8480; 7 % on 1728a226; and
    **19 % (5 of 26) on the full-depth clip** (trough sd 7 deg). So a full-depth set can lose its first real rep
    about one time in five. Capped at 3, typical cost 1.
  - **Still over-counts:** a setup cycle whose trough is within 10 deg of the set survives. Laptop: 1728a226
    keeps 2.21, 3.66, 5.67 s (my sheet: lie back, hands behind head, shirt adjust; first crunch ~8.75 s);
    fdb03748 keeps the 2.48 s lie-back (deviation is right at 10).
- Inputs asked about:
  - Rest mid-set: never trimmed, merges into one long rep (code read; no clip with a rest run).
  - Setup and getting up: above; trailing get-up cycles are dropped by the old duration rule on cb19368f,
    1728a226, fdb03748 (pre-trim lists).
  - Lying person adjusting: fdb03748 6.87 s on the laptop is a part sit-up with hands off the head, counted.
  - **Pushup mislabelled as situp:** `pushup_e18a31d1` and `pushup_97b4aaf2` as `situp` give **0** on base and
    HEAD (prod scores them 24 and 25 as pushup). The segmenter found no cycle at all, so the changed trim and
    gates never ran: the zero shows the unchanged segmenter rejects them, it does not exercise the new code.
    **Plank as situp:** `test_video_plank_10s.mp4` gives 1 on both (one cycle, nothing to trim).
  - Auto path: the classifier picks the type from pose features; the rep count only feeds
    `rep_count_contradicts`, which can reject a guess, never pick situp. More situp reps can only make it
    reject more. It did not fire on any Linux fix run (6 auto lines, all situp 1.00).

## 4. Test and mutation check (once, my own script)

`tests/test_lifting/test_situp_setup_footage.py` + `test_situp_real_footage.py`: 12 passed unmutated.
Each mutation was confirmed by re-reading the file, restored from the in-memory copy, sha1 equal after.

| Mutation | Result |
|---|---|
| MA `analyze.py`: `if config.get("plausibility_ref_from_set") and reps:` -> `if False:` | 3 failed (`assert 33 <= 1`) |
| MB `rep_segmenter.py`: `for _ in range(max_trough_trims):` -> `for _ in range(0):` | 6 failed (count 35) |

After restore: 12 passed. The count assert is `abs(n - 33) <= 1`, so 32 passes.

## 5. Regression

Per surface, never blended. Rule: at least two "ok" clips within 1 of prod.

| Attempt | Kind | Prod | Linux base | Linux fix | Laptop base | Laptop HEAD |
|---|---|---|---|---|---|---|
| f911dfa8 | target | 1 | 1 | **32** | 1 | 33 |
| cb19368f | ok | 33 | 33 | 33 | 34 | 33 |
| 1728a226 | ok | 28 | 28 | **26** | 33 | 32 |
| fdb03748 | ok | 37 | 37 | 37 | 37 | **39** |
| d3878b45 | suspect | 12 | 12 | 42 | not run | not run |
| c6f659c1 | suspect | 19 | 19 | 20 | not run | not run |

- **Linux (the surface that ships): 2 of 3 within 1. Passes.** Read from the logs: cb19368f 33/33 accepted,
  fdb03748 37/37, 1728a226 pre-gate 30 -> 26 with 4 `valid_ratio` skips (base: pre-gate 33 -> 28, 4
  `valid_ratio` + 1 `hip_sway`). The base revision reproduces every prod count, so the bench is a fair proxy.
- **Flag: 1728a226 moves by 2 on Linux (28 -> 26).** From the logs: pre-gate 33 -> 30, so the trough pass
  took three cycles, and it only takes them from the front; `hip_sway` skips 1 -> 0 is the +1. On my own sheets
  0-8.25 s is setup and ~19.9 s is a real top. That fits the doer's account (three setup cycles out, one real
  rep in), but the Linux rep times are in the doer's notes only, so "prod's 28 held 3 false reps" is likely, not
  verified by me.
- **Laptop (my own runs): 1 of 3 within 1 of prod. Fails, and cannot judge 1728a226:** the laptop base is
  already 33 against prod's 28. fdb03748 goes 37 -> 39 here: base's false sit-down (1.84 s) goes, and 2.48 s
  (lie-back, false), 5.33 s (a real-looking crunch) and 6.87 s (part sit-up while adjusting) come in.
  cb19368f goes 34 -> 33 (two setup cycles out, the first crunch at 5.53 s in).
- Base on the three ok clips was replayed on the skeletons saved by the HEAD run (the diff does not touch
  pose). Canary: on f911 the replay and a full base run both give 1 with the same peak.
- Three more situp clips not in the doer's table (laptop, prod counts from 2026-11-13 summaries, an older
  engine): `16b6ca35` prod 32, base 32, HEAD 31 (the setup cycle above); `667a8480` prod 30, base 34, HEAD 33;
  `c9dec98b` prod 13, base 33, HEAD 33. HEAD is within 1 of the laptop base on all three.
- Doer's table: every number I could check matches (Linux all six from the logs, laptop four clips).

Suite `tests/test_lifting tests/test_service_app.py tests/test_lift_summary.py tests/test_service_summary.py`:
base **344 passed / 5 skipped**, HEAD **352 passed / 5 skipped**. By test id from junit XML (349 and 357 ids):
none missing at HEAD, none changed status, 8 new.

Existing fixtures, exact counts (base -> HEAD):
- `situp_crunch_real_keypoints.npz`: 67 -> 67, last peak 98.99 s on both. Documented 67. Holds.
- `situp_crunch_real_candidates.npz` (tracked path): 68 -> 68. Documented 68. Holds.
- `situp_crunch_setup_real_keypoints.npz` (new): 1 -> 33.

## 6. What is wrong with the claim as worded

- "Counts 33": 33 on the laptop, **32 on Linux**. Tom's result will read 32 after a re-analysis.
- "Changes nothing else": false. 1728a226 28 -> 26, d3878b45 12 -> 42, c6f659c1 19 -> 20 on Linux.
  Stored results only change when an attempt is re-analysed.

## 7. What flips ship to true (no code change)

1. The lead names the Linux bench as the tolerance surface (cb19368f 33 = 33, fdb03748 37 = 37, each n=1 on the
   fix revision) and accepts 1728a226 going 28 -> 26 there.
2. The claim is reworded: 32 on Linux (33 on the laptop), and the clips that change are listed
   (1728a226 28 -> 26, d3878b45 12 -> 42, c6f659c1 19 -> 20).

## 8. Follow-ups (none blocks a deploy)

1. Deploying does not fix the stored score: f911dfa8 needs a re-analysis, and the number to expect is 32.
2. Scale the trough tolerance to the set's own spread (for example max(10, 3 x MAD)); add a full-depth fixture.
3. Both commits carry `Co-Authored-By: Claude Opus 5.5`; this run's rule says Fable 5.2. Amending changes the
   SHA the image tag is named after, so the lead should decide.
4. The 6 real reps 1728a226 loses to `valid_ratio` on Linux (19 % NaN trunk signal) are older than the fix.
5. The bucket lists no `situpfix-bench` object now (156 prefixes listed, the f911dfa8 prefix among them).
   (Log lines stamped 16:37:36Z on the base revision are the last run's stdout flushed at instance shutdown,
   not a later call: the request log shows exactly the doer's 10.)
6. Bench service `bowling-service-situpfix` is still up (private).

## Files

`/private/tmp/claude-502/s/920469341208/scratchpad/skeptic2/` (cleared at reboot): `runs/head.json`,
`runs/base.json`, `runs/mis-head.json`, `runs/mis-base.json`, `runs/*.log`, `runs/suite-{base,head}.xml`,
`runs/mutation.txt`, `runs/linuxfull-*.json`, `sheets/*.jpg`,
`scripts/{run,sheet,plate,parse_linux,fixtures,mutate,show}.py`, `base/` (f4d0059), `arch350/` (350690f).

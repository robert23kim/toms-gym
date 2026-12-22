# Scorer evaluation: memory guard, two fix rounds, engine shipped — 2026-12-13

## What this was

The `scorer-eval-fix-prove` workflow crashed the laptop twice on 2026-12-12. Tom asked for it to use less memory and not crash, then to run it, then to fix the five clips it left wrong, check Caleb's numbers, and ship.

## What changed

**Laptop safety**
- Cause of the crashes: helper scripts the counting agents wrote. One built a timestamp list to a default end of 1e9 s (16 copies started with `&` in run 2); others kept whole clips of full-size frames in a list. macOS enforces no memory limit (`ulimit -v` fails, `RLIMIT_AS` ignored).
- `backend/tools/scorer_eval/memguard.py`: external guard, kills any python or ffmpeg process over 4 GB, the largest when together over 8 GB, or when free memory is under 15 %.
- `backend/tools/scorer_eval/clipviz.py`: the only way agents read frames (probe, sheet, slit, stills, signal), about 130 MB per job.
- `.claude/workflows/scorer-eval-fix-prove.js`: Gate stops without a live, self-tested guard; memory rules in every stage prompt.
- The crashed runs' work folders moved to `docs/sessions/2026-12-12-scorer-eval-crashed-helpers/`.

**Run 1, `wf_437bec7a-e4b` (2026-12-12 to 12-13), session folder `docs/sessions/2026-12-12-scorer-eval/`**
- 22 uploads with video scored against blind two-counter frame counts: 11 wrong.
- Engine branch `fix/scorer-eval-2026-12-12`, five commits, head `5cc80bc`: pushups on the near arm, pushup set-edge trim, merged situp reps, plank body side, situp last gap.
- On the prod host: 11 wrong to 5 wrong, nothing regressed. Deck: `slides.html` in that folder.

**Run 2, `wf_2616d17a-55a` (2026-12-13), session folder `docs/sessions/2026-12-13-scorer-last5/`**
- New workflow `.claude/workflows/scorer-fix-targets.js` (Gate, Capture, Truth, Scorecard, Diagnose x3, Fix, Prove, Refute); launch args in `workflow-args.json`.
- Capture: debug branch `debug/pose-dump-2026-12-13` (`2b1e62c`, worktree `~/code/bowling-app/scorer-debug-engine`, local only, never to be merged) dumps the poses the prod host computed; `capture/replay.py` reproduces prod on 24 of 24 clips.
- Engine branch `fix/scorer-last5-2026-12-13`, seven commits on top of `5cc80bc`, head `96827a9`.
- The last five on the prod host: `917d18e4` 35 to 38 (true 39), `4b1051dc` 10 to 12 (12), `4c12887b` 4 situps to 6 pushups (5), `09dcef4f` waits on the kneeling-plank rule (now reports `kneeling_s` 22.3), `222b1383` still 26 of 33 (framing).
- Caleb: 16 of his 63 stored videos counted blind. 9 over-counted, none under-counted (391 lifts credited, 313 true). `caleb/scorecard.md`.
- Refute verdict: **not ready as built**. Blocker: the three squat commits (`8f854bb`, `73b3a4f`, `b5ed781`) fix none of Caleb's squats and add a walk-in rep on `f47a8848`.
- Deck: `slides.html` (14 slides). Squat handoff: `docs/plans/2026-12-13-squat-accuracy-handoff.md`.

**Pushed and shipped (Tom's calls)**
- Both engine branches pushed to `github-personal:toka13902/bowling_app` (`5cc80bc`, `96827a9`). The first push also published the four recorder commits `5838c1a`..`28a5e13`.
- "Ship all fixes, don't change Caleb's scores": at about 14:30 traffic moved to `bowling-service-00083-hes` (image `scoreval-96827a9`, all 12 commits including the blocked squat ones). Rollback is `00066-duz` (tag `recfix`). No stored attempt was re-analysed.
- `CLAUDE.md` engine line updated to the new prod revision, rollback and traffic pin (uncommitted).

## What we learned

- Agent count was not the memory problem; unbounded agent-written scripts were. With the guard and the helper, peak use was 2.1 GB (run 1) and 2.7 GB (run 2) with no kills beyond the self-test canary.
- A closed lid killed the last stage of run 1 at 19:26 (`pmset -g log`: Clamshell Sleep). `caffeinate -i` does not prevent that. `resumeFromRunId` re-ran only that stage.
- Laptop poses differ from prod by a few reps, and one Cloud Run instance differed from another by one rep on 5 of 24 clips. A rule sized on laptop poses never fired in prod; replay on prod-host poses predicted every target.
- The first diagnosis of Jess's squat ("reps are not in the pose data") was wrong: all 12 bottoms are in prod's poses and were lost in code.
- The view pick "whichever reading finds more cycles" is behind three separate misses (Tom's pushups, Jess's squats, Caleb's squats).
- Caleb's two bedroom squat sets read 60 and 50 for a true 35 and 30 on the knee-angle path; the wrist-height path read 35 and 31 in the same requests. Why the knee angle doubles there is undiagnosed.
- Each workflow's Prove stage pins traffic by revision name and leaves the service template on the test image.

## Still broken / next steps

1. **End-to-end upload on the new engine is unverified.** The backend returns 500 (`ConnectionRefusedError`) because Cloud SQL `my-db` is in `MAINTENANCE` (Postgres 17 upgrade from another session). Once it is back: one test upload through the app, and read back `GET /lifting/result/9745aa8b-5976-4f54-966e-12e7b63f62d5` (expect 60, updated 2026-11-30) to confirm Caleb's stored score is untouched.
2. **Squats still double-count on some clips** and the shipped squat commits add a rep on one of Caleb's. Plan and holdout in `docs/plans/2026-12-13-squat-accuracy-handoff.md`. Reverting `8f854bb`, `73b3a4f`, `b5ed781` is the fallback.
3. **Engine traffic is pinned by revision name.** A new revision takes no traffic until `gcloud run services update-traffic bowling-service --to-revisions <rev>=100`.
4. **Open decisions for Tom:** does a kneeling plank count; what a lift-type guess under 0.6 should do; relabel Jess's stored knee pushups (`4c12887b`); a recorder framing prompt (head, knees and feet in the picture); whether to count Caleb's three week-1 pushup sets (he cleared that week's quota by 7.5 lifts).
5. **Not fixed:** `222b1383` (26 of 33, knees cut by the picture edge), reference situps `c6f659c1` (24 of 35) and `d3878b45` (49 of 47).
6. **Uncommitted in `toms_gym`:** the two workflow scripts, `backend/tools/scorer_eval/`, the handoff doc, the `CLAUDE.md` engine line, and the three session folders. The folders hold videos, frames and pose data of Tom, Jess and Caleb (650 MB and 466 MB), so they must not be added wholesale.
7. **Left on Cloud Run:** untagged no-traffic revisions `00074-juy` and `00078-nob` (debug); tags `scorefix` and `opinion2` on `00075-xuq`, `scorefix2` on `00083-hes`. `opinion2` was added at 12:02 by a different gcloud install, not by these runs.

## Verification

- Guard: killed a 5 GB test grower at 4,061 MB at the production caps; killed the real run-2 script and 14 of 16 copies of the `&` fan-out at test caps; with the guard stopped the same grower reached 2 GB untouched.
- Run 1 and run 2: every stage completed; `blocked` was empty in both; Refute recomputed all prod-host rows from saved responses and mutation-checked every commit (402 then 420 passed, 4 skipped).
- Ship: after the traffic move, two throwaway analyses through the engine's main URL returned 12 squats for `4b1051dc` and 38.99 s with `kneeling_s` 22.3 for `09dcef4f`; logs show `00083-hes` served both; no errors on that revision; throwaway outputs deleted. Re-read at 14:41: 100 % on `00083-hes`.
- Fix without the squat commits: replayed on prod-host poses only (same situp, pushup and plank results, squats unchanged). Never built or run on the host.
- Not verified: a real upload end to end on the new engine; Caleb's stored numbers read back after the ship (both blocked by the database maintenance); either squat +1 on a second run; the decks were rendered in headless Chrome and looked at, not opened on a phone.

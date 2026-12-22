# Video analysis deck: how it works, strengths, weaknesses, improvements (saved 2026-12-20)

The work and every live read below happened on **19 December 2026**. This file was written the day after.

## What this was

Tom asked for a high-level slide show on how the video analysis works, with strengths, weaknesses and
improvements, and said a dynamic workflow could build it. The session was read-only on product code and
production: **no code, deploy, database or traffic was changed.**

## What changed

- **Deck, created and updated (private to Tom, not shared):**
  [How the video analysis works](https://claude.ai/artifact/TTwwFx7gagH4AZijcsfjdK), 13 slides, Slides artifact,
  slug `d650cc62-1083-4962-8895-dac0f2d7af12`, last version sent `1797653380-f44a`.
  Slide order: cover, gist, path, engine, lifts, guards, bowling, proof, scorecard, strengths, weaknesses,
  improve, decisions. Lifting is the spine; bowling gets one slide.
- **Folder:** `docs/sessions/2026-12-19-video-analysis-deck/`
  - `deck/project/`: the deck source (`deck.json`, `deck.css`, `slides/*.html`). Edit here and send again to change the deck.
  - `{path,engine,evidence,backlog}-map.json`: 61 claims with file and line citations.
  - `{path,engine,evidence,backlog}-verified.json`: one skeptic verdict per claim, plus 20 facts the skeptics added.
  - `facts-workflow.js`: copy of the workflow script. A snapshot: its prompts hard-code this session's worktrees and commits.
- **Workflow run:** `video-analysis-deck-facts`, run `wf_cb01b2f8-9f8`, 8 agents (4 mappers typed `qa` on Opus,
  4 skeptics typed `reviewer` on Fable), 311 tool calls, about 28 minutes, 0 errors, 0 skipped, 0 partial.
- **Memory:** `reference_video_analysis_deck.md`, `reference_artifact_deck_preview.md`.

### What the deck says, in numbers

| Lift | Inside tolerance, live engine | Before the December rounds |
|---|---|---|
| Push-up | 12 of 13 | 4 |
| Plank (10-second step) | 9 of 10 | 8 |
| Sit-up | 7 of 12 | 4 |
| Squat | 5 of 12 | 3 |
| **Total** | **33 of 47** | **19 of 47** |

- 16 of 26 on sets the fixes had not seen.
- The squat fix that is built but takes no traffic reads 11 of 12.
- These are the saved 13 December results (`docs/sessions/2026-12-13-scorer-last5/`, `2026-12-13-squat-accuracy/`). Nothing was measured again.

## What we learned

- **The citations in the fact packs do not match this branch.** They point at the worktree
  `~/code/toms_gym-second-opinion` at `fe85812` (the backend and frontend production runs) and the engine worktree
  `~/code/bowling-app/scorer-eval-engine` at `96827a9`. `git merge-base --is-ancestor fe85812 HEAD` in the main
  tree exits 1, so the cited lines are not in the main tree.
- **105 backend commits exist on no remote.** In the `toms_gym-second-opinion` worktree,
  `git rev-list --count HEAD --not --remotes` gave 105 (148 ahead of `origin/main`). Remote state is as the
  clone last fetched on 17 December. The first draft of the deck said 148; that was wrong and was corrected.
- **The skeptic pass changed 40 of 61 claims** (21 confirmed, 40 corrected, 0 refuted, 0 unverified; recounted
  from the `-verified.json` files on 20 December). By area: path 9 confirmed and 7 corrected, engine 6 and 10,
  evidence 1 and 15, backlog 5 and 8. One correction that mattered: "hand-counted" truth was really 43 of 47 sets
  counted by two blind AI counters.
- **Live state read on 19 December** (`gcloud run services describe`, read-only):
  - `bowling-service`: 100% on `bowling-service-00083-hes` (engine `96827a9`); `00090-wan` (squat fix `6c35eab`)
    ready with no traffic; 8 CPU, 8Gi, timeout 880 s, 1 request per machine, at most 3 machines.
  - `my-python-backend`: 100% on `00210-9dz`, `ANALYSIS_DISPATCH_MODE=tasks`, `AUTO_LIFT_TYPE=1`.
  - `my-frontend`: 100% on `my-frontend-00223-bv2`.
- **Looking at an artifact deck:** headless Chrome from the Bash tool produced no image
  (`bootstrap_look_up … Permission denied (1100)`). Claude in Chrome on the artifact link works: click a
  thumbnail, then arrow keys. `#slide-N` in the URL does not move the editor.
- **Mappers skipped most of the docs they were pointed at**, and one missed a same-day evaluation folder. Next
  time, have each mapper list which leads it opened.

## Still broken / next steps

Decisions the deck's last slide leaves open, each with my recommendation:

1. **Decision needed: ship the squat fix that is built but takes no traffic, or run another round.** It reads
   11 of 12 squat sets within one rep against 5 of 12 live, but one unseen set got worse (33 for a true 29).
   Recommendation: ship it, then test on squat videos from a second person.
2. **Decision needed: build a second counter that works differently for recounts, or leave recounts as they are.**
   Today a recount asks an older build of the same counter, which counted higher on 0 of 32 test clips.
   Recommendation: leave it until squats are fixed, since a recount can only raise a count and the main error is
   counting too many.
3. **Decision needed: finish or drop the July branches that run analysis as its own job.** Neither has moved
   since 6 July. Recommendation: drop for now; the longest recent analysis took 410 s of the 880 s limit.

Open problems, in priority order:

- **The backend production runs has no copy off the laptop:** 105 commits on no remote. The squat-fix engine
  branch (not shipped) is local only, and the frame counts are on no branch (that last one rests on one
  skeptic's read). The live engine commit `96827a9` is pushed, on `origin/fix/scorer-last5-2026-12-13`, but not
  merged to the engine's `main`.
- **21 member uploads since go-live have no frame count,** so the 47-set evidence does not cover them.
- **The evidence is thin:** 47 sets from at least three members; form grades have never been checked against
  a person (one skeptic's read).
- **This commit is local only.** It was not pushed.
- **The deck goes stale with the next deploy.** The facts hold for backend `fe85812` and engine `96827a9`.

## Verification

- **Claims:** 61 claims each traced to code or a dated result by a mapper, then re-opened by a skeptic.
  Not covered: about eight slide lines rest on one reader only (facts the skeptics added themselves, the bowling
  step captions) or are my own suggestion ("Make starting and failing safe").
- **Lead spot checks:** commit counts and remote containment by `git` in both worktrees; `num_poses=5` in
  `pose/estimator.py:138` and `num_poses=1` in `plank_analyzer.py:224`; `useIsOwner` present in the live frontend;
  the scorecard sums (12+9+7+5 = 33, 4+8+4+3 = 19, 6+2+3+5 = 16 of 26).
- **Accuracy numbers:** read from the 13 December result files. No engine run, no video analysis, no new count.
- **Layout:** all 13 slides paged through in the artifact editor in Chrome at 0.75 scale; slides 4, 5, 7, 9, 10,
  11, 12 and 13 looked at again after edits. Not covered: Present mode, the PDF and PowerPoint exports, a phone,
  and slides 1, 2, 3, 6 and 8 after the last sends (unchanged apart from the cover's speaker note).
- **Local files against the artifact:** all 15 files matched by sha256 at version `1797653124-aa9a`. The later
  sends, up to `1797653380-f44a`, were not read back, and the artifact tools were disconnected when this file was
  written. One version in the history (`1797653057-058b`) was not sent by this session's calls as recorded; the
  hash check after it showed no file of mine changed, and its origin was not found.
- **Bowling:** read at the top level only.
- **Queue settings** (3 at a time, 3 tries) come from 13 December notes, not from a read on 19 December.
- **What is in this folder:** the 13 slide files, `deck.json` and `deck.css` hold no e-mail address, no member
  name from the list searched (seven names) and no clip id (grep with a canary for each pattern). The fact packs
  are different: they quote session docs and hold one member's first name (4 times), the owner's first name
  (once), six distinct 8-character hex ids (some are clip ids; not each one was checked), four Cloud Run
  revision suffixes and local paths under the home directory. No e-mail address, full UUID or secret value was
  found in them; names were searched from a list of eight, not exhaustively. The member's first name was
  already in 8 tracked files under `docs/` before this commit.
  `facts-workflow.js` was scanned for e-mail addresses (none) and secret words (one hit, its own privacy rule).

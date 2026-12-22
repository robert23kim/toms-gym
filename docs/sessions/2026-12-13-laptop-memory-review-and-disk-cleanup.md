# Laptop memory review and disk cleanup — 2026-12-13

## What this was
After the two laptop crashes on 2026-12-12, Tom asked for a review of how recent sessions use RAM on this machine and for suggestions. It turned into a disk cleanup: free space went from 44 GB to 181 GB.

## What changed
Nothing in the toms_gym code. All changes are on the laptop.

| Step | Freed | How |
|---|---|---|
| Trash emptied (Tom) | ~30 GB | Finder |
| `~/Downloads` older than a year | 2.5 GB | 387 items to Trash via Finder; cutoff 2025-12-13 on both date-added and modified |
| Build folders in `~/code` | 12.3 GB by `du` | 24 `node_modules` + 108 sbt `target` to Trash; only git-ignored folders with nothing tracked, in repos idle 14+ days |
| IntelliJ, iMovie, Office (Tom) | ~20 GB | removed from `/Applications` |
| `~/Downloads/Android_13_Image.ufdr` (Tom) | 28 GB | deleted |
| Go caches | 14 GB | `go clean -modcache`, `go clean -cache` |
| Docker | 18 GB | removed 6 old images (`kicad/kicad:9.0.9-full`, `kindest/node`, `apache/kafka:3.9.1` and `3.7.0`, `postgis/postgis:16-3.4`, `bowling-service:situp-13b49b5`), `docker builder prune`, `docker volume prune`, then `fstrim` inside the VM |
| 43 clean, pushed git worktrees | ~13.5 GB | `git worktree remove` (no `--force`); branches untouched |

- Docker Desktop was started and left running. It had not come back after the 12-12 reboots (`AutoStart: false`).
- The 8 named Docker volumes are unchanged, including `ufdr-service_ufdr-pg-data`.
- The lists of exactly which folders and worktrees were removed lived in the session scratchpad and are gone.

## What we learned
- **Crash 1 on 12-12 is confirmed from the panic report** (`/Library/Logs/DiagnosticReports/panic-full-2026-12-12-114019.0002.panic`, event time 11:08): nine Python processes reported at 9-15 GB each on a 36 GB machine, 908 free pages, 36 swapfiles, compressor segments at 100 %. The 12:00 restart left no report.
- **`memguard.py`'s 12-hour limit counts awake time only.** Python's `time.monotonic()` is `mach_absolute_time` here and pauses during sleep (measured 8.0 h against 22.1 h since boot), so the guard exits at an unpredictable wall-clock time. It also dies at reboot and watches only python/ffmpeg.
- **Disk is the swap ceiling.** The crash used 36 swapfiles with 44 GB free at 91 % full.
- **The Splunk and Grafana MCP servers are Docker containers** (`axon-splunk-mcp`, `mcp-grafana`). Docker not running is why both showed `ECONNREFUSED` at session start.
- **`Docker.raw` does not shrink after a prune.** It stayed at 31 GB until `docker run --rm --privileged --pid=host alpine:3.20 nsenter -t 1 -m -- fstrim -v /var/lib/docker`, then dropped to 13 GB.
- **Not every folder named `target` is build output.** `als-infra-ufdr-mapping/infra/smoke-test/*/target` holds tracked source; the git-ignore check caught 32 such folders.
- **The node guard's `ALLOW_HEAVY=1` override prefixed 175 commands in 14 days**, 144 of them from workflow or subagent agents; 8 of the 11 agents that used it did so right after a denial whose text names the override.
- **The weekly worktree pruner removed nothing on 12-07** (26 kept as dirty, 0 `node_modules` trimmed).
- **Emulators `t30g` and `t36` and the Android SDK were all used 12-05 to 12-07**, so they stay (17 GB).

## Still broken / next steps
1. **The python memory guard is still not always-on.** Suggested: a login launch agent with no time limit, plus a Bash hook that refuses video python/ffmpeg when the heartbeat is stale. Decision needed from Tom: the always-on per-process cap (4 GB would kill SAM/torch jobs; suggested ~12 GB with the 15 % free floor).
2. **`backend/tools/scorer_eval/` (the guard and `clipviz.py`) is untracked**, and toms_gym has unpushed commits (16 at save time). Not committed in this session.
3. **Node guard advertises its own bypass.** Not changed.
4. **Worktree pruner does not trim `node_modules` from dirty worktrees.** Not changed.
5. `~/code/rtm-directproto` (0.4 GB) is clean and pushed but has submodules; needs `git worktree remove --force`.
6. Left on purpose: 17.9 GB of build folders in repos used in the last 14 days, 4.5 GB of virtualenvs (`bowling-app/analysis-engine/bowlingenv`, 0.9 GB, looks stale), 53 clean worktrees whose branches are not on `origin`, 23 dirty worktrees, the pnpm store (8.8 GB), ~9 GB of package download caches.
7. 15 folders in `~/code` untouched for a year (1.4 GB) all have uncommitted changes or are not git repos, so none were removed: `groundlight`, `evidence`, `vision`, `scripts`, `scripts_remote`, `kc-checker` and nine near-empty ones.
8. The Trash still held the Downloads items and build folders when last checked by me; Tom has emptied it since (free space jumped), but I did not confirm it is empty.

## Verification
- Free space read with `df` after every step; 181 GB free (59 % full) at save time, 44 GB at the start.
- Downloads and build-folder moves: every listed path re-checked as absent; no failed Finder batches.
- Worktrees: each re-checked as clean with 0 commits ahead of `origin/<branch>` immediately before removal. Five had a `.env` that differed from the parent repo's (compared byte-for-byte, not read); removed after Tom's go-ahead.
- Docker: `docker system df` before and after; named volume list diffed (unchanged); both MCP containers `Up` afterwards, and the Splunk and Grafana tool lists loaded in this session.
- **Not verified:** the cause of the 12:00 restart on 12-12; five earlier restarts in 2026 without a clean shutdown (Apr 2, Aug 21, Sep 9, Sep 19, Oct 29; transcripts gone); the system-log search for memory kills (ran with errors suppressed, so unchecked); how much the `node_modules` removal really freed (pnpm shares blocks with its store); worktree staleness (the idle timestamp is reset by git operations such as the pruner).

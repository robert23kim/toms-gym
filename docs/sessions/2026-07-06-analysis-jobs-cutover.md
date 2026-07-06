# Session record — 2026-07-06: analysis pipeline hardening, jobs cutover

Working session against `docs/plans/2026-07-05-analysis-pipeline-hardening.md`.
Started at "what's left in the plan?", ended with the Cloud Run Jobs cutover
live and verified in production.

## End state

- **`ANALYSIS_DISPATCH_MODE=jobs` is LIVE.** Analysis runs as Cloud Run Jobs
  executions (`lifting-analyzer` / `bowling-analyzer`, us-east1, 8 CPU/8 GiB,
  task-timeout 1200s, max-retries 1) launched by the backend with container-arg
  overrides; results return via OIDC-verified `POST /jobs/<kind>/<id>/complete`.
  No request clock anywhere in the analysis path. Rollback: `tasks` (queue +
  push handlers intact), deep fallback `poller`.
- **Duration gate live**: engine rejects videos over `MAX_ANALYSIS_DURATION_S`
  (900s) at analysis start. This is the only input bound in jobs mode.
- **Rescue-only normalization live** (`NORMALIZE_BEFORE_ANALYZE=true`): only
  sources with longest side >1920px are downscaled to 1080p-equivalent at
  **native fps** (`normalized/<path>.1080p.mp4`); everything else analyzes
  untouched. GCS lifecycle rule applied: `normalized/` auto-deletes after 30d.
- bowling-service (HTTP mode) and both jobs run the **same image digest**
  (`backend/tools/setup_analysis_jobs.sh` re-pins; keep it that way).

## Production verification (evidence)

| Check | Result |
|---|---|
| 10s plank via jobs path | `completed` in 17.6s; execution launched by `toms-gym-service@` (not manually); callback 200; annotated video stored |
| 16-min synthetic video | `failed` in ~2s with `"video too long for analysis: 960s exceeds the 900s max"` |
| Cloud Tasks queue | zero new tasks after cutover |
| Pollers | boot logs: "disabled: out-of-request dispatch mode is active" |
| Gate-failure execution | ✔ succeeded (exit 0 because its "failed" callback was delivered — by design; Jobs retries are reserved for crashes/undeliverable callbacks) |

## Bugs found live (all fixed with regression tests)

1. **NaN in callback JSON** — plank reports carry NaN form scores; the sync
   path tolerates them but `requests` serializes `json=` with
   `allow_nan=False`, so every job callback died client-side. Fix: recursive
   sanitizer in `job_main` (engine `a44f604`). Rule of thumb: any new
   engine→backend JSON hop must sanitize NaN/Inf.
2. **Poller resurrection** — the poller stand-down gate was `mode == 'tasks'`
   (written before 'jobs' existed), so flipping to jobs woke the dormant
   pollers, which raced the jobs dispatcher for queued rows. Fix: gate on
   `dispatch_enabled()`. The regression test must pin `ANALYSIS_SERVICE_URL`
   or the URL guard hides the bug (first version of the test passed falsely).
3. **IAM: `run.jobs.runWithOverrides`** — launching executions with arg
   overrides needs it; `roles/run.invoker` only carries `run.jobs.run` →
   403s. Jobs now carry `roles/run.developer` for the shared SA.
4. **Jobs dispatch arg gaps** (caught in review before drilling): missing
   `--attempt-id` (GCS output path parity), missing bowling `--lane-edges`
   (manual annotations silently dropped), raw DB-enum lift_type
   (`'Bicep Curl'` vs engine's `bicep_curl`). Backend `12e911c`.

## Accuracy A/B (plan Task 2.6) — v1 recipe REJECTED

Full results in `docs/plans/2026-07-05-video-normalization.md`. Headlines:
720p/15fps-on-everything shifted bowling `final_board` 15→39 and doubled
plank timing (fps resample); a resolution-only follow-up preserved timing but
still moved form score 0.85→0.39 and flipped plank_type. Conclusion: the form
metrics aren't stable under any input perturbation — hence the v2 rescue-only
tiering, and **do not re-enable fps resampling or widen the rescue trigger
without a ground-truthed eval set** (ties into the July strategic review's
"no lifting accuracy eval" finding; still the highest-leverage follow-up).

## Commits

toms_gym (`feat/analysis-pipeline-hardening`): `12e911c` dispatch args,
`19d1751` sweeper 60-min under jobs, `c4f2508` jobs env + setup script,
`46d0eea` A/B result, `8bd4b4a` cutover flip, poller-gate + IAM fix,
contract v2 + lifecycle docs (`d787c37` latest at time of writing).

bowling-app engine (`feat/normalize-before-analyze` worktree,
`analysis-engine-normalize/`): `5da5756` extract analysis cores, `814c8c5`
job_main CLI, `a44f604` NaN sanitizer, `19a0798` duration cap, `735a288`
normalization v2, deploy.sh flag. **Local-only branch — not pushed.**

## Remaining / follow-ups

- **Soak until ~2026-07-13**, then: gunicorn `--timeout` 900→120 in
  `backend/Dockerfile`, delete poller code (existing Task 11), eventually the
  idle Cloud Tasks queue. Do none of these until rollback-to-tasks is off the
  table.
- **iPhone device pass** (plan Task 1.6): big HEVC .mov through
  `/upload` on a real iPhone; telemetry (`upload-died`, `compress-*` stages)
  is clean since build 1783303702 but no large iOS upload has exercised it.
- **Ground-truthed lifting eval set** (~10 labeled clips) before any further
  normalization/GPU/model changes.
- L4 GPU when quota lands: `gcloud run jobs update --gpu ...` — config only.
- Drill debris in prod, deletable: guest user
  `drill-jobs-cutover@guest.tomsgym.local` + its test attempts, and one
  orphaned GCS video from a failed first drill upload.

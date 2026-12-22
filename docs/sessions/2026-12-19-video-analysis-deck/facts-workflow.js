export const meta = {
  name: 'video-analysis-deck-facts',
  description: 'Map how the lift video analysis works from code and dated evidence in four areas, then adversarially verify every claim. Read-only: the lead builds the deck from the verified packs.',
  whenToUse: 'Before writing an explainer or deck about the video analysis: produces per-area claim packs with citations and a skeptic verdict per claim.',
  phases: [
    { title: 'Map', detail: 'four read-only mappers: request path, engine, evidence, backlog', model: 'opus' },
    { title: 'Verify', detail: 'one skeptic per area re-opens every cited source', model: 'fable' },
  ],
}

const A = args || {}
const M = Object.assign({ map: 'opus', verify: 'fable' }, A.models || {})
const NOTES = A.notesDir
const T = A.trees
const PROD = JSON.stringify(A.prod, null, 1)
const MEM = A.memoryDir

const RULES = `
HARD RULES (all of them apply to you)
- Read-only. Never run the engine, never open or decode a video or image, never run tests, builds, installs or deploys. No gcloud, no HTTP requests, no SQL. Git: read commands only (log, show, grep, branch --contains, merge-base, ls-files, diff); never checkout, switch, stash, reset, commit or push.
- You write exactly ONE file, the output path given below, with a Bash heredoc (cat > <path> <<'EOF' ... EOF). Then confirm it exists (/bin/ls -l <path>) and parses (python3 -c "import json,sys; json.load(open(sys.argv[1])); print('ok')" <path>). Fix and rewrite until it parses.
- Today is ${A.today}. The live production state below was read from the services minutes ago and is ground truth; where a doc or memory note disagrees with it, the ground truth wins and you say so.
- Memory notes and session write-ups are LEADS, not sources. A "how it works" claim must cite code: absolute path, line range, and a short verbatim quote from those lines. A measured number must cite the file that holds the measurement (result JSON, table in a dated doc) and carry its date and which engine build it was measured on.
- Privacy, in every "statement" and "detail": no person's name, no e-mail, no clip or attempt id, no revision name, no bucket, project or secret name. Write "one member", "a squat set", "the previous build". Ids and names are fine inside "sources" only.
- Plain words. The deck is high level, for a reader who is not an engineer on this code. One sentence per statement. No label you coined yourself.
- Prove the check could have failed: for any "absent / none / zero / not merged / still open" result, name the canary you ran that shows the same command returns a hit when there is one.
- Budget: about 60 tool calls. When you reach it, stop, write what you have to the same path with "status":"PARTIAL", and return status PARTIAL. If you cannot start (path missing, tool refused), return status BLOCKED and say what failed.

LIVE PRODUCTION STATE (ground truth, ${A.today})
${PROD}
`

const MAP_FILE_SHAPE = `
OUTPUT FILE (JSON, this exact shape)
{
 "area": "<key>", "status": "DONE" | "PARTIAL",
 "claims": [ {
   "id": "<KEY>-1",
   "kind": "how" | "strength" | "weakness" | "improvement" | "number",
   "statement": "one plain sentence",
   "detail": "at most two more sentences, optional",
   "number": "the one supporting number with its unit and sample size, or null",
   "sources": [ { "path": "/abs/path", "lines": "120-140", "quote": "short verbatim text from those lines" } ],
   "as_of": "YYYY-MM-DD of the evidence",
   "build": "which code or engine build this is true for, and whether that is the live one",
   "still_open_check": "for weakness/improvement: what you checked today and what it showed; else null",
   "size": "S" | "M" | "L" | null,
   "confidence": "high" | "medium" | "low"
 } ],
 "already_fixed": [ { "item": "something a note lists as open that is in fact done", "evidence": "path:lines or git fact" } ],
 "not_covered": [ "what you did not read or could not establish" ]
}
At most 16 claims. Order them the way the story should be told. Prefer fewer, surer claims.
`

const AREAS = [
  {
    key: 'path',
    title: 'From the phone to the result: upload, queue, engine call, result, e-mail',
    brief: `
CODE TREE: ${T.backendLive} (branch feat/second-opinion-2026-12-13 at fe85812). The live backend and frontend were deployed from THIS worktree. Do not read code from ${T.main}: its HEAD does not contain these commits.
Folders: backend/toms_gym/ (routes/, services/, app.py), frontend/src/ (pages/, lib/, components/), deploy.py.

ESTABLISH, IN ORDER, what happens between "a person records or picks a clip" and "they see a count":
1. Capture: the in-app recorder and the file picker; what is sent about phone rotation; when the client compresses and when it skips compression.
2. Upload: how the bytes reach storage (signed URL straight to storage or through the backend), size limits, retries.
3. The attempt record and how analysis is queued (the queue, how the job handler is called, retries, concurrency).
4. The job handler's call to the analysis service: is it one long held request, what are the timeouts on each side, what happens on failure or timeout, what the person sees.
5. Where the result is stored, how the waiting/status page learns it is done, the completion e-mail, the result page.
6. What uses the count afterwards (boards) and the three add-ons: automatic lift type (and "Change" + re-analyse), delete-my-video-after-analysis, and the second opinion / recount (how a recount is decided and by what).
7. Telemetry that exists for this path (timing and stage log lines, upload timing events).
Also give up to 3 strengths and up to 3 weaknesses of this path that the code itself shows (each with a citation), e.g. a single held request, one retry policy, concurrency limits.
LEADS (not sources): docs/reference/easy-upload-flows.md, delete-video-after-analysis.md, auto-lift-type.md, recorder-video-rotation.md, second-opinion.md in that tree (if a file is missing there, look in ${T.main}/docs/reference); ${T.main}/docs/perf/2026-09-05-upload-analysis-performance-findings.md; memory notes ${MEM}/analysis_tasks_cutover.md, analysis_jobs_mode.md, upload_32mb_limit.md, project_second_opinion.md, project_delete_video_after_analysis.md.`,
  },
  {
    key: 'engine',
    title: 'Inside the analysis service: from frames to a count, a form grade and an annotated video',
    brief: `
CODE TREE: ${T.engineLive} (branch fix/scorer-last5-2026-12-13 at 96827a9). This is the commit serving 100 % of traffic. Do not read ${T.engineMain}: it is a different, older branch with uncommitted deletions.
Files: service/app.py (the HTTP entry, /analyze-lift), src/lifting/pipeline.py, src/lifting/analysis/ (analyze.py, rep_segmenter.py, form_scorer.py, lift_type_classifier.py, joint_angles.py, tempo.py), src/lifting/pose/ (estimator.py, parallel.py, tracking.py, smoothing.py, camera_view.py, hybrid_backend.py, cigpose_backend.py), src/lifting/config.py, src/lifting/plank_analyzer.py, src/lifting/video_rotation.py, src/lifting/video_writer.py, src/lifting/visualization/, tests/.

ESTABLISH, IN ORDER, what one lift analysis request does:
1. Entry: what the request carries, how the video is fetched, how rotation is applied.
2. Pose: which pose model and backend actually run in production (check defaults and env switches against the live env in the ground truth; say which other backends exist in the code but are not switched on), how many frames are read, how the parallel pose workers split the video and how a chunk is accepted.
3. Picking and following the person, smoothing, choosing the camera view (front / side) and what "more reps wins" style view picks exist.
4. From joints to a signal to reps: which angle or distance is tracked per lift, how a rep is cut out (peaks, prominence, minimum gaps, valid-frame gates), and the per-lift settings in config.py for squat, pushup, situp, plank (and which other lift types the config knows).
5. Form grading: what makes a rep clean or sloppy / full or half, per lift where it differs.
6. Plank: how hold seconds are measured (the state machine, kneeling, body out of the picture).
7. Automatic lift type: how the type is guessed and what the rep-count guard does.
8. Output: the annotated video (skeleton, overlay, summary card, encoder), per-rep clips and when they are skipped, the fields returned.
9. Say plainly what is learned (a neural pose model) and what is hand-written rules and thresholds.
Give up to 4 strengths and up to 4 weaknesses that the code itself shows, each with a citation (examples to check, not to assume: thresholds set by hand per lift; one person assumed; rep times stamped from the mean frame rate; how many test files and test functions exist under tests/ for lifting, counted with a command and a canary).
Then at most 3 claims, ids ENGINE-B1..B3, on the OTHER analyzer in the same service, bowling: what it detects at the highest level (src/pipeline.py, src/bowling, src/detectors, src/lane_tracking, src/trajectory). One slide's worth, no more.
LEADS (not sources): ${T.main}/docs/reference/situp-challenge.md, pushup-challenge.md, auto-lift-type.md, plank-stats.md, recorder-video-rotation.md; engine docs/plank and docs/auto_lift_type; ${T.main}/docs/perf/2026-11-14-engine-perf-deploy.md.`,
  },
  {
    key: 'evidence',
    title: 'How good it is: measured accuracy per lift, speed per lift, and how that was measured',
    brief: `
SOURCES (all under ${T.main}): docs/sessions/2026-12-12-scorer-eval/ (workflow result JSON, build_slides.py, notes), docs/sessions/2026-12-13-scorer-last5/ (workflow-result.json, prove-r1.md, refute.md, capture.md, fix-round1.md), docs/sessions/2026-12-13-squat-accuracy/ (result JSON, notes, README if present), docs/plans/2026-12-13-squat-accuracy-handoff.md, docs/perf/2026-11-14-engine-perf-deploy.md, docs/sessions/2026-11-13-perf-loop/ (candidate.md, verify-engine.md, baseline.md), docs/perf/2026-09-05-upload-analysis-performance-findings.md. List each session folder first and read what is there; do not assume file names beyond these.
Memory leads: ${MEM}/project_squat_accuracy_round.md, reference_prod_pose_replay.md, perf_loop_2026_11.md, plank_analysis_perf.md, feedback_workflow_slide_summary.md.

ESTABLISH:
1. Method: how truth was made (blind hand counts from frames, by whom in role terms), the tolerance used per lift type (reps, plank seconds), that runs were on the production host, the replay on saved production poses, the independent refuter. One claim each, short.
2. Accuracy today, per lift type (squat, pushup, situp, plank): on how many hand-counted clips from how many people the LIVE build (engine commit 96827a9) is inside tolerance. If the best number you can find is for an older build, say "older build" in the claim. Recompute from the result JSON or the table where one exists rather than copying a prose summary, and say which you did.
3. What the December rounds fixed and what stayed wrong (in plain words: e.g. deep squats counted twice, walk-in and walk-off counted as reps, body out of the picture in planks), each with its before and after number.
4. The direction of errors (over-count or under-count) and how sample-bound that statement is. The refuter in 2026-12-13-scorer-last5/refute.md overturned some read-across claims: carry its corrections, not the original claims.
5. Speed: seconds per lift type on the production host after the November speed work, the before number, and what was not covered.
6. Run-to-run difference: same clip, different host or different instance, different count: how often and how large.
7. Limits of the evidence: sample size, how few people, what was never run in production.
Mark each as kind "number", "strength" or "weakness". Every number carries n and the build.`,
  },
  {
    key: 'backlog',
    title: 'What could be improved, and whether each item is still open today',
    brief: `
You collect CANDIDATE IMPROVEMENTS to the video analysis (accuracy, speed, reliability, cost, how it is measured, how the code is kept) and, for each, check TODAY whether it is still open. An item already done goes to "already_fixed" with the evidence, not to "claims".
LEADS: every file in ${MEM} whose name mentions analysis, perf, plank, squat, situp, scorer, second_opinion, pose, strategic, upload, recorder, delete_video (list the folder with /bin/ls first); in ${T.main}: docs/plans/2026-12-13-squat-accuracy-handoff.md, docs/perf/*.md, the "Open", "Not covered", "Not built" and "Unverified" sections of docs/reference/{situp-challenge,pushup-challenge,auto-lift-type,recorder-video-rotation,delete-video-after-analysis}.md, docs/sessions/2026-12-13-scorer-last5/refute.md, docs/sessions/2026-12-13-squat-accuracy/ (list it); ${T.backendLive}/docs/reference/second-opinion.md.
STILL-OPEN CHECKS you can run (read-only git and file reads, each with a canary):
- Is the live engine commit 96827a9 on the engine's main branch? (git -C ${T.engineLive} merge-base --is-ancestor 96827a9 main; and origin/main). Is the branch pushed?
- Is the squat fix 6c35eab shipped? (ground truth: which revision has traffic.)
- Is feat/analysis-pipeline-hardening (jobs mode, duration gate) merged into the backend branch that is live (${T.backendLive})? Is the dispatch mode still "tasks" (ground truth)?
- Is the "second engine" for recounts a different counter or an older build of the same one? (ground truth env.)
- Is NORMALIZE_BEFORE_ANALYZE read anywhere in the live engine code? (grep in ${T.engineLive}, canary: grep for LIFT_POSE_WORKERS must hit.)
- Is the old poller code still in the live backend tree?
- Does rep timing still use the mean frame rate? Are thresholds the refuter called "fitted to these clips" still in config?
- Is there an automated, repeatable accuracy check (a script or test that scores the engine against hand counts) wired into any gate, or only one-off sessions?
- GPU: is a GPU path switched on in the live env?
For each surviving candidate: kind "improvement", statement = the change in plain words, detail = why it matters and the evidence, number = the one number that sizes the problem, size = S/M/L (your judgment, say so in detail), still_open_check = what you ran and what it showed. Also flag which candidates are DECISIONS waiting on the owner rather than work (put "DECISION:" at the start of detail).
Rank by value for effort. At most 14.`,
  },
]

const MAP_SCHEMA = {
  type: 'object',
  properties: {
    path: { type: 'string' },
    status: { type: 'string', enum: ['DONE', 'PARTIAL', 'BLOCKED'] },
    n_claims: { type: 'number' },
    headline: { type: 'string', description: 'at most 400 characters: the two or three facts a deck must not miss' },
    not_covered: { type: 'array', items: { type: 'string' } },
  },
  required: ['path', 'status', 'n_claims', 'headline'],
}

const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    path: { type: 'string' },
    status: { type: 'string', enum: ['DONE', 'PARTIAL', 'BLOCKED'] },
    confirmed: { type: 'number' },
    corrected: { type: 'number' },
    unverified: { type: 'number' },
    refuted: { type: 'number' },
    overturned: { type: 'array', items: { type: 'string' }, description: 'one short line per corrected or refuted claim: id and what changed' },
  },
  required: ['path', 'status', 'confirmed', 'corrected', 'unverified', 'refuted', 'overturned'],
}

const mapPrompt = a => `You are mapping one area for a high-level slide deck titled "How the video analysis works" (how it works, strengths, weaknesses, improvements). Area: ${a.title}.
${a.brief}
${RULES}
${MAP_FILE_SHAPE}
Use "${a.key.toUpperCase()}" as the id prefix and "${a.key}" as "area".
OUTPUT PATH: ${NOTES}/${a.key}-map.json
Return: the path, status, the number of claims, a headline of at most 400 characters, and not_covered.`

const verifyPrompt = (a, m) => `You are the skeptic for one area of a high-level slide deck about how a lift video analysis works. Another agent wrote a claim pack; anything you let through goes on a slide under the owner's name. Your job is to try to REFUTE each claim. Area: ${a.title}.
CLAIM PACK: ${m.path} (read it whole first).
The mapper's own brief was:
${a.brief}

FOR EACH CLAIM
- Open every cited source at the cited lines yourself. Is the quote there? Does the statement follow from it, or does it say more than the code or the measurement shows (a sample of a few clips stated as a general fact, an old build's number stated as today's, a doc's claim with no code behind it)?
- A number: recompute it from the underlying JSON or table when one exists; check n, the unit and which build it was measured on against the live build in the ground truth.
- A weakness or improvement: re-run the still-open check independently, with your own canary.
- Check the statement against the privacy and plain-words rules below.
- Verdicts: "confirmed" (you opened it and it holds as written), "corrected" (true after a change: give the corrected statement), "refuted" (false or already fixed), "unverified" (you could not open or reproduce it). Default to "unverified" when in doubt; never confirm from the mapper's word.
THEN list up to 5 "missing" facts: things a high-level deck on this area would be wrong to leave out and that the pack lacks, each with a source you opened.
${RULES}
OUTPUT FILE (JSON, this exact shape)
{
 "area": "${a.key}", "status": "DONE" | "PARTIAL",
 "verdicts": [ { "id": "...", "verdict": "confirmed|corrected|refuted|unverified", "statement_final": "the sentence as it may appear on a slide (the original when confirmed, empty when refuted)", "number_final": "the number as it may appear, or null", "what_i_opened": "paths and lines you read, commands you ran", "could_have_failed": "why this check was able to come out the other way", "note": "what changed and why, or a caveat the slide must carry" } ],
 "missing": [ { "statement": "...", "number": "... or null", "sources": [ { "path": "...", "lines": "...", "quote": "..." } ], "why": "..." } ],
 "not_covered": [ "..." ]
}
One verdict per claim id in the pack: a claim with no verdict counts as unverified.
OUTPUT PATH: ${NOTES}/${a.key}-verified.json
Return: the path, status, the four counts, and one short line per corrected or refuted claim.`

log(`models: map=${M.map}, verify=${M.verify}; notes -> ${NOTES}`)

const results = await pipeline(
  AREAS,
  a => agent(mapPrompt(a), { label: `map:${a.key}`, phase: 'Map', agentType: 'qa', model: M.map, schema: MAP_SCHEMA }),
  (m, a) => {
    if (!m || m.status === 'BLOCKED' || !m.path) {
      log(`map:${a.key} returned nothing usable; verify skipped`)
      return { area: a.key, map: m || null, verify: null }
    }
    return agent(verifyPrompt(a, m), { label: `verify:${a.key}`, phase: 'Verify', agentType: 'reviewer', model: M.verify, schema: VERIFY_SCHEMA })
      .then(v => ({ area: a.key, map: m, verify: v }), e => ({ area: a.key, map: m, verify: null, error: String((e && e.message) || e) }))
  }
)

const out = AREAS.map((a, i) => results[i] || { area: a.key, map: null, verify: null })
const skipped = out.filter(r => !r.map || !r.verify || r.verify.status === 'BLOCKED').map(r => r.area)
const partial = out.filter(r => (r.map && r.map.status === 'PARTIAL') || (r.verify && r.verify.status === 'PARTIAL')).map(r => r.area)
if (skipped.length) log(`NOT VERIFIED: ${skipped.join(', ')}`)
if (partial.length) log(`PARTIAL: ${partial.join(', ')}`)
return { notesDir: NOTES, skipped, partial, areas: out }

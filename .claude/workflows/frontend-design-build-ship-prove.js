export const meta = {
  name: 'frontend-design-build-ship-prove',
  description: 'Frontend-only feature from a committed design doc: gate the write targets, design the screens as phone mockups and critique them, build in units, review, deploy the web app and the Android APK, prove in a browser and on the emulator, refute',
  whenToUse: 'A toms_gym frontend feature (no backend change) with a committed spec that also ships in the Android app. args: today, now, repo, branch, spec, notesDir, feature, prod{frontend,backend}, competitionId, designBrief, units[{id,title,task}], canaryMarkers[], proveBrowser, proveApp, models?',
  phases: [
    { title: 'Gate', detail: 'one real no-op per write target, toolchains, baseline gates, live data snapshot', model: 'sonnet' },
    { title: 'Design', detail: 'phone-size mockups and a UX spec, then an adversarial critique and one revision', model: 'opus' },
    { title: 'Build', detail: 'one doer per unit in sequence, test first, mutation checks, one commit per unit', model: 'opus' },
    { title: 'Review', detail: 'review against the UX spec with its own mutation checks, then one fixer', model: 'opus' },
    { title: 'Deploy', detail: 'frontend deploy, bundle canary, APK build and publish', model: 'opus' },
    { title: 'Prove', detail: 'read-only Playwright session on prod and the APK on the emulator, in parallel', model: 'opus' },
    { title: 'Refute', detail: 'adversarial re-check of every proof claim' },
  ],
}

const A = args || {}
const REPO = A.repo
const SPEC = A.spec
const NOTES = A.notesDir
const FEATURE = A.feature
const BRANCH = A.branch
const PROD = A.prod
const TODAY = A.today
const NOW = A.now
const COMP = A.competitionId
const UNITS = A.units || []
const MARKERS = A.canaryMarkers || []

// Fable (null = inherit the session model) only for the skeptic stages.
const M = Object.assign({ gate: 'sonnet', design: 'opus', critique: null, build: 'opus', review: null, fix: 'opus', deploy: 'opus', prove: 'opus', refute: null }, A.models || {})
const opt = (stage, o) => (M[stage] ? Object.assign({ model: M[stage] }, o) : o)

const CTX = `
Repo: ${REPO} (branch ${BRANCH}, already checked out; never switch branches, never stash, never reset).
Feature: ${FEATURE}
Design doc (the contract; read it first): ${SPEC}
Notes dir for this run: ${NOTES} (exists). Today ${TODAY}, session started ${NOW}.
Production: frontend ${PROD.frontend}, backend ${PROD.backend}. 100 Club competition id ${COMP}.
This is a FRONTEND-ONLY change. If you conclude a backend change is needed, stop and reply BLOCKED with the reason; do not edit backend/.
Frontend gates, run from ${REPO}/frontend, one node job at a time, never two at once and never in the background:
- types: npx tsc -p tsconfig.app.json --noEmit (plain "tsc --noEmit" checks nothing here). The tree has pre-existing errors; the rule is no NEW error versus ${NOTES}/tsc-baseline.txt.
- tests: node node_modules/jest/bin/jest.js --maxWorkers=4 --json --outputFile=<path> [test paths]; read the result from the JSON file (the shell rewrites jest stdout). --runInBand for a single file.
Reporting rule: write your full notes with a Bash heredoc (cat > <path> <<'EOF' ... EOF) to the path named in your task; file names must not contain the words "report" or "findings". Your structured reply is the summary; the file holds the detail.
Budget: about 120 tool calls. When you reach it, stop, write what you have to the same notes path and reply with status PARTIAL.
Escape hatch: if something outside your control blocks you, stop, write what you have and reply BLOCKED with the exact error. Do not retry a failing command more than twice.
Shell facts: zsh (unquoted $var is not word-split; use arrays or read -r); no timeout binary (use the Bash tool timeout parameter); never sleep to wait; quote globs; read exit codes without a pipe. Glob and Grep tools may be missing: use Bash grep/find.
Video: do not write scripts that decode or hold video frames, and do not run python or ffmpeg on video. Screenshots only.
Pre-existing uncommitted changes that are NOT yours and must never be staged, reverted or touched: .claude/settings.json, frontend/.env.production (the deploy rewrites its build stamp; leave it), and every untracked file listed in ${NOTES}/dirty-at-start.txt. Stage only paths you created or edited, by explicit pathspec.
Commits: conventional format (feat(scope): / fix(scope): / test(scope):), one per logical unit, message ends with the line "Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>". Never push.
Code style: no code comments unless the code is genuinely non-obvious (then one line); no any / object / Function types; no "{} as Type" in tests.
`

const STATUS = { type: 'string', enum: ['DONE', 'PARTIAL', 'BLOCKED'] }

const GATE_SCHEMA = {
  type: 'object',
  properties: {
    targets: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, writable: { type: 'boolean' }, reason: { type: 'string' } }, required: ['id', 'writable', 'reason'] } },
    baseline: { type: 'object', properties: { head_sha: { type: 'string' }, frontend_rev: { type: 'string' }, jest_tests: { type: 'number' }, jest_failed: { type: 'number' }, tsc_errors: { type: 'number' } }, required: ['head_sha', 'frontend_rev', 'jest_tests', 'jest_failed', 'tsc_errors'] },
    viewer_id: { type: 'string' },
    other_id: { type: 'string' },
    other_week_index: { type: 'number' },
    other_week_lifts: { type: 'number' },
    notes_path: { type: 'string' },
  },
  required: ['targets', 'baseline', 'viewer_id', 'other_id', 'other_week_index', 'other_week_lifts', 'notes_path'],
}

const DESIGN_SCHEMA = {
  type: 'object',
  properties: {
    status: STATUS,
    spec_path: { type: 'string' },
    mockups: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, png: { type: 'string' }, shows: { type: 'string' } }, required: ['id', 'png', 'shows'] } },
    tap_counts: { type: 'array', items: { type: 'object', properties: { to: { type: 'string' }, taps: { type: 'number' } }, required: ['to', 'taps'] } },
    timer: { type: 'object', properties: { css: { type: 'string' }, digit_mm_upright: { type: 'number' }, digit_mm_sideways: { type: 'number' } }, required: ['css', 'digit_mm_upright', 'digit_mm_sideways'] },
    differs_from_design_doc: { type: 'array', items: { type: 'string' } },
    notes_path: { type: 'string' },
  },
  required: ['status', 'spec_path', 'mockups', 'tap_counts', 'timer', 'differs_from_design_doc', 'notes_path'],
}

const FINDINGS_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'revise'] },
    items: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, severity: { type: 'string', enum: ['blocker', 'major', 'minor'] }, where: { type: 'string' }, summary: { type: 'string' }, evidence: { type: 'string' }, required_change: { type: 'string' } }, required: ['id', 'severity', 'where', 'summary', 'evidence', 'required_change'] } },
    gates: { type: 'string' },
    notes_path: { type: 'string' },
  },
  required: ['verdict', 'items', 'gates', 'notes_path'],
}

const IMPL_SCHEMA = {
  type: 'object',
  properties: {
    status: STATUS,
    files_changed: { type: 'array', items: { type: 'string' } },
    tests_added: { type: 'array', items: { type: 'string' } },
    commits: { type: 'array', items: { type: 'string' } },
    gate_result: { type: 'string' },
    mutation_checks: { type: 'array', items: { type: 'object', properties: { guard: { type: 'string' }, failed_when_broken: { type: 'boolean' } }, required: ['guard', 'failed_when_broken'] } },
    departures_from_ux_spec: { type: 'array', items: { type: 'string' } },
    open_issues: { type: 'array', items: { type: 'string' } },
    notes_path: { type: 'string' },
  },
  required: ['status', 'files_changed', 'tests_added', 'commits', 'gate_result', 'mutation_checks', 'departures_from_ux_spec', 'open_issues', 'notes_path'],
}

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    status: STATUS,
    outcomes: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, outcome: { type: 'string', enum: ['fixed', 'refuted', 'deferred'] }, note: { type: 'string' } }, required: ['id', 'outcome', 'note'] } },
    commits: { type: 'array', items: { type: 'string' } },
    gate_result: { type: 'string' },
    notes_path: { type: 'string' },
  },
  required: ['status', 'outcomes', 'commits', 'gate_result', 'notes_path'],
}

const DEPLOY_SCHEMA = {
  type: 'object',
  properties: {
    status: STATUS,
    frontend_rev: { type: 'string' },
    previous_frontend_rev: { type: 'string' },
    canary: { type: 'array', items: { type: 'object', properties: { marker: { type: 'string' }, hits_in_prod_bundle: { type: 'number' }, hits_in_apk: { type: 'number' } }, required: ['marker', 'hits_in_prod_bundle', 'hits_in_apk'] } },
    apk_local_path: { type: 'string' },
    apk_object: { type: 'string' },
    apk_short_link: { type: 'string' },
    issues: { type: 'array', items: { type: 'string' } },
    notes_path: { type: 'string' },
  },
  required: ['status', 'frontend_rev', 'previous_frontend_rev', 'canary', 'apk_local_path', 'apk_object', 'apk_short_link', 'issues', 'notes_path'],
}

const PROVE_SCHEMA = {
  type: 'object',
  properties: {
    status: STATUS,
    claims: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, claim: { type: 'string' }, held: { type: 'boolean' }, evidence: { type: 'string' }, not_covered: { type: 'string' } }, required: ['id', 'claim', 'held', 'evidence', 'not_covered'] } },
    defects: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, summary: { type: 'string' }, evidence: { type: 'string' } }, required: ['id', 'summary', 'evidence'] } },
    wrote_to_prod: { type: 'boolean' },
    screenshots: { type: 'array', items: { type: 'string' } },
    notes_path: { type: 'string' },
  },
  required: ['status', 'claims', 'defects', 'wrote_to_prod', 'screenshots', 'notes_path'],
}

const REFUTE_SCHEMA = {
  type: 'object',
  properties: {
    verdicts: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, refuted: { type: 'boolean' }, reason: { type: 'string' } }, required: ['id', 'refuted', 'reason'] } },
    prod_issues: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, summary: { type: 'string' }, evidence: { type: 'string' } }, required: ['id', 'summary', 'evidence'] } },
    notes_path: { type: 'string' },
  },
  required: ['verdicts', 'prod_issues', 'notes_path'],
}

// ---------------------------------------------------------------- Gate
phase('Gate')
log('Gate: one real no-op per write target, toolchains, baseline gates, live data snapshot')
const gate = await agent(`${CTX}
You are the pre-flight gate. For EVERY target below ATTEMPT the real operation named (do not reason about permissions) and report {id, writable, reason}. A denied, blocked or failing command is writable=false with the exact error text as the reason. Run independent checks in parallel Bash calls, except node jobs.

First: git -C ${REPO} status --porcelain > ${NOTES}/dirty-at-start.txt and record git rev-parse HEAD as baseline.head_sha.

Targets:
1. gcloud: "gcloud config get-value project" prints toms-gym and "gcloud auth print-access-token >/dev/null" succeeds.
2. cloudrun: gcloud run services describe my-frontend --region=us-east1 --format='value(status.latestReadyRevisionName)' (record as baseline.frontend_rev).
3. gcs: find the bucket the APK publish script writes to (read ${REPO}/frontend/scripts/publish-apk.sh), then write and remove one tiny object under a gate/ prefix there (printf x > a temp file, gsutil cp, gsutil rm).
4. android_build: the toolchain ${REPO}/frontend/scripts/build-android.sh needs (read it): the Android SDK path it uses exists, a JDK answers "java -version", ${REPO}/frontend/android/gradlew exists. Do NOT run the build.
5. emulator: adb is found (try the SDK's platform-tools if it is not on PATH), "emulator -list-avds" lists t36, and the disk has more than 3 GB free (df -g /). Do NOT boot it. Read ${REPO}/docs/sessions/2026-12-05-in-app-recorder/README.md for where the tools live.
6. playwright: a node script using playwright from ${REPO}/frontend/node_modules launches headless chromium, opens ${PROD.frontend}/ at 390x844, and reads a non-empty document.title. Save the script as ${NOTES}/gate-playwright.mjs.

Baseline gates (one at a time): tsc as in the context, full output to ${NOTES}/tsc-baseline.txt, count the "error TS" lines; then the full jest run with --outputFile=${NOTES}/jest-baseline.json and read numTotalTests / numFailedTests (list any failing test names in the notes).

Live data snapshot for the proof (read-only GETs): curl -s ${PROD.backend}/competitions/${COMP}/leaderboard > ${NOTES}/live-before.json and curl -s ${PROD.backend}/competitions/${COMP}/lifts > ${NOTES}/lifts-before.json. Check both are valid JSON with rows (a truncated fetch reads like "no data"). From them pick: viewer_id = the user_id of a board row that has uploads in the week in progress (prefer the row with the most attempts); other_id = a DIFFERENT row's user_id that has at least one week with lifts > 0; other_week_index and other_week_lifts = that athlete's most recent week with lifts > 0 and its lifts number. Do not write names or emails into your reply.

Write ${NOTES}/notes-gate.md (one section per target with the exact command and output, secrets redacted; baseline counts; the picks and why). Reply with the structured summary.`, opt('gate', { label: 'gate', phase: 'Gate', schema: GATE_SCHEMA, effort: 'medium' }))

if (!gate) { log('Gate returned nothing; stopping'); return { stopped: 'gate' } }
const writable = Object.fromEntries(gate.targets.map(t => [t.id, t.writable]))
const notWritable = gate.targets.filter(t => !t.writable).map(t => `${t.id}: ${t.reason}`)
const canDeploy = !!writable.gcloud && !!writable.cloudrun
const canApk = canDeploy && !!writable.gcs && !!writable.android_build
const canApp = canApk && !!writable.emulator
const canBrowser = canDeploy && !!writable.playwright
log(`Gate: ${gate.targets.length - notWritable.length}/${gate.targets.length} targets usable${notWritable.length ? '; NOT usable: ' + notWritable.join(' | ') : ''}. Baseline jest ${gate.baseline.jest_tests} tests / ${gate.baseline.jest_failed} failed, tsc ${gate.baseline.tsc_errors} errors, frontend ${gate.baseline.frontend_rev}`)
if (!canDeploy) log('Deploy is not possible from here: the run will design, build, review and commit, then stop before Deploy')

// ---------------------------------------------------------------- Design
phase('Design')
log('Design: phone-size mockups and a UX spec')
const designTask = `${CTX}
You are the UX DESIGNER. Nothing is built yet; you decide how the screens look and behave, within the design doc's goals, non-goals and anti-goals. Its section "How it should feel" is the brief, in the owner's words. More from the owner: ${A.designBrief}

Read first: the design doc; the current screens in code (frontend/src/components/InAppRecorder.tsx, frontend/src/pages/ChallengeDetail.tsx around the CTA, the upload form and detailPanel, frontend/src/components/challenge/ConsistencyHero.tsx for the look of "This week's uploads", ConsistencyWeekTable.tsx, components/home/PromptList.tsx, pages/LiftHub.tsx); the existing recorder screenshots ${REPO}/docs/sessions/2026-12-05-in-app-recorder/2-recorder-preview.png and 3-recording.png (Read them as images); real data shapes in ${NOTES}/live-before.json and ${NOTES}/lifts-before.json. Design only with data the page already has (say which field feeds each element).

Produce, under ${NOTES}/design/:
1. Self-contained static HTML mockups (inline CSS, no network, the app's dark look and its real colours taken from the code), one file per frame, each 390x844:
   R1 recorder ready; R2 recording, phone upright; R3 recording, phone lying on its left edge (the readout turned so it reads upright for someone looking at a phone on its side; draw the frame as the screen is, portrait pixels); R4 the same on its right edge; R5 recording at 10:00 (the longest value) to show it still fits.
   For R2 to R5 use a bright, busy stand-in for the camera picture (a CSS gradient with light areas is fine) so contrast is honest.
   C1 the challenge page top in the app with the one-tap button and the way into the full form; C2 the same page while a take uploads; C3 what the button does when the app does not know the email yet.
   W1 an athlete opened on the board (clean first view); W2 one week opened to its uploads with the check line agreeing; W3 the check line disagreeing; W4 loading, an upload still analysing, and a deleted video (count kept, no link).
   H1 the Home row and the Lift tab link for the club in the app.
2. PNG screenshots of every frame at 390x844, deviceScaleFactor 2, taken with playwright from ${REPO}/frontend/node_modules (see ${NOTES}/gate-playwright.mjs for a working launch). READ every PNG as an image and fix what looks wrong before you finish: clipped text, overlap, anything cramped.
3. ${NOTES}/design/ux-spec.md, the document the builders follow: per screen, what is on the first view, what is one tap away, what is two taps away; a tap-count table from the challenge page (and from Home) to each of: recorder open, recording started, the full upload form, another athlete's totals for a week, another athlete's uploads for a week, one of their videos; the timer's exact CSS (font, size formula in viewport units, weight, outline or scrim, position, the turned variants) and the digit GLYPH height in millimetres it gives upright and on its side for a 6.1 inch and a 6.7 inch phone (show the arithmetic: CSS px width of the viewport, physical width, glyph height as a fraction of font-size for the chosen font); every copy string; every state; touch targets at least 44 px; the data-testid for each new element (keep existing test ids; these new ones are fixed: ${MARKERS.join(', ')}).
   Principles to hold yourself to: clean first view, detail on request, few taps; the timer is read at a glance from across a room and beats the preview for space while recording; nothing a browser user sees changes.
4. List every place your design differs from the design doc's "Design" section, with the reason.

Write ${NOTES}/notes-design.md (what you tried and rejected, briefly). Reply with the structured summary.`
let design = await agent(designTask, opt('design', { label: 'designer', phase: 'Design', schema: DESIGN_SCHEMA, effort: 'high' }))
if (!design || design.status === 'BLOCKED') { log('Designer blocked or missing; stopping'); return { stopped: 'design', notWritable, design } }
log(`Design: ${design.mockups.length} mockups, timer digits ${design.timer.digit_mm_upright} mm upright / ${design.timer.digit_mm_sideways} mm on its side, ${design.differs_from_design_doc.length} departures from the doc`)

const critique = await agent(`${CTX}
You are the DESIGN CRITIC, and your job is to find what is wrong with the proposed screens before anyone builds them. Do not trust the designer's own numbers or tap counts.
Inputs: the design doc (section "How it should feel" is the owner's brief); the UX spec ${design.spec_path}; the mockups (Read every PNG as an image): ${JSON.stringify(design.mockups)}; the designer's claims: timer ${JSON.stringify(design.timer)}, taps ${JSON.stringify(design.tap_counts)}, departures ${JSON.stringify(design.differs_from_design_doc)}.
Check, with evidence for each finding:
- Timer: recompute the digit glyph height in mm from the CSS yourself for a 6.1 inch and a 6.7 inch phone, upright and on its side (measure the rendered glyph in the mockup with playwright getBoundingClientRect or canvas text metrics from ${REPO}/frontend/node_modules if you need to; the font box is not the glyph). At least 25 mm in both orientations, readable over the bright picture, 10:00 fits, the turned readout reads upright for a phone on either side and is not clipped by the controls.
- Clean first, detail on request: for each first view, list what is on it and name anything that is not needed until asked for. Count the taps yourself for each row of the tap table by walking the mockups; nothing may be more than two taps from the challenge page.
- The anti-goals in the design doc: no take recorded then rejected, upload progress visible, no eager loading of other athletes' results.
- Buildable with the data in ${NOTES}/live-before.json and ${NOTES}/lifts-before.json and the code as it is (read the components the spec touches).
- States: unknown email, loading, analysing, deleted video, a week with no uploads, the check line disagreeing, long names, three-digit lift counts.
- Touch targets under 44 px, text under 11 px, low contrast.
- A browser user must see no change.
Rate each finding blocker / major / minor and say exactly what must change. verdict = revise if there is any blocker or major. Cap about 50 tool calls. Write ${NOTES}/notes-design-critique.md and reply with the structured list (gates: "n/a").`, opt('critique', { label: 'design-critic', phase: 'Design', schema: FINDINGS_SCHEMA, effort: 'high' }))

const designFindings = critique ? critique.items : []
if (!critique) log('Design critic returned nothing: the design goes to build UNCRITIQUED')
else log(`Design critique: ${critique.verdict}, ${designFindings.filter(f => f.severity === 'blocker').length} blocker / ${designFindings.filter(f => f.severity === 'major').length} major / ${designFindings.filter(f => f.severity === 'minor').length} minor`)
if (critique && critique.verdict === 'revise') {
  const revised = await agent(`${designTask}

REVISION ROUND. Your first pass is in ${NOTES}/design/ (spec ${design.spec_path}). The critic found: ${JSON.stringify(designFindings, null, 2)} (notes ${critique.notes_path}). For every blocker and major: change the mockups and the spec, or refute it with evidence. Fix the minors that are cheap. Re-take and re-read every screenshot you changed. Add a section "Critique outcomes" to the spec listing each finding id and what you did. Keep the same file names.`, opt('design', { label: 'designer-revise', phase: 'Design', schema: DESIGN_SCHEMA, effort: 'high' }))
  if (revised && revised.status !== 'BLOCKED') design = revised
  else log('Design revision failed; building from the first pass with the critique attached')
}

// ---------------------------------------------------------------- Build
phase('Build')
const built = []
for (const u of UNITS) {
  log(`Build: ${u.id} ${u.title}`)
  const prior = built.map(b => `${b.id}: commits ${b.r.commits.join(', ')}; files ${b.r.files_changed.join(', ')}; notes ${b.r.notes_path}`).join('\n') || 'none'
  const r = await agent(`${CTX}
You are the DOER for unit ${u.id}: ${u.title}.
The UX spec is what you build: ${design.spec_path}, with its mockups in ${NOTES}/design/ (Read the PNGs for your screens as images). Where the UX spec and the design doc differ, the UX spec wins, inside the design doc's goals, non-goals and anti-goals. Open design critique items, if any: ${JSON.stringify(designFindings.filter(f => f.severity !== 'minor'))}.
Earlier units in this run (already committed; build on them, do not redo them):
${prior}

Task:
${u.task}

How to work:
- Test first. Read the existing tests that pin the behaviour you touch before changing it, and keep them green or change them with a reason stated in your notes.
- A browser (not the Android app) must behave exactly as today; there is a test file that pins this (frontend/src/components/__tests__/inAppRecorder.surfaces.test.tsx): extend it.
- Mutation-check every guard you add: break the source line, run the one test with --runInBand, confirm it fails, restore from an in-memory copy of the original (never git checkout), re-read the file to confirm the restore.
- tsc does not catch scope bugs in ChallengeDetail.tsx (a block-scoped name read from component scope has shipped to prod before): for anything you add there, a rendering test must mount the page down the path you changed.
- Bare ISO dates parse as UTC: use lib/dates.ts or the existing attemptWeek / timeLabel helpers.
- Finish with the full gates (tsc: no new error versus the baseline; full jest with --outputFile=${NOTES}/jest-${u.id}.json, zero failures beyond the baseline's) and commit by pathspec. git status --porcelain must then show only the files in ${NOTES}/dirty-at-start.txt.
Write ${NOTES}/notes-build-${u.id}.md and reply with the structured summary. List every place you departed from the UX spec and why.`, opt('build', { label: `doer-${u.id}`, phase: 'Build', schema: IMPL_SCHEMA, agentType: 'doer', effort: 'high' }))
  if (!r || r.status === 'BLOCKED') { log(`Build ${u.id} blocked or missing; stopping before review`); return { stopped: `build:${u.id}`, notWritable, built, blocked: r } }
  built.push({ id: u.id, r })
  log(`Build ${u.id}: ${r.status}, ${r.commits.length} commits, ${r.tests_added.length} tests, mutation checks ${r.mutation_checks.filter(m => m.failed_when_broken).length}/${r.mutation_checks.length}, ${r.departures_from_ux_spec.length} departures, open: ${r.open_issues.length ? r.open_issues.join('; ') : 'none'}`)
}

// ---------------------------------------------------------------- Review
phase('Review')
const diffSpec = `git diff ${gate.baseline.head_sha}..HEAD -- frontend/ in ${REPO}`
const review = await agent(`${CTX}
You are the REVIEWER and QA in one, for ${diffSpec}. Builder notes: ${built.map(b => b.r.notes_path).join(', ')}. The UX spec they were to follow: ${design.spec_path} (mockups in ${NOTES}/design/). Departures they declared: ${JSON.stringify(built.flatMap(b => b.r.departures_from_ux_spec))}.
Find what is wrong; do not confirm what is right.
- Correctness and regressions: read the whole diff. Does a browser user see any change? Can a take be recorded and then rejected? Is upload progress or an upload error ever off screen? Are another athlete's results fetched before their week is opened, and how many requests does opening one week make? Does the per-take gravity median that feeds video_rotation still cover the take only? Timers, listeners and the camera released on every exit path of the recorder? Anything read in ChallengeDetail.tsx outside the scope it is declared in?
- Against the UX spec: every screen, state, copy string, size and test id. A silent departure is a finding.
- Do not trust the builders' mutation claims: pick at least five guards across the units and mutation-check them yourself (break the source, run the one test --runInBand, confirm it fails, restore from an in-memory copy, re-read the file). A guard that survives is a finding. Leave the tree exactly as you found it (git status --porcelain and git diff --stat must match before and after; you commit nothing).
- Missing tests for behaviour the diff adds.
- Run the full gates yourself at the end (tsc versus ${NOTES}/tsc-baseline.txt; jest with --outputFile=${NOTES}/jest-review.json) and put the counts in gates.
Rate blocker / major / minor with file:line evidence and the required change. verdict = revise if any blocker or major. Cap about 70 tool calls. Write ${NOTES}/notes-review.md and reply with the structured list.`, opt('review', { label: 'reviewer-qa', phase: 'Review', schema: FINDINGS_SCHEMA, effort: 'high' }))

const findings = review ? review.items : []
if (!review) log('Reviewer returned nothing: the build goes on UNREVIEWED')
else log(`Review: ${review.verdict}, ${findings.filter(f => f.severity === 'blocker').length} blocker / ${findings.filter(f => f.severity === 'major').length} major / ${findings.filter(f => f.severity === 'minor').length} minor; gates: ${review.gates}`)

let fix = null
if (findings.length) {
  fix = await agent(`${CTX}
You are the FIXER. Review findings: ${JSON.stringify(findings, null, 2)} (notes ${review.notes_path}). UX spec: ${design.spec_path}. For each: fix it (test first, mutation-check the new guard), refute it with evidence, or defer it with a reason (only minor ones may be deferred). Then run the full gates (tsc versus the baseline; jest with --outputFile=${NOTES}/jest-fix.json) and commit by pathspec. git status --porcelain must then show only the files in ${NOTES}/dirty-at-start.txt. Write ${NOTES}/notes-fix.md and reply with the structured summary.`, opt('fix', { label: 'fixer', phase: 'Review', schema: FIX_SCHEMA, agentType: 'doer', effort: 'high' }))
  if (fix) log(`Fix: ${fix.status}; ${fix.outcomes.map(o => `${o.id}=${o.outcome}`).join(', ')}; gates: ${fix.gate_result}`)
  else log('Fixer returned nothing')
}
const unfixed = findings.filter(f => f.severity !== 'minor').filter(f => !(fix && fix.outcomes.some(o => o.id === f.id && o.outcome !== 'deferred')))
if (unfixed.length) { log(`Stopping before Deploy: ${unfixed.length} blocker/major review findings are not fixed or refuted: ${unfixed.map(f => f.id).join(', ')}`); return { stopped: 'review', notWritable, unfixed, built, fix, design } }
if (!canDeploy) return { stopped: 'deploy-not-possible', notWritable, built, findings, fix, design }

// ---------------------------------------------------------------- Deploy
phase('Deploy')
log(`Deploy: frontend${canApk ? ' and APK' : ' only (APK NOT possible: see the gate)'}`)
const deploy = await agent(`${CTX}
You are the DEPLOYER. Verify, do not assume: git log shows the build commits after ${gate.baseline.head_sha}; git status --porcelain shows only the files in ${NOTES}/dirty-at-start.txt; the last jest JSON in ${NOTES} (jest-fix.json if it exists, else jest-review.json) has zero failures beyond the baseline's. If any fails, stop with BLOCKED.
Then, from ${REPO}:
1. Frontend: caffeinate -i python3 deploy.py --frontend-only --skip-iam (Bash timeout parameter 600000; if it does not finish in one call, run it once more in the background with output to ${NOTES}/deploy-frontend.log and poll by re-reading that file, never sleep). The my-frontend revision must be newer than ${gate.baseline.frontend_rev} (record both; the old one is the rollback).
2. Bundle canary, for each marker in ${JSON.stringify(MARKERS)}: routes are code-split, so find the chunk with grep -l <marker> ${REPO}/frontend/dist/assets/*.js, then curl -s ${PROD.frontend}/assets/<that file> and count the marker; also confirm the entry HTML from ${PROD.frontend}/ references the same build. Carry a string that was already in prod before this change (for example recorder-clock or consistency-uploads-toggle) as the canary for the fetch itself: if THAT reads 0 the fetch failed, and 0 for a new marker then means nothing.
3. ${canApk ? `APK: read docs/reference/android-app.md first. cd ${REPO}/frontend && VITE_BUILD_TIMESTAMP=$(date +%s) npm run android:build (Bash timeout 600000; background + poll ${NOTES}/apk-build.log if needed; it is a node build, so nothing else node may run), then npm run android:publish; record the local APK path, the gs:// object with its timestamp from gsutil ls -l, and the short link it printed. Verify the APK holds this build: unzip -l the APK, then count each marker inside its web assets (unzip -p <apk> 'assets/public/assets/*.js' | grep -c <marker>), with the same pre-existing canary string. Do not install anything on a phone.` : 'APK: not possible per the gate. Set apk_local_path, apk_object and apk_short_link to "skipped" and hits_in_apk to -1.'}
Write ${NOTES}/notes-deploy.md (commands, revisions, canary chunk and counts, APK object and link) and reply with the structured summary.`, opt('deploy', { label: 'deploy', phase: 'Deploy', schema: DEPLOY_SCHEMA, agentType: 'doer', effort: 'medium' }))
if (!deploy || deploy.status === 'BLOCKED') { log('Deploy blocked or missing; stopping'); return { stopped: 'deploy', notWritable, deploy, built, fix, design } }
log(`Deploy: frontend ${deploy.frontend_rev} (rollback ${deploy.previous_frontend_rev}); canary ${deploy.canary.map(c => `${c.marker} prod=${c.hits_in_prod_bundle} apk=${c.hits_in_apk}`).join(', ')}; APK ${deploy.apk_object} ${deploy.apk_short_link}; issues: ${deploy.issues.length ? deploy.issues.join('; ') : 'none'}`)

// ---------------------------------------------------------------- Prove
phase('Prove')
const proveCommon = `Every claim says what you ran and what it did NOT cover. Never write to production: no upload, no status change, no analysis trigger. The gate picked viewer ${gate.viewer_id} and another athlete ${gate.other_id} (week ${gate.other_week_index}, board lifts ${gate.other_week_lifts}); snapshots are ${NOTES}/live-before.json and ${NOTES}/lifts-before.json (athletes may have uploaded since: re-GET and say so if numbers moved). UX spec: ${design.spec_path}.`
const proofs = await parallel([
  () => canBrowser ? agent(`${CTX}
You are the BROWSER PROVER on production (frontend ${deploy.frontend_rev}). ${proveCommon}
Write ${NOTES}/prove-browser.mjs: node, playwright from ${REPO}/frontend/node_modules, headless chromium, a fresh context per run; context.addInitScript sets localStorage userId to the viewer before any page script; call page.unrouteAll() first; page.route with a FUNCTION matcher that fulfils every non-GET request with 204 and records it (so nothing can write, and you can assert nothing tried); record every request URL; wait about 1500 ms after the first navigation (the app reloads itself once after a deploy); collect console errors and page errors. Assert innerWidth to prove the viewport took.
${A.proveBrowser}
Save screenshots to ${NOTES}/proof/browser-*.png and READ them as images: compare each with the matching mockup in ${NOTES}/design/ and report visible differences as defects. Write ${NOTES}/notes-prove-browser.md with every command, the request logs and the page texts. Reply with the structured claims/defects (wrote_to_prod must be false, and say how you know).`, opt('prove', { label: 'prove-browser', phase: 'Prove', schema: PROVE_SCHEMA, effort: 'high' })) : Promise.resolve(null),
  () => canApp ? agent(`${CTX}
You are the APP PROVER on the Android emulator, with the APK built in this run: ${deploy.apk_local_path} (object ${deploy.apk_object}). ${proveCommon}
Recipe and working scripts to start from (read them, copy what works, do not rediscover it): ${REPO}/docs/sessions/2026-12-05-in-app-recorder/README.md and prove-apk-recorder.mjs there (boot AVD t36, the DNS workaround for an emulator started from a background shell, driving the WebView over CDP), and ${REPO}/docs/sessions/2026-12-06-tom-jess-uploads/prove-apk-rotation.mjs (injecting gravity with the emulator's sensor command). Undo anything you change on the AVD or the host that those notes say to undo (the DNS mapping file), and shut the emulator down at the end.
No upload may leave the emulator: over CDP, fail every non-GET request to ${PROD.backend} and to storage.googleapis.com and record it; end every take with the recorder's X (which discards it), never with Stop. Sign-in state is set through localStorage over CDP (read frontend/src/lib/identity.ts for the keys): the viewer's userId, and for the email a placeholder ending in @example.invalid.
${A.proveApp}
Save screenshots to ${NOTES}/proof/app-*.png, READ them as images and compare with the mockups in ${NOTES}/design/; visible differences are defects. Write ${NOTES}/notes-prove-app.md with every command and measurement. Reply with the structured claims/defects. Not coverable here, say so in a claim's not_covered: a real phone, a real camera picture, and whether the gravity sign matches a real phone.`, opt('prove', { label: 'prove-app', phase: 'Prove', schema: PROVE_SCHEMA, effort: 'high' })) : Promise.resolve(null),
])
const proveBrowser = proofs[0]
const proveApp = proofs[1]
const skippedProof = [canBrowser ? null : 'browser proof (playwright or deploy not usable)', canApp ? null : 'app proof on the emulator (APK or emulator not usable)', canBrowser && !proveBrowser ? 'browser proof (agent returned nothing)' : null, canApp && !proveApp ? 'app proof (agent returned nothing)' : null].filter(Boolean)
const claims = [...(proveBrowser ? proveBrowser.claims.map(c => Object.assign({ side: 'browser' }, c)) : []), ...(proveApp ? proveApp.claims.map(c => Object.assign({ side: 'app' }, c)) : [])]
const defects = [...(proveBrowser ? proveBrowser.defects : []), ...(proveApp ? proveApp.defects : [])]
log(`Prove: ${claims.filter(c => c.held).length}/${claims.length} claims held, ${defects.length} defects${skippedProof.length ? '; NOT RUN: ' + skippedProof.join(', ') : ''}`)

// ---------------------------------------------------------------- Refute
phase('Refute')
let refute = null
if (claims.length) {
  refute = await agent(`${CTX}
You are the REFUTER. Frontend ${deploy.frontend_rev}, APK ${deploy.apk_object}. The provers claim: ${JSON.stringify(claims)}. Defects they reported: ${JSON.stringify(defects)}. Their notes: ${[proveBrowser && proveBrowser.notes_path, proveApp && proveApp.notes_path].filter(Boolean).join(', ')}; screenshots in ${NOTES}/proof/.
Refute each claim with your own evidence; default refuted=true when you cannot verify it. For each claim first ask: could the check that produced it have failed? (a selector that matches nothing, a screenshot of the wrong screen, a count that would be 0 either way, a fetch that returned a truncated file).
- Browser claims: write and run your OWN playwright script (${NOTES}/refute-browser.mjs; same safety rules: fresh context, viewer ${gate.viewer_id} via addInitScript, a function matcher fulfilling every non-GET with 204, 390x844) against ${PROD.frontend} and compare what you read with the prover's notes; recompute the uploads sum for athlete ${gate.other_id} week ${gate.other_week_index} from a fresh GET of ${PROD.backend}/competitions/${COMP}/lifts and the results endpoint yourself and compare with the page's check line and with the board's number.
- App claims: do not boot the emulator. READ every ${NOTES}/proof/app-*.png as an image and check it shows what the claim says (the timer's size against the screen, its turn, the recorder open); recompute the millimetre figure from the prover's raw numbers (CSS px, device pixel ratio, the AVD's density); check from the prover's request log that no non-GET left the emulator; verify the published APK yourself (gsutil ls -l the object, curl -sI the short link, count the markers ${JSON.stringify(MARKERS)} inside the downloaded APK with a string that predates this change as the canary).
- Re-fetch the production chunk and count the markers yourself.
- Confirm nothing was written to production: GET ${PROD.backend}/competitions/${COMP}/lifts and compare attempt ids with ${NOTES}/lifts-before.json; a new attempt is either a real athlete's upload (say whose row, by id only) or a leak.
Anything on the live pages that contradicts the UX spec ${design.spec_path} is a prod_issue. Cap about 60 tool calls. Write ${NOTES}/notes-refute.md and reply with the structured verdicts.`, opt('refute', { label: 'refuter', phase: 'Refute', schema: REFUTE_SCHEMA, effort: 'high' }))
  if (refute) log(`Refute: ${refute.verdicts.filter(v => v.refuted).length} of ${refute.verdicts.length} claims refuted, ${refute.prod_issues.length} prod issues`)
  else log('Refuter returned nothing: the proof stands UNREFUTED, not confirmed')
}

return {
  notWritable,
  notRun: skippedProof,
  design: { spec: design.spec_path, mockups: design.mockups.map(m => m.png), timer: design.timer, critique: critique ? { verdict: critique.verdict, items: designFindings.length } : 'none', departures: design.differs_from_design_doc },
  build: built.map(b => ({ id: b.id, status: b.r.status, commits: b.r.commits, open: b.r.open_issues, departures: b.r.departures_from_ux_spec })),
  review: { findings: findings.length, fix: fix ? fix.outcomes : [] },
  deploy: { frontend: deploy.frontend_rev, rollback: deploy.previous_frontend_rev, canary: deploy.canary, apk: deploy.apk_object, apkLink: deploy.apk_short_link, issues: deploy.issues },
  proof: { held: claims.filter(c => c.held).length, total: claims.length, notHeld: claims.filter(c => !c.held), defects, wroteToProd: [proveBrowser, proveApp].filter(Boolean).some(p => p.wrote_to_prod) },
  refutation: refute ? { refuted: refute.verdicts.filter(v => v.refuted), prodIssues: refute.prod_issues } : 'not run',
  notesDir: NOTES,
}

# Second opinion on a lift analysis: design

Date: 2026-12-13. Branch worktree: `/Users/toka/code/toms_gym-second-opinion` at `876ee60`.
Status: design, not built. A builder implements this without going back to the owner, so every open point has a
default below ("Owner decisions") and everything the design could not settle is listed at the end ("Left to the builder").

Abbreviations used for paths:
- `BE` = `backend/toms_gym`, `FE` = `frontend/src` (both in this worktree)
- `N` = `docs/sessions/2026-12-13-second-opinion` (this run's notes, in this worktree, untracked)
- `SE` = `/Users/toka/code/toms_gym/docs/sessions/2026-12-12-scorer-eval` (main tree, untracked: the truthed scorer evaluation)

Every `file:line` about code below was opened while writing this doc. Every accuracy number names the note it comes
from; none was recomputed here.

## 1. Intent and why

The owner's words: "I want a way to get a "2nd opinion" on the analysis if I see that it isn't right after I upload."

Why it matters now:
- The first opinion (the engine at revision `00066-duz`, 100 % of traffic) is wrong on 11 of 22 clips that two
  people frame-counted blind (`N/map-evidence.md:12`; confirmed by the adversarial review, `N/refute-proposals.md:31`).
  8 of the 11 misses are undercounts (`N/map-evidence.md:101`).
- Pressing the existing Re-analyze button is not a second opinion: re-running the same revision changed the number
  on 0 of 14 truthed clips (`N/map-evidence.md:15,111-113`).
- When the number is wrong today, nothing can be done in the app. The only channel is a ticket
  (`N/map-evidence.md:208`), and a wrong count stays on the 100 Club board.

What the feature is, in one paragraph: under the score on the result page the athlete taps "Not right?", types the
count they believe (or the plank seconds), and sends it. Within seconds the page shows a visible "recount requested"
mark. The admin (today Tom) then decides from the video: for someone else's lift the admin types their own count
before the athlete's number is shown; the number that is applied is that count, held between the machine's number and
the athlete's claim. Only that admin decision changes a score. It patches the one number in `LiftingResult.report`,
keeps the first report, writes who changed it and when, and puts a mark wherever that total is shown. While a request
is open or accepted, nobody can re-run the analysis to erase it. When a newer engine revision is available as a
reader, its count is shown beside the request as evidence ("second engine counted 19"), never as a decision.

## 2. Goals, non-goals, anti-goals

Goals:
1. An athlete who thinks a count is wrong can say so from the phone in under a minute, on the result page, and sees
   that it was recorded.
2. A wrong count can be corrected on every board by an admin decision, with the first count kept and shown.
3. Every corrected total carries a visible mark wherever it is read: result page, leaderboard row, 100 Club upload
   row, attempt history, profile lift history.
4. Nobody can repeat a request until the number goes up: one live request per attempt, a fixed claim, a re-run lock.
5. When a measured second engine is available, its count appears beside the request for the reviewer and the athlete.
6. Ships as one backend and one frontend deploy. No engine code change, no engine deploy.

Non-goals:
- Disputing the form grade or the clean/sloppy split of situps. Form cannot be truthed from frames
  (`N/map-evidence.md:69`).
- Changing a lift type outside the existing lift-type flow (`BE/routes/attempt_routes.py:204-279`).
- Recounting bowling.
- Changing how long videos are kept after analysis.
- Making the engine more accurate. That is the scorer-eval work running in parallel.

Anti-goals (things this must never do):
- Change a score because the athlete said so. A claim alone never moves a number.
- Change a score from the second engine on its own. It is shown, never applied.
- Move a champion. Nothing is applied once a challenge has ended.
- Write to a real athlete's attempt during the production proof.
- Show "agrees" or "confirmed" wording for the second engine. Two engines agreeing is not evidence of being right:
  on the 11 wrong first counts the second engine reads the same on 4 (`N/refute-proposals.md:79-81`).

## 3. Constraints from the code as it is

- **Re-running nulls the report, with no auth.** `queue_lifting_analysis` sets `report = NULL` and re-queues
  (`BE/routes/lifting_routes.py:47-63`). Its two callers are `POST /lifting/analyze/<id>`
  (`BE/routes/lifting_routes.py:124`), which asks for the admin token only when the body carries `video_rotation`
  (`:84-94`), and `POST /attempts/<id>/lift-type` (`BE/routes/attempt_routes.py:270`). Both callers write to
  `Attempt` before calling it (`BE/routes/lifting_routes.py:117-122`, `BE/routes/attempt_routes.py:260-269`), and both
  already roll back on the `video_deleted` outcome (`BE/routes/lifting_routes.py:125-127`,
  `BE/routes/attempt_routes.py:271-273`). Any accepted correction would be erased by this path unless it is locked.
- **The queue function takes the Attempt row lock first** (`BE/routes/lifting_routes.py:29-34`), the same order the
  job uses at store time (`BE/integrations/lifting_processor.py:214-220`). New writers must lock in that order.
- **The job's result write has one guard.** It checks only for a deleted video before `UPDATE "LiftingResult" ...
  WHERE id = :id` (`BE/integrations/lifting_processor.py:282-304`), then marks the Attempt completed and may set the
  auto lift type (`:308-328`). The failure path writes `processing_status = 'failed'` with the same single guard
  (`:351-363`). The job door skips only rows already `completed` and does not lock
  (`BE/routes/jobs_routes.py:37-49,64-80`), so two deliveries that both started before completion can both reach the
  store step.
- **Every board reads one report.** The board SQL reads `report->>'total_reps'`, `total_in_plank_s` and per-rep
  `form_score` (`BE/routes/competition_routes.py:432-458`) and excludes `is_test` users (`:456`). Lift history reads
  the same fields (`BE/routes/user_routes.py:123-142`); the achievements best hold takes `MAX` of
  `total_in_plank_s` (`BE/routes/achievement_routes.py:23-35`). The 100 Club counts a rep attempt through
  `attempt_rep_score` and a plank as `floor(held / 10)` (`BE/services/consistency.py:150-160`), and recomputes quota,
  met and points per week on read (`BE/services/consistency.py:191,265-284`). So patching the one field moves every
  board with no reader change.
- **Situp credit.** `attempt_rep_score` gives clean reps plus half for the rest:
  `sloppy = max(0, reps - clean)` (`BE/services/challenge_leaderboard.py:51-67`). If `reps` drops below `clean`, the
  score stays at `clean`, above the count. The frontend copy has the same shape (`FE/lib/cleanReps.ts:29-36`).
- **Board numbers are read with `int(float(value))`** (`BE/routes/competition_routes.py:470-476`), so a `33.00`
  survives on the board, but other readers and the frontend expect a plain number.
- **Champions** are rank 1 of each challenge with `end_date < NOW()` (`BE/routes/competition_routes.py:649-651`),
  cached per instance for 600 s (`:626-632`).
- **Owner identity is a public id.** The lift-type route compares a `user_id` in the body with
  `UserCompetition.user_id` (`BE/routes/attempt_routes.py:235-237`); that id is returned publicly by
  `GET /lifting/result` (`BE/routes/lifting_routes.py:198`).
- **Admin identity is a shared token, not a user** (`BE/routes/ticket_routes.py:46-54`; secret wired at
  `deploy.py:702`). The backend has no notion of who the owner is: no owner email exists in the backend env
  (`deploy.py:674-694`). The frontend has one constant, `OWNER_EMAIL` (`FE/lib/owner.ts:1`).
- **Videos can be gone.** Retention runs in the same job right after the result is stored
  (`BE/integrations/lifting_processor.py:334-335`) and masks footage URLs in responses
  (`BE/services/video_retention.py:74-84`). In the scorer-eval window 25 of 47 attempts had their video deleted,
  Caleb 24 of 24 (`N/refute-proposals.md:48`).
- **Migrations are startup migrations in `BE/app.py`.** The latest is 022, `Attempt.video_rotation`
  (`BE/app.py:143-160`), with `SET LOCAL lock_timeout = '5s'` before DDL that locks `Attempt` (`:152`). New tables
  follow the Ticket pattern (`BE/app.py:238-262`). `LiftingResult` is 1:1 with Attempt (`UNIQUE attempt_id`,
  `BE/migrations/007_lifting_result.sql:5`), so a second result row is not an option.
- **Email ledger.** `AnalysisNotification` is a once-only ledger keyed by `UNIQUE (result_type, attempt_id)` with no
  foreign key (`BE/integrations/analysis_notify.py:64-78`), reserved with `ON CONFLICT DO NOTHING` (`:109-125`), and
  sends are skipped for `is_test` users and undeliverable addresses (`:44-61`, `:223-231`).
- **Job dispatch** accepts only kinds `lifting` and `bowling` (`BE/services/analysis_dispatch.py:26-35`) and posts to
  `/jobs/<kind>/<id>`. The engine token's audience is `ANALYSIS_SERVICE_URL` (`BE/integrations/lifting_processor.py:45,49-53`),
  set to the service URL at `deploy.py:683`.
- **Request shape the second engine was measured on.** The job sends `lift_type: "auto"` plus candidates for an Auto
  attempt, else the stored type, plus the stored rotation (`BE/integrations/lifting_processor.py:245-260`); candidates
  come from `engine_candidates` (`BE/services/lift_type_auto.py:42-43`).
- **Tests.** The CI gate runs a fixed list of DB-free suites (`backend/tools/run_ci_tests.sh:15-46`) with
  `DATABASE_URL=sqlite:///test.db` (`.github/workflows/ci-cd.yml:33-34`). Postgres suites skip without their env
  (`backend/tests/test_video_retention_pg.py:22-23`), so registering one in CI proves nothing on its own. The board
  test helper `_prow` lists every board SQL column (`backend/tests/test_competition_routes.py:95-117`).
- **Frontend touch points.** The rep score card shows `{total_reps} reps detected` and the board score line
  (`FE/pages/VideoPlayer.tsx:771-799`); the plank card is `:710-753`. Re-analyze buttons are at `:755-763` and
  `:956-964`. Three places read the array length instead of `total_reps`: the set card (`:815,826`), the collapsed
  tip (`:946`) and the rep table header (`:981`). Ownership is `participantId === getUserId()` (`:129`). The result is
  fetched on mount (`:294,310`) through `getLiftingResult` (`FE/lib/api.ts:412-413`). The admin token helper is
  `getAdminToken` (`FE/lib/api.ts:524`), used by `/feedback/list` (`FE/pages/TicketList.tsx:46-88`). The
  lift-type bottom sheet to copy is at `FE/components/challenge/LiftTypeLine.tsx:156-160`, and its "Yours? Find your
  profile" hint at `:69`.
- **Collision with the one-tap-record design** (committed spec
  `docs/superpowers/specs/2026-12-13-one-tap-record-timer-week-uploads-design.md`): it makes the 100 Club week rows
  expandable and shares the "This week's uploads" row between the hero and the week table (`:70,74`), and keeps
  Retry/Re-analyse on the viewer's own uploads in the hero (`:28`). It names no migration and none of
  `VideoPlayer`, `AnalysisStatus`, `TicketList`, `user_routes` or `lifting_routes` (grep of the spec, which does match
  "timer" 12 times, so the grep could hit). The upload-row chip in this design goes in that row's status slot only.
- **Engine service is being changed today** by another run. Live read by the comparison note: 100 % on
  `00066-duz`; tags `situpfix`=00064, `recfix`=00066, `scorefix`=00075, `scoredbg`=00078; latest ready `00078-nob`
  (`N/judge.md:202-205`).

## 4. Approaches

Three angles were drafted and then attacked by an adversarial review (`N/refute-proposals.md`). None was found
unworkable (`N/refute-proposals.md:19-25`).

### 4a. Machine: a second engine counts the clip again (`N/proposal-machine.md`)

Send the same request to revision `00075-xuq` through a 0 % traffic tag, store its report beside the first, show both
numbers with an agrees/disagrees verdict, and let the admin adopt the second report.

- Gains: the only measured method. Right on 17 of 22 truthed clips against 11 for the first, 8 of 12 against 6 out of
  the clips it was tuned on, and never right-to-wrong under the knees-off plank rule (`N/refute-proposals.md:31,84`,
  `N/proposal-machine.md:51-71`). About a minute per answer (median 57.8 s, `N/refute-proposals.md:112`). The athlete
  cannot choose the number.
- Costs: when the first count is wrong it reads the same on 4 of 11, on 4 of the 6 outside its tuning set and on all 3
  of Jess's (`N/refute-proposals.md:79-81`). Its only measured reader is the revision waiting to become the primary, so
  new uploads lose the second reader the day it ships (`N/refute-proposals.md:69-73`). It needs a tag write on the
  engine service that another run is using.
- Refuted by the review: "independence is enforced live" (the live check compares with today's primary, not with the
  revision that stored the result, `N/refute-proposals.md:64-68`); "both engines are deterministic" as worded (only
  00066 was re-run, `:61-63`); adoption being durable (the open re-run route erases it, `:90-93`); the "right on 17 of
  22" card copy (10 of the 22 are tuning clips, `:83-84`).

### 4b. People: a peer counts blind (`N/proposal-people.md`)

The athlete states a number; a different person gets an emailed link, counts the clip before seeing the claim, and
decides; the applied number is clamped between the machine's number and the claim.

- Gains: the only design that is independent of the athlete on the owner's own lifts. Blind count, clamp, a 7-day
  deadline, provenance in the report, a decision email.
- Costs: the owner's own asks wait on Jess or Caleb opening an email, with a 7-day lapse (`N/refute-proposals.md:127-128`).
  The largest build. Its production proof uses `is_test` canaries, so it cannot show the board moving, an email
  leaving, or the peer path (`N/refute-proposals.md:155-157`).
- Refuted by the review: "the only lever is the emailed token, which a forger does not hold": a peer can file in Tom's
  name, choose themself and receive the token (`N/refute-proposals.md:118-124`); "a champion can change only in the
  2-day tail" (it is up to 9 days, `:140-142`).

### 4c. Moment: count it yourself, a person decides (`N/proposal-moment.md`)

The athlete states a count under the score; a row is written at once and the page shows the request; the admin
accepts or keeps from a Recounts tab; accept patches the one field in the report; open and accepted requests lock
re-runs. No engine dependence.

- Gains: every wronged athlete gets a recorded request within a minute and an answer when a person acts, whatever the
  engine does next. Smallest change. The strongest production proof of the three: a non-test canary on a practice
  board, board 39 to 42.5, each step with a result that would fail it (`N/refute-proposals.md:200-203`).
- Costs: on the owner's own lifts the claimant and the decider are the same person, so it is an override with a mark,
  not an independent opinion (`N/refute-proposals.md:170-173`). Human recount accuracy is unmeasured
  (`N/refute-proposals.md:177-178`).
- Gaps found by the review: no decide-by date and no ended-challenge guard on accept (`:186-188`); no marks on board
  rows, history or 100 Club rows (`:189-190`); the reviewer sees the claim first and nothing bounds the final number
  (`:174-175`); an open row from a stranger locks the owner's re-analysis forever (`:191-192`).

### 4d. Pick: the moment design, with parts of the other two

Picked by the comparison (`N/judge.md:12-22`). Three cases separate them (`N/judge.md:28-38`, numbers from
`N/map-evidence.md:39,50,58` as stored / 00075 / truth):
- (a) Tom's wrong upload today, 10727c6e, 5 / 19 / 19: the machine design is best.
- (b) Tom's wrong upload once 00075 or later takes traffic, 222b1383, 26 / 26 / 33: the machine design shows
  "unavailable" or a hollow "agrees", the people design waits on a peer's inbox, the moment design gives an answer.
- (c) Jess's wrong upload, 4b1051dc, 10 / 10 / 12: the machine design says "agrees".

The owner asked about future uploads, so (b) decides it. The moment design is the base. Added to it:
- from the machine design: the second engine as an evidence line only (section 5.9), the one-live-row partial unique
  index, the ended-challenge guard, the before/after board preview, and inline admin buttons on the result page;
- from the people design: the blind count and the clamp, the stored decide-by date, the provenance key in the report,
  and the decision email;
- closing the review's gaps: guards at the apply step, a mark wherever the total is read, a disclosure when the
  claimant is the admin, a store-step guard in the job, an admin void, reopen and revert.

Not taken: the emailed peer token and review page (see Owner decision 2), and adopting the second engine's whole
report (it swaps in situp form credit no truth covers, and cannot express a count that differs from both engines,
as on 917d18e4: 30 / 35 / 39, `N/map-evidence.md:42`).

## 5. The design

### 5.1 Who can do what

| actor | how identified | can |
|---|---|---|
| athlete (owner of the attempt) | body or query `user_id` equal to `UserCompetition.user_id`, as at `BE/routes/attempt_routes.py:235-237` | ask once per attempt; see their own claim and note |
| anyone | none | see the public mark |
| admin | `X-Admin-Token` (`BE/routes/ticket_routes.py:46-54`) | list, count, accept, keep, revert, void, reopen |

The owner check is forgeable because the id is public. That is acceptable because asking never changes a score. The
worst a stranger can do: use the attempt's one request, put a row in the admin queue, and lock re-analysis for at most
7 days (the request lapses, section 5.6). The admin can void a forged request.

**Self-decision.** New non-secret env `RECOUNT_ADMIN_EMAIL` (value: the owner's email, the same address as
`FE/lib/owner.ts:1`). At ask time the server sets `claimant_is_admin = (lower(User.email) = lower(RECOUNT_ADMIN_EMAIL))`
for the claimant. When true, the blind rule does not apply (the reviewer wrote the claim), the public mark reads
"Tom's own recount" (the claimant's `User.name`), and no ask email is sent. When the env is unset, `POST .../recount`
returns 503 `not_configured`, so the disclosure can never silently read wrong.

**The blind count is blind by default, not enforced.** The claim is kept out of the admin list, the admin's inline
view and the public result until the admin stores a count. But the owner view is keyed on the public user id, so an
admin who copies the athlete's id into `?user_id=` can read the claim. The design only stops the claim being put in
front of the reviewer.

### 5.2 Athlete flow and every screen state (phone width, 390 px)

Entry point: the result page (`VideoPlayer`), directly under the number: rep score card
(`FE/pages/VideoPlayer.tsx:771-799`) and plank card (`:710-753`). The status page shows the number first
(`FE/pages/AnalysisStatus.tsx:294,302`) and gets one link "Not right?" to the result page with `?recount=1`, which
opens the sheet. The result page reads the `recount` object from `GET /lifting/result/<id>?user_id=<local userId>`.
While `recount.reader.status` is `queued` or `processing`, the recount line polls that GET every 4 s and stops after
15 minutes.

`[ ]` is a button, `( )` a link, `|` the card edge.

S1. Not asked, owner, eligible (completed, video present, not opted into deletion, within 7 days of upload, challenge
not ended):
```
| B   26 reps detected            88% |
| [=========================      ]   |
| Board score 24 · 22 clean of 26     |
| (Not right? Count it yourself)      |
```

S2. Not asked, device remembers nobody (same hint as `FE/components/challenge/LiftTypeLine.tsx:69`):
```
| (Yours? Find your profile to recount)|
```

S3. Non-owner viewer, or not eligible (older than 7 days, Auto, analysis not complete, challenge ended): nothing.

S4. Sheet, reps (bottom sheet copied from `LiftTypeLine.tsx:156-160`, `z-[60]`):
```
| How many situps did you do?         |
|   [ - ]      33      [ + ]          |
| We counted 26.                      |
| Note (optional) ______________      |
| Tom will check it against the       |
| video. One recount per video.       |
| [ Send ]            ( Cancel )      |
```
Plank: "How long did you hold?" with a seconds field, one decimal. On a weight board one more line: "This board
scores the weight you entered, so your rank will not change."

S5. Sheet errors, shown inside the sheet:
```
| That's within a rep of 26, so       |   422 within_tolerance
| nothing would change.               |
| Already sent for this video.        |   409 already_asked
| Still analysing, try when it ends.  |   409 not_ready
| Too late: recounts are open for 7   |   409 too_late
| days after upload.                  |
| This challenge has ended.           |   409 challenge_ended
| You have 3 recounts waiting. Try    |   429 rate_limited
| again after one is answered.        |
| This isn't your lift on this device.|   403 not_owner
| Couldn't send. Check your           |   network or 5xx
| connection and try again.           |
```

S6. Sent, someone else's request (owner view; the "minute" moment):
```
| B   26 reps detected            88% |
| Recount requested · you said 33     |
| Tom will check the video by 20 Dec. |
| 26 counts until then.               |
```
Public view of the same attempt: "Recount requested" only.

S7. Sent, second engine running (only when it is offered, section 5.9):
```
| Recount requested · you said 19     |
| Second engine counting... about a   |
| minute.                             |
```

S8. Sent, second engine finished:
```
| Recount requested · you said 19     |
| Second engine counted 19.           |
| It can miss the same things.        |
| (Watch its video)                   |
```
If the second engine failed: "Second engine couldn't read this video." If not offered: no line.

S9. Admin device (holds `adminToken`), the admin's own request: inline under S8.
```
| Final count [ 19 ]                  |
| [ Use 19 ]        [ Keep 5 ]        |
```

S10. Admin device, someone else's request, before the admin's own count (claim, note and second engine hidden):
```
| Recount requested                   |
| Count it from the video first:      |
|   [ - ]      __      [ + ]          |
| [ Save my count ]                   |
```
S11. Same, after the count is saved (once, cannot be edited):
```
| You counted 12 · they said 12       |
| We counted 10 · second engine 10    |
| "missed the last two"               |
| Will apply 12 (held between 10 and  |
| 12).                                |
| [ Use 12 ]        [ Keep 10 ]       |
```
If the clamped number equals the machine's number, only "Keep 10" is shown.

S12. 100 Club finished week, after Use: a confirm sheet with the dry run.
```
| This changes a finished week.       |
| Week 6: 92 -> 101 lifts, quota met  |
| Week 7 quota: 100 -> 125            |
| Points: 92 -> 151                   |
| [ Apply ]           ( Cancel )      |
```

S13. Accepted, someone else's request (public):
```
| B   12 reps (recounted)         88% |
| Recounted from the video: 12        |
| (first count 10)                    |
| Second engine counted 10.           |
```
S14. Accepted, the admin's own request (public):
```
| B   19 reps (recounted)         88% |
| Tom's own recount: 19               |
| (first count 5)                     |
| Second engine counted 19.           |
```
After accept, `total_reps` is the final number but `rep_metrics` still holds the measured reps, so the set card
(`VideoPlayer.tsx:815,826`), the collapsed tip (`:946`) and the rep table header (`:981`) read "26 reps measured"
instead of "26 reps". The clean line (`:785`) shows `min(clean, total_reps)`. Below the video: "The video's own
counter shows the first count." (the burned-in counter is not re-rendered, `N/refute-proposals.md:195-196`). Situp
accepted: "Board score 27.5 · added reps count half".

S15. Kept (public): `Checked from the video: 26 stands.` Owner view adds "you said 33".

S16. Unverifiable (owner view only; nothing public):
```
| Noted: you said 19. The video was   |
| deleted at your request, so nobody  |
| can recount it. 5 stays.            |
```

S17. Lapsed (open past its decide-by date; owner view): `Not checked in time. 26 stands.` Public: nothing.

S18. Reverted (public): `Recount undone: 26 stands.`

S19. Voided: nothing shown anywhere; the athlete may ask again.

S20. Admin tab "Recounts (2)" on `/feedback/list` (`FE/pages/TicketList.tsx`, token handling at `:46-88`). Tabs:
Open, Decided, All. Row before the admin's count (someone else's request):
```
| Situp · Jess · 11 Dec · week open   |
| decide by 18 Dec                    |
| No reps counted 25.9-32.9 s,        |
| 32.9-40.9 s (hint)                  |
| (Open the video)  [ Count ]         |
```
After the count, the S11 layout. Buttons per row as allowed: Use, Keep, Revert, Void, Reopen.

S21. Marks elsewhere:
- Attempt history (`FE/components/challenge/AttemptHistory.tsx:107-111`) and profile lift history
  (`FE/components/profile/LiftHistoryList.tsx:52-53`): `33 reps · recounted, was 26`.
- 100 Club upload row, status slot only (`FE/components/challenge/ConsistencyHero.tsx:320-326`, or the shared row if
  the one-tap-record build has landed): `+27.5 · recounted`.
- Leaderboard athlete row whose total includes an accepted recount: a small `recounted` tag. The row component was not
  read; see "Left to the builder".

### 5.3 Data model: migration 023

Startup migration in `BE/app.py`, placed after 022 (`BE/app.py:143-160`), same try/commit/rollback shape as the
Ticket table (`BE/app.py:238-262`), with `SET LOCAL lock_timeout = '5s'` because the foreign key locks `Attempt`.
Log "Recount 023 migration complete".

```sql
SET LOCAL lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS "Recount" (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id          UUID NOT NULL REFERENCES "Attempt"(id) ON DELETE CASCADE,
    claimant_user_id    UUID REFERENCES "User"(id) ON DELETE SET NULL,
    claimant_is_admin   BOOLEAN NOT NULL DEFAULT false,
    metric              TEXT NOT NULL CHECK (metric IN ('reps', 'hold_s')),
    machine_value       NUMERIC(7,2) NOT NULL,
    claimed_value       NUMERIC(7,2) NOT NULL,
    note                TEXT CHECK (note IS NULL OR length(note) <= 280),
    first_report        JSONB NOT NULL,
    reviewer_value      NUMERIC(7,2),
    reviewer_counted_at TIMESTAMPTZ,
    final_value         NUMERIC(7,2),
    status              TEXT NOT NULL DEFAULT 'open'
                        CHECK (status IN ('open', 'accepted', 'kept', 'unverifiable', 'reverted', 'void')),
    decide_by           TIMESTAMPTZ NOT NULL,
    reopened_at         TIMESTAMPTZ,
    decided_at          TIMESTAMPTZ,
    reverted_at         TIMESTAMPTZ,
    void_reason         TEXT,
    reader_status       TEXT CHECK (reader_status IN ('not_offered', 'queued', 'processing', 'completed', 'failed')),
    reader_reason       TEXT,
    reader_revision     TEXT,
    reader_request      JSONB,
    reader_value        NUMERIC(7,2),
    reader_report       JSONB,
    reader_annotated_video_url TEXT,
    reader_tries        SMALLINT NOT NULL DEFAULT 0,
    reader_error        TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_recount_live_attempt
    ON "Recount" (attempt_id) WHERE status <> 'void';
CREATE INDEX IF NOT EXISTS idx_recount_status_created_at
    ON "Recount" (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recount_claimant_status
    ON "Recount" (claimant_user_id, status);
```

Rules on the columns:
- `decide_by` is stored, set to `created_at + interval '7 days'` on insert. "Lapsed" is computed on read:
  `status = 'open' AND now() > decide_by`. No cron. Reopen sets a new `decide_by` (section 5.4).
- `machine_value` is the field read from `first_report` at ask time: `total_reps` for `reps`, `total_in_plank_s`
  for `hold_s`.
- `reviewer_value` is written once. For a request with `claimant_is_admin = true` it is written by the accept call.
- Only `void` frees the attempt's slot. `kept`, `accepted`, `unverifiable`, `reverted` and lapsed rows keep it, so the
  athlete cannot ask twice by any action of their own.

**Provenance key in the report.** Accept writes `report.recount`:
```json
{"recount_id": "<uuid>", "first_value": 26, "final_value": 33, "metric": "reps",
 "by": "admin", "own": false, "at": "2026-12-13T16:02:11Z"}
```
`own` copies `claimant_is_admin`. Revert restores `first_report`, which has no `recount` key.

**Cleanup recipe addition** (`docs/reference/100-club.md:75` lists the order: AnalysisNotification, ShortLink,
LiftingResult, Attempt, UserCompetition, User). New order, one transaction, every step `DELETE ... RETURNING id`:
`Recount` (`WHERE attempt_id IN (...)`), AnalysisNotification (now also holds `recount-ask` and `recount-decided`
rows; no FK, so it never cascades), ShortLink, LiftingResult, Attempt, UserCompetition, User, then the practice
`Competition`. `Recount` would cascade from `Attempt`, but the explicit step reports the count. Then `gsutil rm` the
original video and `lifting/<attempt>/` recursively, which also holds `lifting/<attempt>/opinion2/` from the second
engine. The builder updates the line in `docs/reference/100-club.md` in the same change.

### 5.4 Endpoints

All JSON. The `recount` object returned publicly:
```json
{"id", "attempt_id", "metric", "status", "lapsed": bool, "machine_value", "final_value",
 "own": bool, "decide_by", "created_at", "decided_at",
 "claimed_value"?, "reader"?: {"status", "value", "annotated_video_url"}}
```
- `claimed_value` and `reader` are present when any of: `own` is true; `reviewer_value` is set; the row is decided
  (`accepted`, `kept`, `reverted`).
- The owner view (`?user_id=` equals the owner) always gets `claimed_value`, `note` and `reader`.
- `note` is never public. `claimant_user_id` and `reviewer_value` are never public.
- `unverifiable` and lapsed rows are returned in the owner view only; the public view gets `null`.
- `reader.annotated_video_url` is nulled when the video is deleted (same rule as `mask_deleted_video`,
  `BE/services/video_retention.py:74-84`, applied to the nested object by its own call).

**1. `POST /attempts/<attempt_id>/recount`** (new, in `BE/routes/attempt_routes.py`)
- Body `{"user_id": "<uuid>", "value": 33, "note": "missed the middle ones"}`.
- One transaction: lock `Attempt ... FOR UPDATE` (same order as `BE/routes/lifting_routes.py:29-34`), read the
  attempt, its `UserCompetition`, `Competition` and `LiftingResult`.
- Checks, in this order, with the response for each:
  - 503 `not_configured`: `RECOUNT_ADMIN_EMAIL` unset.
  - 404 `not_found`: no attempt, not a UUID, or no `LiftingResult`.
  - 400 `user_id_required`; 403 `not_owner`.
  - 409 `not_ready`: `processing_status <> 'completed'`, or `Attempt.lift_type = 'Auto'`, or bowling.
  - 409 `challenge_ended`: `Competition.end_date < now()` (NULL end date is not ended).
  - 409 `too_late`: `Attempt.created_at < now() - interval '7 days'`.
  - 409 `already_asked` with the existing public `recount`: a non-void row exists. Also the answer when the insert
    hits `uq_recount_live_attempt` (a racing second request).
  - 400 `bad_value`: reps not an integer in 0..500; seconds not a number in 0..1800 with at most one decimal; note
    over 280 characters.
  - 422 `within_tolerance` with `machine_value`: reps `abs(value - machine) <= 1`; plank
    `abs(value - machine) <= 1.0 AND floor(value / 10) = floor(machine / 10)`.
  - 429 `rate_limited`: the claimant has 3 rows that are open and not lapsed; or 25 such rows exist overall.
- Success:
  - 201 `{"recount": {..., "status": "unverifiable"}}` when `video_deleted_at` is set or
    `delete_video_after_analysis` is true. Recorded, never shown to the reviewer queue's Open tab, never applied.
  - 201 `{"recount": {..., "status": "open"}}` otherwise. Then, after commit: enqueue the second engine job when
    offered (section 5.9), and send the `recount-ask` email when `claimant_is_admin` is false (section 5.8).

**2. `GET /lifting/result/<attempt_id>[?user_id=<uuid>]`** (existing, `BE/routes/lifting_routes.py:159-206`)
- Adds `"recount": null | {...}` through `LEFT JOIN "Recount" r ON r.attempt_id = lr.attempt_id AND r.status <> 'void'`
  (1:1 by the partial unique index). Also adds `"recount_eligible": bool` for the owner view, so the page does not
  guess the rules.
- `FE/lib/api.ts:412` `getLiftingResult` takes an optional `userId`; existing callers without it get the public view.

**3. `GET /recounts?status=open|decided|all&limit=50`** (new, admin)
- 200 `{"recounts": [{...public fields, "athlete_name", "lift_type", "attempt_created_at", "competition_id",
  "result_path": "/challenges/<c>/participants/<u>/video/<a>", "video_available": bool, "week_finished": bool,
  "quiet_gaps": [[25.9, 32.9], [32.9, 40.9]], "reviewer_value"}]}`, newest first, limit capped at 100.
- Blind rule: for `own = false` and `reviewer_value IS NULL`, `claimed_value`, `note` and `reader` are left out.
- `quiet_gaps`: intervals between consecutive stored `rep_metrics[].peak_s` longer than 2.5 times the median
  interval. A hint for the reviewer only, never shown to the athlete, never used to decide. Measured as a pointer, not
  a count: it flagged 6 of 9 wrong first counts and 2 of 6 right ones, threshold picked on the same clips
  (`N/proposal-moment.md:82-94`, reproduced at `N/refute-proposals.md:179-181`).
- 401 / 503 from `_require_admin`.

**4. `POST /recounts/<id>/count`** (new, admin)
- Body `{"value": 12}`. Same value rules as the ask.
- 200 with the full admin row, now including the claim, note and reader.
- 409 `already_counted`, 409 `not_open` (not open, or lapsed), 404, 400, 401/503.

**5. `PUT /recounts/<id>`** (new, admin): decide.
- Body `{"decision": "accept", "final_value": 19?, "dry_run": false, "confirm_finished_week": false}` or
  `{"decision": "keep"}`.
- Accept, one transaction, locks in this order: `Attempt FOR UPDATE`, `Recount FOR UPDATE`, `LiftingResult FOR UPDATE`.
  Refusals:
  - 409 `not_open`: status is not `open`.
  - 409 `lapsed`: `now() > decide_by`.
  - 409 `challenge_ended`: `Competition.end_date < now()`.
  - 409 `video_deleted`: `video_deleted_at` is set; the row also becomes `unverifiable` in the same transaction.
  - 409 `result_changed`: `processing_status <> 'completed'` or `report <> first_report` (jsonb equality).
  - 409 `count_first`: `own = false` and `reviewer_value IS NULL`.
  - For `own = true`: `reviewer_value` = `final_value` from the body, or the claim when absent; written now.
- Applied number: `applied = clamp(reviewer_value, min(machine_value, claimed_value), max(machine_value, claimed_value))`.
  If `applied = machine_value` the request is recorded as `kept` (status `kept`, `final_value = machine_value`) and the
  response says so; no report change.
- Finished 100 Club week: when the board is in consistency mode and the attempt's week (`week_of`,
  `BE/services/consistency.py:142-147`) is before the current week, and `confirm_finished_week` is not true, return
  409 `confirm_needed` with `board_effect`. `dry_run: true` always returns 200 with `board_effect` and writes nothing.
- `board_effect`: the athlete's row from `_leaderboard_payload(session, competition_id)` before the patch and after it,
  computed inside the transaction (patch, read, then roll back for a dry run).
- Patch (typed cast is required: `final_value` is NUMERIC and `to_jsonb` of a numeric writes `33.00`):
  ```sql
  UPDATE "LiftingResult"
  SET report = jsonb_set(
                 jsonb_set(report, '{total_reps}', to_jsonb(CAST(:applied AS integer))),
                 '{recount}', CAST(:recount_json AS jsonb))
  WHERE attempt_id = :attempt_id
  ```
  For a plank the inner path is `'{total_in_plank_s}'` and the cast `double precision`. `updated_at` is left
  unchanged, so it keeps meaning "when the engine stored this" (the second-engine eligibility rule reads it).
- Then `status = 'accepted'`, `final_value`, `decided_at = now()`, `updated_at = now()`; commit;
  `invalidate_champions_cache()` (`BE/routes/competition_routes.py:630-632`); `recount-decided` email.
- 200 `{"recount": {...}, "result": {"report": {...}}, "board_effect": {...}?}`.
- Keep: allowed when open and not lapsed (409 `not_open` / `lapsed` otherwise). Sets `kept`,
  `final_value = machine_value`, `decided_at`. No report change. `recount-decided` email. 200.
- 400 `bad_decision` / `bad_value`; 401/503; 404.

**6. `POST /recounts/<id>/revert`** (new, admin)
- Allowed when `status = 'accepted'` and `LiftingResult.report->'recount'->>'recount_id' = id` and the challenge has
  not ended. Same lock order.
- Sets `report = first_report` (exact restore; removes the `recount` key), `status = 'reverted'`, `reverted_at = now()`.
  Invalidates the champions cache.
- A reverted row no longer locks re-runs and does not free the slot.
- 200; 409 `not_accepted`, `result_changed`, `challenge_ended`; 401/503; 404.

**7. `POST /recounts/<id>/void`** (new, admin)
- Body `{"reason": "forged"}`. Allowed for any status except `accepted` (409 `revert_first`).
- Sets `void`, `void_reason`. Frees the slot and the lock; the athlete may ask again. 200.

**8. `POST /recounts/<id>/reopen`** (new, admin)
- Allowed once, only for a lapsed row, while `report = first_report` and the challenge has not ended:
  ```sql
  UPDATE "Recount" r
  SET decide_by = now() + interval '7 days', reopened_at = now(), updated_at = now()
  WHERE r.id = :id AND r.status = 'open' AND now() > r.decide_by AND r.reopened_at IS NULL
    AND EXISTS (SELECT 1 FROM "LiftingResult" lr
                WHERE lr.attempt_id = r.attempt_id AND lr.report = r.first_report)
    AND NOT EXISTS (SELECT 1 FROM "Attempt" a
                    JOIN "UserCompetition" uc ON uc.id = a.user_competition_id
                    JOIN "Competition" c ON c.id = uc.competition_id
                    WHERE a.id = r.attempt_id AND c.end_date < now())
  RETURNING r.id
  ```
  No row returned: 409 `not_reopenable`. A reopened row locks re-runs again. 200.

**9. `POST /jobs/recount/<recount_id>`** (new, Cloud Tasks, OIDC check copied from `BE/routes/jobs_routes.py:17-34`).
Section 5.9.

**Changed:**
- `queue_lifting_analysis` (`BE/routes/lifting_routes.py:20-75`) gets one check right after the Attempt lock
  (`:29-34`) and before any write:
  ```sql
  SELECT 1 FROM "Recount"
  WHERE attempt_id = :attempt_id
    AND ((status = 'open' AND now() <= decide_by) OR status = 'accepted')
  LIMIT 1
  ```
  A row returns `(None, None, "recount_locked")` without committing. Both callers roll back, so their earlier
  `Attempt` writes are undone (`BE/routes/lifting_routes.py:117-122`, `BE/routes/attempt_routes.py:260-269`), and answer
  409 `{"error": "recount", "recount_status": "open"|"accepted"}`. This includes the admin rotation override; to
  re-run a recounted attempt on purpose the admin reverts or voids first. Update the docstring outcome list (`:24-26`).
- `GET /competitions/<id>/leaderboard`: the board SQL (`BE/routes/competition_routes.py:432-458`) adds
  `lr.report->'recount' AS recount`, and the attempt dict (`:495-511`) adds `"recount": row['recount']`. `_prow`
  (`backend/tests/test_competition_routes.py:95-117`) gains `"recount": kw.get("recount")` in the same change.
- `GET /users/<id>/lifts` (`BE/routes/user_routes.py:123-142`) adds `lr.report->'recount' AS recount` to the row.
- `attempt_rep_score` (`BE/services/challenge_leaderboard.py:63-67`): `clean = min(clean, reps)` before the sloppy
  line. Same in `boardReps` (`FE/lib/cleanReps.ts:34-36`).
- Hide the Re-analyze buttons (`FE/pages/VideoPlayer.tsx:755-763,956-964`) while a recount is open and not lapsed, or
  accepted.

### 5.5 How each reader treats a changed score

| reader | effect of an accepted recount | change needed |
|---|---|---|
| Result page | number from `report`; mark from `recount` | new line, relabels (S13-S14) |
| Board (reps, time, weight) | reads the patched field (`competition_routes.py:440-447`) | expose `recount`, tag the row |
| 100 Club points | `attempt_lifts` (`consistency.py:150-160`); quota, met, points recomputed on read (`:265-284`) | none; finished week needs confirm |
| Situp credit | clean + half of the added reps; 222b1383 goes 24 to 27.5 (`N/refute-proposals.md:164-165,201`) | `min(clean, reps)` both sides |
| Weight board | scores the entered load (`competition_routes.py:426-431`), so rank does not move | sheet copy says so |
| Champions | never moves: accept, revert and reopen refuse once `end_date < now()`; cache invalidated on this instance, others lag up to 600 s (`:626-632`) | none |
| Achievements best hold | `MAX(total_in_plank_s)` (`achievement_routes.py:26`) follows the patch | none |
| Attempt history, profile history | `GET /users/<id>/lifts` (`user_routes.py:132-133`) follows the patch | `recount` column and mark |
| 100 Club upload row | per-attempt `GET /lifting/result` (`FE/pages/ChallengeDetail.tsx:108,183`) | chip in the status slot |

### 5.6 Edge cases

- **Video deleted, or opted into deletion:** the ask is stored as `unverifiable` (201), shown only to the owner, never
  applied. Accept also re-checks under the Attempt lock. Retention also nulls `Recount.reader_annotated_video_url`
  inside `delete_attempt_video` (next to the `LiftingResult` update at `BE/services/video_retention.py:208-220`); the
  prefix sweep lists and deletes everything under the attempt's canonical prefix (`_attempt_prefix` and
  `_sweep_prefix`, `BE/services/video_retention.py:47-52,117-120`), so it also removes `lifting/<attempt>/opinion2/`.
  That the prefix constant is `lifting/<uuid>/` is taken from `N/proposal-machine.md:30`, not opened here.
- **While analysis runs:** the ask answers 409 `not_ready`. The second engine job never touches `LiftingResult`.
- **Non-owner:** no link; a forged POST is possible and bounded as in 5.1; the admin can void it.
- **Racing requests:**
  - Two asks at once: the partial unique index lets one insert; the other gets 409 `already_asked`.
  - Ask against a re-run: both take the Attempt lock. If the re-run wins, the result is `queued` and the ask gets
    409 `not_ready`. If the ask wins, the re-run sees an open row and gets 409 `recount`.
  - Two admin decisions (two tabs): the `Recount FOR UPDATE` plus the `status = 'open'` check let one through; the
    other gets 409 `not_open`.
  - Accept against a late duplicate analysis job: the store-step guard (5.7).
  - Accept against video deletion: both take the Attempt lock; whichever is second sees the other's write.
  - Second engine finishing after a void or decision: the job writes only `reader_*` columns, with
    `WHERE id = :id AND status <> 'void'`.
- **Repeat until higher:** one non-void request per attempt, ever; the claim cannot be edited; a decision is final
  except for an admin revert; open and accepted requests lock re-runs; the tolerance gate stops nudges; the reviewer's
  number cannot pass the claim; the athlete cannot void. Uploading the clip again as a new attempt stays possible, as
  today, and that new attempt has its own single request.
- **Lapsed requests:** a request not decided by `decide_by` lapses. It releases the re-run lock, takes no decision,
  counts no more against the 3-open limit, and keeps the slot. The admin may reopen it once.

### 5.7 Store-step guard in the analysis job

In `_process_job` (`BE/integrations/lifting_processor.py:223`), at the store step, right after
`_video_deleted_locked` (`:282`), which already holds the Attempt lock: if the attempt has a row that is open and not
lapsed, or accepted (the same SQL as the queue check), commit, log `RECOUNT_LOCKED_SKIP result=<id> attempt=<id>`,
and return without writing `LiftingResult`, the Attempt status, or the auto lift type (`:289-328`). The failure path
gets the same check after its `_video_deleted_locked` (`:351`), so a duplicate that errors cannot flip an accepted
result to `failed` (`:356-363`). Put the check in one helper, `_recount_locked(session, attempt_id)`, used by both
places and by `queue_lifting_analysis`.

Why it is needed: the job door skips only `completed` rows and takes no lock (`BE/routes/jobs_routes.py:37-49`), so
two deliveries that both started before the first finished can both reach the store step. The second could land after
an accept.

### 5.8 Emails

Through the existing ledger (`BE/integrations/analysis_notify.py:109-125`) and the existing SMTP sender pattern, best
effort, never raising, skipped for `is_test` claimants and undeliverable addresses (`:44-61`, `:223-231`):
- `recount-ask` to `RECOUNT_ADMIN_EMAIL` when `claimant_is_admin` is false: "Jess asked for a recount of a Situp.
  Open: <short link to the result page>." The email carries no claimed number (blind rule).
- `recount-decided` to the athlete on accept or keep: "Your recount was checked: 12 now counts (first count 10)." or
  "... 10 stands."
- No acknowledgement email to the asker.
The ledger is one row per `(result_type, attempt_id)`, so after a void and a new request no second email of the same
type is sent. Accepted.

### 5.9 Second engine as evidence (behind a gate)

Built in the same run as the rest, switched on only if all three probes in section 7 (G1-G3) pass.

- **When a read is offered**, at ask time, all must hold: env `SECOND_READER_URL` is set; the lift type is Pushup,
  Situp, Plank or Squat (the only types with measurements, `N/proposal-machine.md:81`); the video is present and not
  opted into deletion; and either env `SECOND_READER_PRIMARY_UNTIL` is unset, or `LiftingResult.updated_at` is earlier
  than it. Otherwise `reader_status = 'not_offered'` with `reader_reason` (`disabled`, `lift_not_measured`,
  `video_unavailable`, `stored_after_primary_change`).
- Why the date rule: the reader was measured only against results stored by `00066`. The env is set to the switch time
  in the same step as any traffic move off `00066` (to `00075` or anything later), so newer results are never "read
  again" by the engine that stored them. This rule relies on a person setting the env; it is written into the engine
  deploy recipe (section 8). It replaces the machine proposal's live traffic check, which the review refuted
  (`N/refute-proposals.md:64-68`).
- **Dispatch:** add kind `recount` to `enqueue_analysis_job` (`BE/services/analysis_dispatch.py:34`), posting to
  `/jobs/recount/<recount_id>`. New module `BE/integrations/recount_reader.py`.
- **Request**, the shape the measurements used:
  - `video_url`: `Attempt.video_url`;
  - `attempt_id`: `"<attempt uuid>/opinion2"`, so the reader writes under `lifting/<uuid>/opinion2/` and never
    overwrites the first annotated video (`N/proposal-machine.md:27-31`);
  - `lift_type: "auto"` with `candidates = engine_candidates(<board lift types>)` when `first_report` has
    `lift_type_scores` (the first run was an Auto run); otherwise the normalised stored type, as
    `BE/integrations/lifting_processor.py:249-256` does;
  - `video_rotation` from `_stored_video_rotation` (`BE/integrations/lifting_processor.py:199-211`) when not None.
  - Token: the existing `_get_id_token()` (`BE/integrations/lifting_processor.py:49-53`, audience the main service
    URL). The Cloud Run service-to-service page says the audience stays the service URL even for a traffic tag
    (`N/judge.md:132-135`); G3 proves it.
- **Store:** `reader_value` (`total_reps` or `total_in_plank_s` from the reader's report), `reader_report`,
  `reader_annotated_video_url`, `reader_revision` (from env `SECOND_READER_REVISION`), `reader_request`,
  `reader_status = 'completed'`. It writes nothing else: no `LiftingResult`, no Attempt, no retention, no email, no
  cache invalidation.
- **Retries:** return 500 (Cloud Tasks retries) only on a connection error or timeout and while
  `X-CloudTasks-TaskRetryCount < 2`; otherwise store `failed` with `reader_error` and return 200.
- **Copy:** "Second engine counted N." plus "It can miss the same things." No agrees/disagrees word, no accuracy claim
  on the card. The admin row shows the same number with a link to the reader's video.
- **Off switch:** unset `SECOND_READER_URL`. The rest of the feature is unaffected.

## 6. Test plan

Gates before deploy: backend `PYTHON=venv/bin/python tools/run_ci_tests.sh`; frontend `npx tsc --noEmit` plus the
page tests, read through `node node_modules/jest/bin/jest.js --json --outputFile=<path>` (project rule) with
`--maxWorkers=4`; every changed page rendered in a browser (tsc misses scope bugs).

### 6.1 Backend, DB-free (registered in `backend/tools/run_ci_tests.sh`)

- New `tests/test_recount.py` (pure functions in a new `BE/services/recount.py`): metric from lift type; value
  validation; tolerance gate both sides (reps 25/26/27 refused, 28 passes; plank 79.1 vs 79.9 refused, 79.1 vs 80.1
  passes because the 10 s line is crossed); clamp (claim 12, machine 10: count 13 gives 12, 11 gives 11, 10 gives
  keep; claim below machine works the same way); lapse computed on read; the reveal rule for public, owner and admin
  views (claim hidden before the count for `own = false`, shown for `own = true`); `quiet_gaps` on a fixed list; the
  reader eligibility rule (env unset; date before and after; lift type outside the set); the reader request builder
  (Auto first report gives `auto` plus candidates; explicit first report gives the normalised type; rotation 0 and 90).
- `tests/test_challenge_leaderboard.py`: `min(clean, reps)` (30 clean, recount 28 gives 28, not 30); 222b1383 shape
  22 clean of 26 gives 24, of 33 gives 27.5.
- `tests/test_competition_routes.py`: `_prow` with `recount`; the attempt dict carries it through.
- `tests/test_lifting_routes.py`: `recount_locked` maps to 409 and rolls back on both callers (mocked session).

### 6.2 Backend, Postgres (`tests/test_recount_pg.py`, skipped unless `RECOUNT_PG_URL` is set)

Register it in `backend/tools/run_ci_tests.sh` next to the other Postgres suites (`:40,43`), so it runs wherever the
env is set. These cover the parts that live in SQL. They skip in CI like `test_video_retention_pg.py:22-23`, so the builder runs
them locally against a disposable Postgres (`docker run --rm -d -p 5434:5432 -e POSTGRES_PASSWORD=test postgres:15`)
and reports the pass count with **zero skips**. A run with skips counts as not run.
- Partial unique index: two inserts for one attempt fail; void the first, insert again succeeds.
- `queue_lifting_analysis` returns `recount_locked` for open and accepted rows, leaves `report` intact; returns
  normally for lapsed, kept, reverted, void and unverifiable rows.
- Both callers through Flask's test client: after the 409, `Attempt.video_rotation` and `Attempt.lift_type` are
  unchanged.
- Accept writes `total_reps` as a JSON integer: `jsonb_typeof(report->'total_reps') = 'number'` and
  `report->>'total_reps' = '33'`, not `'33.00'`; plank writes a JSON number with its decimal.
- Accept refusals: lapsed, ended challenge, deleted video (row becomes unverifiable), report changed, count missing.
- Finished-week confirm: 409 `confirm_needed` with `board_effect`; `dry_run` writes nothing (report byte-equal after).
- Revert restores `first_report` exactly (no `recount` key) and releases the lock.
- Reopen once only.
- Store-step guard: call `_process_job` with `requests.post` patched to return a different report, against a row with
  an accepted recount: `report` unchanged, Attempt untouched; the same for the failure path (patched to raise).
- Racing asks: two sessions insert at once; one 201, one 409.

### 6.3 Frontend page tests

New `FE/pages/__tests__/recount.pages.test.tsx` (patterns from `liftTypeLine.pages.test.tsx`; mock `../../config`,
stub `Layout`/`Navbar`, mock `getItem` for `userId` and `adminToken`): S1, S2, S3, the sheet and each S5 error, S6,
S7/S8 including polling stop, S9, S10 then S11 (claim absent from the DOM before the count), S12 confirm, S13 and S14
copy (including "Tom's own recount"), the "26 reps measured" relabels, S15-S18. Extend the TicketList tests for the
Recounts tab, and the AttemptHistory/LiftHistoryList tests for "recounted, was 26". `cleanReps` test for the `min`.

### 6.4 Mutation check for every guard

For each guard below, break it, run its test, see it fail, restore it. Verify each mutation by re-reading the file
(not by trusting the edit), and restore from an in-memory copy of the original, not `git checkout`, so uncommitted
work is not lost.

| guard | mutation | test that must fail |
|---|---|---|
| re-run lock | delete the `recount_locked` return | pg: queue returns `requeued` |
| caller rollback | remove `session.rollback()` on the new outcome | pg: rotation changed after 409 |
| one live row | index predicate `status <> 'void'` removed (plain index) | pg: insert after void |
| store-step guard | remove the helper call at the store step | pg: report overwritten |
| failure-path guard | remove it on the failure path | pg: status flipped to failed |
| typed cast | drop `CAST(... AS integer)` | pg: `'33.00'` |
| clamp | apply `reviewer_value` unclamped | unit: count 13 gives 13 |
| blind reveal | always include `claimed_value` | unit and page: claim visible before count |
| ended guard | skip the `end_date` check | pg: accept on ended board succeeds |
| lapse | skip the `decide_by` check | pg: accept after lapse succeeds |
| tolerance gate | widen to 0 | unit: 27 against 26 passes |
| owner check | skip the `user_id` comparison | route test: 403 becomes 201 |
| admin disclosure | hard-code `claimant_is_admin = false` | unit: "Tom's own recount" missing |
| `min(clean, reps)` | remove it on either side | unit: 30 instead of 28 |

## 7. Production proof

Goal: show on production that a wrong first count can be corrected and a right one kept, with marks, locks, blind
count and board movement, and never touch a real athlete's attempt. It proves the flow. It does not prove that a
person's recount is accurate.

**Gate for the second engine (before deploy; any failure: deploy without `SECOND_READER_URL`, name the failed probe
first in the reply):**
- G1: `gcloud run services describe bowling-service --region=us-east1` shows 100 % on `bowling-service-00066-duz`.
- G2: `gcloud run services update-traffic bowling-service --region=us-east1 --update-tags=opinion2=bowling-service-00075-xuq`,
  then re-read: the 100 % entry is unchanged and the four existing tags (`situpfix`, `recfix`, `scorefix`,
  `scoredbg`) are all still there.
- G3: mint a token for the backend's service account by impersonation,
  `gcloud auth print-identity-token --impersonate-service-account=toms-gym-service@toms-gym.iam.gserviceaccount.com --audiences=https://bowling-service-834341357827.us-east1.run.app`
  (account at `deploy.py:692`, audience at `deploy.py:683`). With it, `GET <opinion2 tag URL>/health` must return 200,
  where the tag URL is the one G2's re-read prints (expected
  `https://opinion2---bowling-service-quyiiugyoq-ue.a.run.app`). The same GET with no token must return 403 (the
  canary for the probe itself). If impersonation is refused, G3 has failed: leave the reader off and name it.

**Setup:**
- Canary user `recount-canary-2026-12-13@example.com`, `is_test = false`, so the board can be read (boards exclude
  `is_test`, `BE/routes/competition_routes.py:456`). Precedent: `docs/reference/auto-lift-type.md:43`.
- Practice board "Practice: Recount", consistency mode, lift types Situp, Pushup, Squat, Plank (so the Auto request
  shape equals the measured one), `end_date` a month ahead. **Never end it**: a non-test canary would appear on
  `/champions` (`BE/routes/competition_routes.py:649-651`). It is deleted in cleanup.
- Uploads through signed URL + finalize, `video_rotation: 90`, `delete_video_after_analysis: false` unless stated.
  Clips from `SE/clips/`:
  - A `tom-situp-222b1383.mp4`, `Auto`. Evidence: stored 26, 00075 26, truth 33 (`N/map-evidence.md:50`). Wrong.
  - B `tom-pushup-68e67542.mp4`, `Auto`. Evidence: 15 / 15 / 15 (`N/map-evidence.md:52`). Right.
  - C `tom-pushup-10727c6e.mp4`, `Auto`, only when G1-G3 passed. Evidence: 5 / 19 / 19 (`N/map-evidence.md:39`).
  - D `backend/tests/fixtures/test_video_plank_10s.mp4` (main tree), explicit `Plank`, `delete_video_after_analysis: true`.
- Emails, decided on purpose: A, B, C asks from the non-test canary send `recount-ask` to the real admin address, and
  decisions send `recount-decided` to the `example.com` address. Tell the owner before the run that up to 3 such emails
  will arrive. Each is checked by its ledger row, not by an inbox.

**Checks, each with the result that fails it:**
0. Preconditions: the canary is on the board's leaderboard (if hidden, stop: steps 2, 6, 7 could not fail). D reads
   `video_deleted: true`.
1. A reads `total_reps` 26 with 22 clean; B 15; C 5. Anything else: stop and report; the clip no longer stands for
   "wrong" or "right" on this engine.
2. Board baseline, canary's current-week `lifts`: 24 + 15 + 5 + 0 = **44** (39 without C). Only Situp is
   quality-scored (`QUALITY_SCORED_LIFT_TYPES`, `BE/services/challenge_leaderboard.py:32-34`), so pushups count raw
   reps; A's 24 is 22 clean + 0.5 x 4 (`N/refute-proposals.md:164-165`). C's stored report is 5 reps
   (`SE/prod/reports.json`, read for this doc). If the board shows a different number, use the number read here as the
   baseline and say so; the deltas in steps 7-11 are what must hold.
3. Owner check and tolerance: A ask with another `user_id` gives 403; B ask with 16 gives 422.
4. A ask 33 as owner: 201 `open`, visible in `GET /lifting/result/A?user_id=<canary>` within 5 s. Second ask: 409
   `already_asked`. `POST /lifting/analyze/A`: 409 `recount`. A 200 means the lock is broken: stop the proof there
   and report it (it only re-ran canary data). Board still 44.
5. Blind: `GET /lifting/result/A` without `user_id` has no `claimed_value`; `GET /recounts?status=open` with the token
   lists A without `claimed_value`; without the token 401. The A row's `quiet_gaps` include an interval starting near
   25.9 s. The `recount-ask` ledger row for A exists.
6. Second engine on A, when offered, read from the owner view (`?user_id=<canary>`; the public view hides it before
   the count): `reader.value` **26** (predicted: it reads the same as the first on this clip,
   `N/map-evidence.md:50`). C ask 19: `reader.value` **19 ± 1** (a 5 means the reader is not independent). If 100 %
   traffic has left `00066` by then, report the reader checks as not run, not as passed.
7. A: `POST /recounts/A/count {33}` then the claim is revealed; `PUT accept`: 200; `report.total_reps` **33** (JSON
   number), `report.recount.first_value` 26; board **47.5** (24 to 27.5). `PUT` again: 409 `not_open`.
8. B ask 20, count 15, accept: recorded as **kept** (the clamp lands on 15); report unchanged; board 47.5. This is the
   "agrees" case: the second opinion matches the first.
9. C: void (`reason: proof`), so its slot frees and it never changes the board; board 47.5.
10. D ask 10.0: 201 `unverifiable`; absent from the Open tab; accept: 409; board 47.5.
11. Revert A: board back to **44**, `report` equal to `first_report` (no `recount` key); a second revert gives 409
    `not_accepted`; `POST /lifting/analyze/A` is no longer refused for a recount reason, but do not call it (it would
    spend an engine run). Leave A reverted for cleanup.
12. Browser at 390x844 (Claude in Chrome, canary `userId` in localStorage; Playwright only if Chrome is unavailable,
    with `page.unrouteAll` first and a 1 s wait after the first navigation): S1, S4, S6, S8 (if offered), S13, S15,
    S16, S18 render on the matching pages; an anonymous tab shows the S13 public mark without the claim and no
    "Not right?" link; the admin tab shows S10 then S11 for a fresh ask on C (its slot is free after the void in step
    9; claim 19, then Keep, so the board stays 44 after the step 11 revert). 0 console errors. Numbers on screen equal
    the API's.
13. Cleanup, one transaction (section 5.3 order), `DELETE ... RETURNING id` with expected counts (Recount 5,
    LiftingResult 4, Attempt 4, UserCompetition 1, User 1, Competition 1, AnalysisNotification as listed before the
    delete). Then `gsutil rm` the four videos and `lifting/<A|B|C|D>/` recursively. Positive controls: list the objects
    before (must be non-empty) and after (must be empty); in the same DB connection read one known real attempt, to
    prove the query could return rows. Re-read Tom's real 222b1383 and 68e67542: still 26 and 15, no recount. Leave the
    `opinion2` tag in place while the reader is on.

Not provable in production: the ended-challenge guard and the finished-week confirm (would need ending a board or
waiting a week), the admin's own request path and its disclosure (the canary is not the admin), a real phone, the APK
(stale until rebuilt), and reviewer accuracy. The first three are covered by section 6.

## 8. Rollout and rollback

Rollout:
1. G1-G3 (section 7). Record which passed.
2. Backend deploy with `python3 deploy.py --backend-only --skip-iam`, adding to the env list at `deploy.py:674-694`:
   `RECOUNT_ADMIN_EMAIL=<owner email>`, and when G1-G3 passed `SECOND_READER_URL=https://opinion2---bowling-service-quyiiugyoq-ue.a.run.app`
   and `SECOND_READER_REVISION=bowling-service-00075-xuq`. `SECOND_READER_PRIMARY_UNTIL` stays unset. Migration 023 runs
   at startup; check the log line.
3. Frontend deploy with `python3 deploy.py --frontend-only --skip-iam`.
4. Production proof (section 7).
5. Docs in the same change: a new `docs/reference/second-opinion.md` (endpoints, statuses, cleanup, the env rule), one
   row in the CLAUDE.md reference table, the migration line updated to "latest: 023", the cleanup order in
   `docs/reference/100-club.md:75`, and one line in the engine deploy recipe: "Moving traffic off 00066: set
   `SECOND_READER_PRIMARY_UNTIL` on the backend in the same step."
6. The APK shows nothing new until it is rebuilt and published; not part of this run unless the owner asks.

Rollback:
- Frontend: route traffic to the previous revision; requests stay stored, nothing changes on boards.
- Second engine only: unset `SECOND_READER_URL`; optionally
  `gcloud run services update-traffic bowling-service --region=us-east1 --remove-tags=opinion2`.
- Backend: before rolling back, revert every accepted row (`POST /recounts/<id>/revert`), or in SQL
  `UPDATE "LiftingResult" lr SET report = r.first_report FROM "Recount" r WHERE r.attempt_id = lr.attempt_id AND r.status = 'accepted' RETURNING lr.attempt_id`.
  The table can stay; the older code ignores it. The older code has no re-run lock, so a re-run would otherwise erase
  an accepted number silently.

## 9. Owner decisions

Each default below is the designer's call, taken so the build can proceed. None is the owner's agreement.

1. **May a second opinion change a board score on its own?** Default (designer's call): no. It shows beside the first;
   only the admin token accepts. If "on its own": automatic adoption for second-engine reads only, never stated counts,
   and only after 10 out-of-sample disagreements with at most 1 worse (`N/proposal-machine.md:79`; today 2 and 0). If
   "the athlete may accept": needs a real identity, which the passwordless model does not have.
2. **May you decide requests on your own lifts?** Default (designer's call): yes, and the public mark says it is your
   own recount, with the second engine's number beside it when one exists. If no: build the peer path (emailed token,
   review page, admin token required to file in your name); your own requests then wait on Jess or Caleb.
3. **May the build write one tag (`opinion2` to `00075-xuq`, 0 % traffic) on the engine service today while the
   scorer-last5 run uses it?** Default (designer's call): yes, one tag write in G2, no IAM grant, no traffic change; on
   any probe failure the reader stays off. If no: ship without the reader; your 10727c6e case becomes typing 19 and
   accepting it with no measured number beside it.
4. **May an accepted recount move a finished 100 Club week (quota, streak, another athlete's bonus)?** Default
   (designer's call): yes while the challenge runs, after the before/after preview and a confirm; never after it ends.
   If no: accept is refused once the attempt's week has closed, and the row reads "noted, too late".
5. **Situp reps added by a recount: half credit or full?** Default (designer's call): half, because form cannot be
   judged from the clip (222b1383: 24 to 27.5). If full: a reviewed-clean count must be stored and both credit
   formulas change.
6. **Videos deleted after analysis cannot be recounted. Should deletion wait?** Default (designer's call): no; the
   claim is recorded as unverifiable and never applied; retention is untouched. If yes (for example 24 h): that changes
   the shipped delete-after-analysis promise and its email, as a separate change.
7. **Does kneeling count in a plank (09dcef4f)?** Default (designer's call): no rule in the feature; the reviewer times
   what they judge to be a plank. The answer changes the reviewer guidance line, whether Jess's 39.57 s could drop to
   16.3 s on review, and whether the second engine is 0 or 1 right-to-wrong on the truthed clips
   (`N/map-evidence.md:57,61`).
8. **Spend about 10 minutes recounting 6 truthed clips blind in the admin tab (including Jess's) before telling Jess
   and Caleb?** Default (designer's call): ship without it; the card makes no accuracy claim for a person's recount. If
   done and the result is poor: restrict accept to requests the second engine or the quiet-gap hint supports.
9. **Windows and limits:** request within 7 days of upload, decide within 7 days of the request, one live request per
   attempt, 3 open per athlete, 25 open overall. Default (designer's call): as listed; changing them is config.

## 10. Left to the builder

- The leaderboard row component that gets the `recounted` tag was not read; find where an athlete row renders its
  total and add the tag there, additive only.
- Whether the one-tap-record shared upload row has landed when this is built. If yes, the chip goes in that shared
  row's status slot; if no, in `ConsistencyHero.tsx:320-326`. Do not restructure either.
- Exact TypeScript names for the `recount` object in `FE/lib/api.ts`, and checking every caller of
  `getLiftingResult` still compiles with the optional `userId`.
- Cloud Tasks queue max-attempts, the reader's cold start, and whether `maxScale` applies per revision (not checked).
- Whether two deliveries of one lifting task really run at once in production (the guard assumes they can).
- The canary clips' bytes against the stored originals: precondition 1 catches a difference.
- Copy wording beyond the sketches, as long as it keeps: no agrees/confirmed wording for the second engine, no
  accuracy claim for a person's recount, the first count always visible beside a changed one.
- If the build runs long, cut in this order and name what was cut in the first line of the build reply: first the
  inline admin buttons on the result page (S9-S11 stay on the admin tab) and the emails (5.8); then marks beyond the
  result page (S21); then the second engine (5.9) as a whole. Never cut: the re-run lock and its exits, the apply
  guards, the blind count and clamp, the first-report snapshot with revert, and the store-step guard.

## What this doc did not check

- Nothing was built, run, rendered or typechecked. All code claims are source reads at `876ee60`; production may run
  different code.
- `N/map-backend.md` and `N/map-frontend.md` were not opened. `SE/truth.json` and `SE/prove-r2` were not re-read;
  accuracy numbers come from `N/map-evidence.md` and `N/refute-proposals.md` as cited.
- No production request was made by this doc's author; the engine traffic state is from `N/judge.md:202-205`.
- Not opened: the leaderboard row component, `FE/pages/AnalysisStatus.tsx` beyond the lines cited, the body of
  `rank_consistency` beyond the lines cited, `BE/routes/upload_routes.py` finalize handling, the one-tap-record
  `notes-design.md`.
- Human recount accuracy is unmeasured. Whether a service-account token is accepted on a tag URL is unproved until G3.

## 11. Corrections after the builder check (these override the sections above)

Source: `N/builder-check.md` (a fresh reader opened every cited file) and a live read at 2026-12-13 11:58 EST. Each
line is the lead's call, not the owner's agreement.

1. **Admin count skips the tolerance rule** (B2). `POST /recounts/<id>/count` applies the bad-value rules only (a
   number, not negative, sane upper bound). It does not apply the "must differ from the machine by more than the
   tolerance" rule that the athlete's request has. Proof step 8 (count 15 against machine 15, recorded as kept)
   depends on this.
2. **`GET /recounts` takes `attempt_id` as a filter** (B3), so the admin's inline view on the result page (S10, S11)
   can load the claim-hidden row for one attempt.
3. **The 100 Club upload row gets its data through `FE/components/challenge/clubBreakdown.ts`** (B4, D3, D4), which
   builds `ClubUpload` rows on the client. The `recounted` flag is carried through there; the chip is not wired to
   the attempt dict alone.
4. **Profile lift history shows no rep count for rep lifts** (D1): `FE/components/LiftHistoryList.tsx` renders hold
   time for planks and a grade pill for rep lifts. S21 there becomes a small "recounted" mark beside the existing
   payoff (and "was N s" for planks). Do not add a reps display to that list.
5. **No TicketList test file exists** (D2). Create one for the Recounts tab instead of extending one.
6. **Lift types** (B1): every rep lift with `total_reps` in its report and Plank (`total_in_plank_s`) may be asked
   about. `Auto` (not yet typed) and bowling may not. The second engine is offered only for Pushup, Situp, Plank and
   Squat, as section 5.9 says.
7. **Result GET needs `Competition.end_date`** (B6) joined in for `recount_eligible`.
8. **Copy** (B7): where the sketches say "Tom will check", use the name of the user whose email equals
   `RECOUNT_ADMIN_EMAIL`, falling back to "the owner".
9. **Emails** (B5): reuse the analysis-ready sender and ledger by passing subject and body in; do not build a second
   sender.
10. **Engine tags as read today**: `situpfix` (00064-fep), `recfix` (00066-duz, 100 %), `scorefix` (00075-xuq).
    `scoredbg` no longer exists. G2 therefore checks "the 100 % entry and every tag present before the write are
    unchanged", not a fixed list of four. G2 is the only write this feature makes to the engine service.
11. **`deploy.py` is edited by the backend builder**: `RECOUNT_ADMIN_EMAIL` always; `SECOND_READER_URL` and
    `SECOND_READER_REVISION` as committed constants only when G1-G3 passed. Values are not secrets. The deploy step
    confirms the env names on the new revision.
12. **Proof step 12 runs in a scripted headless Playwright session, never in the owner's Chrome.** It needs the
    canary's id and the admin token in localStorage, and writing those into the owner's real browser would replace
    his saved identity.
13. **Test ids** (fixed, used as bundle markers after deploy): `recount-entry` (the "Not right?" link),
    `recount-sheet`, `recount-mark` (the public mark), `recount-admin-row`.
14. **Merged before the build**: main-tree commits up to `f9033f9` (one-tap record). Section 10's second bullet
    applies: check whether the shared upload row has landed and put the chip in its status slot if so.

## 12. Revision: the second engine decides (this overrides everything above it, section 11 included)

The owner read the flow at 12:50 EST on 2026-12-13 and said: "I'd prefer a "2nd engine" or something so I don't need
to verify", then "I'm fine with the workflow otherwise". So one thing changes: who decides. The second engine takes
the reviewer's seat. Everything not named here stays as written and as built in the checkpoint commit `b2b6ee5`
(merged with the main tree at `7602812`).

Sections this overrides: the section 2 anti-goal "Change a score from the second engine on its own"; the blind rule
in 5.1; states S6 to S11 in 5.2; 5.8; "evidence only" in 5.9; the steps of section 7 named in 12.9; owner decisions
1, 2 and 4.

### 12.1 The rule

1. **Asking is unchanged.** The athlete states a count under the score. Same tolerance gate, one request per attempt,
   same limits, same re-run lock.
2. **When the second engine is offered** (5.9's conditions), its job decides when it finishes, with no person:
   - `applied` = the second engine's count held between the first count and the athlete's count (the clamp that
     exists for the admin path, with the second engine's count where the reviewer's count was). So a second opinion
     can only move a score toward what the athlete said, never past it and never the other way.
   - If `applied` differs from the first count by more than the request tolerance: **accept**, through the same
     function and the same guards the admin accept uses (request not lapsed, challenge not ended, video present,
     result unchanged since the request). `decided_by = 'second_engine'`, with the engine revision in the report's
     `recount` key.
   - Otherwise: **keep**, `decided_by = 'second_engine'`.
   - A finished 100 Club week is changed without a confirm while the challenge is running. Never after it has ended.
   - The decide step takes the same locks as the admin accept (Attempt row, then the Recount row, `status = 'open'`).
     A second delivery of the job finds the row decided and writes nothing more. If the admin decided first, or the
     row was voided, the job stores only the `reader_*` columns.
   - A response without a count is `failed`, never `completed` (run 1 finding F5).
3. **When the second engine fails, or an apply guard refuses:** nothing is applied, the request stays open, the
   athlete sees "Second engine couldn't read this video." It falls to the optional admin path and lapses after 7
   days like any open request.
4. **When the second engine is not offered** (switched off, a lift type with no measurements, a result stored after
   the primary engine changed): the request is stored as open, the athlete sees "No second engine for this one yet.
   <admin name> can check the video by <date>." It lapses the same way.

### 12.2 The admin path is optional

- Count, accept, keep, revert, void and reopen stay, as tools, never as a required step.
- The blind count is dropped. The admin sees the claim, the note and the second engine's count at once (S10 is
  removed; S11 is shown directly with an empty count field).
- Reopen is also allowed, once, on a row the second engine kept, so the admin can still correct a count the second
  engine missed. Revert works on a row the second engine accepted.
- The "own recount" disclosure applies only when the admin decides their own request by hand.

### 12.3 Emails

- `recount-ask` to the admin is sent only in cases 12.1.3 and 12.1.4, at the moment the request is known to have no
  engine decision. A request the second engine decides sends the admin nothing.
- `recount-decided` to the athlete is unchanged, worded for the engine: "Second engine counted 19: 19 now counts
  (first count 5)." or "Second engine counted 26: 26 stands."

### 12.4 Screens (replacing S4's last lines and S6 to S15 where they differ)

S4, the two lines under the note:
```
| A second engine counts it again. If |
| it counts closer to your number,    |
| that count is used, up to your      |
| number. One recount per video.      |
```
S6/S7, sent, engine running (owner view; the page keeps polling and changes without a reload):
```
| Recount requested · you said 19     |
| Second engine counting... about a   |
| minute. 5 counts until then.        |
```
S13, accepted by the engine (public):
```
| B   19 reps (recounted)         88% |
| Second engine counted 19            |
| (first count 5)                     |
| (Watch its video)                   |
```
When the clamp held the number at the athlete's count: "Second engine counted 21. 19 used, the count given (first
count 5)."

S15, kept by the engine (public): `Second engine counted 26. 26 stands.` Owner view adds "you said 33". Still no
"agrees" or "confirmed" wording.

### 12.5 Switching the second engine on

- `deploy.py` carries, as committed constants: `SECOND_READER_URL=https://opinion2---bowling-service-quyiiugyoq-ue.a.run.app`
  and `SECOND_READER_REVISION=bowling-service-00075-xuq`. The `opinion2` tag exists (written by run 1's gate, 0 %
  traffic). `SECOND_READER_PRIMARY_UNTIL` stays unset and its rule in 5.9 is unchanged.
- G3 as written cannot run from this laptop (impersonating the backend's service account is denied), so it never
  tested whether the backend's own token is accepted on the tag URL. The test is the first canary request in
  production (12.9 step C). A failure there applies nothing.

### 12.6 Run 1 review points to settle first

Notes in `N/run1/notes-review.md` and `N/run1/notes-qa.md`. Fix before anything else: R1/F1 (the result GET must
survive a missing `Recount` table, as the lock check already does). Then F2 (no video means not eligible), F5, R3,
R4 (no SQL text in a 500), R6, R7, R8, R9, R11, F3, F4, C1. R2 and R12 were settled by the merge at `7602812` (the
`recounted` chip now sits in the shared `UploadRow`).

### 12.7 What the owner should know (also goes in the reference doc)

- Coverage, from `N/refute-proposals.md:79-81`: on the 11 truthed clips the first count got wrong, the second engine
  returns the same number on 4, including all 3 of Jess's. Those requests end as "stands" unless the admin reopens.
- Lifespan: it is a second opinion only for results stored by a different, older revision. When `00075` or later
  takes the traffic, new uploads have no second engine until another one exists.
- The bar the design run set for automatic adoption (10 out-of-sample disagreements, at most 1 worse) is not met
  (2 and 0 today). Applying automatically is the owner's call; the clamp and the revert bound what a wrong second
  count can do.

### 12.8 Tests

Every rule in 12.1 gets a failing test first and a mutation check: clamp direction (engine above the claim, between,
equal to the first, below the first with a higher claim), tolerance, each apply guard on the engine path, the
duplicate job delivery, admin-decided-first, void while running, the no-count response, the email only in 12.1.3
and 12.1.4, reopen once after an engine keep, revert after an engine accept.

### 12.9 Production proof (replaces section 7 steps 4 to 12 where they differ; setup, steps 0 to 3 and step 13 stand)

The second engine is on, so clip C is always uploaded. Board baseline as section 7 step 2 (44 expected).
- **C (stored 5, 00075 19, truth 19): the step that can fail.** Ask 19 as the owner. With no admin call, within 10
  minutes: status accepted, `decided_by` second_engine, `report.total_reps` 19 ± 1 as a JSON number,
  `report.recount.first_value` 5, the board up by the same amount (58 expected), the public mark present. If the
  backend's call to the tag URL is refused, or the count comes back 5, **the feature the owner asked for is not
  delivered**: say so in the first line of the reply, with the error text, leave the code deployed (requests then
  fall to the optional admin path) and carry on with the steps that do not need the engine.
- **B (15 / 15 / 15):** ask 20: kept by the second engine, report unchanged, board unchanged.
- **A (26 / 26 / 33):** ask 33: kept by the second engine ("Second engine counted 26. 26 stands."), board unchanged.
  This is the known miss; record it as one.
- **D:** unverifiable, as before.
- **Locks:** a second ask on C: 409. `POST /lifting/analyze/C` after the accept: 409.
- **Emails:** the ledger has no `recount-ask` row for A, B or C (the engine decided each), and a `recount-decided`
  row for each. No email reaches the owner in this proof.
- **Admin override:** revert C (board back to 44). Reopen A once, count 33, accept (board + 3.5), second reopen
  refused, revert A. Leave everything reverted for cleanup.
- **Browser** (scripted headless Playwright, two contexts: one with only the canary's identity, one with the admin
  token): S1, S4 with the new copy, S6/S7 while the engine runs if it can be caught, S13 and S15 as written in 12.4,
  S16, S18; a context with no identity sees the public mark and no "Not right?" link; the admin tab lists the rows
  with the claim visible and no blind step. No console errors. Numbers on screen equal the API's.

## 13. Revision 2: on for every upload, no email to the owner (this overrides everything above it, section 12 included, wherever they differ)

The owner's words on 2026-12-13, after the first production deploy: "don't email me, don't hide not right for new uploads we want this feature on."

What changed since section 12 was written: at 19:30:30Z another run moved 100% of engine traffic from `bowling-service-00066-duz` to `bowling-service-00083-hes`. Commit `b565840` then set `SECOND_READER_PRIMARY_UNTIL`, so a request on any newer result skips the second engine and emails the owner. Both effects are now unwanted.

### 13.1 No email to the owner, on any path

- The `recount-ask` email is removed. No code path sends an email about a recount to the admin: not the ask route (`attempt_routes.py`, the `not_offered` / `failed` branch), not `_ask_admin` in `recount_reader.py`, not a lapse.
- Delete `notify_recount_ask` and its call sites, or leave no caller. Note the trap: `_send_recount_notice` treats a `None` recipient as "the athlete", so unsetting the env is not a fix.
- `RECOUNT_ADMIN_EMAIL` stays in `deploy.py`, used only for the `claimant_is_admin` flag.
- The athlete's `recount-decided` email stays (13.3 says when).

### 13.2 The cutoff is removed

- Remove `SECOND_READER_PRIMARY_UNTIL` from `deploy.py`, and remove the `stored_after_primary_change` branch (and `_parse_instant` if nothing else uses it) from `reader_offer`.
- The reader behind `SECOND_READER_URL` reads every eligible result, whichever engine stored it.
- Replace the test from `b565840` that pins the value with one that pins its absence from `deploy.py`, and one that shows a result stored now is offered.
- Sections 5.9 and 12.7 "lifespan" no longer describe the code. The second engine is changed by repointing the `opinion2` tag on the engine service (13.6), not by a backend rule.

### 13.3 Nothing waits for a person

Every request ends in a decided state. The outcomes, in the order the ask route checks them:

| Case | Outcome | Row | Athlete sees |
|---|---|---|---|
| Claim below the first count | `422 claim_below_first`, checked before anything is stored | none | In the sheet, before sending: "The second engine can only add what it finds. It can't lower a count." Send is disabled. |
| Video gone or to be deleted, or the lift is not one the engine measures | as today: `unverifiable` | stored, `unverifiable` | "We can't re-check this one. {first} stands." |
| Reader not switched on, or dispatch off, or the enqueue fails | closed at once | stored, `void`, `void_reason` names the cause | "We couldn't re-check this one right now. {first} stands. You can ask again." |
| Reader queued | the engine decides by rule 12.1 (with the lower-claim guard from run 2 unchanged) | `accepted` or `kept`, `decided_by='second_engine'` | as 12.4 |
| Reader fails after its retries, reports another lift, or returns a count that cannot be stored | closed | `void`, `void_reason` names the cause, `reader_error` kept | same line as the row above |
| Reader has not finished 30 minutes after the ask | closed as `void` (`reader_timeout`) the next time that attempt's result or recount is read, asked or listed | `void` | same line |

- A `void` row does not use up the athlete's one request (the partial unique index already excludes `void`) and holds no re-run lock. `unverifiable`, `accepted` and `kept` do use it up, as today.
- No row stays `open` waiting for the owner. The 7-day `decide_by` wait is gone for new rows; keep the column and set it to the 30-minute mark for a queued row.
- The `recount-decided` email to the athlete is sent on `accepted`, `kept`, and on a `void` that happens after the ask returned (reader failure or timeout), with the line the page shows. It is not sent when the ask itself returned the outcome.
- Test accounts (`User.is_test`) follow the same rules; they were only special for the removed email.

### 13.4 The Recounts tab

- Stays, for looking and for override on decided rows: revert, void, and reopen once after an engine keep (then the admin count and accept from 12.2). Nothing in it is required.
- The Open tab will normally be empty. Add a "Not checked" tab or filter listing `unverifiable` and `void` rows with their reason, newest first, so a pattern of failures can be seen without an email.
- New admin endpoint `POST /recounts/reread` (admin token): body `{since?: ISO, attempt_id?: uuid}`. It queues the reader again for rows that are `kept`, `decided_by='second_engine'`, whose `reader_revision` differs from the current `SECOND_READER_REVISION`, and whose video still exists. The new read is decided by rule 12.1 against the original first count and claim, so it can only move a count up toward the claim. It returns the row ids it queued. This is how requests answered by today's second engine get a second look when the engine behind the tag is replaced (13.6). It is idempotent: a row already re-read by the current revision is skipped.

### 13.5 Screens and copy

- Remove every athlete-facing line that says a person will look ("Tom will take a look", the admin-name copy from section 11, "waiting for a decision"). Replace with the lines in 13.3.
- While the reader runs: "Second engine is counting. About a minute." After the 15-minute poll cap from run 2: "Second engine hasn't finished yet. We'll email you the result."
- The entry `recount-entry` shows on every result that is eligible by lift type, new uploads included. It is not hidden by engine revision or by date.
- Test ids stay: `recount-entry`, `recount-sheet`, `recount-mark`, `recount-admin-row`.

### 13.6 Which engine is the second engine (goes in the reference doc as it stands)

- Today the `opinion2` tag points at `bowling-service-00075-xuq`. For results stored by `00066-duz` (before 2026-12-13T19:30:30Z) that is a newer counter: right on 17 of 22 truthed clips against 11.
- For results stored by `00083-hes` it is the same counting code about a dozen commits older. Measured on the 32 truthed rep clips in `docs/sessions/2026-12-13-scorer-last5/prove-r1.md` (main tree; 19 earlier clips plus 13 of the second person's): `00075` counted higher than `00083` on 0 of 32. Because a recount can only move a count up toward the claim, every rep request on a new upload is expected to end "stands" until the tag is repointed.
- **Planks are worse than a no-op and are switched off for the reader (13.9).** On `09dcef4f`, `00075` reads 40.57 s (board 4) against 38.99 s on `00083` (board 3); the truth with knees is 38.0 to 38.4 s, board 3. An accept there would bring back an error `00083` fixed.
- **A count that is too high has no remedy here.** A lower claim is refused (13.3), and the largest known errors on `00083` are overcounts (the second person's squats read 60 for 35). That is a limit of this feature, not a defect in the build.
- A separate run builds a counter that counts differently (the diagnosis in `docs/sessions/2026-12-13-scorer-last5/diag-situp.md` measured two: the trunk-lift signal and the lying-body tracker), scores it against the truth sets with the clamp applied, deploys it as a no-traffic revision and repoints `opinion2`. The backend then needs only the `SECOND_READER_REVISION` label updated and one call to `POST /recounts/reread`.
- `reader_revision` on each row must be the revision that actually answered. Take it from the engine's response if it names one; otherwise from `SECOND_READER_REVISION`.

### 13.7 Tests (each new guard mutation-checked, the mutation confirmed by re-reading the file)

- No path writes a `recount-ask` ledger row: ask with the reader off, dispatch off, enqueue failing, reader failing, wrong lift in the report, timeout. Mutation: restore one call site.
- A result stored now is offered to the reader. `deploy.py` has no `SECOND_READER_PRIMARY_UNTIL` and still has `RECOUNT_ADMIN_EMAIL`, `SECOND_READER_URL`, `SECOND_READER_REVISION`.
- Lower claim: 422, no row, no enqueue.
- Each transient failure ends `void`, releases the lock, and a second ask on the same attempt is accepted (pg test, because the unique index is the thing under test).
- Timeout closure happens on read and is idempotent.
- `POST /recounts/reread`: touches only engine-kept rows of another revision with a video; never lowers; skips a row already read by the current revision; needs the admin token.
- Frontend: the sheet's lower-number state, the three end lines, no "Tom" on any athlete screen (assert on the rendered text), the Not checked list.

### 13.8 Production proof (replaces 12.9 and section 7 steps 4 to 12; the setup in section 7 steps 0 to 3 and the cleanup step stand)

The first counts are whatever the live engine returns. Do not assume a number from this document: engine traffic belongs to another session and has moved once during this work.

1. Read and record the live traffic revision of `bowling-service`, the revision behind `opinion2`, and the backend's `SECOND_READER_*` env. If `SECOND_READER_PRIMARY_UNTIL` is still set, stop: the deploy did not take.
2. Canary user and practice board as section 7. Upload A (situp `222b1383`), B (pushup `68e67542`), C (pushup `10727c6e`) and D (a plank with delete-after-analysis on). Record each first count as returned, and that `recount-entry` shows on A, B and C in the browser.
3. **Token test, first.** Ask on B with claim = first count + 5. Within 10 minutes the row must have a reader value. That is the first time the backend has ever called the second engine. If the call is refused (401 or 403), the row must end `void` with no email; report "feature not delivered" as the headline and stop the reader steps. Otherwise check the outcome against rule 12.1 computed from the numbers actually returned (expected: kept, "Second engine counted N. N stands.").
4. **Accept, on a row this run made wrong.** Both engines now agree on fresh clips, so make the first count wrong by SQL on the canary's own `LiftingResult` for C only: set the stored count to 5 the way the report stores it (read the code first; a row this run created, never a real one). Confirm the page shows 5 and the board dropped. Ask 19. Expect: `accepted`, `decided_by='second_engine'`, applied = the reader's count clamped to 19, the count a JSON number, the board up by the same amount, `recount-mark` on the public page, one `recount-decided` ledger row to the canary address.
5. Keep: A, ask first count + 7. Expect kept, the "stands" line, no board change.
6. Lower claim: run this on B before step 3 (a 422 stores no row, so B stays usable). Expect `422 claim_below_first`, no row, no reader call.
7. D: `unverifiable`, no lock, no email.
8. Locks: a second ask on C is 409; `POST /lifting/analyze/<C>` is 409 while C is accepted.
9. Emails: `recount-ask` rows in the whole ledger table = 0, with the `recount-decided` rows from steps 3 to 5 as the proof the query can see recount rows. No email to the owner.
10. Optional override: revert C (count back to the SQL value), reopen A once, count, accept, second reopen refused, revert A.
11. `POST /recounts/reread` with the canary's A: expect an empty list (same revision), and 401 without the token.
12. Browser, headless, 390x844 and 1280x800: the sheet (including the lower-number state), the counting state, the three end lines, the public mark, the Recounts tab with the Not checked list. No "Tom" in any athlete screen text. Console errors listed.
13. Cleanup by exact ids in one transaction, as section 7. Bucket objects: list them as leftovers for the owner. A removal was refused by a safety check on 2026-12-13; do not retry it. The 9 objects from the first proof are listed in `notes-prove.md`.

Not covered by this proof, by design: a reader failure or timeout in production (pg tests only), and a second engine that disagrees with `00083` on a fresh clip (none exists until 13.6's separate run).

### 13.9 Which lifts the reader is trusted on (added after 13.1 to 13.8 were written; it overrides 13.2's "every eligible result" for the lifts it names)

- New env `SECOND_READER_LIFTS`, a comma list of lift types, set in `deploy.py` to `situp,pushup,squat`. `reader_offer` offers a result only when its lift type is in the list. Unset or empty means every lift the engine measures.
- A lift outside the list ends as the "lift is not one the engine measures" row of 13.3: `unverifiable`, "We can't re-check this one. {first} stands." So a plank request today is recorded and answered at once, with no reader call. The entry still shows on planks.
- Why a list and not a date: engine traffic belongs to other sessions and has moved once already during this work (a newer revision, `00087-raw`, was built the same afternoon). A date rule goes stale the moment it moves again.
- Tests: a plank is not offered with the list as deployed and is offered with the env unset; `deploy.py` carries the list. Mutation: drop the check.
- Production proof: D in 13.8 is already a plank. Add a plank with the video kept, ask first count + 15, and expect `unverifiable` with no reader call and no board change.


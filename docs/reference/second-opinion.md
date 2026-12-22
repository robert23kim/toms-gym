# Second opinion on a lift analysis

Design: `docs/superpowers/specs/2026-12-13-second-opinion-design.md` (sections 12 and 13 are the latest word). Session: `docs/sessions/2026-12-13-second-opinion/README.md`. Live 2026-12-13: backend `my-python-backend-00210-9dz`, frontend `my-frontend-00223-bv2` (code at `9c7b153`, branch `feat/second-opinion-2026-12-13`, merge `efc3026` is local and not pushed).

## What it does
An athlete who thinks a rep count is wrong types their own number under the score ("Not right? Count it yourself"). A second engine (Cloud Run `bowling-service`, reached through the `opinion2` tag) counts the same video again, and its count decides: the score moves only toward the athlete's number, never past it and never down. No person is in the loop and no email goes to the owner.

## Rules
- One recount per video. Allowed within 7 days of the upload, never on an ended challenge, never on an Auto-type attempt or bowling. The athlete must be the owner (`user_id` in the body; the passwordless model has no stronger identity).
- Claim within 1 rep of the first count: `422 within_tolerance`. Claim below the first count: `422 claim_below_first`, no row, no engine call. Planks need a claim over 1.0 s and a different 10 s bucket.
- Decision (rule 12.1): `applied = clamp(engine count, min(first, claim), max(first, claim))`. If `applied` differs from the first count by more than the tolerance the row is `accepted` and `report.total_reps` is rewritten as a JSON number with `report.recount` provenance (`by: second_engine`, `first_value`, `final_value`, `revision`). Otherwise it is `kept` ("Second engine counted N. N stands."). `decided_by = 'second_engine'` either way.
- Which lifts the engine is asked about: `SECOND_READER_LIFTS` in `deploy.py`, `situp;pushup;squat` (semicolons, because `deploy.py` joins env pairs with commas; the code splits on comma, semicolon or space). A plank (or any lift outside the list, or a deleted video) ends `unverifiable` at once: "We can't re-check this one. {first} stands." and uses up the one recount. The plank sheet says so before sending.
- Nothing waits for a person. Reader not switched on, dispatch off, enqueue failure, reader failure after retries, a different lift in the report, an unstorable count, or no answer within 30 minutes all end the row `void` with a `void_reason` ("We couldn't re-check this one right now. {first} stands. You can ask again."). A `void` row frees the slot and the re-run lock. The 30-minute closure runs when that attempt's result, ask or list is read; nothing sweeps in the background.
- While a row is queued, or `accepted`, `POST /lifting/analyze/<id>` answers `409 recount`. An `unverifiable` row holds no lock.
- A finished 100 Club week is changed while the challenge runs, never after it ended (the admin path asks for `confirm_finished_week`; the engine path does not).
- Situp reps added by a recount are scored by the existing form rule (clean full, sloppy half); owner decision 5 was taken at that default.
- Emails: only `recount-decided` to the athlete (on accepted, kept, and a `void` that happens after the ask returned). `recount-ask` was removed; no code path emails the owner about a recount. `RECOUNT_ADMIN_EMAIL` is used only for the `claimant_is_admin` flag. An admin reopen followed by an accept deletes and rewrites the athlete's `recount-decided` ledger row, so the athlete gets a second email (seen once in prod, to the canary).
- Admin tools stay, none required: count, accept/keep (`PUT`), revert (on `accepted`, restores `first_report` exactly), void, reopen (once, also after an engine `kept`), and `POST /recounts/reread`.

## Data model
Migration 023 (inline in `app.py`, `Recount 023 migration complete` in the log; no schema change in revision 2): table `"Recount"` with the claim, `machine_value`, `first_report` (JSONB snapshot), `status` (`open|accepted|kept|unverifiable|reverted|void`), `decided_by`, `decide_by` (30 minutes for a queued row), `void_reason`, and the `reader_*` columns (`status`, `reason`, `revision`, `request`, `value`, `report`, `annotated_video_url`, `tries`, `error`). The partial unique index `uq_recount_live_attempt` (`WHERE status <> 'void'`) is what limits an attempt to one live row. `reader_revision` is the engine's own `revision` if the response names one, else the `SECOND_READER_REVISION` label (the engine sends none today, so it is always the label).

## Endpoints
- `POST /attempts/<id>/recount` `{user_id, value, note?}`: 201 (row `open`/queued, or `unverifiable`, or `void` with its reason); 400 `user_id_required` / `bad_value`; 403 `not_owner`; 404 `not_found`; 409 `not_ready` / `challenge_ended` / `too_late` / `already_asked`; 422 `within_tolerance` / `claim_below_first`; 429 `rate_limited`; 503 `not_configured`.
- `GET /lifting/result/<id>[?user_id=]`: adds `recount`, and in the owner view `recount_eligible`, `recount_engine`, `recount_unverifiable` (owner view only; absent without the owner's `user_id`). A missing `Recount` table does not break the read.
- `POST /jobs/recount/<id>`: Cloud Tasks callback (OIDC), runs the reader; 500 only for a transient engine error.
- Admin, `X-Admin-Token` (401 without, 503 if unset): `GET /recounts?status=open|decided|not_checked|all`, `POST /recounts/<id>/count`, `PUT /recounts/<id>` (`accept` with `dry_run`/`confirm_finished_week`, or `keep`), `POST /recounts/<id>/revert`, `/void`, `/reopen` (409 `not_reopenable`), `POST /recounts/reread` `{since?, attempt_id?}` (re-queues engine-kept rows whose `reader_revision` differs from the current label and whose video exists; idempotent; returns `{queued, enqueue_failed}`).
- Changed: the leaderboard and `GET /users/<id>/lifts` carry `report.recount`; `attempt_rep_score` caps clean reps at the count; Re-analyze is hidden while a recount is queued or accepted.
- Failed `create_competition` now returns `{"error": "server_error"}`, not the database error text (85a60c1).

## Backend files
`toms_gym/services/recount.py` (rules, eligibility, clamp, `recount_unverifiable`), `toms_gym/integrations/recount_reader.py` (offer, dispatch, `run_reader`, decide, reread, timeout closure), `toms_gym/routes/recount_routes.py` (admin), `toms_gym/routes/attempt_routes.py` (`ask_recount`), `toms_gym/routes/lifting_routes.py` (result fields, re-run lock), `toms_gym/routes/jobs_routes.py`, `toms_gym/integrations/analysis_notify.py` (`recount-decided` only), `deploy.py` (`RECOUNT_ADMIN_EMAIL`, `SECOND_READER_URL`, `SECOND_READER_REVISION`, `SECOND_READER_LIFTS`; `SECOND_READER_PRIMARY_UNTIL` is gone and a test pins its absence).

## Frontend files
`lib/recount.ts` (state and copy), `components/recount/RecountLine.tsx` (entry and marks), `RecountSheet.tsx`, `RecountsPanel.tsx` (Recounts tab with the Not checked list), `RecountAdminRow.tsx`, `lib/api.ts`, `lib/types.ts`, `pages/AnalysisStatus.tsx`, `pages/VideoPlayer.tsx`, the `recounted` chip in the shared upload row and the profile history, fixtures in `__fixtures__/recount.ts`. Test ids: `recount-entry`, `recount-sheet`, `recount-mark`, `recount-admin-row`, `recount-video-note`, `recount-row-tag`, `recount-history-mark`, `recount-find-profile`. No athlete screen names a person.

## Tests at ship (9c7b153 / efc3026)
- Backend gate `PYTHON=... tools/run_ci_tests.sh`: 943 passed, 115 skipped, 8 deselected, 0 failed. `tests/test_recount.py` is DB-free; `tests/test_recount_pg.py` is skipped unless `RECOUNT_PG_URL` points at a throwaway Postgres. Both files run together in 248 passed on a local `postgres:15` (fix round, before the last two backend commits' final gate; d67a36d added the last pg test). The gate itself skips the pg suite.
- Types: `npx tsc -p tsconfig.app.json --noEmit` 43 errors, the same set as the rebase baseline (compare with line numbers stripped and sorted; a raw diff differs).
- Jest `--maxWorkers=4`: 1527 tests, 151 suites, 0 failed.
- Guard mutation checks are recorded in the session folder (`mutation-*.tsv`, `mutate-*`); the docs stage did not re-run them.

## Production
- Backend `my-python-backend-00210-9dz` (image `sha256:621d2279...`), frontend `my-frontend-00223-bv2`. Engine `bowling-service` is not touched by this feature: 100% on `00083-hes` at proof time, `opinion2` tag (written by the design run's gate) points at `bowling-service-00075-xuq` at 0% traffic.
- Rollback to the brand deploy, before any of this feature (recount screens and the ask route go away; this run's own revision 1 was `00209-797` / `00222-mdl`): `gcloud run services update-traffic my-python-backend --region=us-east1 --to-revisions=my-python-backend-00208-jc5=100` and `gcloud run services update-traffic my-frontend --region=us-east1 --to-revisions=my-frontend-00221-rv4=100`. One step back (revision 1 code without the three fix commits): `my-python-backend-00209-797` and `my-frontend-00222-mdl`. The `Recount` table is additive and stays.
- Turn the reader off without a rollback: `gcloud run services update my-python-backend --region=us-east1 --update-env-vars SECOND_READER_URL=` and change `deploy.py` so the next deploy does not revert it. Asks then end `void` ("couldn't re-check") at once. Change which engine counts by repointing the `opinion2` tag on `bowling-service`, update `SECOND_READER_REVISION`, then `POST /recounts/reread`.
- Warning: `feat/see-you-at-toms` (663b5fe) contains revision 2's `90c6fe1` but not `d67a36d`, `85a60c1`, `9c7b153`. A deploy from that branch silently reverts those fixes. The APK was not rebuilt: the brand session's APK (a8878e6, 16:30 EST) still has the pre-revision-2 recount screens.

## What the production proof covered (2026-12-13, `notes-prove-2.md`, skeptic pass `notes-refute-2.md`: 0 of 17 claims refuted)
- Live config and the bundle: no `SECOND_READER_PRIMARY_UNTIL`, the three `SECOND_READER_*` values, new copy served, old copy absent.
- A canary user on a practice board, five uploads (pushup C, pushup B, situp A, plank D with delete-after-analysis, plank E kept).
- Refusals: a non-owner 403, within tolerance 422, claim below first 422 `claim_below_first`; no row stored, no engine call.
- **Token test**: the backend's own token was accepted on the `opinion2` URL (200 from `00075-xuq`, 35 s). B, claim 20, first 15: engine read 15, kept.
- **Accept**: C's stored count was set to 5 by SQL on the canary's own row, claim 19; the engine read 19 and accepted 5 -> 19 with `decided_by second_engine` 29 s after the ask, no `/recounts` admin call in the window, board 44 -> 58.
- Keep: A, claim 33, engine read 26, stands, board unchanged. D (video deleted) and E (plank, video kept) ended `unverifiable` with no engine call. Second ask on C 409 `already_asked`; re-run of C 409 `recount`; re-run of the `unverifiable` plank E allowed (200).
- Emails: `recount-ask` rows in the whole ledger 0, nothing of any type to the admin address, `recount-decided` rows to the canary only.
- Admin override: revert, reopen once after an engine keep (second reopen 409), accept 33 (board 47.5), revert; `POST /recounts/reread` 401 without token, empty list on the current revision, and one row queued after a label change on a canary row, idempotent.
- Browser (headless, 390x844 and 1280x800, 35 athlete page loads): sheet states, counting then accepted without a reload, the marks, the Recounts tab with Not checked; 0 console errors, 0 non-possessive "Tom" in athlete text.
- Real athletes untouched: md5 over all 215 `LiftingResult` reports equal before and after; Recount table 0 rows after cleanup.

## What it did NOT cover
- **No fresh clip has ever been accepted in production.** On unedited clips both engines read the same number (B 15, A 26). The accept on C was made possible by this run's SQL setting the first count to 5.
- **No squat ask was made**, in either round (the only squat clips on disk belong to another athlete). `squat` is in `SECOND_READER_LIFTS`; that a squat ask is queued is unproven.
- A reader failure or timeout in production, and the 15-minute "hasn't finished yet" and void lines on a rendered page (every read finished in 29 to 83 s). Covered by pg tests only.
- A second engine that disagrees with `00083` on a fresh clip (none exists), and a count that is too high (a lower claim is refused; there is no remedy here).
- The owner asking on his own lift (the `recount-decided` mail would go to him); the ended-challenge and finished-week rules in production; email delivery (ledger rows only, no inbox read); the Decided tab filter (it returned the same rows as All); a `void` row in the Not checked list (unverifiable rows only).
- A real phone and the Android APK (not rebuilt).
- Image digest against the commit (services deploy `:latest`); the canary's JSON type, board numbers and pages could not be re-read by the skeptic after cleanup (prover's files and screenshots only).
- Refuted or unverified, by name: the design doc's "board 44 expected" assumed C = 5 (it read 58); the doc says `SECOND_READER_LIFTS` is a comma list, the deploy uses semicolons; the design's "no second email of the same type" is not true after a reopen and accept.

## Cleanup recipe
One transaction, every step `DELETE ... RETURNING id`, ids asserted first (canary email, `is_test` false, board name, the exact attempt ids): `Recount` (`WHERE attempt_id IN (...)`), `AnalysisNotification` (holds `recount-decided`; no FK), `ShortLink` (target URL contains an attempt id), `LiftingResult`, `Attempt`, `UserCompetition`, `User`, then the practice `Competition`. Verify with a sweep of every table for the ids, with a real id as control. Then remove the original video and `lifting/<attempt>/` (which includes `lifting/<attempt>/opinion2/`) from the bucket.
**Bucket objects were not removed**: a removal was refused by a safety check on 2026-12-13, so 45 canary objects remain in `gs://jtr-lift-u-4ever-cool-bucket` (18 from the last proof listed in `notes-prove-2.md`, 18 from round 1 in `notes-prove.md`, 9 from the first proof in `notes-prove-earlier-00205.md`). They are copies of the owner's real clips. The owner decides how to remove them.

## Open follow-ups and owner decisions taken by default
- The owner's words settled three things: the second engine decides (design decision 1), no email to the owner, and on for every upload. Every other decision in design section 9 was the designer's default, not agreed by the owner: decision 2 (own lifts), 4 (finished 100 Club week moves), 3 (one `opinion2` tag write, done), 5 (situp half credit), 6 (a deleted video is recorded unverifiable, deletion does not wait), 7 (no kneeling rule for planks), 8 (no blind recount of truthed clips), 9 (7-day window, 3 open per athlete, 25 overall; now mostly moot since rows are decided at once).
- The second engine is `00075-xuq`, about a dozen commits older than the primary `00083-hes`. It counted higher on 0 of 32 truthed clips, so rep requests on new uploads mostly end "stands" until the `opinion2` tag is repointed at a counter that counts differently (separate run). On the 11 truthed clips the first count got wrong, the old second engine returned the same number on 4.
- The automatic-adoption bar the design run set (10 out-of-sample disagreements, at most 1 worse) was not met (2 and 0). The clamp and revert bound what a wrong engine count can do.
- Deferred review findings (notes-fix-1, notes-fix-2): m3 (the `RECOUNT_ADMIN_EMAIL` gate and the 503 `not_configured` state), m4 (owner asking on his own lift gets the decided email), m6 (frontend hides the entry for lifts never measured, such as Bench), m7 and D4 (`reader_revision` is the label because the engine sends none), m9 (the owner check by body `user_id` predates this feature), C3 and C4 (envelope keys), QA3-4 (a uuid check on `GET /lifting/result` broke 6 tests and was reverted), D3 (a bad competition `status` still 500s instead of 400; only the body was fixed).
- P4: an admin reopen then accept re-sends `recount-decided`; decide whether to keep.
- Timeout closure and lost-re-read release run only on read, ask or list.
- Merge the three fix commits into `feat/see-you-at-toms` before it deploys; push `efc3026`; rebuild the APK; ask a squat in production once a squat clip of the owner's exists.

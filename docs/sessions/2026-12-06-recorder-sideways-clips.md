# Tom's and Jess's recorder uploads checked, sideways-clip fix deployed — 2026-12-06

Raw notes, truth tables, scripts and evidence: `2026-12-06-tom-jess-uploads/`. Reference: `docs/reference/recorder-video-rotation.md`.

## What this was
Tom asked for a dynamic workflow to check the day's uploads from him and Jess and fix them, suspecting the new in-app recorder; mid-run he added that Jess's situps were counted as squats. Seven uploads, all from the recorder. Two blind frame counters set the truth for the six that still had a video; the workflow (`wf_9008689c-1e8`, 11 agents) made no prod write, and the deploy and repair were done inline afterwards.

## Per upload (truth = two blind frame counts, reconciled)
| Attempt | Who | Stored before | Truth | Outcome |
|---|---|---|---|---|
| `51d98a80` pushup | Tom | 10 | 29 | **Repaired: 28.** Sideways picture; re-analysed with a 90 degree turn |
| `192f142f` situp | Tom | 39 | 39 | Correct, left alone |
| `050d27e1` plank | Tom | 103.9 s | 105.0 s | Correct, left alone |
| `4b1051dc` squat | Jess | 10 | 12 | Wrong, not repairable: 4 of the 10 are phantoms and the pose loses her standing (head out of frame, backlit) |
| `09dcef4f` plank | Jess | 39.6 s | 16.3 s on toes, 38.4 s with the kneeling part | Open: no rule says whether a kneeling plank counts |
| `4c12887b` "situp" | Jess | 4 situps | 5 pushups | Open: wrong exercise from a 0.17-confidence guess |
| `b3217061` "squat" | Jess | 42 squats | situps per Tom, count unknown | Open: video deleted by her delete-after-analysis option |

The Jess account is `animalpryncess`; that it is Jess is inferred (same room, minutes after Tom), not confirmed.

## What changed
- **Engine**: `bowling-service-00066-duz` at 100 %, rollback `00064-fep`. Image `gcr.io/toms-gym/bowling-service:recorder-28a5e13` (digest `sha256:01bb82c4…f224ec4f`). Branch `fix/recorder-clips-2026-12-06` at `28a5e13` on top of `350690f`, worktree `~/code/bowling-app/recorder-fix-engine`, **not pushed**. `/analyze-lift` honours `video_rotation`.
- **Backend** `my-python-backend-00202-rlh`: migration 022 `Attempt.video_rotation`, stored at finalize, sent to the engine, admin override on `POST /lifting/analyze/<id>`.
- **Frontend** `my-frontend-00214-hbt`: the recorder reads gravity during a take and sends `video_rotation`. Browser path unchanged.
- **APK** `gs://jtr-lift-u-4ever-cool-bucket/apk/tomsgym-debug-20261206-193347.apk`, install link `https://my-python-backend-quyiiugyoq-ue.a.run.app/s/nk5Nft` (7 days). A test build until the phone check below passes.
- **Rollbacks**: engine `bowling-service-00064-fep`, backend `my-python-backend-00201-sjf`, frontend `my-frontend-00213-2jj`. The engine's live revision carries the tag `recfix` and `00064-fep` still carries `situpfix` (both harmless; `gcloud run services update-traffic bowling-service --remove-tags recfix,situpfix`).
- **Board**: only Tom's week-5 Pushup 107 -> 125 and lifts 312 -> 330 moved. Caleb's Pushup is 126, so the provisional Pushup lead did not move; the count is 28 against a frame count of 29.
- **Commits** on `feat/delete-video-after-analysis` after `adb919f`, not pushed: `23fd772`, `fae5b8f`, `426991e`, `5d78d1d`, `9f03b6e`, `a657d25`, `4f8a318`, `78b3e93`, plus the docs commit.

## What we learned
- The recorder was guilty of one clip of seven. Sideways pixels make the pushup analysis pick the front view and drop reps whose arm keypoints are under confidence; situps and planks survive sideways and read slightly worse upright.
- The engine cannot recover orientation from pixels (0 of 6): a person lying down, turned 90 degrees, looks like a person standing.
- Jess's errors are a low-confidence automatic lift type being credited (0.17 and 0.26 against the app's own 0.6 confirm threshold) and framing, not the recorder.
- Delete-after-analysis removes the video in the same instant as the result, so a wrong automatic lift type on such an upload can never be re-analysed.
- The laptop does not reproduce prod's counts (pushup 8 against 10, three of four situp clips differ). The fix was accepted on a no-traffic tagged revision of the prod service, not on laptop numbers.
- `test_live_club_board_cuts_pending_on_naive_analysis_timestamps` failed for the first hour of every UTC week; fixed.
- The disk was at 599 MiB free: Docker will not start and the emulator refused to boot until 1.5 GB of this session's re-creatable rendered videos were removed (`derived-videos-removed.txt`).
- A shell hook reads the body of a heredoc: a notes file that mentions the unit-test runner by name is denied as an uncapped test run. Write such files with the file tool.

## Still broken / next steps
1. **Decision needed (Tom): `b3217061`.** Relabel to Situp and credit the stand-in (the board would give 30, Jess 58.5 -> 46.5), void it and have Jess redo the set, or ask Jess her count. 42 is the squat counter's number and is not a situp count (on real situp sets a forced squat analysis gave 18 for 39 and 59 for 33). SQL is in `judge.md` and `trace-app.md`.
2. **Decision needed (Tom): `4c12887b`.** Change it to Pushup on Jess's behalf (`POST /attempts/<id>/lift-type`)? The count would come out near 5, but only one of the engine's five is a real rep.
3. **Decision needed (Tom): does a kneeling plank count?** `09dcef4f` is credited 39.6 s; 16.3 s were on toes.
4. **Phone check before Jess gets the APK**, auto-rotate off, reading `VIDEO_ROTATION_STORED attempt=<id> cw=<n>` and the annotated video after each take: front upright 0; front, left edge on the floor 90; front, right edge 270; back, left edge 270; flat, no line; one take with auto-rotate on. An upside-down annotated video means only `rotationFromGravity` needs changing.
5. A low-confidence automatic lift type is still written and credited, and delete-after-analysis still deletes at once. Not touched.
6. Phones on the older APK keep recording sideways with no value; each such clip needs the override by hand.
7. Upright is slightly worse than sideways for situps and planks on the two clips measured (39 -> 38, 103.9 -> 101.4 s). New takes from the new APK will be analysed upright.
8. The engine branch is not pushed, so prod runs a commit that exists only on this laptop. The app branch's commits since `adb919f` are not pushed either.
9. The disk has about 2 GB free.

## Verification
- **Truth**: two blind counters over six clips; the judge settled disagreements from frames.
- **Engine on prod's host**, tagged revision before traffic moved: `51d98a80` with 90 -> 28, without -> 10; camera-app `18f0a756` -> 23 and `f911dfa8` -> 32, both equal to prod. Annotated proof video 1280x720, skeleton on Tom. The 19 throwaway objects were deleted; env, 8 cpu / 8Gi / 880 s / concurrency 1 re-read after the shift.
- **Repair**: override 200, logs `VIDEO_ROTATION_OVERRIDE` -> backend `VIDEO_ROTATION cw=90` -> engine rev 00066; stored 28; exactly one row has a rotation; board diff as above.
- **SQL**: the override UPDATE dry-run on prod hit 1 row and was rolled back; migration log line `022 migration complete`. No local Postgres ran.
- **Live pages**, headless Chromium 390x844, writes intercepted: player and status pages read 28, no page errors, footer `v2026-12-07 00:23 UTC`.
- **APK**, emulator AVD `t36`, injected gravity: records, uploads, sends 90 / 0 / 270 / nothing as coded.
- **Gates**: backend 684 passed, 18 skipped; frontend unit suite 1122 of 1122; engine 394 passed, 4 skipped. The three guards the verifier found hollow were fixed and each seen failing with its line broken.
- **Ordinary uploads on the new engine**: Tom's situp clip, automatic lift type, no rotation, on rev 00066 under a throwaway id: situp 39 at 0.806 with the same scores prod stored. Throwaway output deleted.
- **Browser path** on `00214-hbt`, headless Chrome with a fake camera (`prove-browser-unchanged.mjs`, 8 of 9): Record now is still the capture input, the camera is never requested, and an intercepted browser upload's finalize body has the same seven keys as before, no `video_rotation`. The ninth check (home record row) has nothing to read for this account, as on 2026-12-05.
- **Finalize INSERT with a rotation**: dry-run on prod with rollback returned the row with 270; 0 rows left behind.
- **Since the deploy** (00:18Z to 01:19Z, re-read when this log was saved): no 5xx and no error-level log on the three services, and no real upload yet. The first real upload through backend `00202` is still to come. Board at 01:19Z: Caleb 1275 (Pushup 126), Tom 1100 (Pushup 125, lifts 330), Jess 58.5 (Squat 52, Situp 3.5, Plank 3); engine `00066-duz` at 100 %.
- **Not verified**: anything on a real phone; the Original tab still plays the sideways file; what the app shows when the engine detects no lift type on a turned take.

## Retro (workflow `wf_9008689c-1e8`: 11 agents, about 3 hours, 2.25 M reported tokens)
- **Worked**: blind truth before any engine number. It overturned the lead's own hypothesis: the sideways picture explained one clip, not seven, and two "bad-looking" results were correct. The judge refuted 10 of 14 claims. The verifier's mutation pass found three hollow guards after a full fix pass and a recheck.
- **Did not work**: the disk filled mid-run. The trace agent lost its notes file (recovered from the journal), the second engine pass finished 1 of 27 end-to-end runs, and the emulator would not boot afterwards. The run stored about 1.9 GB of rendered video in the notes folder.
- **Did not work**: the laptop never reproduced prod's counts, so every engine number in the run was a laptop number. The reproduce gate should have been a no-traffic tagged revision from the start, gated in pre-flight.
- **Did not work**: the run ended not-ready after its one recheck, on test-only gaps the lead closed in minutes. A second pass that may only add tests would have been cheaper as a lead step than as two more agents.
- **Change next time**: check free disk in pre-flight and have agents delete rendered videos once the numbers are extracted; brief the Write tool as the fallback when Bash fails; do the prod-host reproduce before the fix phase.

# Refute, 2026-11-27 (read-only against prod; frontend my-frontend-00209-6rt)

Headline: the front lens is not shown on any surface (only the attribute is). In the APK, "Record now" does not open a camera at all. The web auto-upload on capture holds for an injected file against faked backend responses.

## Verdicts
| id | holds | why |
|---|---|---|
| P1 | yes, with caveats | I reran the prover's script from the scratchpad with an extra library-only session: 32 checks, 0 failed. The "Record now" path sends signed-url, PUT, finalize, analyze with no click. Library picks send nothing. Caveats: the file was injected with setInputFiles; backend and GCS were faked; email came from a seeded `localStorage.userEmail`. |
| P2 | yes (attribute only) | The bundle served by prod has `capture:"user"` in exactly 2 places: the ChallengeDetail `#challenge-video-camera` and the Home `${d}-record` video input. `capture:"environment"` appears 3 times, all image/*: golf, the bowling sheet, and the Home bowling-sheet photo row. The Home row only renders when the GET is patched. Nobody sees it with live data today. |
| P3a | no | Agrees with the prover's "failed". The logcat evidence file shows `AppsFilter ... -> com.android.camera2 BLOCKED`, then the Capacitor fallback, then GET_CONTENT. The manifest has 0 `<queries>` at targetSdk 35. I did not rerun this. |
| P3b | no | Agrees with "failed / never fired". There was no VIDEO_CAPTURE START. The extras exist only in `FrontCameraHints.java`. |
| P3c | no | Agrees with "unverified". The back lens opened with and without the extras, and the front device was never seen open. |
| P4 | no | Unverified. No real phone was tested. |

## What I checked, and how it could have failed
- **Revision.** `gcloud run services describe my-frontend`: 100% of traffic goes to my-frontend-00209-6rt (created 21:08:41Z). The prove ran at 21:16Z and my rerun at 21:28Z.
- **Bundle.** I fetched index.html (build-timestamp 1795813625), `index-B9wS-CxN.js` and all 72 chunks it imports. Canaries were present: `Record now`, `Your video is kept`, `golf-scorecard-camera`. In the ChallengeDetail chunk, the camera input has `onChange:i("camera")` and the library input has `i("library")`, and `htmlFor:"challenge-video-camera"` is the label "Record now". The source diff (ff62b07) matches: only `source === "camera"` calls startUpload.
- **The prove script's instrument.** Every request goes through a function matcher, and `seen == fulfilled` in every session. The upload counter can fail: it reads 4 after the camera pick and after the Submit click in S3, and 0 otherwise.
- **Extra control (S0).** Fresh session, two library picks, 10 s wait: 0 upload requests, file shown. Labels were read via `label[for=...]` as "Record now" and "Choose existing video", so the ids are not swapped. This rules out "any second pick uploads".
- **Email precondition.** The email field initialises from `getEmail()` (`lib/identity.ts`, key `userEmail`). `remember()` writes it after an upload, a magic link or Find Profile, so a returning user really reaches the seeded state. A first-time user hits the Rule 4 message, which was also proven.

## No real upload reached production
- **Query.** Cloud Run request log for my-python-backend since 20:00Z: 2515 rows against a 3000 limit, so not truncated. 2513 are GETs (canary: 1484+ rows with a HeadlessChrome UA, which proves the log query works).
- **Non-GET requests: 2 total, neither an upload.**
  - 21:10:11Z `POST /short-link` 201 from Python-urllib (the deploy's APK link).
  - 21:19:10Z `POST /log-error` 204 from the Android 15 emulator WebView. Only one emulator boot POST is on the wire; prove.md says two boots, "not observed".
- **Upload routes.** 0 hits on `upload/signed-url`, `upload/finalize` or `lifting/analyze`. No real GCS signed URL was ever issued. 0 POSTs from HeadlessChrome, including after my rerun.
- **Fake ids that did reach prod, all GETs.** `/users/<fake>/profile` 404 x39, `/users/<fake>/activity` 200 x12, and `/lifting/result/<fake attempt>` 404 x1 at 21:20:55Z (the prover's post-run cleanup read, not the routed session).

## Flag (not attributed to this change)
- **Leaderboard 500s.** `GET /competitions/32ca7bad.../leaderboard` returned 500 3 times out of 39 (21:15:41, 21:16:40, 21:28:28Z, the last during my rerun). There was no ERROR-severity app log in the 21:28 window. The same 500 appeared 3 times on 11-25, before this deploy.
- **`/lifting/result/<id>` 500s.** 276 from headless, 22 from Android, also present on 11-25 (238) and 11-26 (20). These predate the deploy.

## Artifacts (scratchpad, not committed)
- /private/tmp/claude-502/-Users-toka-code-toms-gym/a2cec7cf-d7d7-4bce-8500-8979d333ff37/scratchpad/rerun/refute-rerun.mjs, plus run.log and prove-auto-upload-results.json in the same folder
- /private/tmp/claude-502/-Users-toka-code-toms-gym/a2cec7cf-d7d7-4bce-8500-8979d333ff37/scratchpad/bundle/ (the prod chunks)
- /private/tmp/claude-502/-Users-toka-code-toms-gym/a2cec7cf-d7d7-4bce-8500-8979d333ff37/scratchpad/backend-all2.txt (the request log)

## Not covered
- **Lens.** A real phone, the lens actually chosen, and a real camera recording.
- **Backend path.** The real signed-URL, PUT, finalize and analysis path.
- **Home row.** The Home row's upload-on-capture.
- **APK.** I did not rerun the emulator, because it is unrouted and writes to prod.

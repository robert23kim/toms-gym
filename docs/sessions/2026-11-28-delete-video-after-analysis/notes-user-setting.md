# Could "delete my video after analysis" be a user setting? (looked into 2026-12-04, nothing built)

## Today
The choice is remembered per device, in localStorage key `deleteVideoAfterAnalysis` (`frontend/src/lib/videoRetention.ts`). Proven in production on 2026-12-05: tick the box, reload, it is still ticked; the challenge capture form opens with it ticked.

It does not carry over in four cases:
1. Another browser or device. The box starts unticked.
2. The APK after a reinstall or a WebView storage clear. `restoreIdentity` (`lib/identity.ts`) refills `userId` and `userEmail` from Capacitor Preferences but not this key, so the next camera-first auto-upload keeps the video without asking.
3. After "Forget Me" (on purpose).
4. Email uploads. There is no client, so the flag is always absent and the video is kept.

## Options
**A. Mirror the key into Capacitor Preferences.** A few lines in `lib/identity.ts`. Fixes case 2 only.

**B. A per-user default on the server (recommended).**
- Migration 022: `User.delete_video_after_analysis BOOLEAN` (nullable; null means never chosen).
- Written by an upload only when the person made an explicit choice on that device. Today `lib/upload.ts` always sends a boolean (`=== true`), so a first upload from a new device would send `false` and switch the user's default off. The client has to either seed the checkbox from the server before the upload, or send the key only when the device has a stored choice. No new write endpoint, so no new surface in the passwordless model.
- Returned by `GET /users/by-email/<email>` and `GET /users/<id>/profile`. The frontend seeds the checkbox from it when the device has no stored choice; an explicit choice on the device wins.
- Optionally applied when a client omits the flag (email uploads, stale APKs).
- Touches `_resolve_user_id` / `_create_attempt_record` in `upload_routes.py`, two read payloads, `videoRetention.ts`, the two pages with the checkbox, `PromptList`, and tests. Same gates and prove recipe as this feature.

**C. Derive it from the user's most recent attempt.** No migration, but an email upload (flag absent) would turn it off again. B is cleaner.

## What B has to decide
- **Should an upload that omits the flag follow the user's default?** Today "absent flag = keep" is design decision 2. Following the default covers email uploads and stale APKs, but deletion is irreversible and an email uploader has no checkbox to say "keep this one".
- **Who can change it.** Anyone who knows a passwordless user's email can already upload as them, and could send flag=false to turn the default off. That is the same trust level as uploading today, not a new hole.
- **Visibility.** The profile read is unauthenticated, so the setting would be readable by anyone with the user id. Returning it only from the by-email lookup narrows that.

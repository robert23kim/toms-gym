# Brand: "See you at Tom's"

Direction B from the 2026-12-13 brand and behaviour study (`docs/research/2026-12-13-brand-behavior/`, untracked in the main tree). Deck steps 1 and 2 shipped on 2026-12-13: frontend `my-frontend-00221-rv4`, backend `my-python-backend-00208-jc5`, APK `gs://jtr-lift-u-4ever-cool-bucket/apk/tomsgym-debug-20261213-163049.apk` (install link `/s/O44OiI`). Rollback at the time: frontend `00220-tz5`, backend `00207-s9l`.

The contract is the build spec: `docs/plans/2026-12-13-see-you-at-toms-steps-1-2.md`. Read it before changing any of this. Run notes, mockups, proof screenshots and a before/after page are in `docs/sessions/2026-12-13-see-you-at-toms/` in the main tree.

## What shipped

- **Colour:** the after-hours tokens in `frontend/src/index.css` (Night ground, Sheet text, `--mark`, `--highlighter`); `--accent` is Sheet, not blue. Dark only: there is no light theme.
- **Type:** Fraunces 900 (display) and Caveat 700 (notes), static instances, self-hosted as woff2 in the bundle and the APK (62 kB). Body text stays the system sans. No request goes to a Google font host; a test fails if one is referenced.
- **Wordmark:** one component, test ids `brand-wordmark` and `brand-mark`. The red apostrophe is the only use of Mark, and only at 20 px and up (Mark on Night is 3.19:1).
- **Words:** pure functions with fallbacks, per the spec's copy table. Home headline ("You're N short." / "Week N's yours."), "We're counting.", "You're in line.", "That's N reps.", the board's met line, the upload error, the 404 line.
- **One verb:** "Record a set" labels only actions that send a set to a challenge board. The general upload (`/lift/upload`, on no board) is "Upload a lift". No label leads to two destinations.
- **Outside the app:** T' monogram launcher icon (the apostrophe alone read as a red comma at 48 px), launcher label `Tom's Gym`, Android 12+ splash, favicon and PWA icons, `manifest.json`, the social image at `/og/see-you-at-toms-v1.png` with absolute `og:image`. Rebuild rasters with `frontend/scripts/brand/`.
- **Share card:** paper card in the brand faces from TTFs in `backend/toms_gym/assets/fonts`. A font that fails to load fails a test; it does not fall back.
- **E-mail subject:** "That's N reps." plus "You're at X of Y." or "Week N's yours." in a live consistency club, built through `_leaderboard_payload`. Bowling, a zero count and any exception keep the old subject. The sender name is "Tom's Gym".

## Rules that bite

- **A link that was already unfurled keeps its old dark card for good.** `short_link_routes._get_or_build_og_image` returns the stored `og_image_url`. Only new links get the paper card.
- **The board is off palette on purpose.** `ChallengeDetail`, `ConsistencyHero`, `YouRow` and `StandingCard` keep their hard-coded classes, the blue button included. Rebuilding them is not part of steps 1 and 2.
- **`--card` equals the ground**, so `bg-card` panels (result, waiting) have no visible edge. The mockups drew a raised card; the tokens are what shipped.
- **A club result opened without `?challenge=<id>` offers "Upload another lift"**, not "Record another set": the label follows `uploadPath`.
- **Test strings:** headlines contain the mark in its own span, so match an `h1` by `textContent`, not by accessible name.
- **APK publish from a worktree** needs `APK_SIGN_KEY` pointed at the main tree's key; `backend/credentials.json` is untracked.
- **Rank, points and the tabs were not touched.** The owner had not decided on either when this shipped.

## Not built

Deck step 3 (next set with a sitting total, the Monday sheet, "first week", the missed-week sentence), step 4 (members carrying over after 2026-12-27), a paper theme in the app, any pushup or squat "did not count" line, haptics, tab renames, invites, title handover. The workflow `.claude/workflows/brand-build-ship-prove.js` takes its scope from `args.scopeIn` and `args.units`, so the next step is another run with other units.

## Proof, and what it did not cover

Headless Chromium on production at 390 px and the APK on the Android emulator, then an independent refuter: 12 of 14 claims held. The two that did not were "no non-GET request was recorded": every page load sends the app's own boot ping to `/log-error`, which predates this work.

Not covered: a real phone, a real launcher, a real chat unfurl, a real e-mail send (the subject is proven by unit tests only), the owner's view in the browser, and copy lines the proof viewer could not reach with live data (the not-met home headline, the upload errors, the last-week variants).

Open at ship time: straight apostrophes remain in copy outside the spec's table ("Tonight's to-do", "This week's uploads", "We'll email you a link"); the splash monogram is upscaled and looks soft; the launcher label uses a straight apostrophe; footer text shows above the tab bar on short pages; active and inactive tabs differ by lightness alone.

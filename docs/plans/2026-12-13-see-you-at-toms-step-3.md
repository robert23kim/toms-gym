# See you at Tom's: step 3, the moments and the polish (build spec, 2026-12-13, revision 2)

Contract for this run. Where it is silent, make the smallest call and record it in your notes. Read `docs/reference/brand-see-you-at-toms.md` and `docs/plans/2026-12-13-see-you-at-toms-steps-1-2.md` first: their tokens, faces, wordmark, copy rules and test-string advice still hold (typographic apostrophes in UI copy, ASCII in the e-mail subject, "Record a set" only where a set reaches a board, "Upload a lift" for the general upload, match an `h1` that carries the mark by `textContent`).

Mockups (390x844 at 2x unless noted) from `design/make_frames.py` in the notes dir `docs/sessions/2026-12-13-see-you-at-toms-step-3/` of the main tree: P1 to P5, P3-tabs-360 (360 wide), S1 to S4, W1 to W6, A1. Frames are drawn in the live after-hours look with real board shapes from `live-before.json` and mock names (b7bb417c "riley.jordan.77", a 15-character unbroken mock handle so long names are exercised; 7844e26d Morgan or "You"; 076d5ee7 Casey; f98ae820 Jordan; 7ce22b2e Avery). Yellow dashed boxes and text starting "annotation:" are not UI. Section 11 maps each critique finding to what changed.

## 1. Scope

**In:**
- Polish left open at the first ship: (a) a result that belongs to a challenge board offers "Record another set" to that board however the page was opened, not only with `?challenge=`; (b) the result and waiting cards get a visible edge; (c) straight apostrophes in visible UI copy become typographic; (d) the Android splash monogram is rendered at the size it is shown; (e) the active tab differs from the inactive ones by more than lightness; (f) footer text no longer shows above the fixed tab bar on short pages.
- Next set: on the waiting screen and the result screen the main action is the next set (label by destination), and the page shows a sitting total. Two exceptions, both in section 4: the "Which lift was this?" state keeps the lift picker as its only primary, and a result with no open board gets no next-set link.
- The Monday sheet: on a member's first open after the week turns, one screen shows last week's sheet closing and the new one opening (who met, the viewer's own line, the viewer's new bar). In a phone browser it is shared as an image; in the Android app it is shared as a link whose unfurl is the image; the text is the fallback everywhere.
- "First week": a newcomer's partial first week reads as a first week, not as a miss.
- A missed week reads as a reset in one sentence, where today there is only a dash (on the viewer's own row).

**Out (do not build, do not prepare for, do not mock as shipping):** deck step 4 (members carrying over after 2026-12-27, ended boards pointing to an open one; nothing here may depend on what runs after the club ends); any new e-mail, reminder or notification; title handover or owned lift types, invites, haptics, tab renames or any change to which tabs exist; removing or reordering rank and points on the board; a paper (light) theme in the app and rebuilding the board's hard-coded colour classes; any pushup or squat "did not count" line and any per-rep row beyond today's; the e-mail sender name or subject, the second-opinion recount screens, the recorder, bowling and golf. Also out: fixing the general upload (`/lift/upload`), recorded as a bug in section 9.

**Default decisions (owner has not confirmed; each is one constant or one branch to flip):**
- Monday sheet delivery: in-app screen plus a paste-able image; never mailed. Any member can share it.
- Named on the sheet: only people who met the week, and the viewer on their own line. Nobody who missed is named to others; last place is never named. The same rule decides the week table: the reset sentence appears only on the viewer's own row.
- Rank and points on the board: exactly as today.
- Tabs: same tabs, names and order; only the active state's look changes.
- E-mail sender name "Tom's Gym": as shipped.
- After 2026-12-27: undecided. The sheet behaves sensibly in the final week and after the end, and promises no next season.
- In the app, sharing the sheet shares a link (flip: add `@capacitor/share` and `@capacitor/filesystem`, section 5.3).

## 2. Polish

### (a) "Record another set" follows the result's board
- Rule: the label follows the destination, so the destination changes. In `frontend/src/pages/AnalysisStatus.tsx` replace `uploadPath` (it reads only `?challenge=`) with a `nextSet` value:
  - `boardTarget = kind === "lifting" ? (result?.competition_id ?? challengeParam) : null`. The board comes from the result's own `competition_id` (`GET /lifting/result/<id>` returns it from `UserCompetition`, also while queued). `?challenge=` is only the fallback before the first poll returns.
  - It counts as a board only when it matches the uuid pattern `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`. The general upload (`UploadVideo` with no `:id`) posts `competition_id: '1'`, and `Competition.id` is a uuid, so `'1'` is never a board.
  - `boardOpen`: false when `board?.consistency?.status === "ended"`, or when the competition's `end_date` (from the `GET /competitions/<id>` the page already makes for `autoEnabled`; read `r.data.competition?.end_date ?? r.data.end_date`) parses to a time before now. Unknown means open.
  - `nextSet = isUuid(boardTarget) && boardOpen ? { to: "/challenges/<id>?upload=1", label } : null` (keep `?upload=1`; do not switch to `?record=1`).
- Render the next-set link only once `result` has loaded with a `user_id` (so `viewerOwns` is settled and the label never flips in front of the viewer).
- With `nextSet === null` (general upload, ended board, non-uuid id) there is no next-set link and "See your result" stays primary. Today's secondary "Upload another lift" link to `/lift/upload` is removed with it: the general upload posts `competition_id: '1'` and `_create_attempt_record` selects `UserCompetition` on that uuid column first, so it very likely cannot create an attempt (read from `UploadVideo.tsx`, `schema.sql` and `upload_routes.py`; not exercised, it needs a write). The failed state's "Upload Again" keeps its label and goes to `nextSet.to` when there is one, else to `config.uploadPath` exactly as today (`/lift/upload` for lifting, same bug; `/bowling/upload` for bowling, untouched).
- Must not change: bowling (`kind === "bowling"` keeps "Upload Another" to `/bowling/upload` and gets no next-set on its waiting screen), the "See your result" target, the recount link.
- Frame P1.

### (b) A visible edge on the result and waiting cards
- Today the card is `bg-card rounded-lg shadow-lg overflow-hidden`, and `--card` equals the ground (`36 9.8% 10%`, #1C1A17), so it has no edge.
- Change only that container in `AnalysisStatus.tsx` (it holds the waiting, result and failed states): drop `shadow-lg`, add `border-[1.5px] border-border shadow-[4px_4px_0_hsl(var(--border))]`. That is the direction's "sheet" (outline plus hard offset shadow) in tokens already shipped; Pencil `--border` is #5B6173.
- Contrast, recomputed (WCAG relative luminance): Pencil edge on Night 2.81:1. It is below the 3:1 non-text guidance, which applies to controls and graphics needed to understand content; a container edge is neither, and the 4 px offset doubles its visible weight. Text inside is unchanged (Sheet on Night 16.39:1, Rule on Night 11.14:1).
- Rejected: raising `--card` (a ninth colour, and it moves 54 `bg-card` uses in 31 files, including recount, bowling, golf and the board); a Rule (#D9CEB9) edge, 11.14:1, which outlines the page in a bright line.
- Must not change: the `--card` token, any other `bg-card` panel, the inner `ConsistencyResult` box. Frames P2, S1 to S4.

### (c) Typographic apostrophes in visible copy
- Rule: in user-visible strings (JSX text, rendered string literals, toasts, visible error messages, `aria-label`/`title`/`alt` text, `document.title`, share text and share-card titles sent to `/short-link`, the app name in the manifest, Capacitor config and Android strings), replace a straight `'`, `\'` or `&apos;` between letters, or after a `}` that ends an interpolated name, with `’` (U+2019).
- **The work list and the acceptance are one committed command:** `bash frontend/scripts/brand/check_apostrophes.sh` (commit 7fe28eb). It scans `frontend/src` (`*.ts`, `*.tsx`), `frontend/index.html`, `frontend/public/manifest.json`, `frontend/capacitor.config.ts`, `frontend/android/app/src/main/res/values/strings.xml` and the backend unfurl defaults (`short_link_routes.py`, `og_card.py`, lines with `or "…"`), with the pattern `[A-Za-z}]'(s|t|ll|re|ve|d|m)\b|&apos;` (plus `\'` in the Android strings). It applies the exclusions itself and prints every remaining line and a count; it exits 1 while the count is above 0. **Today it prints 96 and exits 1** (Appendix A is its output). Acceptance: it prints 0 and exits 0. Canary that it is not over-excluding: before the change its output contains `Terms.tsx:18` ("lifting, bowling, and golf") and `FindProfilePage.tsx:137` ("lift, bowl, or round"); both are in scope although they mention bowling and golf.
- Excluded by the script (anchored to the file path): `lib/recount.ts`, `components/recount/*`, `components/InAppRecorder.tsx`, `lib/inAppRecorder.ts`, any file whose path contains "bowl" or "golf", test and fixture files, the `bowl-snap` prompt in `lib/prompts.ts`, whole-line comments and trailing ` // ` comments. Also out by rule (not scanned): the e-mail subject, body and sender name (backend), code identifiers, object keys, import paths and test ids (the pattern needs a letter before the quote and a suffix after it, so quoted identifiers do not match).
- **Backend unfurl defaults are in:** the five lines (`"Tom's Gym"` twice and `"See the analysis on Tom's Gym."` in `short_link_routes.py`; the same two defaults in `og_card.py`) are shown in chat previews and drawn on cards; the card fonts cover U+2019. Backend strings shown verbatim in the UI (`error_message`, `response.data.error`) stay straight.
- Not seen by the script: an apostrophe split across JSX lines and one before other letters (`o'clock`). Read each touched file for those.
- Tests that match a changed string by straight apostrophe are updated to the typographic string, not skipped: at least `pages/__tests__/AnalysisStatus.test.tsx` ("We'll email you a link when it's ready"), `components/challenge/__tests__/ConsistencyHero.test.tsx` and `pages/__tests__/ChallengeDetail.consistency.test.tsx` ("This week's uploads · N"), plus any backend short-link test that asserts the defaults. 74 frontend test files match the pattern; cross-check each changed string with `grep -rlF "<old string>" src --include='*.test.*'`.
- The Android launcher label (`app_name`, `title_activity_main`) becomes `Tom’s Gym`; it needs the APK rebuild that (d) needs anyway.

### (d) The splash monogram at the size it is shown
- Measured on `proof/app-splash-coldstart.png` (1080x2400 emulator, 420 dpi, 2.625 px/dp): the Paper circle spans x 330 to 749, so 420 px = 160 dp, the icon-with-background mask. The icon box is 240 dp = 630 px. `windowSplashScreenAnimatedIcon` points at `@mipmap/ic_launcher_foreground`, the 108 dp launcher foreground (432 px at xxxhdpi), so the system scales it up at least 1.46x. That is the softness.
- Fix: a splash-only icon at the shown size. In `frontend/scripts/brand/make_sources.py`, for each density add `mipmap-<d>/splash_icon.png` at 240 dp (mdpi 240, hdpi 360, xhdpi 480, xxhdpi 720, xxxhdpi 960 px), transparent ground, glyph at 0.34 of the box (the launcher foreground's proportion; frame A1). In `res/values/styles.xml` set `windowSplashScreenAnimatedIcon` to `@mipmap/splash_icon`. Rebuild with the script's three commands, rebuild and publish the APK (`APK_SIGN_KEY` pointed at the main tree's key, as the reference notes).
- Must not change: the launcher icons, `windowSplashScreenBackground` (#1C1A17), `windowSplashScreenIconBackgroundColor` (#F3EBDD), the legacy `splash.png` set.

### (e) Active tab by more than lightness
- Today active is `text-accent` (Sheet) and inactive `text-muted-foreground` (Rule): 1.47:1 between them, lightness only.
- In `frontend/src/components/BottomTabBar.tsx`, active adds: the icon at `strokeWidth={2.5}` (inactive 2) and a 3 px x 28 px Highlighter bar on the tab's top edge (`relative` on the link, `before:absolute before:top-0 before:left-1/2 before:-translate-x-1/2 before:h-[3px] before:w-7 before:rounded-b-sm before:bg-highlighter`; `highlighter` is already a Tailwind colour). Highlighter on Night is 9.21:1. Labels stay `font-medium` on every tab: measured in frame P3-tabs-360, medium "Champions" at 11 px is 60 px wide, exactly the 60 px column of the six-tab owner bar at 360 wide (`grid-cols-6`), so a bold label (63 px) would overflow it. `aria-current="page"` stays.
- Must not change: which tabs exist, their names, order, targets, the owner's six-tab bar, the desktop `Navbar`. Mark is not used here (it is the apostrophe's only). Frames P3 (390) and P3-tabs-360.

### (f) No footer above the tab bar on phones
- Today `Layout.tsx` has `main … pb-24 md:pb-6` and the footer `py-6 … mt-auto`; on a short page the footer sits at the bottom of the viewport and its text shows half under the fixed 64 px tab bar (`proof/browser-404.png`).
- Change:
  - `main` drops `pb-24` for `pb-6` and gets a new class `phone-fill` defined in `index.css` as `@media (max-width: 767px) { .phone-fill { min-height: 100vh; min-height: 100svh; } }` (the second declaration wins where `svh` is supported; old WebViews keep `100vh`, which on a phone with a visible URL bar can let the first line of the footer peek above the tab bar, as today).
  - `Layout` takes a new optional prop `phoneClearance?: "tabs" | "tabs-and-cta"` (default `"tabs"`). The footer gets `pt-6 md:py-6` and, on phones, a bottom padding of `calc(5.5rem + env(safe-area-inset-bottom))` for `"tabs"` and `calc(12rem + env(safe-area-inset-bottom))` for `"tabs-and-cta"`.
  - `ChallengeDetail.tsx` passes `phoneClearance="tabs-and-cta"` whenever it renders `mobile-upload-cta` (it is the only page that uses `.above-tab-bar`). That bar sits at `bottom: 4rem`, with `pt-8 pb-3` around a `py-4` button, so it covers about 64 to 164 px above the viewport bottom; 12rem (192 px) clears it with 28 px to spare. Frame P5.
- Deliberate call: every phone page now scrolls by at least the footer's height, short ones included; that keeps Terms, Privacy and the bug link reachable on phones without showing them over the tab bar.
- Must not change: footer links and order, desktop layout, the board's fixed "Record a set" bar. Frames P4 (404) and P5 (board at full scroll).

## 3. The sitting

- **Definition.** A sitting is the viewer's run of sets on one 100 Club board in which each set was uploaded within 20 minutes of the previous one, inside the club's current week. "What this sitting has added" is the sum of those sets' banked lifts, the numbers the board banks (sloppy situps at half, planks per 10 s). The total stops at the set the page is about: opening an earlier set's result later shows the sitting up to that set.
- **Why 20 minutes:** the viewer's real sets on 12-13 were uploaded at 16:03, 16:05, 16:05, 16:06, then 16:35 and 16:36 (UTC); a 30-minute gap would join two visits. The study used 30 (section 10).
- **Source, and the one backend change it needs.** `GET /users/<id>/lifts` has times but only `total_reps` (the 16:03 situp shows 37; the board banked 34.5) and returns `Auto` rows with nulls; the board row's `history` has the banked scores but only a local date. So add two fields to each `history` entry in `backend/toms_gym/services/consistency.py` `rank_consistency`: `"at"`, the upload instant as UTC ISO with seconds (`to_utc(created).isoformat(timespec="seconds")`, already the first item of each `counted` tuple), and `"attempt_id"` (`a.get("attempt_id")`, already on the attempt). No SQL change, no table, no migration. Additive: `_leaderboard_payload` callers, the e-mail subject and the frontend ignore unknown keys. Exposure: upload instants and attempt ids are already public through `GET /competitions/<id>/lifts`. Size: about 80 bytes per entry. Unit test: both fields present, `at` UTC, order unchanged.
- **Pending.** Each row already carries `this_week.pending` and `weeks[].pending`: the viewer's attempts in that week still queued or processing, touched in the last 30 minutes (`_still_analysing`, bound by `STUCK_AFTER`), `Auto` uploads included while they are analysed. `pending` is per week, not per sitting; the 30-minute bound makes the pending sets almost always this sitting's.
- **Algorithm** (`frontend/src/lib/sitting.ts`, pure, unit-tested). Input: the viewer's row `history`, `this_week.pending` as `p`, the anchor (`attemptId` from the route and `result.attempt_created_at`), the block's `week_start`, and whether the anchor is banked (result screen) or not (waiting screen). Keep entries with `at` present and `date >= week_start` (ISO string compare), sorted by `Date.parse(at)` (full instants with offset).
  - Result screen: the anchor entry is the one whose `attempt_id` equals the page's attempt id. **If there is none, hide the line** (not banked yet, lift type changed, board fetched early). Walk backward from the anchor, including entries while the gap to the previously included instant is at most 20 minutes. `n` sets, `x` lifts, both including the anchor.
  - Waiting screen: the anchor is not in `history`; its instant is `result.attempt_created_at`. Walk backward from that instant with the same gap rule over banked entries before it. `n` and `x` exclude the anchor.
  - Returns `{ n, x, p }`.
- **Copy** (one plural rule for both screens: "set" when `n === 1`, else "sets"; "lift" when `x === 1`, else "lifts"; `x` printed as the board prints scores, integers plain and halves with one decimal, `34.5`):

| Screen | Case | Text |
|---|---|---|
| Waiting | `n >= 1`, `p <= 1` | This sitting so far: **{n} sets, {x} lifts**, plus this one. |
| Waiting | `n >= 1`, `p >= 2` | This sitting so far: **{n} sets, {x} lifts**, plus {p} being counted. |
| Waiting | `n = 0`, `p <= 1` | First set this sitting. |
| Waiting | `n = 0`, `p >= 2` | This sitting so far: {p} sets being counted. |
| Result | `n = 1`, `p = 0` | First set this sitting. |
| Result | `n >= 2`, `p = 0` | This sitting: **{n} sets, {x} lifts.** |
| Result | `p >= 1` | This sitting: **{n} sets, {x} lifts**, {p} more being counted. |

  On the waiting screen `p` counts this set too once the board has seen it (hence `p <= 1` reads "plus this one"); "First set" never shows while `p >= 2`. Unit vectors cover every row of the table, including `x = 1`, `x = 0.5`, `n = 1` with `p = 1` on the result, and a 21-minute gap.
- **Refetch while counting:** refetch `GET /competitions/<id>/leaderboard` every 15 s only while the line is shown and some *other* set is pending: `p >= 2` on the waiting screen (where `p` includes this set) and `p >= 1` on the result screen. Stop when that no longer holds, the line hides, or after 40 refetches (10 minutes). This set's own banking is already covered by today's refetch on each status change. So a lone set adds no board GETs; overlapping sets add at most 4 a minute for at most 10 minutes per open page (five members today, on the 25-slot db-f1-micro).
- **Shown only when:** the board is a live 100 Club; the viewer owns the result (`viewerOwns`); the attempt was uploaded less than 3 hours ago (`Date.now() - Date.parse(attempt_created_at)`, an instant difference); the attempt is in the live week (`attemptWeek` in `ConsistencyResult.tsx`, which uses the rules' zone, equals `consistency.week_index`); and `at` is present (an old backend without it hides the line).
- **Where:** result: a line inside `ConsistencyResult` under the week line (new optional prop). Waiting: directly under the second line of the waiting card, which is "No arguing till it’s in." while processing and "{Label} is in line to be analyzed." while queued. Test id `sitting-total`. Non-club challenges and the general upload get no sitting line in this run (no instants in their payloads; the club is the only live board).
- Frames S1 (waiting, `n = 1`, `p = 2`), S2 (result, two sets), S3 (result, first set).

## 4. Next set

| Page state | Destination | Label, viewer owns | Label, someone else's result | Style |
|---|---|---|---|---|
| Club or other challenge, board open, result or waiting | `/challenges/<id>?upload=1` | Record another set | Record a set | primary |
| Same, "Which lift was this?" state | same | same | same | **secondary** |
| General upload, ended board, unknown or non-uuid board | none | none | none | no link |

- **Result screen:** the `next-set` link (`bg-primary text-primary-foreground`) comes first; "See your result" (or "View Your Profile") becomes `bg-secondary text-secondary-foreground`, same target as today. In the "Which lift was this?" state (`uncounted`) the lift picker stays the only primary: "See your result" stays secondary as today, and `next-set` is secondary too, after it (frame S4). With no `nextSet`, "See your result" is the only button and stays primary.
- **Waiting screen (lifting only):** add `next-set`, primary, below the sitting line and above "This usually takes about 2 minutes…". The leader line, the e-mail box with "You can safely close this page", the elapsed line and Refresh keep their order below it (frame S1).
- **Today's buttons:** the secondary "Record another set" / "Upload another lift" at the bottom of the result is replaced by `next-set` (or by nothing when there is no `nextSet`); "Upload Again" on a failed analysis stays (section 2a); bowling is untouched.
- Frames S1, S2, S3, S4, P1.

## 5. The Monday sheet

### 5.1 When it shows
- Computed on read from the board payload the page already has. Week boundaries come only from the board's own `consistency` block (`status`, `week_index`, `weeks_total`, `week_start`, `week_end`, `days_left`, all America/New_York, computed by `rank_consistency`) and the rows' `weeks[].start`; the browser never recomputes a week from today's date. Bare ISO dates are formatted with `` new Date(`${iso}T00:00:00`) `` or `lib/dates.ts`.
- `turn = status === "ended" ? weeks_total + 1 : week_index` (the backend already reports `week_index = weeks_total + 1` once ended); the closing week is `c = turn - 1`. Nothing shows when `status` is `upcoming` or `turn < 2`.
- **Member, in before the turn:** `getUserId()` has a row in `board.rows` (the `is_test` exclusion in `_leaderboard_payload` therefore hides the sheet from test accounts exactly as the board does), and some `history[].date` is earlier than the new week's start (`week_start` when live; any history when ended). Warm-up lifts alone do not count: a row with `warmup_lifts > 0` and no `history` sees nothing.
- **Still counting:** while the viewer's `weeks[c].pending > 0` (a set from the last minutes of week `c` still being analysed), do not show and do not write the key; it shows on a later open. `pending` drops to 0 at most 30 minutes after the attempt was last touched (`STUCK_AFTER`), so this cannot block for good.
- **Once per week per device:** `localStorage` key `weekSheetSeen:<competitionId>:<userId>` holds the last `turn` shown (follow `lib/rankMemory.ts`'s `StorageLike` pattern; the APK's WebView has its own storage, so the app and the phone browser each show it once). Show when the stored value is below `turn`. **Write `turn` only once the dialog is actually on top**: in an effect after it mounts, when `document.visibilityState === "visible"`.
- **No key yet** (every device on deploy day): when live, show only if `days_left >= 5` (the week's first three days), otherwise write `turn` silently; a keyless device first opened on Thursday or later never shows that week's sheet. When ended, show only within 7 days after `week_end`: `Date.now() < new Date(`${week_end}T00:00:00`).getTime() + 8 * 86400000`. That is the sheet's one use of the browser clock; its error is the viewer's offset from New York, a few hours on a 7-day window.
- **Surfaces:** home (`pages/Index.tsx`) and the club board (`pages/ChallengeDetail.tsx`, live or ended), one shared key. Home today fetches the board only for `ongoing` consistency clubs; it also fetches a consistency club whose status is `completed` and whose `end_date` is within the last 7 days (same clock rule), **for the sheet only** (no pill, headline or prompt for it).
- **Never over an upload (board):** on `ChallengeDetail` do not open the sheet while `upload=1` or `record=1` is in the URL, the upload form (`showUpload`) or the in-app recorder is open, or an upload or quick take is in flight (`ctaMode` is `"uploading"` or `isUploading`). Evaluate once per page mount after the board loads; if blocked, do nothing (no key written) and it shows on the next board or home open. The sheet is `z-[60]`, the recorder `z-[100]`; with this gate they never coexist.
- **Dismiss:** the primary button, the close button (top right, `aria-label="Close the sheet"`, test id `week-sheet-close`), or Escape. `role="dialog"`, `aria-modal="true"`, labelled by its headline, focus moved to the headline on open and returned on close; it covers the tab bar (`fixed inset-0 z-[60] bg-background`, scrollable).
- **Found again:** on the club board, a text link under the hero, "Week {c}’s sheet" (test id `week-sheet-link`), shown when `turn >= 2`, opens the sheet for week `c` without touching the key.
- **`?sheet=<n>` on the board URL** (also the share link's target): `n` must be an integer with `1 <= n < turn`, else ignored. It takes precedence: when present, the weekly auto-show is not evaluated on that page load. `n = turn - 1` opens the normal sheet (5.2) and counts as the weekly showing (writes the key, subject to the still-counting rule). `n < turn - 1` opens the past-week variant (5.2) and does not touch the key. Visitors who are not members see the sheet without the viewer's line and bar.

### 5.2 What it shows (frames W1 to W4)
From the board payload, closing week `c`, new week `t = turn`:
- Kicker: `{competition name} · Week {t} of {weeks_total}`; ended `{competition name} · Ended`. The name comes from the page (home has `c.title`, the board its competition); without it, drop the name and the dot.
- Headline (display face, apostrophe marked): live "Sheet’s open."; final week (`t === weeks_total`) "Last sheet’s open."; ended "The club’s shut."
- Sub-line: live "Week {c} closed {weekday}. Week {t} runs to {Sun 20 Dec}."; final "Week {c} closed {weekday}. Week {t} is the last: it shuts {Sun 27 Dec}."; ended "Week {c} closed it on {Sun 27 Dec}. The board stays up." `{weekday}` is the weekday of the day before `week_start`; dates are `week_end` (live, final) or the block's `week_end` (ended), formatted `weekday short, day, month short`.
- The paper sheet (Sheet ground, Ink text, 4 px radius, 1.5 px Ink outline, 4 px Pencil offset shadow: paper as an object on the dark ground, not a light theme). Head "Week {c}’s sheet" and "closed".
  - One row per member who met week `c` (`weeks[c].met`), the viewer shown as a highlighted "You". Each row: a Mark apostrophe (28 px, Mark on Sheet 5.14:1), the first word of the name (the `firstName` rule in `ConsistencyResult.tsx`; a name with no space is shown whole and wraps or truncates with an ellipsis, never widening the page: frame W1 uses a 15-character unbroken mock handle), the note "met it {weekday}" in Caveat, plus " · first week" when week `c` is that member's first week (5.4), and "{weeks[c].lifts} of {weeks[c].quota}".
  - `{weekday}` is the local weekday of the `history` date on which the member's cumulative banked score inside week `c` first reached `weeks[c].quota`. Cumulative `history` equals `weeks[c].lifts` for every live row (checked: 497, 360, 104, 9, 39). If it never reaches the quota (data drift), the note is "met it".
  - Order: by that day, earliest first, then lifts descending. All named rows met, so no order ranks anyone who missed.
  - None met: one line "Nobody met week {c}."
  - Under a dashed rule: "{k} more were in." / "1 more was in.", where `k` counts members other than the viewer with `weeks[c].lifts > 0` and `!weeks[c].met`. Never named. Hidden when `k = 0`.
- The viewer's line (members only), first match wins:
  - met: "Week {c}’s yours. {lifts} of {quota}."
  - `c` is the viewer's first week and not met: "Week {c} was your first week. {lifts} in."
  - otherwise: "Week {c} wasn’t yours. Sheet’s open again." (the bar below carries the number; frame W2). Ended: "Week {c} wasn’t yours."
  - ended adds " You met {m} of the {n} weeks you were in.", `m = weeks_met`, `n = weeks_total - firstWeek + 1`; dropped when `n <= 1` or `firstWeek` is undefined (frame W4b).
- The bar (members, not when ended): label "Your bar for week {t}" (final week: "Your bar for week {t}, the last"), value the viewer's `weeks[t].quota` (equal to `this_week.quota` when live).
- Buttons: primary "On to week {t}" (closes); ended "See the final board" (closes, and on home goes to `/challenges/<id>`). Secondary "Share the sheet" (test id `week-sheet-share`). Root test id `week-sheet`.
- **Past-week variant** (`?sheet=n` with `n < turn - 1`): kicker `{competition name} · Week {n} of {weeks_total}`; headline "Week {n}’s sheet."; no sub-line; the paper sheet for week `n` by the same rules; the viewer's line by the same rules for week `n`, the missed form being "Week {n} wasn’t yours. Sheet’s open again, at {weeks[n+1].quota}." (`n + 1 < turn`, so that week exists); no bar; primary "Back to the board" (closes).
- Wording never promises a next season; the ended state says only that the board stays up.

### 5.3 Sharing the sheet (frame W6)
Decision: **render the image on the server**; a phone browser shares the PNG file; the Android app and desktop share a link whose unfurl is that PNG; text is the fallback everywhere.

Why: no share plugin is installed (`frontend/package.json` has `@capacitor/app`, `core`, `preferences`, `splash-screen`, `status-bar`). Android WebView does not implement `navigator.share`, and an image clipboard write there is unproven, so **in the app the sheet is a link**: `shareResult` copies text plus a short link, and `/s/<code>` unfurls with the sheet PNG for the chat apps in `_CRAWLER_UA`. The flip, recorded and not built: add `@capacitor/share` and `@capacitor/filesystem` (Capacitor 7 versions), write the PNG to the cache directory and share the file; the APK is rebuilt this run anyway, so the cost is two native plugins and an unproven path, which is why it waits for the owner. One Pillow renderer feeds both paths and is testable in the DB-free gate with the brand TTFs already in `backend/toms_gym/assets/fonts`. A client canvas was rejected: it gives the app nothing beyond plain text, and jsdom cannot test it.

Backend (exactly):
1. `backend/toms_gym/services/week_sheet.py`, pure: `build_week_sheet(rows, block, week) -> dict | None` returning `{week, weeks_total, final, ended, past, met: [{user_id, name, lifts, quota, met_day, first_week}], others_in, pending}` by the 5.2 rules (no viewer; `others_in` counts every member who was in and missed; `pending` is the sum of `weeks[week].pending` over all rows; `past` when `week < turn - 1`). `None` when the week is not closed (`week < 1`, `week >= week_index` while live, `week > weeks_total`, or `upcoming`).
2. `backend/toms_gym/integrations/og_card.py`: `render_sheet_png(sheet, competition_name) -> bytes`, 1200x630 Paper, per W6: kicker `{NAME} · WEEK {c} OF {T}` (Fraunces SemiBold, tracked, Pencil), headline "Week {c}’s sheet." (Fraunces Black, marked apostrophe), up to 5 rows (Mark apostrophe, name in Black, the Caveat note, "{lifts} of {quota}" in SemiBold), then "+{n} more met" if more, the "{k} more were in." line, the rule and footer: wordmark left, Caveat "Week {t}’s open. See you at Tom’s." right when `c = turn - 1` and live; "See you at Tom’s." otherwise (past weeks, ended). Names are truncated with an ellipsis to the row's measured width (test with a 15-character unbroken name); codepoints outside the fonts go through the existing `_card_text`. A missing font raises, as `render_card_png` does.
3. Route in `competition_routes.py`: `GET /competitions/<id>/week-sheet.png?week=<n>`, built through `_leaderboard_payload(session, competition_id)` (never a second query; this carries the `is_test` exclusion). It accepts the same admin-only `as_of` as `GET /competitions/<id>/leaderboard` (`X-Admin-Token`, `_parse_as_of`), so the proof can render a week that has not closed yet in real time. 404 when the competition has no `consistency` block, 400 when `week` is missing or not closed, else 200 `image/png`. When `sheet.pending > 0`: `Cache-Control: no-store` and no in-process cache. Otherwise `Cache-Control: public, max-age=300` and an in-process cache keyed `(competition_id, week)` with a 300 s lifetime (never used for `as_of` requests), so repeated prefetches and crawler hits do not re-run the board query on the db-f1-micro. CORS is already `*`.
4. Short links: in `short_link_routes`, a target counts as a sheet only when its host equals the production frontend's host, its path is `/challenges/<uuid>` and its query has `sheet=<int>`. For a sheet, the og:image is the absolute URL of the route above, `{PUBLIC_BACKEND_URL}/competitions/<id>/week-sheet.png?week=<n>`, returned directly. `PUBLIC_BACKEND_URL` is a new constant in `config.py`, `os.environ.get('PUBLIC_BACKEND_URL', 'https://my-python-backend-quyiiugyoq-ue.a.run.app')`; not `request.host_url` (no `ProxyFix` in the backend, so behind Cloud Run Flask likely sees `http://`, which chat apps may not fetch) and not the `BACKEND_URL`/`FRONTEND_URL` env vars (`deploy.py` sets them to `toms-gym-api-…`/`toms-gym-web-…` hosts, not the production URLs; whether those resolve was not checked). The production frontend host for the sheet rule is likewise a constant, `PUBLIC_FRONTEND_HOST` defaulting to `my-frontend-quyiiugyoq-ue.a.run.app`. The image is **not** rendered into `og-cards/<code>.png` and **not** written to `og_image_url`, so a card read while a set was still being counted is never stored for good. Any other target keeps today's `render_card_png` path. `infer_kind` returns `"sheet"` under the same host rule.
5. Tests registered in `tools/run_ci_tests.sh`: `tests/test_week_sheet.py` (pure rules with the section 5.5 walkthrough as vectors with mock names, plus met branches for weeks 7 and 8 from hand-built rows, pending, past weeks, ended), a render test (PNG decodes, 1200x630, the three fonts load, a five-row sheet, an empty sheet and a 15-character unbroken name fit), route tests in the existing DB-free style (400 for the live week, 200 for a closed one, `no-store` with pending), and the sheet host rule (a non-production host gets today's card).

Frontend, `lib/weekSheetShare.ts`:
1. Prefetch the PNG once when the sheet opens (`GET .../week-sheet.png?week=c`, `responseType: "blob"`) into `new File([blob], "week-{c}-sheet.png", { type: "image/png" })`, so the tap calls `navigator.share` with no await before it (an awaited fetch inside the tap can lose the user activation, and `share` then throws `NotAllowedError`, most likely on iOS). The server cache in step 3 keeps this to one board query per week per instance.
2. If the file is ready and `navigator.canShare?.({ files: [file] })` is true, call `navigator.share({ files: [file], text })`. `AbortError` resolves as "cancelled"; any other error falls through to step 3. This is the phone-browser path (Chrome Android, iOS Safari 15+). No toast; the share sheet is the feedback.
3. Otherwise (the app, desktop, no file yet, a non-abort error, a failed fetch), call the existing `shareResult({ targetUrl, ogTitle: "Week {c}’s sheet", ogDescription: text }, text)`. `targetUrl` is `{origin}/challenges/<id>?sheet=<c>`, where `{origin}` is `window.location.origin` when it is an `https:` origin other than `localhost`, else the production frontend URL (add one constant in `config`; today every share uses `window.location.origin`, which in the APK is the Capacitor origin; that pre-existing gap is recorded, not fixed, for the other shares).
4. Toasts: "Copied a link to the sheet. Paste it in the chat." after a copy; "Couldn’t share the sheet. Try again." on failure.
- Share text: live "Week {c}’s sheet at Tom’s: {A}, {B} and {C} met it. Week {t}’s open."; nobody met "Week {c}’s sheet at Tom’s: nobody met it. Week {t}’s open."; ended "{competition name}’s shut. Week {c}: {names} met it."; past "Week {n}’s sheet at Tom’s: {names} met it." Names are first words, the sharer's own included (the text goes to the group). The existing `consistencyShareText` / `standingShareText` stay as they are for results.

### 5.4 "First week" and the missed-week sentence (frame W5)
Rule from the row's own fields:
- `firstWeek`: undefined when `history` is empty (warm-up-only rows have no first week until a scored upload in the club); else 1 when `warmup_lifts > 0`; else the index of the week whose `start` is the latest `start <= min(history[].date)` (ISO string compare).
- `ConsistencyWeekTable` gets three new props from `ChallengeDetail` (today it receives only `weeks`, `liveIndex`, `leading`, `uploads`, `tz`): `isViewer` (`row.user_id === getUserId()`), `history` and `warmupLifts`.
- Per finished week `w` in the Met column:
  - met: the green check, unchanged;
  - `firstWeek` undefined or `w < firstWeek`: the dash stays, with `aria-label="not in yet"` (today "missed", which is false before someone joined);
  - `w === firstWeek`, not met: "first week" (Caveat, Highlighter on Night 9.21:1; test id `week-first-{w}`), on every row. No reset sentence;
  - `w > firstWeek`, not met, **viewer's own row**: "reset" (muted), plus a full-width sub-row (like `week-bonus-line`): "Week {w} wasn’t yours. Sheet’s open again, at {weeks[w+1].quota}." (test id `week-reset-{w}`); when there is no week `w + 1` (the last week of an ended club): "Week {w} wasn’t yours.";
  - `w > firstWeek`, not met, **anyone else's row**: today's dash with `aria-label="missed"`, nothing added. Nobody's miss is spelled out to others.
- The live week keeps "…". A live first week shows "…" too; it becomes "first week" only if it closes unmet.
- The sentence never says "back to": for most real rows the bar never left 100.

### 5.5 Walkthrough: Monday 2026-12-14 morning, from the `live-before.json` snapshot
As of the snapshot (week 6 had one day left, so a Sunday upload could still change it). New quotas follow `rank_consistency`: 100 + 25 x (weeks met in a row at the end of week 6). The proof replaces these with the backend's own output at `as_of` (section 8). Every row was in before 12-14 (each has `history` before 2026-12-14), has no key on its devices yet, and `days_left` is 7, so each sees the sheet once per device on first open **in a browser, or in the app after installing the APK this run publishes**. An installed older APK bundles its web assets and shows no sheet until it is replaced (the project's stale-APK rule); which member uses which surface is not in the data the spec may read. A member whose Sunday-night set is still being counted at their first open sees it on a later open (5.1).

| Row | Week 6 | First week | Their line | Bar for week 7 |
|---|---|---|---|---|
| b7bb417c | 497 of 225, met Monday | 1 | "Week 6’s yours. 497 of 225." | 250 |
| 7844e26d | 360 of 225, met Saturday | 1 | "Week 6’s yours. 360 of 225." | 250 |
| 076d5ee7 | 104 of 100, met Saturday | 6 (first upload Sat 12-12) | "Week 6’s yours. 104 of 100." (named with "first week") | 125 |
| f98ae820 | 9 of 100, missed | 5 (first upload Sun 12-06) | "Week 6 wasn’t yours. Sheet’s open again." | 100 |
| 7ce22b2e | 39 of 100, not met | 6 (first upload Sat 12-12) | "Week 6 was your first week. 39 in." | 100 |

The sheet everyone sees names b7bb417c (Monday), 7844e26d (Saturday), 076d5ee7 (Saturday, first week), in that order, and says "2 more were in" (f98ae820 and 7ce22b2e see "1 more was in", since their own line is shown). Neither non-meeting member is named to anyone. In the week table, f98ae820 sees on their own row weeks 1 to 4 "—" (not in yet), week 5 "first week", week 6 "reset" with the sentence; everyone else sees that row's week 6 as today's dash. 7ce22b2e's row reads weeks 1 to 5 "—" and week 6 "first week" for everyone; 076d5ee7's reads weeks 1 to 5 "—" and week 6 a check.

## 6. Copy table (every new string)

| Text | File | Numbers from | Fallback |
|---|---|---|---|
| Record another set / Record a set | `pages/AnalysisStatus.tsx` | the destination and `viewerOwns` (section 4) | no link until `result.user_id` has loaded; no link without an open board |
| Sitting lines (section 3 table) | `components/challenge/ConsistencyResult.tsx` (result), `pages/AnalysisStatus.tsx` (waiting) | `lib/sitting.ts` over `history[].at`, `attempt_id`, `score`; `this_week.pending` | hidden (section 3 conditions) |
| {name} · Week {t} of {T} / {name} · Ended / {name} · Week {n} of {T} | `components/challenge/WeekSheet.tsx` | `consistency.week_index`, `weeks_total`, `status`, `?sheet=` | without the name |
| Sheet’s open. / Last sheet’s open. / The club’s shut. / Week {n}’s sheet. | same | `turn`, `weeks_total`, `status`, `?sheet=` | none needed |
| Week {c} closed {weekday}. Week {t} runs to {date}. (and the final / ended variants) | same | `week_start`, `week_end` | drop the clause whose date is missing |
| Week {c}’s sheet · closed | same | `turn - 1` or `n` | none |
| met it {weekday} · first week | same | cumulative `history` vs `weeks[c].quota`; 5.4 | "met it" |
| {lifts} of {quota} | same | `weeks[c].lifts`, `weeks[c].quota` | none |
| Nobody met week {c}. | same | no `weeks[c].met` | none |
| {k} more were in. / 1 more was in. | same | count per 5.2 | hidden at 0 |
| Week {c}’s yours. {lifts} of {quota}. / Week {c} was your first week. {lifts} in. / Week {c} wasn’t yours. Sheet’s open again. / (past) … Sheet’s open again, at {q}. / (ended) Week {c} wasn’t yours. / You met {m} of the {n} weeks you were in. | same | viewer row `weeks[c]`, `weeks[n+1].quota`, `weeks_met`, `firstWeek` | hidden for non-members; the count dropped when `n <= 1` |
| Your bar for week {t} / …, the last | same | viewer `weeks[t].quota` | hidden when ended, past, or not a member |
| On to week {t} / See the final board / Back to the board / Share the sheet | same | `turn`, `?sheet=` | none |
| Close the sheet (aria) | same | none | none |
| Week {c}’s sheet (board link) | `pages/ChallengeDetail.tsx` | `turn - 1` | hidden when `turn < 2` |
| Copied a link to the sheet. Paste it in the chat. / Couldn’t share the sheet. Try again. | `lib/weekSheetShare.ts` caller | none | none |
| Week {c}’s sheet at Tom’s: … met it. Week {t}’s open. (and variants) | `lib/weekSheetShare.ts` | met rows' first names | "nobody met it" |
| first week / reset / Week {w} wasn’t yours. Sheet’s open again, at {q}. / not in yet (aria) | `components/challenge/ConsistencyWeekTable.tsx` | row `weeks`, `history`, `warmup_lifts`, `isViewer` | the dash |
| Image: {NAME} · WEEK {c} OF {T}; Week {c}’s sheet.; rows; +{n} more met; {k} more were in.; Week {t}’s open. See you at Tom’s. | `backend/toms_gym/integrations/og_card.py` | `build_week_sheet` | "See you at Tom’s." alone when ended or past |

No number in any string comes from a mock; the frames' numbers are the snapshot's (W4 carries week-6 lifts forward, annotated).

## 7. Test ids
Fixed: `next-set`, `sitting-total`, `week-sheet`. Also new: `week-sheet-close`, `week-sheet-share`, `week-sheet-link`, `week-first-{w}`, `week-reset-{w}`.

## 8. Proof plan (production and the emulator; never write to production while proving)
Ground rules for every browser check: `page.unrouteAll` first; on any page opened with a real member's `userId` in localStorage, a route handler aborts every non-GET request to the backend (telemetry and identity writes would carry that id) and the check fails if one was attempted; read the admin token from GCP secret `admin-token` for `as_of` reads only. Names from the payload are never written to notes or screenshots' file names.

- **Tonight, before 00:00 ET (week 6 still live):** `GET /competitions/<club>/week-sheet.png?week=5` returns 200 `image/png` (read it as an image); `week=6` returns 400; `week=6&as_of=2026-12-14T14:00:00Z` with the admin token returns 200 and is the real week-6 sheet, read as an image (it carries the real 15-character name; check it is truncated, not clipped). It can fail: a route that ignores `as_of` returns 400 for week 6, and a missing font raises 500.
- **The week turn, without a write:** read `GET /competitions/<club>/leaderboard?as_of=2026-12-14T14:00:00Z` with the admin token: that is `rank_consistency`'s own output at that instant (week indices, quotas, `days_left`, `pending`). Fulfil the browser's board GET with that body (function matcher) **and** install `page.clock` at 2026-12-14T09:00:00-05:00, so `determineStatus`, home's status filter and the 3-hour and 7-day checks agree with the payload. If the token read is refused, report BLOCKED for this step; a hand-shifted payload is a fallback only if labelled as such.
- **Monday sheet:** as 7844e26d, f98ae820 and 7ce22b2e, check the `week-sheet` text against the 5.5 table (lines and bars from the `as_of` payload); reload and check it does not show; open the board after home and check it does not show again (one key); set the key to 6 and check it shows; with no key and a payload whose `days_left` is 1 (the live board tonight), check it does not show and the key is 6.
- **Gates:** with the `as_of` body edited so the viewer's `weeks[6].pending = 1`, no sheet and no key; open `/challenges/<club>?upload=1` with no key: no sheet, no key, and the next plain open shows it; a userId missing from the payload (a test account) sees nothing; `?sheet=6` with no userId shows the sheet without a viewer line; `?sheet=5` as f98ae820 shows "Week 5’s sheet." with no bar and does not change the key; no page is wider than the viewport (`scrollWidth <= 390`).
- **Final week and ended:** clock 2026-12-21T09:00-05:00 with `as_of=2026-12-21T14:00:00Z` ("Last sheet’s open."); clock 2026-12-28T09:00-05:00 with `as_of=2026-12-28T17:00:00Z` on **home** and on the board ("The club’s shut.", "See the final board", the count line); clock 2027-01-06 with no key: no ended sheet. Weeks 7 and 8 are empty in these previews, so they prove only the "Nobody met" branch; the met branches for weeks 7 and 8 rest on the unit vectors (5.3 step 5).
- **Week table (W5):** with the `as_of` body, as f98ae820: `week-first-5` and `week-reset-6` with the sentence on their own row; as 7ce22b2e: f98ae820's row has no `week-reset-6` and shows the dash, 7ce22b2e's own row shows `week-first-6`.
- **Sitting and next set:** open `/lift/status/b37e7533-…` without `?challenge=` as 7844e26d, with `page.clock` set to 10 minutes after that attempt's upload (instead of rewriting `attempt_created_at`, which keeps the `attempt_id` anchor real). If the run is past 00:00 ET, also fulfil the board with `as_of` 10 minutes after the upload so the attempt is in the live week. Check `next-set` is "Record another set" with `href` `/challenges/32ca7bad-…?upload=1`, primary; the sitting line reads "This sitting: 2 sets, 43 lifts." (situp 38 at 16:35, plank 5 at 16:36). Then fulfil the board with the viewer's `this_week.pending = 1`: ", 1 more being counted" appears and a second board GET is observed within 20 s; with `pending = 0` no further board GET in 40 s. On the waiting screen, `pending = 1` gives no extra board GET in 40 s and `pending = 2` gives one within 20 s. Fulfil the result with `processing_status: "processing"`: the waiting line under "No arguing till it’s in." and `next-set` above "This usually takes…". Fulfil it as a completed `Auto` result: `next-set` has the secondary class and the picker is the only primary. Fulfil the board with `status: "ended"`: no `next-set`.
- **Share paths:** in headless Chromium, stub `navigator.canShare`/`share` and check the file's type and name, that `share` is called with no await between the click and the call, and that a `NotAllowedError` from the stub lands on the link path; with them absent, fulfil `POST /short-link` and check the clipboard text and the toast "Copied a link to the sheet. Paste it in the chat." **On the emulator with the rebuilt APK** (debuggable WebView via `chrome://inspect`/CDP): fulfil the board with the `as_of` body and `POST /short-link` over CDP `Fetch`, tap "Share the sheet", and read the clipboard back with `navigator.clipboard.readText()` in the WebView; it can fail if the WebView refuses the clipboard write or read, which is then the finding. Short link unfurl: no POST on production; the sheet host rule is proven by unit tests and, after deploy, by `GET /s/<code>?meta=1` only if a sheet link already exists. Not covered: a real chat app's unfurl.
- **Polish:** (a) above; (b) computed `border` and `box-shadow` on the card; (c) `bash frontend/scripts/brand/check_apostrophes.sh` prints 0 and exits 0, and a text scan of the proven pages finds no `'` between letters; (d) cold-start screenshot on the emulator after installing the new APK (check the build stamp first; an old APK is the false pass), crop the icon and compare edge sharpness with the old capture; (e) computed stroke width and the `::before` background on the active tab, at 390 and at 360 with the six-tab bar (label inside its column); (f) the 404 at 390x844: nothing between the content and the tab bar, the footer fully visible after scrolling; the board at full scroll: the footer's bottom edge is above the top of `mobile-upload-cta` (`getBoundingClientRect`).
- **Sheet in the app:** with the rebuilt APK on the emulator, home with the `as_of` body fulfilled over CDP shows `week-sheet` once.
- **Not covered by this plan:** the real week turn at 00:00 ET tonight happens after the run; nobody sees the real Monday-morning sheet or the real week-6 PNG without `as_of` unless a check is run after midnight. A real phone (only the emulator), iOS Safari's file share, and a chat app's unfurl.

## 9. Not covered, and open questions for the owner
- Bug, recorded not fixed: the general upload `/lift/upload` posts `competition_id: '1'` into a uuid column and very likely cannot create an attempt (read from code, not exercised). This run removes the status page's link to it and leaves "Upload Again" and every other link to it as they are.
- Members on an installed older APK see none of this until they install the APK this run publishes; the ship note's first line carries the new APK link.
- In the app the sheet is shared as a link, not an image (5.3); the share plugin is the flip.
- The sheet shows once per device, not per person. A keyless device first opened on Thursday or later never shows that week's sheet. The ended sheet shows only within 7 days of the end.
- `min-h-[100svh]` is not understood by old WebViews; they fall back to `100vh`, where the footer's first line can peek above the tab bar as today.
- Warm-up-only rows have no first week and see no sheet until they bank a set in the club.
- Non-club challenges and the general upload get no sitting line. Share links from the app point at the Capacitor origin for every share except the sheet.
- A crawler that reads the sheet while a set is still being counted gets a `no-store` image, but chat apps cache what they read; the card can lag by that set.
- Owner: who posts the sheet in the chat (any member can today); whether the sheet may ever be mailed (no, by default); what runs after 12-27 (the sheet says only that the board stays up); whether "met it Monday" ordering among members who met feels like a ranking; whether a member's display name may go on a shared image as typed (one real name is a 15-character dotted handle; the board already shows it publicly, and the sheet image renders it truncated, never stored).

## 10. Where this differs from `direction.md` and the critic, and why
- Direction: "Go again" and "See the sheet" on wait and verdict. Here the label follows the destination ("Record another set" / "Record a set"), per the first spec's one-verb rule.
- Direction and scope: "the main action is the next set". Two exceptions: in the "Which lift was this?" state the lift picker stays the only primary (an unpicked `Auto` upload banks nothing), and with no open board (general upload, ended club) there is no next-set at all, because the general upload very likely cannot create an attempt.
- Direction: sheets are paper with Ink outlines everywhere. Here only the Monday sheet is a paper object on the dark ground (the critic's "paper as an object on a dark ground"); the result and waiting cards get a Pencil edge on Night, because a paper theme is out of scope.
- Direction: missed week "Week 5 wasn't yours. Sheet's open again, at 100." Kept, with the new quota from data, not a fixed 100, and only on the viewer's own row and sheet; others see today's dash. On the Monday sheet the number moves to the bar below it, so it is not said twice. The critic's grafted "The bar's back at 100" is not used: most rows' bars never left 100.
- Direction: "who met last week, whose each lift was". Lift ownership (titles) is out of scope, so the sheet lists who met and on which day, never who led a type.
- Direction mock: the board drops rank and points; here the board is unchanged.
- Direction mock tabs (Club / Record / Honours / You) and the night frame's pushup "didn't go deep enough" line are not drawn or built. The active tab is marked by a bar and icon weight, not bold, so the six-tab bar fits at 360.
- Direction: "Sheet's open" as one ritual. Here also a final-week, an ended and a past-week variant, because the club ends on 12-27 and links get opened late.
- Direction: the sheet "goes in the group chat as an image". In the Android app it goes as a link whose unfurl is the image (no share plugin installed).
- Critic (study): "a sitting was defined with a 30-minute gap". Here 20 minutes: on 12-13 a 29-minute gap separated two visits by the viewer; the spec critic's recompute found 2 pairs between 20 and 30 minutes across all uploads, so the choice changes few sittings either way.
- Critic finding 5 and Recommendation: the image needs the social image path working; the sheet image uses the short-link pipeline with a new kind that points at a live route rather than a stored card.
- Critic finding 4: "next set" existed as a secondary button; here it becomes primary (with the two exceptions above) and is added to the waiting screen, with the sitting total, as the critic said was the new part.

## 11. Critique outcomes (revision 2, from `notes-spec-critique.md`)
| Id | Outcome |
|---|---|
| M1 | Changed. Section 3 uses `this_week.pending`: waiting "plus {p} being counted", "First set" never while `p >= 2`, result ", {p} more being counted", a 15 s board refetch only while another set is pending (stop rules and request count stated), unit vectors listed. Frame S1 redrawn with `p = 2`. |
| M2 | Changed. Section 4: in the "Which lift was this?" state `next-set` is secondary and the picker is the only primary. New frame S4. |
| M3 | Changed. No open board means no `next-set`; "See your result" stays primary; the status page's link to `/lift/upload` is removed; the general upload is a recorded bug (section 9), read from code. |
| M4 | Changed. `ConsistencyWeekTable` gets `isViewer`, `history`, `warmupLifts`; the sentence and "reset" only on the viewer's row; other rows keep the dash, "first week" shows on all rows. Frame W5 redrawn with both cases. |
| M5 | Changed. Viewer `weeks[c].pending > 0`: no show, no key. `build_week_sheet` returns `pending`; the PNG route sends `no-store` and skips its cache while pending; sheet short links point at the live route and are never stored. |
| M6 | Changed. Past-week variant defined (5.2); `?sheet=` precedence and key rule defined (5.1); image footer rule for past weeks (5.3). |
| M7 | Changed. The board never opens the sheet with `upload=1`/`record=1`, the form or recorder open, or an upload in flight; the key is written only when the dialog is on top and visible. |
| M8 | Changed. Home also fetches a consistency club ended within 7 days, for the sheet only; the count is over the weeks the member was in, dropped at one week; keyless ended sheets show only within 7 days (the one clock use). |
| M9 | Changed. In the app the sheet is a link; the toast says "Copied a link to the sheet."; the share plugin is the recorded flip; the emulator proof taps the button with `/short-link` fulfilled over CDP and reads the clipboard back. |
| M10 | Changed. Committed `frontend/scripts/brand/check_apostrophes.sh` (7fe28eb): pattern includes `}'`, scans index.html, manifest, Capacitor config, Android strings and backend unfurl defaults (decided in), applies exclusions by path, prints a count (96 today, exit 1). Appendix A is its output. Canary lines named. |
| M11 | Changed. `Layout` `phoneClearance` prop; the board passes `"tabs-and-cta"` for a 12rem footer bottom padding. New frame P5 at full scroll; proof checks footer bottom against the CTA top. |
| M12 | Changed. Proof plan rewritten: tonight week 5 (200), week 6 (400) and week 6 with admin `as_of` (route accepts it); `page.clock` instead of rewriting `attempt_created_at`; clocks set for final and ended, home checked; week table, upload-gate, `?sheet` non-member, long-name checks added; non-GETs aborted; weeks 7-8 met branches named as unit-vector-only; the real midnight turn named as not covered. |
| M13 | Changed. 5.5 and section 9 say an installed older APK shows nothing until replaced; ship note leads with the APK link; proof includes the sheet in the rebuilt app. |
| m1 | Changed. `next-set` renders only once `result.user_id` has loaded. |
| m2 | Changed. Missing anchor hides the line; the total stops at this set; the queued state's placement is stated. |
| m3 | Changed. One plural rule, halves stated; S1 redrawn to the copy table with the leader line and "You can safely close this page". |
| m4 | Changed. `attempt_id` added to `history`; the anchor matches on it. |
| m5 | Changed. Listed in section 10. |
| m6 | Changed. Owner question in section 9; frames W1, W4b and W6 use a 15-character unbroken mock handle; render test and proof check truncation. |
| m7 | Changed. Sheet kind only when the target host is the production frontend. |
| m8 | Changed. Prefetch kept on open (so the tap has no await) with a 300 s in-process PNG cache per `(competition_id, week)`. |
| m9 | Changed. The missed line on the sheet drops ", at {q}"; the bar carries it. W2 redrawn. |
| m10 | Changed. Measured at 360: bold "Champions" (63 px) overflows a 60 px column, medium is 60 px. Active labels stay medium; the bar and icon stroke carry the difference. Frame P3-tabs-360. |
| m11 | Changed. All three in section 9; warm-up-only rows have no first week and no sheet until a scored upload; `phone-fill` falls back to `100vh`. |

## Appendix A: straight apostrophes left in visible copy (output of `bash frontend/scripts/brand/check_apostrophes.sh` at 7fe28eb)
Every line is a string to change. The acceptance is that the command prints 0.

```
src/App.tsx:19:      const baseTitle = "Tom's Gym";
src/components/VideoRetention.tsx:74:      ? "You asked us to delete this video. We'll delete it once you pick a lift type and it has been re-analysed."
src/components/VideoRetention.tsx:75:      : "You asked us to delete this video. It hasn't been deleted yet; we'll keep trying and email you when it's gone."}
src/components/home/PromptList.tsx:279:      Tonight's to-do
src/components/PasswordResetForm.tsx:125:                    We've sent a password reset link to your email address. Please check your inbox and follow the instructions.
src/components/StreakCard.tsx:51:        ogTitle: `${streak.weeks}-week streak on Tom's Gym`,
src/components/VideoPlayer.tsx:45:    content: "Impressive weight! What's your training program like?",
src/components/challenge/ConsistencyWeekTable.tsx:54:        <div>Can&apos;t compare yet</div>
src/components/challenge/ConsistencyWeekTable.tsx:56:          ? sub("The board couldn't reload")
src/components/challenge/ConsistencyWeekTable.tsx:59:            : sub(`${c.failedLoads} couldn't load`)}
src/components/challenge/ConsistencyHero.tsx:255:          This week&apos;s uploads <span className="text-white/60">· {uploads.length}</span>
src/components/challenge/ConsistencyHero.tsx:276:                      ? "Couldn't refresh · Try again"
src/components/challenge/StandingCard.tsx:113:          You're <span className="font-semibold text-[#7fb0ff]">#1</span> — defend your lead.
src/components/challenge/AttemptHistory.tsx:77:      <div className="px-3.5 py-2 text-xs text-muted-foreground">Couldn't load attempts.</div>
src/components/challenge/clubBreakdown.ts:107:  error: "couldn't load",
src/components/challenge/metric.ts:70:    `Hit the weekly quota for +${r.quota_bonus} and next week's goes up ${r.ramp}; miss it and it resets to ${r.base_quota}. ` +
src/components/challenge/Podium.tsx:98:        <Link to={clipHref} aria-label={`Watch ${row.name || "athlete"}'s clip`}>
src/components/challenge/LeaderboardRow.tsx:89:      aria-label={row.video_deleted ? `View ${row.name || "athlete"}'s result (video deleted)` : `Watch ${row.name || "athlete"}'s clip`}
src/components/challenge/YouRow.tsx:67:              {email ? `Is this you? ${email}` : "This device doesn't know who you are yet"}
src/components/challenge/LiftTypeLine.tsx:34:  return e?.response?.data?.error || "Couldn't change the lift type. Try again.";
src/components/challenge/LiftTypeLine.tsx:167:            <p className="mt-1 text-sm text-muted-foreground">We'll re-analyze your video as the lift you pick.</p>
src/lib/standing.ts:253:    return `I'm ${place} ${where} — ${score}. ${dare}`;
src/lib/autoLiftType.ts:2:export const AUTO_HELPER = "We'll work out the lift from your video. You can change it after.";
src/lib/data.ts:215:    name: "Tom's Gym Premium T-Shirt",
src/lib/liftCoaching.ts:74:    "You're lowering too quickly — control the descent and take about twice as long to lower as you do to lift.",
src/lib/liftCoaching.ts:76:    "You're lowering too slowly or pausing — keep the descent smooth and continuous, roughly twice your lifting speed.",
src/lib/liftCoaching.ts:82:      fail: "You're not using your full range — extend all the way at the bottom and squeeze at the top of each curl.",
src/lib/liftCoaching.ts:85:      fail: "You're dropping the weight on the way down — lower it slowly and stay in control of every rep.",
src/lib/liftCoaching.ts:91:      fail: "You're swinging your shoulders to lift — keep them still and let your biceps do the work.",
src/lib/liftCoaching.ts:97:      fail: "You're cutting the squat short — sink to at least parallel and drive all the way back up to standing.",
src/lib/liftCoaching.ts:100:      fail: "You're descending too fast — control the way down instead of dropping into the bottom.",
src/lib/liftCoaching.ts:106:      fail: "You're using body swing for momentum — keep your torso steady and drive the weight with your legs.",
src/lib/liftCoaching.ts:112:      fail: "You're not using full range — bring the bar to your chest and press to full lockout every rep.",
src/lib/liftCoaching.ts:115:      fail: "You're letting the bar fall — lower it under control to your chest instead of bouncing it.",
src/lib/liftCoaching.ts:127:      fail: "You're not covering the full hinge — start with the bar low and stand all the way tall at the top.",
src/lib/liftCoaching.ts:130:      fail: "You didn't finish fully upright — stand tall and squeeze your glutes to lock out at the top.",
src/lib/liftCoaching.ts:136:      fail: "You're dropping the bar on the way down — lower it under control rather than letting it fall.",
src/lib/liftCoaching.ts:146:      fail: "You're cutting the range short — lower until your chest is near the floor and press all the way to straight arms.",
src/lib/liftCoaching.ts:149:      fail: "You're dropping into the bottom — lower yourself under control instead of collapsing to the floor.",
src/lib/liftCoaching.ts:163:      fail: "You're cutting the range short — lower your shoulders back to the floor and lift your head and shoulders clearly off it each rep.",
src/lib/liftCoaching.ts:166:      fail: "You're dropping back down — lower your torso under control instead of falling to the floor.",
src/lib/liftCoaching.ts:206:    C: "Decent set — sloppy reps don't count, so clean up the flagged metrics to bank more of them.",
src/lib/streak.ts:83:    case 2: return "Two weeks straight — it's a habit now.";
src/lib/constants.ts:1:export const APP_NAME = "Tom's Gym";
src/lib/videoRetention.ts:5:  "We'll analyse it, keep only your score, and email you when the video is gone.";
src/pages/Terms.tsx:18:            Tom's Gym is a hobby project for analyzing your lifting, bowling, and golf. By
src/pages/Terms.tsx:19:            uploading a video or photo you confirm it's yours to share and that you're okay
src/pages/Terms.tsx:24:            Please keep it friendly: don't upload content that isn't yours, that's illegal, or
src/pages/Terms.tsx:25:            that you wouldn't want other people to see. Anything you upload may be shown publicly
src/pages/Store.tsx:59:          A preview of the gear we're planning. Checkout isn't live yet — nothing here can be purchased.
src/pages/TicketList.tsx:123:              This page is for Tom's Gym staff. Enter the admin token to continue.
src/pages/FileTicket.tsx:74:    { value: "feature", label: "Request a feature", icon: <Lightbulb className="w-5 h-5" />, hint: "An idea to make Tom's Gym better." },
src/pages/FileTicket.tsx:156:                            ? "e.g. Video won't upload on my phone"
src/pages/FindProfilePage.tsx:137:          lift, bowl, or round and we'll take you straight to your profile — no
src/pages/ChallengeDetail.tsx:346:            ? `Logged to ${email}'s profile. This device stays on its current profile.`
src/pages/ChallengeDetail.tsx:894:        title: code === 409 ? "Video was deleted" : "Couldn't start the analysis",
src/pages/ChallengeDetail.tsx:897:            ? "This video was deleted after analysis, so it can't be analysed again."
src/pages/ChallengeDetail.tsx:1145:                Your lift is uploaded and being analyzed — it&apos;ll appear on the
src/pages/AnalysisStatus.tsx:224:          ? "This video was deleted after analysis, so it can't be analysed again."
src/pages/AnalysisStatus.tsx:227:            : "Couldn't start the analysis. Try again in a moment.",
src/pages/AnalysisStatus.tsx:247:            ? "Couldn't refresh · Try again"
src/pages/AnalysisStatus.tsx:420:                    {noResult ? "No analysis found" : unreachable ? "Couldn't reach the server" : "This analysis looks stuck"}
src/pages/AnalysisStatus.tsx:457:                          ? "We couldn't tell from the video. Pick one and we'll count it."
src/pages/AnalysisStatus.tsx:458:                          : "We couldn't tell from the video, so it isn't counted yet."}
src/pages/AnalysisStatus.tsx:540:                      Your video will be deleted when analysis finishes. Only your score is kept, and we'll email you when the video is gone.
src/pages/AnalysisStatus.tsx:554:                        "Nobody on the board yet — you're first in."
src/pages/AnalysisStatus.tsx:562:                      <span>We'll email you a link when it's ready.</span>
src/pages/UploadVideo.tsx:214:            description: "Video was uploaded but may not be fully linked to your profile. Please contact support if you don't see it in your profile.",
src/pages/UploadChooser.tsx:46:          Pick a sport to start — each upload gives you analysis you can't get anywhere else.
src/pages/Privacy.tsx:19:            When you use Tom's Gym we store the email address you provide and the videos and
src/pages/Privacy.tsx:21:            along with the analysis results we generate from them. That's it — we don't sell
src/pages/Privacy.tsx:27:            listings, and are reachable by anyone with the link. Please don't upload anything
src/pages/Privacy.tsx:39:            and we'll delete your data. Include the email address you uploaded with so we can
src/pages/VideoPlayer.tsx:48:  const blurb = (parts: (string | null)[]) => parts.filter(Boolean).join(" · ") || "Graded on Tom's Gym";
src/pages/VideoPlayer.tsx:183:        : `${name}'s ${lift} on Tom's Gym`;
src/pages/VideoPlayer.tsx:187:          ogTitle: `${name}'s ${lift}`,
src/pages/VideoPlayer.tsx:609:                        The video's own counter shows the first count.
src/pages/VideoPlayer.tsx:623:                            title={`View ${videoData.participant_name}'s profile`}
src/pages/VideoPlayer.tsx:738:                                    We couldn't reliably track your {report?.lift_type === 'plank' ? 'body' : 'reps'} in
src/pages/HallOfChampions.tsx:48:          <p className="text-sm text-muted-foreground">Couldn't load the hall right now. Try again in a moment.</p>
src/pages/SignIn.tsx:52:              If an account exists for that email, we've sent a one-time sign-in
src/pages/SignIn.tsx:59:              No password needed. Enter your email and we'll send you a one-time
src/pages/About.tsx:39:                  There's no account or password to create. Browse our available competitions, pick
index.html:6:    <title>Tom's Gym</title>
index.html:8:    <meta name="author" content="Tom's Gym" />
index.html:20:    <meta property="og:title" content="Tom's Gym" />
public/manifest.json:2:  "short_name": "Tom's Gym",
public/manifest.json:3:  "name": "Tom's Gym",
capacitor.config.ts:5:  appName: "Tom's Gym",
android/app/src/main/res/values/strings.xml:3:    <string name="app_name">Tom\'s Gym</string>
android/app/src/main/res/values/strings.xml:4:    <string name="title_activity_main">Tom\'s Gym</string>
../backend/toms_gym/routes/short_link_routes.py:170:            getattr(row, 'og_title', None) or "Tom's Gym",
../backend/toms_gym/routes/short_link_routes.py:221:            getattr(row, 'og_title', None) or "Tom's Gym",
../backend/toms_gym/routes/short_link_routes.py:222:            getattr(row, 'og_description', None) or "See the analysis on Tom's Gym.",
../backend/toms_gym/integrations/og_card.py:181:    t = html.escape(title or "Tom's Gym")
../backend/toms_gym/integrations/og_card.py:182:    d = html.escape(description or "See the analysis on Tom's Gym.")
straight apostrophes in visible copy: 96
```

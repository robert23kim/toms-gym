# See you at Tom's: steps 1 and 2 (build spec, 2026-12-13, revision 2)

Brand direction B ("See you at Tom's") from the 2026-12-13 brand study, shipped dark ("after hours").
This spec is the contract for the builders. They do not need the study. Where the spec says nothing,
make the smallest change and record it in the session notes. Revision 2 answers the critique; section 12
lists each finding and what changed.

Design files live outside the repo, in `docs/sessions/2026-12-13-see-you-at-toms/design/` in the main tree:
`frames/*.png` (phone, 390x844 @2x), `outside/*.png` (icons, social image, share cards), `fonts/`
(the built font files with their OFL licences), and `tools/` (the generators and checks). The frames are
drawn from the real class lists of the components they show, with the token swap applied and the board's
hard-coded colours left as they are. Section 9.1 lists where a frame still differs from the app.

## 1. Scope

**In:**
- Outside the app:
  - launcher icon and label ("Tom's Gym", with its apostrophe), splash, favicon and PWA icons, manifest;
  - the social image at `/opengraph-image.png` (404 today) with absolute social tags;
  - the share card;
  - an e-mail subject that carries the number.
- The words:
  - one verb for the core action, "Record a set";
  - apostrophe headlines for the home prompt, the waiting screen, the result headline, the board's quota-met line, the upload error and the 404 page;
  - retire the "global lifting community" and "Online Lifting Competitions for Everyone" pitch in the meta tags and on About.
- The type: a display face (Fraunces 900) and a note face (Caveat 700), self-hosted in the web bundle and the APK, plus TTF files for the share card.
- After-hours colour tokens in `frontend/src/index.css` (Night ground, Sheet text, mark, highlighter, radius), and one wordmark component with a red apostrophe.

**Out** (do not build, do not "prepare for", do not mock as if shipping):
- Deck step 3: "next set" as the main action with a sitting total, the Monday sheet, the "first week" label, the missed-week sentence.
- Deck step 4: carrying members over after 2026-12-27, and ended boards pointing to the open one.
- A paper (light) theme in the app, and rebuilding the board's hard-coded colour classes.
- Any pushup or squat "did not count" line, and any per-rep row beyond what the app shows today.
- The critic's cut list:
  - haptics;
  - the "Honours" rename, or any tab change;
  - an invite that names the inviter;
  - title handover ("Squats are Casey's");
  - removing rank or points from the board;
  - any new e-mail.
- Redesigning the landing page or Champions, and replacing the lucide icons.

**Default decisions.** These follow the study's recommendation; the owner has not confirmed them. Each is cheap to flip.

| Decision | Taken | How to flip |
|---|---|---|
| Ground | Dark first. Paper appears only as objects: the share card, the social image, the launcher icon. | Token table only (section 2). |
| Rank and points on the board | Kept exactly as today. | Not touched. |
| Tabs | Not renamed or restructured. | Not touched. |
| Saying a rep did not count | Only what the app says today: situps, clean and half. | Not touched. |
| Monday sheet | Not built. Nothing new is e-mailed. | n/a |
| After the 100 Club ends on 2026-12-27 | Undecided. Nothing here depends on it. Every club-derived line has a fallback for `status` upcoming or ended. | n/a |
| Launcher icon | The **T' monogram** (Ink T, red mark, on Paper), not the mark alone (section 7.1). | Swap the generator variant `t` for `mark`. |
| `--accent` | Sheet (cream), not a colour. The brand has no blue. | One token (Highlighter is the alternative). |
| Two actions, two labels | "Record a set" sends a set to a challenge board. "Upload a lift" is the generic graded upload, which goes to no board (section 5.2). | Labels only, in `lib/prompts.ts`, `metric.ts`, `LiftHub.tsx`, `AnalysisStatus.tsx`, `ChallengeDetail.tsx`. |
| About's team block | Removed (section 5, M2). | Restore from git. |
| E-mail sender name | `From: Tom's Gym <address>` (section 6). Not a new e-mail. | One header. |

## 2. Colour

Night ground; Sheet for text; Ink and Pencil as the two dark surfaces; Rule for second-voice text.
`index.css` stores bare HSL triples (`H S% L%`), because classes use `hsl(var(--x) / alpha)`. Keep that
format. Every triple below converts back to its hex exactly: `design/tools/contrast.py` does the
HSL-to-hex round trip for each token and exits 1 on a mismatch (mutation-checked: with `--mark` at
`8 74.2% 44.1%` it prints `#C4331D … MISMATCH`). Chromium agrees: the frame's `hsl(8.3 74.2% 44.1%)`
computes to `rgb(196, 52, 29)` (`design/tools/fitcheck.mjs`).

### 2.1 Token table for `frontend/src/index.css` `:root`

| Token | Today | New | Hex |
|---|---|---|---|
| `--background` | `240 10% 3.9%` | `36 9.8% 10%` | Night #1C1A17 |
| `--foreground` | `0 0% 98%` | `40 66.7% 96.5%` | Sheet #FCF8F0 |
| `--card` | `240 10% 3.9%` | `36 9.8% 10%` | Night |
| `--card-foreground` | `0 0% 98%` | `40 66.7% 96.5%` | Sheet |
| `--popover` | `240 10% 3.9%` | `36 9.8% 10%` | Night |
| `--popover-foreground` | `0 0% 98%` | `40 66.7% 96.5%` | Sheet |
| `--primary` | `0 0% 98%` | `40 66.7% 96.5%` | Sheet |
| `--primary-foreground` | `240 5.9% 10%` | `227 40.7% 17.8%` | Ink #1B2340 |
| `--secondary` | `240 3.7% 15.9%` | `225 11.7% 40.4%` | Pencil #5B6173 |
| `--secondary-foreground` | `0 0% 98%` | `40 66.7% 96.5%` | Sheet |
| `--muted` | `240 3.7% 15.9%` | `227 40.7% 17.8%` | Ink |
| `--muted-foreground` | `240 5% 64.9%` | `39 29.6% 78.8%` | Rule #D9CEB9 |
| `--accent` | `220 90% 56%` (blue) | `40 66.7% 96.5%` | Sheet |
| `--accent-foreground` | `0 0% 98%` | `227 40.7% 17.8%` | Ink |
| `--destructive` | `0 84.2% 60.2%` | unchanged | #EF4444, kept distinct from Mark |
| `--destructive-foreground` | `0 0% 98%` | unchanged | |
| `--border` | `240 3.7% 15.9%` | `225 11.7% 40.4%` | Pencil |
| `--input` | `240 3.7% 15.9%` | `225 11.7% 40.4%` | Pencil |
| `--ring` | `240 4.9% 83.9%` | `40.6 77.5% 60%` | Highlighter #E8B54A |
| `--radius` | `0.75rem` | `0.25rem` | 4 px |
| `--mark` (new) | | `8.3 74.2% 44.1%` | Mark #C4341D |
| `--highlighter` (new) | | `40.6 77.5% 60%` | Highlighter #E8B54A |

`frontend/tailwind.config.ts`:
- Add to `colors`: `mark: "hsl(var(--mark))"` and `highlighter: "hsl(var(--highlighter))"`.
- `borderRadius` becomes `lg: "var(--radius)"`, `md: "calc(var(--radius) - 1px)"`, `sm: "calc(var(--radius) - 2px)"`. With today's `- 4px`, a 4 px radius would turn `rounded-sm` into 0.

**`--accent` going from blue to Sheet needs ten class edits.** Ten solid `bg-accent` elements set `text-white`. On Sheet that is white on cream, about 1.05:1:
- `components/CreateProfile.tsx` 1, `components/Login.tsx` 1, `components/WeeklyLiftsTable.tsx` 1;
- `pages/AuthError.tsx` 1, `pages/Challenges.tsx` 1, `pages/Profile.tsx` 4, `pages/Store.tsx` 1.

Each gets `text-accent-foreground` instead of `text-white`. Seven more solid `bg-accent` lines have no `text-accent-foreground` on the same line, and the builder checks the text colour each actually gets:
- `components/Navbar.tsx` (around the mobile menu), `components/VideoPlayer.tsx`;
- `components/ui/calendar.tsx`, `ui/dialog.tsx`, `ui/dropdown-menu.tsx` (shadcn hover/selected states: Sheet behind `text-foreground`, which is also Sheet, so they must use `text-accent-foreground`);
- `components/lifting/PlankSteadiness.tsx`, `pages/BowlingInsights.tsx`.

Acceptance: `git grep -nE 'bg-accent[^/-]' HEAD -- 'frontend/src/*.tsx' ':!*__tests__*' | grep -c text-white` returns 0 lines. It returned 10 at `cd925f6`, so the check can fail. The builder also greps for `text-white` set on the same element through a separate `cn()`/ternary branch.

**`text-accent` (cream text) on about 41 lines in 18 files** (`git grep -nE 'text-accent([^-]|$)' cd925f6 -- frontend/src ':!*__tests__*' ':!*.test.*'`, `text-accent-foreground` excluded). With `--accent` at Sheet these render in body colour. Decisions:

| Where | Today | After | Decision |
|---|---|---|---|
| `components/VideoPlayer.tsx` (5 lines): `hover:text-accent` on a `text-white` base | hover turns blue | hover would be invisible | Change `hover:text-accent` to `hover:text-highlighter` on those five lines. |
| `components/Navbar.tsx`, the logout button (`text-accent hover:text-accent/90`) | blue, slightly dimmer on hover | Sheet, slightly dimmer on hover | Accepted: the hover still changes, and the icon button keeps its own affordance. |
| `components/BottomTabBar.tsx` active tab | blue vs grey | Sheet vs Rule, plus `aria-current` | Accepted; open question 11.1. |
| `pages/Profile.tsx` tabs `border-accent text-accent` | blue | Sheet text with a Sheet underline border | Accepted: the border still marks the active tab. |
| A `text-accent` link inside running text (`pages/Terms.tsx`, `pages/Privacy.tsx`; the About one is removed with the team block) | blue | would look like body text | Add `underline underline-offset-2` to each. |
| Chips, pills, icon tiles (`bg-accent/10 text-accent`: `home/PromptList.tsx`, `IconTile`, `HubPage`, `RowCard`, `ConsistencyResult`'s link, and the rest) | blue on blue tint | Sheet on a cream tint (12.42 on Night, 9.28 on a glass row) | Accepted. |

**What the radius reaches.** Only the `rounded-lg`, `-md` and `-sm` classes follow `--radius`. The critic counted 360 of 667 `rounded` classes. `rounded-full`, `-xl` (12 px), `-2xl` (16 px) and bare `rounded` keep their size. That is accepted: home rows, chips, the streak card and `ConsistencyResult` keep their rounder corners (drawn so in the frames).

**Other surfaces that carry the old near-black.** Each moves to Night `#1C1A17`:
- `frontend/public/manifest.json`: `theme_color` and `background_color` (`#1a1b1e` today);
- `frontend/capacitor.config.ts`: `StatusBar.backgroundColor` (`#09090b`);
- `frontend/android/app/src/main/res/values/styles.xml`: `android:windowBackground`, `statusBarColor` and `navigationBarColor` (`#09090b`) in `AppTheme.NoActionBar`;
- `index.html`: add `<meta name="theme-color" content="#1C1A17">`.

### 2.2 Contrast of every pair used (WCAG 2.1, recomputed by `contrast.py`; alpha classes blended over Night)

| Text or mark on ground | Ratio | Use |
|---|---|---|
| Sheet on Night | 16.39 | all body text, headlines |
| Rule on Night | 11.14 | `text-muted-foreground` |
| Rule on Ink (`bg-muted`) | 9.90 | muted text on muted surfaces |
| Highlighter on Night | 9.21 | focus ring, the five hover states above |
| Ink on Sheet | 14.57 | primary/accent buttons |
| Sheet on Pencil | 5.83 | secondary buttons, `bg-secondary text-secondary-foreground` |
| Sheet on the glass row (`bg-secondary/30` over Night = #2F2F33) | 12.58 | home row titles |
| Rule on the glass row | 8.56 | |
| Destructive on Night | 4.61 | errors (unchanged) |
| **Destructive on the glass row** | **3.54** | **fails 4.5**: the 12 px error line inside a home row (`PromptList.tsx`, `text-xs text-destructive`). It becomes `text-red-400` (#F87171, 4.82 on the row). Off palette, listed in 2.3. |
| **Mark on Night** | **3.19** | **large glyphs only**: the mark may appear only inside display-face text of **20 px or larger** (900 weight; WCAG large text is >= 18.66 px bold). Never in body text, never under 20 px. |
| Mark on Ink | 2.83 | never |
| Ink on Night (surface vs ground) | 1.13 | `bg-muted` areas barely separate from the ground. Accepted. It also means **an Ink glyph on Night is invisible**: see the splash (7.2). |
| Pencil on Night (border) | 2.81 | borders. Decoration; today's border is about 1.4:1. |
| **Rule on Pencil** | **3.96** | **fails 4.5** where `text-muted-foreground` sits on solid `bg-secondary`. |
| Rule on `bg-secondary/60` over Night (#42454E) | 6.15 | passes |
| Rule on `bg-secondary/50` over Night (#3C3E45) | 6.85 | passes |
| On paper objects (card, social image, icon): Ink on Paper 13.03, Pencil on Paper 5.21, Mark on Paper 4.60 | | |

**The seven same-line `bg-secondary … text-muted-foreground` instances at `cd925f6`**
(`git grep -nE 'bg-secondary.*text-muted-foreground|text-muted-foreground.*bg-secondary' cd925f6 -- frontend/src ':!*__tests__*' ':!*.test.*'`;
`cn()` branches on other lines are not covered by this grep):

| File, by text | Class | Ratio | Fix |
|---|---|---|---|
| `components/StreakCard.tsx`, the not-done past day (`"bg-secondary text-muted-foreground"`) | solid | 3.96 | `bg-secondary text-secondary-foreground` (5.83). Drawn so in frame 01. |
| `components/bowling/NightCard.tsx` (`bg-secondary/60 text-muted-foreground`) | /60 | 6.15 | none |
| `components/challenge/RankChangeBanner.tsx` (`bg-secondary/60 text-muted-foreground`) | /60 | 6.15 | none |
| `components/challenge/ResultLadder.tsx` (`bg-secondary/60 px-2.5 …`) | /60 | 6.15 | none |
| `components/profile/LiftHistoryList.tsx` (`bg-secondary/50 text-muted-foreground`) | /50 | 6.85 | none |
| `pages/Store.tsx`, two disabled buttons (`bg-secondary/50 text-muted-foreground`) | /50 | 6.85 | none |

### 2.3 Stays off palette (on purpose, this run)

1. The board's hard-coded classes. Counts at `cd925f6` (regex counts; strings built at runtime are missed, and two counters got 829 and 836 in 83 files with slightly different regexes):
   - `ChallengeDetail.tsx` 72-73, `ConsistencyHero.tsx` 41, `ConsistencyWeekTable.tsx` 23-24, `YouRow.tsx` 23-25, `StandingCard.tsx` 11.

   This covers the blue quota card (`CARD_STYLE` rgba(47,123,246)), the ring colours, the amber rules text, the green "Ongoing" pill and the orange/yellow streak flame.
2. The club blue `#2f7bf6` in `ChallengeDetail.tsx`: **seven lines** (`git grep -n '#2f7bf6' cd925f6 -- frontend/src/pages/ChallengeDetail.tsx`): five solid buttons (the desktop header CTA, two in-page CTAs, the phone's sticky CTA and one more `h-14` action button), the upload progress fill, and one tinted callout (`border-[#2f7bf6]/30 bg-[#2f7bf6]/10`). Only button labels change. White on #2F7BF6 is 3.97:1 at 15-17 px medium; pre-existing, it stays.
3. `StreakCard`'s orange flame, the white numeral on it, and any emoji.
4. `--destructive` red (#EF4444), kept distinct from Mark; and `text-red-400` for the error line inside a home row (2.2).
5. The recorder (`.recorder-*` in `index.css`, Roboto) is untouched.
6. Every `text-white`, `bg-black` and palette-numbered class elsewhere. On a dark ground they still read. Rebuilding them is the paper-theme job (out).

## 3. Type

### 3.1 Files

Source: google/fonts `main`, `ofl/fraunces/Fraunces[SOFT,WONK,opsz,wght].ttf` (sha256 `177ff6c0…958abbb`) and `ofl/caveat/Caveat[wght].ttf` (sha256 `0bdb6b66…c4157988`), OFL 1.1.

I built **static instances**, not the variable file. Reasons: the direction uses four axes, Pillow's basic layout cannot set them, and a small first paint matters. `rvrn` substitutions are baked into the cmap so that browsers and Pillow draw the same glyphs. WONK=1 was checked to survive instancing.

The web (woff2) Latin subset covers U+0020-007E and U+00A0-00FF, plus:
- ’ ‘ “ ” (U+2019, U+2018, U+201C, U+201D);
- – — (U+2013, U+2014);
- … • ′ − × (U+2026, U+2022, U+2032, U+2212, U+00D7);
- U+2190/2192 requested, but Fraunces has no arrows. The "→" in "See the board →" stays in the body face.

**OpenType features kept.** The web Fraunces keeps GSUB `case` and `liga` only; the TTFs keep `case`, `liga` and `ss01` (plus `rvrn` on SemiBold). **Neither has `tnum`**: numerals are proportional, `tabular-nums` does nothing on these faces, and no class in this spec uses it on display text. The result headline's fit rule (5.1) uses the widest digit, so it does not need tabular figures.

| File | Axes | Size | Goes to |
|---|---|---|---|
| `Fraunces-Black.woff2` | wght 900, opsz 144, SOFT 100, WONK 1 | 15,996 B | `frontend/public/fonts/fraunces-black-v1.woff2` |
| `Caveat-Bold.woff2` | wght 700 | 47,644 B | `frontend/public/fonts/caveat-bold-v1.woff2` |
| `Fraunces-Black.ttf` | as above, not subset (624 code points) | 73,012 B | `backend/toms_gym/assets/fonts/Fraunces-Black.ttf` |
| `Fraunces-SemiBold.ttf` | wght 600, opsz 24, SOFT 50, WONK 0, not subset | 73,212 B | `backend/toms_gym/assets/fonts/Fraunces-SemiBold.ttf` (card only) |
| `Caveat-Bold.ttf` | wght 700, not subset (753 code points) | 266,640 B | `backend/toms_gym/assets/fonts/Caveat-Bold.ttf` |
| `OFL-Fraunces.txt`, `OFL-Caveat.txt` | | | next to the fonts in both places |

Web total: **63,640 B (62.1 KiB)** for two files. The card TTFs are not subset; the kicker carries a name, and section 8 says what happens to characters the fonts lack.

**Why `public/`, with a version in the name:** `index.html` can preload a fixed URL; the files travel into `dist/` and so into the APK; the name changes when the font does (nginx caches long).

**Rebuild:** commit `design/tools/build_fonts.py` as `tools/brand/build_fonts.py`. Run it from a throwaway venv (`python3 -m venv /tmp/fv && /tmp/fv/bin/pip install fonttools brotli`), **never** the backend venv: `python -I tools/brand/build_fonts.py <dir with the two VF files> <out>`.

**nginx** (`frontend/nginx.conf.template`): add `woff2` to the static regex (`\.(js|css|png|jpg|jpeg|gif|ico|svg|woff2)$`). Today a `.woff2` falls into `location /` and is sent `no-store`.

### 3.2 CSS

In `frontend/src/index.css`, outside the `@layer` blocks:

```css
@font-face { font-family: "Fraunces Brand"; src: url("/fonts/fraunces-black-v1.woff2") format("woff2"); font-weight: 900; font-style: normal; font-display: swap; }
@font-face { font-family: "Caveat Brand"; src: url("/fonts/caveat-bold-v1.woff2") format("woff2"); font-weight: 700; font-style: normal; font-display: swap; }
```

In `index.html`, add one preload for the display face only:
`<link rel="preload" href="/fonts/fraunces-black-v1.woff2" as="font" type="font/woff2" crossorigin>`.

In `tailwind.config.ts` `extend.fontFamily`:
- `display: ['"Fraunces Brand"', "Georgia", "serif"]`
- `note: ['"Caveat Brand"', "cursive"]`

`sans` is **not** changed: body text stays the system face (section 10).

No request may go to `fonts.googleapis.com` or `fonts.gstatic.com`.

### 3.3 Where the display face goes

A `fontFamily` default does not reach headings, so each gets `font-display font-black` (Fraunces) or `font-note font-bold` (Caveat):

1. `components/brand/Wordmark.tsx` (new): the whole wordmark.
2. `pages/AnalysisStatus.tsx`, lifting kind only:
   - the reveal `h1` (row R1, with the fit rule in 5.1);
   - the processing and queued `h1` (rows W1, W2);
   - the processing note and the "{clean} clean of {total} · sloppy reps count half" line in `font-note` at 24 px, `text-muted-foreground`, wrapping allowed.
3. `pages/Index.tsx`: the new club headline `h1` (row H1).
4. `pages/NotFound.tsx`: the `h1`.
5. `pages/ChallengeDetail.tsx`: the challenge title `h1` ("The 100 Club"), keeping its `text-[27px] sm:text-4xl lg:text-[42px]` sizes.
6. `pages/About.tsx`: the page `h1`.

Nothing else in this run.

## 4. Wordmark

One component, `frontend/src/components/brand/Wordmark.tsx`:

```tsx
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span data-testid="brand-wordmark" className={`font-display font-black tracking-tight leading-none ${className}`}>
      Tom<span data-testid="brand-mark" className="text-mark">’</span>s Gym
    </span>
  );
}
```

- The apostrophe is the typographic U+2019 in `text-mark`. The accessible name stays "Tom’s Gym" (contiguous text; nothing is aria-hidden).
- Minimum rendered size is 20 px, because of Mark on Night.
- **Replaces:** in `components/Navbar.tsx`, the `<Dumbbell size={28} className="text-accent" />` and the `<span …>Tom's Gym</span>` inside the home `Link` become `<Wordmark className="text-[26px]" />`.
- **Does not replace:** other "Tom's Gym" strings in prose (Terms, Privacy, toasts, `APP_NAME`, document titles). They stay plain text.
- Test ids are fixed: `brand-wordmark` and `brand-mark`. A test asserts that `brand-mark` has class `text-mark` and that the wordmark's text is `Tom’s Gym`.

## 5. Copy

Rules, not mock values. "fmt" means `formatScoreValue(x, "consistency")`: whole numbers, or one decimal when a half-credit situp makes it `.5`. "Club" means the competition's board has `metric === "consistency"` and a `consistency` block. Every apostrophe in UI copy is U+2019. Find each string by its text, never by a line number.

| # | Where (file) | Find today | New | Numbers come from | Fallback |
|---|---|---|---|---|---|
| H1 | `pages/Index.tsx` (render) + `lib/prompts.ts` (new pure `consistencyHeadline(board, userId)` beside `consistencyPill`, fed from the same `getChallengeLeaderboard` call Index already makes for the pill) | *(new; no text today)* | `h1`, display face, `text-[40px] leading-[1.05] text-balance`, **centred** (the Index container is `text-center`); wrapping to two lines is allowed (at 40 px "You’re 100 short." is about 304 px, one line in the 328 px column at 360; a four-digit gap or a larger week number may wrap). **Not met:** "You’re {fmt(quota − lifts)} short." **Met:** "Week {week_index}’s yours." Rendered for a returning viewer as `<div className="flex flex-col gap-6">{headline}{todo}</div>`, so the headline sits 24 px above "Tonight's to-do" and not 56 px. | The viewer's row `this_week.lifts`, `this_week.quota`, `this_week.met`; `consistency.week_index` | No `h1` when: not signed in; no row for the viewer; `status` is `upcoming` or `ended`; the board fetch fails. With several ongoing clubs, the first in `getCompetitions()` order wins. |
| H1b | same, line under it (`text-sm text-muted-foreground mt-2`, body face) | *(new)* | Not met: "{fmt(lifts)} of {quota} · {days_left} day(s) left". Met and `week_index < weeks_total`: "{fmt(lifts)} of {quota} · bar’s at {quota + rules.ramp} on Monday". Met in the last week: "{fmt(lifts)} of {quota}" | as H1, plus `consistency.days_left` and `rules.ramp` | Shown only with H1 |
| W1 | `pages/AnalysisStatus.tsx`, processing branch | `h1` `` `Analyzing ${config.label}…` `` and `p` "Our AI is breaking down your video frame by frame." | Lifting: `h1` "We’re counting." (display, `text-[40px] leading-[1.05] text-balance`, wrapping allowed; it takes two lines in a 278 px card); note "No arguing till it’s in." (Caveat 24 px) | | Other kinds unchanged |
| W2 | same, queued branch | `h1` "Queued for analysis" | Lifting: "You’re in line." (display, same classes as W1). The `p` underneath is unchanged. | | Other kinds unchanged ("Queued for analysis" stays for bowling and golf) |
| R1 | `pages/AnalysisStatus.tsx` `renderReveal` | the `h1` that renders `formatWithUnit(score, metric)` with `text-6xl font-bold tabular-nums` | Two lines in one `h1`: "That’s" (display, `text-[44px]`, apostrophe in `text-mark`) and "{formatWithUnit(score, metric)}." (display, `whitespace-nowrap`, size by the **fit rule in 5.1**). Drop `tabular-nums` (no `tnum` in the font, 3.1). | The **same `score` and `metric` that `renderReveal` computes today**, the count as the engine scored it. Club: reps → `report.total_reps`; plank → `report.total_in_plank_s`. Non-club: `attemptScore(metric, report, null)`. Units from `formatWithUnit`: "24 reps", "1 rep", "41.5s". Extract the score and metric into one pure helper (`revealScore`) in `lib/standing.ts`, so the page, the share link and the tests share it. | **`score === 0`**: today's `h1` unchanged ("0 reps" / "0.0s" in `text-6xl font-bold`), no "That’s". `score == null` (weighted lifts outside a club, grade-only results): unchanged "Grade {grade}". Auto lift type: `renderReveal` returns null, so "Analysis complete!" is unchanged. Bowling and golf: unchanged. The clean/half line keeps its text and moves to Caveat. **Nothing new says a rep did not count.** |
| B1 | `components/challenge/ConsistencyHero.tsx` `viewerCaption` | `"Quota met — the bar rises next week."` and `"Quota met."` | Met and `week_index < weeks_total`: "Week {week_index}’s yours. Bar’s at {week.quota + block.rules.ramp} on Monday." Met in the last week: "Week {weeks_total}’s yours." | `block.week_index`, `block.weeks_total`, `row.this_week.quota`, `block.rules.ramp` | Not met, upcoming and ended keep today's text. Body face; **no red mark** (15 px). The "Quota met" badge in the hero and `ConsistencyResult`'s "Quota met · …" stay. |
| E1 | `pages/ChallengeDetail.tsx` (`let errorMsg = "Upload failed. Please try again."`) | that default | "That one didn’t reach us. Nothing’s counted yet: send it again." | | A server-sent `err.response.data.error` still replaces it, as today. The quick-upload line (`Upload failed · {quickError}.`) stays. |
| E2 | `pages/UploadVideo.tsx`, the `catch` after `uploadVideo(…)` | `let errorMsg = "Upload failed"` and the two branches that **append** to it (`` `${errorMsg}: ${…error}` `` and `` `${errorMsg} with status ${status}` ``), and the no-response line "No response received from server. Please check your connection." | Three explicit branches, no concatenation: (a) **server text** (`response.data.error` is a non-empty string): show that text alone; (b) **response without server text** (any status): "That one didn’t reach us. Nothing’s counted yet: send it again." alone, no status number; (c) **no response** (`err.request` set): "That one didn’t reach us. Check your connection and send it again." Anything else keeps today's `err.message` line. | | Tests for (a), (b) with a 500 and no body (asserts the exact sentence, so a glued "with status 500" fails), and (c). |
| N1 | `pages/NotFound.tsx` | "404", "Oops! Page not found", "Return to Home" on `bg-gray-100` | Wrapped in `Layout`. Kicker "404" (`text-xs uppercase tracking-widest text-muted-foreground`). `h1` "Nobody’s in this room." (display, `text-[52px] leading-[1.02] text-balance`, mark in `text-mark`, left-aligned, two lines at 390). `p` "There’s no page at {location.pathname}." Primary button "Go home" → `/`. Removes `bg-gray-100`, `text-gray-600` and `text-blue-*`. | `useLocation().pathname`, already read | |
| M1 | `index.html` | `description` "Tom's Gym - Online Lifting Competitions for Everyone"; `og:description` "Online Lifting Competitions for Everyone. Compete from anywhere…global lifting community." | `description` and `og:description`: "Record a set, we count it, your friends see it on the board. See you at Tom’s." | | |
| M2 | `pages/About.tsx` | see the right-hand column | **Our Mission**: replace both paragraphs with "Tom’s Gym is a friend’s place on your phone. Record a set, the app counts the reps, and the regulars see it on the board." and "It’s a hobby project, run for the people who lift here." **How It Works**: keep the three headings; step 2's body becomes "Record a set on your phone and send it in. Keep your whole body in the frame." (removes "multiple camera angles … seamless"); step 3's body becomes "The app counts the reps, grades each one and draws them on your video. The board updates as sets come in." **Our Team**: remove the whole section: its `h2`, the "was founded by a group of passionate lifters" paragraph, the three-member array and its `.map` of cards. Add one plain line at the end of Our Mission: "It started as one person’s way to keep a few friends lifting through the week. That’s still the whole idea." | | **The names on the removed cards must not be copied into notes, tests, commits or PR text.** Tests assert by role text ("Founder & CEO" absent), never by name. |
| M3 | `public/manifest.json` | `"name": "Tom's Gym - Online Lifting Competitions"` | `"Tom's Gym"` | | |
| m-err | `components/home/PromptList.tsx`, the row error `<span className="block text-xs text-destructive …">` | `text-destructive` | `text-red-400` (2.2) | | |

### 5.1 The result headline's fit rule (R1)

The card's content box is narrower than it looks: `Layout`'s `main` has `px-4`, the page's own wrapper has `px-4` again (`min-h-screen bg-background py-12 px-4`), and the card has `p-6`. So the line has **278 px at 390** and **248 px at 360** (56 px each side). At 84 px "24 reps." is about 303 px wide and wraps even at 390 (Chromium, `fitcheck.mjs` mode `wrap84`: 2 line boxes).

Rule, in a pure helper `revealFontSize(text)` in `lib/standing.ts`:
- `em(text)` = the sum of per-character advances of Fraunces Black, using the **widest digit for every digit**: digits 0.66, `.` 0.29, space 0.18, `s` 0.44, `r` 0.46, `e` 0.48, `p` 0.56, any other character 0.70. Measured with Pillow on the built TTF: this sum is never smaller than the real width for any "N reps.", "N.5 reps." or "X.Xs." up to 1,499 reps and 1,199.9 s.
- `revealFontSize(text)` returns `` `min(84px, ${(94 / em(text)).toFixed(2)}cqi)` ``: the line fills at most 94 % of the container's inline size, capped at 84 px.
- The `motion.div` that wraps the reveal gets `[container-type:inline-size]`. The second line is `<span className="block whitespace-nowrap text-5xl" style={{ fontSize: revealFontSize(text) }}>`; `text-5xl` (48 px) is the fallback a WebView without container queries keeps, because it drops the whole inline declaration.

Measured in Chromium with the real woff2 at 360 and 390 (`design/tools/fitcheck.mjs`, 7 strings from "1 rep." to "1000 reps."): every line is one line box and fits (e.g. "124 reps." 53 px at 360, 60 px at 390; "24 reps." 62/70 px; "1 rep." 84 px). The same script with a fixed 84 px fails 11 of 14 (overflow) and with 84 px and wrapping allowed fails 11 of 14 (two line boxes), so the check can fail.

**Builder's check in the app** (Playwright, prod and local): on a reveal at 360x800 and 390x844, for "124 reps." and "120.5s." (fulfilled status route, function matcher), assert **both**: the line's `Range.getClientRects()` has one distinct `top` (one line box), **and** the range's width ≤ the card's `clientWidth` minus its padding. With `whitespace-nowrap` alone the first check cannot fail; the second is the one that catches overflow.

### 5.2 Labels for the action (one verb)

**Rule.** "Record a set" means *send a set to a challenge board you can be on*. The generic upload (`/lift/upload`, competition `'1'`, graded, on no board) is a different action and keeps one label of its own, "Upload a lift". No label leads to two destinations. With a club open, home shows the club row ("The 100 Club" + its pill) and "Upload a lift"; with no club open, only "Upload a lift". Nothing depends on the club still running.

| # | Where | Today | After | Why |
|---|---|---|---|---|
| V1 | `lib/prompts.ts`, generic home row (`id: "lift-upload"`) | "Log a lift" | **"Upload a lift"** | Goes to `/lift/upload`, which counts toward no club. Same words as LiftHub's primary and Profile's link to the same page. |
| V2 | `components/challenge/metric.ts` `uploadCtaLabel`, every metric | "Log this week's lifts" / "Upload your plank / pushups / situps / lift" | **"Record a set"** for all four | Each sends a set to that board. |
| V2b | `lib/standing.ts` `ctaLabel` for an entered viewer | "Beat your best — {score}{unit}" | kept | A goal on the same action, not another verb. |
| V3 | `pages/LiftHub.tsx` lead (no in-app recorder) | `` `${club.title} · Log this week's lifts` `` | `` `${club.title} · Record a set` `` | Goes to the board. |
| V3b | `pages/LiftHub.tsx` primary | "Upload a lift" | kept | Generic page. |
| V3c | `pages/LiftHub.tsx` subtitle | "Upload a lifting video and get AI-graded, annotated feedback on every rep." | kept | Describes the hub, not a button. |
| V4 | `pages/AnalysisStatus.tsx` second button | "Upload Another" | lifting with a challenge (`uploadPath` is `/challenges/<id>…`): **"Record another set"**; lifting without one (`/lift/upload`): **"Upload another lift"**; bowling and golf: "Upload Another" | Label follows `uploadPath`. |
| V5 | `pages/ChallengeDetail.tsx` CTA fallback while the board loads | "Upload Lift" | **"Record a set"** | Same button as V2. |
| V6 | `pages/ChallengeDetail.tsx` upload-form `h2` | "Upload Your Lift" | **"Record a set"** | The form sends to this board. |
| V7 | `pages/ChallengeDetail.tsx` form submit, and the two errors "Enter {missing}, then tap Upload Video. Your video is kept." / "Fix the highlighted field, then tap Upload Video. …" | "Upload Video" | **kept** | It names the file transfer of the chosen video; the two errors quote it, so it changes only with them. |
| V8 | `pages/UploadVideo.tsx` `h1` and submit | "Upload Your Lift", "Upload Video" | kept | Generic page, reached from "Upload a lift". |
| V9 | `pages/Profile.tsx` "Upload a lift →", "Upload your first lift" | | kept | Generic page. |
| V10 | "Upload Successful!" toasts (`ChallengeDetail.tsx`, `UploadVideo.tsx`) | | kept | Reports the transfer, not the action. |
| V11 | APK `ClubRecordRow` aria-label "Record for {title}" and LiftHub's "Record" trailing label | | kept | Already "Record". |
| V12 | `BowlingChallenge.tsx`, `BowlingUpload.tsx`, `ChallengeVideos.tsx` "Upload Video", `GolfProfile.tsx` | | kept | Bowling, golf and the old videos page are out of scope. |

Tests: `prompts.test` (or `PromptList.test.tsx`) asserts that **no** prompt titled "Record a set" has `to === "/lift/upload"`, and that the generic row reads "Upload a lift"; `AnalysisStatus.test.tsx` asserts each of the three V4 labels with its href.

### 5.3 Acceptance grep

Run on `frontend/src`, `frontend/index.html` and `frontend/public`, test files excluded:
`global lifting|Online Lifting|lifters worldwide|accessible to everyone|geographical|Log a lift|Log this week|Oops! Page not found|athletes worldwide|scalable platform|Chief|CEO|multiple camera|Upload your (plank|pushups|situps|lift)` returns 0 matches.
**Canary:** every arm was run alone on `cd925f6` (`git grep -c '<arm>' cd925f6 -- frontend/src frontend/index.html frontend/public ':!*__tests__*' ':!*.test.*'`) and each returned at least one match on 2026-12-13, so no arm is dead; the whole pattern returned 19 lines in 9 files with the "breaking down your video" arm and 18 lines in 8 files without it.
**Amended in the fix stage (review R10):** the "breaking down your video" arm is dropped. The sentence it matched is bowling and golf's processing copy, which W1 keeps ("other kinds unchanged"), so the arm could never reach 0. Lifting's processing page is guarded instead by `AnalysisStatus.test.tsx` (the lifting processing case asserts the sentence absent; the bowling processing case asserts it present and the brand note absent). Run on the fix-stage HEAD, the amended pattern returns 0 lines, while adding the dropped arm back returns exactly `AnalysisStatus.tsx`'s bowling line, so the grep can match. ("everyone, everywhere" from revision 1 matched 0 because the phrase breaks across lines; it is replaced by "accessible to everyone".)

### 5.4 Tests to update

Regenerated by grepping every `*.test.ts(x)` for each string this section changes. Update each to the new text without loosening the matcher:
- `components/__tests__/PromptList.test.tsx`, `components/__tests__/inAppRecorder.surfaces.test.tsx`;
- `components/challenge/__tests__/metric.test.ts`, `components/challenge/__tests__/ConsistencyHero.test.tsx`, `lib/__tests__/standing.test.ts`;
- `pages/__tests__/ChallengeDetail.autoLiftType.test.tsx`, `ChallengeDetail.autoUpload.test.tsx`, `ChallengeDetail.consistency.test.tsx`;
- `pages/__tests__/LiftHub.test.tsx`, `pages/__tests__/Index.test.tsx` (asserts "Log a lift" → `/lift/upload`; becomes "Upload a lift");
- `pages/__tests__/AnalysisStatus.test.tsx`: the positive "Queued for analysis" assertions on the lifting kind become "You’re in line."; the two **negative** ones (`queryByText(/Queued for analysis/i)).toBeNull()`) must assert that **"You’re in line." is absent**, or they pass whatever the page shows; each of the two is mutation-checked (render the queued branch where it should be absent, see the test fail, restore). The "Upload Another" tests follow V4;
- `pages/__tests__/liftTypeLine.pages.test.tsx` ("Queued for analysis" on a lifting status → "You’re in line.");
- `pages/__tests__/videoDeleted.pages.test.tsx` ("Analyzing your lift…" → "We’re counting.").

**New tests** (pure where possible):
- `consistencyHeadline`: not met, met, last week, upcoming, ended, no row, half-credit `.5`.
- `viewerCaption`: met and last week.
- `revealScore`: club reps, club plank, non-club reps, weight returns null, auto returns null, zero.
- `revealFontSize`: returns `min(84px, …cqi)`; a longer string gets a smaller `cqi`; "1 rep." is capped at 84 px.
- The R1 render: "That’s" plus "24 reps." and the `text-mark` apostrophe; a score of 0 renders today's `h1` without "That’s".
- E2's three branches.
- About: "Founder & CEO", "Chief Strategy Officer" and "Our Team" absent.

## 6. E-mail subject

File: `backend/toms_gym/integrations/analysis_notify.py`.

**Where it runs, and why it must be total.** The subject is built after `_reserve_notification` has claimed the slot. An exception that reached `notify_analysis_complete`'s outer `except` would drop the e-mail for good, because a re-run finds the slot taken. So the subject comes from `_subject_for(get_connection, result_type, info, attempt_id) -> str`, which catches **every** exception inside itself, logs it at warning, and returns the old subject. `_send_ready_email` gains a `subject` argument; nothing else in the send path changes.

**`_lookup_uploader` is not touched.** It gates the e-mail; changing its joins could stop bowling e-mails (bowling attempts have no `LiftingResult`) or turn an SQL error into no e-mail.

**Steps inside `_subject_for`:**
1. `result_type != 'lifting'` → old subject. (Bowling never reaches the database here.)
2. **One guarded lookup**, a new `_lookup_numbers(get_connection, attempt_id)` using the `get_connection` the module already receives, its session closed in a `finally`:
   ```sql
   SELECT lr.report->>'lift_type' AS lift_type,
          lr.report->>'total_reps' AS total_reps,
          lr.report->>'total_in_plank_s' AS plank_s,
          c.id AS competition_id, c.description AS description
   FROM "Attempt" a
   LEFT JOIN "LiftingResult" lr ON lr.attempt_id = a.id
   JOIN "UserCompetition" uc ON uc.id = a.user_competition_id
   LEFT JOIN "Competition" c ON c.id = uc.competition_id
   WHERE a.id = :attempt_id
   ```
   No row, or no report → old subject.
3. **Is it a club?** `mode, rules = _mode_and_rules(_parse_metadata(description))` from `routes/competition_routes.py` (imported lazily inside the function, to avoid an import cycle). Club means `mode == 'consistency'`. Competition `'1'` and every other board stop here and **never** call the leaderboard.
4. **N** (with the same precedence as R1, club first):
   - Club, plank: N = `{plank_s:.1f}s` (matches `formatWithUnit(x, "time")`, which is `toFixed(1) + "s"`).
   - Club, any other lift (squat included): N = `{total_reps} reps`, `1 rep` when 1.
   - Not a club: pushup → `{total_reps} reps`; plank → `{s:.1f}s`; situp, squat, bench, deadlift, curl → **no N** (the page shows half-credit reps or a grade there).
   - Lift type `Auto` or unknown → no N.
   - **N would be 0** (0 reps, 0.0 s) → no N.
   - No N → old subject.
5. **Standing**, only for a club: call `_leaderboard_payload(session, competition_id)` once, with a session from the same `get_connection()`, closed in a `finally`. This is the only leaderboard query; nothing else re-derives a standing. Use it only when `payload["consistency"]["status"] == "live"` (the status values in `services/consistency.py` are `upcoming`, `live`, `ended`) and the uploader has a row: match `str(row["user_id"]) == info["user_id"]`.
   - Not met: append " You're at {fmt(lifts)} of {quota}."
   - Met: append " Week {week_index}'s yours."
   - Otherwise: nothing appended.
   `notify_analysis_complete` runs after `session.commit()` in `lifting_processor`, so the payload already includes this set.
6. Subject: "That's {N}." plus the optional sentence. ASCII only: straight apostrophes.

**Number format (Python).** `fmt(x)`: `str(int(x))` when `float(x).is_integer()`, else `f"{float(x):.1f}"`. So 163.0 → "163", 163.5 → "163.5", and `total_reps` "24" → "24".

**Unchanged:**
- The test-account skip (`info["is_test"]`), the bot/undeliverable skip and the idempotency reservation still happen **before** any of this. Test accounts get no e-mail today, and that does not change. `is_test` users are also excluded from the payload's rows.
- The body is unchanged and still plain text. No new e-mail of any kind.

**Sender name.** `msg['From'] = formataddr(("Tom's Gym", EMAIL_USERNAME))` (`email.utils`). Once the subject is "That's 24 reps.", nothing else in the inbox line says who sent it. It is a header on the existing e-mail, not a new e-mail; listed as an owner question (11).

**Tests.** Add `backend/tests/test_analysis_notify_subject.py`, DB-free, registered in `tools/run_ci_tests.sh`. `get_connection` is a fake whose `execute` returns canned rows; `_leaderboard_payload` is monkeypatched.
- reps, 1 rep, plank, zero reps (old subject), weighted outside a club (old), situp outside a club (old), bowling (old, and the fake connection records **no** query);
- club not met ("That's 24 reps. You're at 163 of 225."), club met, club ended (number only), uploader without a row (number only), half-credit lifts ("163.5");
- non-club competition: `_leaderboard_payload` is **not called** (the monkeypatched function counts calls);
- `_lookup_numbers` raises → old subject **and the e-mail is still sent**: run `notify_analysis_complete` with `smtplib.SMTP` monkeypatched to a fake that records `send_message`, and assert one message whose `Subject` is the old subject;
- the builder's output reaches the header: same fake SMTP, a club row, assert the recorded message's `Subject` equals `_subject_for`'s return and `From` contains "Tom's Gym";
- the `is_test` skip still returns before the fake SMTP is touched.

## 7. Outside the app

All assets are produced by one committed generator so they can be rebuilt:
- `frontend/scripts/brand/make_sources.py` writes one HTML per asset, from `design/tools/make_outside.py`, trimmed to the chosen T' variant, with the fonts loaded from `../../../backend/toms_gym/assets/fonts/*.ttf`.
- `frontend/scripts/brand/render.mjs` uses Playwright from `frontend/node_modules` at `deviceScaleFactor: 1` with the viewport equal to the asset size. It passes `omitBackground: true` for adaptive foregrounds **and for the legacy square and round icons** (their corners must be transparent; a plain screenshot paints them white, as the 1x check in 7.1 showed), and blocks every non-`file:` request.
- `frontend/scripts/brand/pack_ico.py` runs on Pillow in the backend venv and packs `favicon.ico` from the 16, 32 and 48 PNGs.

The generator writes straight to the paths below. Running it twice is a no-op diff. The builder confirms that by re-running it and checking `git status` is clean.

### 7.1 Launcher icon: the call

The critic's warning holds. At 48 px the mark alone is a red comma on beige (`design/outside/06-icons-sheet.png`, row A). The **T' monogram** (Fraunces Black T in Ink, a red mark, on Paper) is the shipping icon. Real-size renders at deviceScaleFactor 1, on a light and a dark launcher ground: `design/outside/icons-real-size-1x.png` (and a 4x nearest-neighbour blow-up of the same pixels, `icons-real-size-1x-zoom4.png`). Read honestly: at 48 px a stranger sees a navy serif "T" with a red tick on a cream tile, which reads as a letter, not as a gym; at 16 px it is a dark "T" with a two-pixel red speck that can pass for a notification dot. Shipping it is the default; the owner accepts or rejects the monogram (11). The label underneath still says "Tom's Gym".

### 7.2 Assets

| Asset | Path | Size | Content |
|---|---|---|---|
| Adaptive background | `android/app/src/main/res/values/ic_launcher_background.xml` | colour | `#F3EBDD` (today `#FFFFFF`) |
| Adaptive foreground | `res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher_foreground.png` | 108, 162, 216, 324, 432 | transparent; T' at 0.34 of the canvas, centred, inside the 66 dp safe circle (drawn on the sheet) |
| Legacy square | `res/mipmap-*/ic_launcher.png` | 48, 72, 96, 144, 192 | Paper rounded square (radius 22 %), T' at 0.56, transparent corners |
| Legacy round | `res/mipmap-*/ic_launcher_round.png` | same | Paper circle, T' at 0.56, transparent outside the circle |
| Splash, API 23-30 | `res/drawable/splash.png` (480x320), `drawable-port-{mdpi…xxxhdpi}` (320x480 … 1280x1920), `drawable-land-*` (480x320 … 1920x1280) | 11 files, keep each file's current pixel size | Night ground, centred wordmark in Sheet with the Mark apostrophe, width about 55 % of the short side. **Shown only below Android 12**; not proven on the emulator (9). |
| Splash, API 31+ | `res/values/styles.xml` `AppTheme.NoActionBarLaunch` | | **Required.** Parent becomes `Theme.SplashScreen.IconBackground` (androidx core-splashscreen 1.0.1, which `variables.gradle` pins; the parent and the three attributes were read from that AAR's `res/values`), with `<item name="windowSplashScreenBackground">#1C1A17</item>`, `<item name="windowSplashScreenIconBackgroundColor">#F3EBDD</item>` and `<item name="windowSplashScreenAnimatedIcon">@mipmap/ic_launcher_foreground</item>` (no `android:` prefix: these are the androidx attributes). Keep `android:background @drawable/splash` for API < 31. Unset, the background falls back to the DayNight default (light in day mode), and without the icon background the Ink T sits straight on Night at 1.13:1 and disappears. **What a user on Android 12+ sees:** the T' on a Paper disc, centred on Night, then the app. |
| Launcher label | `res/values/strings.xml` `app_name` and `title_activity_main` | | `Tom\'s Gym`. The backslash escape is required by aapt; an unescaped `'` fails the build. `capacitor.config.ts` `appName` is already `"Tom's Gym"`. |
| Favicon | `public/favicon.ico` (16/32/48) and `public/favicon-32-v1.png` | | T' on Paper, glyph at 0.86 (no rounded corners at 16/32). In `index.html`: `<link rel="icon" href="/favicon-32-v1.png" type="image/png" sizes="32x32">`. A versioned name is needed because nginx sends `.ico`/`.png` `immutable` for a year. |
| Apple touch | `public/apple-touch-icon-v1.png` | 180 | legacy square without corners (iOS rounds them); `<link rel="apple-touch-icon" href="/apple-touch-icon-v1.png">` |
| PWA icons | `public/icon-192-v1.png`, `public/icon-512-v1.png`, `public/icon-maskable-512-v1.png` | 192, 512, 512 | square and maskable (glyph at 0.34 on Paper, full bleed). The old `logo192.png` and `logo512.png` stay on disk but leave the manifest. |
| Manifest | `public/manifest.json` | | name and short_name "Tom's Gym"; the three icons above (`purpose: "any"` and `"maskable"`); colours `#1C1A17`; **remove the two golf/bowling `shortcuts`** (owner-only pages). Link it from `index.html`: `<link rel="manifest" href="/manifest.json">`. Today nothing links it. **Linking it makes the site installable** (`display: standalone`): Chrome on Android can offer a second "Tom's Gym" icon beside the APK, without the app-only recorder. That is an owner question (11); the default is to link it. |
| Social image | `public/og/see-you-at-toms-v1.png` **and** `public/opengraph-image.png`, same bytes | 1200x630 | `design/outside/07-social-1200x630.png`: Paper, kicker "A GYM BETWEEN FRIENDS", wordmark, Caveat "See you at Tom’s.", rule, "Record a set. We’ll count it." The old path is kept because 23 of 23 crawler requests in the study hit it and 404'd. |
| Social tags | `index.html` | | `og:title` "Tom's Gym"; `og:description` per M1; `og:url` `https://my-frontend-quyiiugyoq-ue.a.run.app/`; `og:image` and `twitter:image` `https://my-frontend-quyiiugyoq-ue.a.run.app/og/see-you-at-toms-v1.png`; `og:image:width` 1200; `og:image:height` 630; `og:image:alt` "Tom’s Gym — See you at Tom’s." Use the production frontend host literally: `deploy.py` sets `FRONTEND_URL=https://toms-gym-web-quyiiugyoq-ue.a.run.app`, which answered **404** on 2026-12-13. |
| Dead copy | `public/index.html` (a CRA leftover with `%PUBLIC_URL%` that still carries the retired description) | | **Delete it** (`git rm`). It is not the served page. After `npm run build`, confirm that `dist/index.html` still has the `build-timestamp` meta and the new `og:image`. |

## 8. Share card

File: `backend/toms_gym/integrations/og_card.py`, `render_card_png(kind, title, stat, description)`. The signature is unchanged.

**Fonts** come from `Path(__file__).resolve().parent.parent / "assets" / "fonts"`, using the three TTFs in section 3.1. A new `_brand_font(file, size)` calls `ImageFont.truetype` **without a fallback**: a missing or unreadable font raises. The DejaVu/Arial/`load_default` chain is deleted. `_get_or_build_og_image` already catches the exception and unfurls without an image, so production degrades as it does today, while tests catch the break. `backend/.dockerignore` excludes `tests/` but not `toms_gym/assets`, so the TTFs reach the image. (The production image installs no system fonts, so the old chain fell to `load_default` there, not DejaVu.)

**Text clean-up before drawing**, in a pure `_card_text(s, font)`:
- Straight apostrophes become U+2019 (`"Riley's Situp"` → "Riley’s Situp"), so the ogTitle the client sends matches the mock.
- Characters the font has no glyph for are **dropped**, and a run of spaces left behind collapses to one. Pillow cannot ask a font whether it has a glyph (a missing one renders `.notdef`, a non-empty box), so `tools/brand/build_fonts.py` also writes the code points of each card TTF, one hex value per line, to `backend/toms_gym/assets/fonts/<File>.codepoints.txt`; `og_card.py` loads them once into a `frozenset`. That strips the Champion title's leading crown emoji and any Cyrillic or CJK; a title that ends up empty uses `_KIND_LABEL[kind]`. A test asserts the set holds A-Z, a-z, 0-9 and U+2019 and lacks U+1F451.

**Tracking.** Pillow 12's `draw.text` has no letter-spacing. Where the layout asks for tracking (the kicker), draw glyph by glyph, advancing x by `font.getlength(ch) + tracking`.

**Layout** (1200x630; every kind, including streak, champion, bowling, golf and default, uses this paper layout):

| Element | Spec |
|---|---|
| Ground | Paper #F3EBDD (no side bar) |
| Kicker | `_card_text(title, kicker_font).upper()`, or `_KIND_LABEL[kind]` when empty. Fraunces SemiBold 30 px, tracking 4 px (per glyph), Pencil, at (72, 64). One line, truncated with "…" to 1056 px. |
| Headline | If `stat` starts with "That's " or "That’s ": line 1 "That’s" in Fraunces Black 120 px, Ink, with the apostrophe drawn in Mark (three segments, advancing x by `draw.textlength`); line 2 is the rest in Fraunces Black 176 px, Ink, shrunk in 12 px steps until it fits 1056 px (floor 80). Otherwise `stat` alone at 176 px with the same shrink, and any apostrophe in it in Mark. An empty stat draws nothing. |
| Description | Fraunces SemiBold 36 px, Pencil, one line, truncated, at least 34 px below the headline's descender |
| Footer | 3 px Ink rule from x 72 to 1128 at y 490. Wordmark "Tom’s Gym" in Fraunces Black 54 px, Ink, Mark apostrophe, at (72, 506). "See you at Tom’s." in Caveat 46 px, Pencil, right-aligned to 1128. |

Designs: `design/outside/08-share-reps.png`, `08-share-plank.png`, `08-share-weighted.png` and `08-share-grade-only.png` (a non-"That's" stat). Streak, champion and golf cards have no mock: they are the grade-only layout with their own kicker and stat, and the builder renders one of each into the proof notes.

**What the client sends** (`pages/VideoPlayer.tsx` `handleShare`; StreakCard, ChampionHero, Bowling and Golf are unchanged and get the new frame automatically):

| Lift | `ogStat` | `ogDescription` |
|---|---|---|
| club lift (any non-plank, squat included), or a reps board; **club first, as in R1** | "That’s {formatWithUnit(score, metric)}." via `revealScore` | "Grade {g}", plus " · {clean} clean of {total}" when half-credit applies |
| plank | "That’s {formatWithUnit(s, 'time')}." | "Grade {g}" |
| weighted, with `videoData.weight` set and the lift not bodyweight or auto | "That’s {weight} lbs." | "{total_reps} reps · Grade {g}" (parts omitted when missing) |
| score of 0, or anything else | today's (`overall_grade`) | today's |

`ogTitle` stays `` `${name}'s ${lift}` ``. `og_stat` is clipped at 40 characters server-side (`short_link_routes.py` `_clip(…, 40)`). The weighted card carries the weight while the result page shows only the grade, because the page does not have the weight. Accepted and recorded.

**Cache.** `ShortLink.og_image_url` caches the PNG per link (`og-cards/<code>.png`). Links made before the deploy keep the old card. A proof must create a **new** link.

**Tests** (`backend/tests/test_og_card.py`, already in the CI list):
- Each of the three TTFs loads and `font.getname()` equals `("Fraunces Brand", "Black")`, `("Fraunces Brand", "SemiBold")` or `("Caveat Brand", "Bold")`; Pillow 12's `load_default(40)` reports `("Aileron", "Regular")`, so a fallback fails the assertion (checked with the backend venv on the design files). Width is kept as a second check but is thin: "That’s 24 reps." at 40 px is 263.8 px in Fraunces Black against 261.0 in the default font.
- `render_card_png` with the font dir monkeypatched to an empty temp dir **raises**.
- A "That’s 24 reps." card has Mark-red pixels (#C4341D ± 6) in the headline band and none in the description band.
- A champion title starting with the crown emoji renders, and `_card_text` returns it without the emoji; a straight apostrophe in the title comes back as U+2019.
- Output is 1200x630 PNG.

**Calls made in the fix stage (review R1), where the table is silent:**
- Row 1 follows the result page exactly: whenever the page shows "That’s N." (`revealScore` with the board's metric, the zero rule below), the card carries the same text. So a pushup with no board loaded also gets "That’s N reps.", as its result page does.
- Row 2 (plank) is reached on its own only when the board does not time the plank (a weight or reps board); on a club or a time board row 1 already gives the seconds.
- "Clean of total" uses the page's own condition (club board, reps, a quality-scored lift, clean < total).
- Weighted: "1 rep" in the singular; a part that is missing is left out; an empty description falls back to today's "Graded on Tom's Gym".
- Zero is decided on the shown number (`revealText` in `lib/standing.ts`) on the page and the card, as the e-mail subject does (review R12): a 0.04 s plank shows "0.0s" without "That’s", and the card keeps today's values.
- A zero on a club or reps board stops there, before the weighted row: a club squat of 0 reps with a weight keeps today's card ("0 reps · 135 lbs"), not "That’s 135 lbs." (club squats can carry a weight; ChallengeDetail only defaults it to 0).

## 9. Proof plan

Each item is proven on the target surface, with how the proof could fail.

| Item | Proof | How it could fail, and the canary |
|---|---|---|
| Fonts in the web bundle | Playwright on prod at 390x844: `document.fonts` holds a FontFace "Fraunces Brand" with `status === "loaded"` on any page (it is preloaded), **and** a FontFace "Caveat Brand" with `status === "loaded"` on a lifting status page (Caveat is used only there). Network log: zero requests to `fonts.g*`, and one 200 `font/woff2` response for each file. | `getComputedStyle().fontFamily` returns the declared stack even when the file 404s, so it is not used as proof. `document.fonts.check()` is true for a face that is not declared. The FontFace count is 0 today, which shows the check can fail. |
| Fonts in the APK | Emulator t36: install the **debug** APK from `npm run android:build` (the script runs `assembleDebug`; Capacitor enables WebView debugging only on a debuggable build), and read the FontFace status through `chrome://inspect`. If inspection is unavailable, fall back to a screenshot of the wordmark next to the frame and say that the font was judged by eye. | An APK built from a stale `dist` shows the old app. Check the `build-timestamp` meta in the WebView against the build. |
| Tokens | Prod screenshots of home, the result, the board and 404 at 390x844, compared with `design/frames/*.png` and the differences listed in 9.1. `getComputedStyle(body).backgroundColor` is `rgb(28, 26, 23)`. One desktop pass at 1280x800 of home, the result and the board: no layout breaks, wordmark at 26 px. | A cached `index.css`. The value is `rgb(9, 9, 11)` today, which shows the check can fail. Wait about 1 s after the first navigation (staleChunk reload). |
| Wordmark | `[data-testid=brand-wordmark]` text is "Tom’s Gym"; `[data-testid=brand-mark]` colour is `rgb(196, 52, 29)` (the `8.3` hue; Chromium computed exactly this in `fitcheck.mjs`). | Absent today (count 0). Jest also covers it. |
| Result headline fit | The two-check Playwright test in 5.1 at 360 and 390, on prod with a fulfilled status route. | With nowrap alone the line-box check cannot fail; the width check is what catches overflow. Shown failing in `fitcheck.mjs` with a fixed 84 px. |
| Copy | Home **both states**, through a fulfilled leaderboard route (function matcher) for a signed-in viewer set via localStorage `userId`: one board where the viewer has met and one where they have not; assert H1 and H1b text. Then the real, unfulfilled board once, recording which state it showed (after Monday 00:00 ET every row resets, so "met" cannot be reached on production then). Result page R1; 404 at `/no-such-room`; About; the acceptance grep on the deployed chunks. | Copy lives in lazy chunks, so crawl the chunks transitively (notes-gate: the entry chunk alone holds 0). Canary: "consistency-uploads-toggle" must still be found once. |
| Social tags and image | `curl -s <prod>/` shows `og:image` = the absolute v1 URL; `curl -sI` that URL → 200 `image/png`; `curl -sI <prod>/opengraph-image.png` → 200 (404 today). | Assert `content-type: image/png` and the PNG magic number, not just 200. |
| Favicon | `curl` `/favicon-32-v1.png` gives 200 `image/png`; `/favicon.ico` sha256 differs from `3d10f7da…` (saved in notes-gate). | Check the content type and the hash, not only the status. |
| Manifest | `curl /manifest.json` parses as JSON with name "Tom's Gym" and 0 shortcuts; each icon returns 200 `image/png`. `curl -sI /fonts/fraunces-black-v1.woff2` gives `font/woff2` and a long `Cache-Control`. | `.json` (and `.woff2` until it joins the nginx regex) falls into `location /` with `try_files $uri /index.html`: a missing file answers **200 with the SPA's HTML**, so parse the JSON and check content types. |
| Launcher icon and label | Emulator t36 (API 36): uninstall, install, screenshot the launcher row: label "Tom's Gym" with its apostrophe, the T' icon. | A previously installed APK keeps the old icon cache. The label read "Toms Gym" before, which shows the check can fail. |
| Splash on API 31+ | Same emulator, cold start (`adb shell am force-stop` then launch), screenshot within the first second: **the T' on a Paper disc, on Night**. | Fails visibly if the background is white or grey (attribute missing or misnamed) or if the T is not visible (no icon background: Ink on Night). The 11 `splash.png` files serve API < 31 only and are **not** proven here. |
| Share card, server half | `POST <backend>/short-link` directly with a result URL, `og_title` "Riley's Situp", `og_stat` "That’s 24 reps.", `og_description` "Grade C"; then `curl -A "Slackbot-LinkExpanding" <backend>/s/<code>` and fetch the `og:image` PNG; view it as an image. **This is a production write that stays** (one `ShortLink` row and one `og-cards/<code>.png` object); record the code in the proof notes. No real person's name is in it. | An old link serves its cached old card, so the code must be new. A silent font fallback is ruled out by the raising loader plus the tests. |
| Share card, client half | On a real club result page on prod, click Share with the `POST /short-link` route **fulfilled** (function matcher) and capture its request body: assert `og_stat` starts with "That’s" and carries the page's number. Nothing is written. | The captured body carries a real participant name in `og_title`: do not save it to notes or screenshots; record only `og_stat` and `og_description`. |
| E-mail subject | **Only** the DB-free tests in section 6, including the fake-SMTP ones. No e-mail is sent as proof: test accounts get none, and a real user's e-mail must not be used. | This does not cover a real SMTP send, a real database, or a mail client's rendering of the From name. Say so in the proof notes. |
| Bowling/golf unaffected | Prod: a bowling result's status page still says "Upload Another" (owner session). | Owner-gated: skip if no owner session, and record the skip. |

### 9.1 Where the frames still differ from the app

The frames were redrawn from the class lists (glass rows at #2F2F33 with a white/10 hairline and 16 px corners, 12 px chips, the streak card at 16 px with day labels and lucide flames, the board title at 27 px, the result inside the real 278 px card with a three-digit count). Known differences that are **not** instructions to the builder:
- Icons are hand-copied lucide paths, so stroke details can differ by a pixel.
- The board's CTA icon is drawn as a text glyph; the app uses its own icon.
- The home frame shows the web rows; the APK shows `ClubRecordRow` (pill under the title, a record button).
- Shadows (`shadow-sm`, `shadow-lg`) are approximations.
- The board frame keeps revision 1's layout below the title; only the title size was corrected.
- Body text is the system sans of the machine that rendered the PNGs (macOS), not Android's Roboto.

## 10. Where this spec differs from `direction.md`, and why

1. **No reading face in the app.** The direction sets everything read in Fraunces 400-700. This run ships only the display face (900) and the note face; body text stays in the system sans. Reasons: scope, the first-paint budget (62 KiB against roughly 3x that for three reading weights), and the critic's point that a token swap cannot reach every component.
2. **Launcher icon is the T' monogram, not the mark alone** (critique, the risk in the mark; shown at real size in `icons-real-size-1x.png`).
3. **Mark used only at 20 px and up, in the display face.** The direction allowed Mark on Night once, at 40 px. The board's quota line therefore has a plain apostrophe (body text, 15 px).
4. **No paper sheets in the app.** The direction's sheet cards, hard offset shadows and 1.5 px ink outlines (and the night frames in `deck/night/`) are not built. Corners go to 4 px only where `--radius` reaches.
5. **Result headline reads "That’s 124 reps.", not "That’s 23."**: the unit stays, because the same line serves reps, plank seconds and points; its size follows the fit rule instead of a fixed 84 px (the code: a 278 px card). The number is the engine's count (critic's finding 1).
6. **Queued screen headline "You’re in line." (W2)** is mine; the queued state had no line in the direction.
7. **Home headline has a met state ("Week 6’s yours.")**, centred and 40 px rather than the direction's left-aligned sheet heading (the code: Index is `text-center`).
8. **Board line keeps the "bar rises" fact as a number** ("Bar’s at 250 on Monday"), but only when met, and not in red.
9. **"Record a set" is not on every upload.** The direction uses it as the one verb; here it labels only actions that put a set on a board, and the generic graded upload keeps "Upload a lift" (critique M1: one label must not have two destinations).
10. **No "Squats are Casey’s", no "who’s been in", no card of week marks, no "Go again" / "Tell the chat", no tab rename, no "Watch the count", no rank or points removal**: out of scope, or the critic's cut list.
11. **E-mail subject:** "You’re at 163 of 225." only when not met; "Week 6's yours." when met. ASCII, old subject as fallback, and a "Tom's Gym" sender name the direction did not mention.
12. **Share card:** no club sheet, no "Your move, Jordan." line, no "2 more didn’t go deep enough". The paper frame is shared by every kind.
13. **Social image and the invite:** one generic image. No per-invite "Riley’s holding the door".
14. **Icons:** lucide stays, so the direction's ink line icons are not built.
15. **`--accent` is Sheet.** The direction has no accent role; today's blue is not a brand colour.
16. **Ink and Pencil as dark surfaces.** The direction defines them as text colours on paper. On Night, a raised surface had to come from the eight solids.
17. **About loses its team block** (critique M5); the direction did not address About beyond the pitch.
18. **The builder did not run the 5.1 fit check in a browser** (review R11). The reviewer ran it locally (scratch bundle, headless Chromium, backend fulfilled): "124 reps." 215 of 248 px at 360 and 242 of 278 at 390, "1000 reps." 222 and 249, "120.5s." 210 and 236, one line box each. Production is unproven; the proof stage keeps the production fit check with both conditions.

## 11. Not covered, and open questions for the owner

- **11.1 Active tab:** with `--accent` set to Sheet, the active tab (Sheet, 16.39) and inactive tabs (Rule, 11.14) differ by lightness alone (frame 01). Accept it, make `--accent` Highlighter, or add weight to the active tab.
- **Confirm the defaults in section 1**: dark first; Sheet as accent; the two action labels.
- **The T' monogram**: accept or reject it after looking at `icons-real-size-1x.png` (48, 32, 16 px at 1x on light and dark grounds).
- **Installability**: linking the manifest lets Chrome offer a web "Tom's Gym" install next to the APK, without the in-app recorder. Link it (default), or leave the manifest unlinked and keep only the icons and colours?
- **Manifest shortcuts:** they opened golf and bowling snap pages, which are owner-only. Removed. Keep them?
- **Sender name** "Tom's Gym" on the ready e-mail: keep, or send from the bare address as today?
- **`twitter:site` `@tomsgym`:** left as is. Nobody checked that the handle exists.
- **`FRONTEND_URL` in `deploy.py`** points at `toms-gym-web-…`, which returned 404 today. If the deployed env really uses that value, e-mail links that fall back to `result_url` would be broken. Outside this run; flagged.
- **Weighted lifts:** the result page shows the grade, the share card shows the weight. Should the page show the weight too? That needs the weight on the status response.
- **Not covered by any proof here:** a real chat unfurl (Slack, iMessage, WhatsApp), a real phone, a real e-mail send, the splash below Android 12, and anything wider than the one desktop pass.
- Some hard-coded `text-zinc-*` or `bg-zinc-*` classes may look grey-blue on warm black. The builder screenshots home, result, board, profile and champions, and lists anything that looks broken. They do not fix it here unless it is unreadable.

## 12. Critique outcomes (revision 2)

| Id | Finding | What changed |
|---|---|---|
| M0 | 84 px headline wraps | Fit rule in 5.1 (`min(84px, Ncqi)` from a widest-digit advance table, `whitespace-nowrap`, 48 px fallback). The real width is **278 / 248 px**, narrower than the critique's 310 / 280 (it missed the page wrapper's second `px-4`). Frame 03 redrawn in the real card with "124 reps.". Chromium check at 360 and 390 on 7 strings passes, and fails with 84 px in both mutations. The app-side check pairs one-line-box with a width bound. |
| M1 | "Record a set" with two destinations | Distinct labels (5.2): the generic row is "Upload a lift"; "Record a set" only sends to a board. Rerouting the generic row to the club was rejected: it would duplicate the club row and remove home's only path to bench, deadlift and curl. Test added. |
| M2 | UploadVideo glues the sentence | E2: three explicit branches with no concatenation, a test each. |
| M3 | HSL triples off by one channel | `--mark` `8.3 74.2% 44.1%`, `--highlighter`/`--ring` `40.6 77.5% 60%`. `contrast.py` now round-trips every token and exits 1 on a mismatch (mutation shown). Chromium computes `rgb(196, 52, 29)`. |
| M4 | Missing tests, hollow negatives | 5.4 regenerated by grep: adds `AnalysisStatus.test.tsx`, `liftTypeLine.pages.test.tsx` and `videoDeleted.pages.test.tsx`; the two negatives assert "You’re in line." is absent, mutation-checked. |
| M5 | Executive team block | The team block is removed (by structure, no names), "How It Works" claims rewritten, the acceptance grep extended and canaried per arm, and a rule against copying the names. |
| M6 | Verb applied to four labels | Table 5.2 lists 12 label groups, changed or kept with the reason. |
| M7 | E-mail data path | `_lookup_uploader` untouched; one guarded `_lookup_numbers` via `get_connection`; club decided from metadata before any leaderboard call; `_leaderboard_payload` only for a club; `_subject_for` total because the slot is already reserved; the number format; fake-SMTP tests. |
| M8 | Share proof writes a real name | Server half via a direct `POST /short-link` with mock values, recorded as a production write; client half via a fulfilled route, with the name kept out of the notes. |
| M9 | Splash | `windowSplashScreenBackground` required, plus an icon background (Ink on Night would vanish), read from the pinned core-splashscreen AAR. The expectation is the T' on a Paper disc on Night. The `splash.png` files are stated as unproven. |
| M10 | Frames not as the app | Frames 01, 01b, 02, 03 and 05 redrawn from the class lists; frame 04's title is 27 px. 9.1 lists what still differs. The seven Rule-on-Pencil instances are named with ratios: only `StreakCard` (solid, 3.96) fails and is fixed, and the six `/50` and `/60` ones pass (6.15 and 6.85, alpha-blended). Partly refuted: the CTA blue is on **seven** lines, not four (2.3). |
| m1 | Zero case | 0 keeps today's line on the page, the subject and the card. |
| m2 | Home headline alignment | Centred, 40 px, `text-balance`, wrapping allowed. |
| m3 | Dead grep arm | Replaced by "accessible to everyone"; every arm canaried. |
| m4 | `tabular-nums` without `tnum` | Dropped from R1; 3.1 records the feature sets. |
| m5 | Share-card details | `_card_text`: typographic apostrophe, characters the font lacks are dropped (emoji, Cyrillic), per-glyph tracking, an emoji-title test; no mock for streak, champion or golf, so the builder renders one each. |
| m6 | Error text on a glass row | Recomputed 3.54; becomes `text-red-400` (4.82). |
| m7 | Proofs that cannot fail | FontFace `loaded` for both faces; `getname()` in the card test; the debug APK named, with a screenshot fallback; both home states through a fulfilled route; one desktop pass. |
| m8 | `text-accent` turns to body colour | 2.1 table: five VideoPlayer hover states become `hover:text-highlighter`, prose links get an underline, the Navbar logout and the rest accepted. |
| m9 | Manifest makes the site installable | Stated in 7.2 and added to the owner questions. |
| m10 | Sender name; the icon judged at @2x | `From: Tom's Gym <…>`; real 1x renders at 48, 32 and 16 px on light and dark grounds; the reading goes to the owner. |

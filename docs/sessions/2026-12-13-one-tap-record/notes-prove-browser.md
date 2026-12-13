# Browser prove on production, 2026-12-13 (frontend my-frontend-00215-2h7)

Script: `prove-browser.mjs` (node + playwright 1.58.2 from frontend/node_modules, headless chromium, fresh context per run).
Guards: `context.unrouteAll()` + `page.unrouteAll()`, then `context.route` and `page.route` with a FUNCTION matcher (`() => true`) that fulfils every non-GET with 204 and records it; init script sets localStorage `userId` = viewer b7bb417c before any page script; 1500 ms wait after each first navigation, then wait until no `/lifting/result/` request for 2 s; console errors (with source URL), page errors, every request URL, and every response >= 400 recorded.

## Commands
```
cd /Users/toka/code/toms_gym/frontend
node ../docs/sessions/2026-12-13-one-tap-record/prove-browser.mjs 390 844   # exit 0, run 3 times (run 2 adds the table layout; run 3 adds the form-count control, past-week video, service-worker count, video element state)
node ../docs/sessions/2026-12-13-one-tap-record/prove-browser.mjs 1280 800  # exit 0, run 3 times
curl GET $BE/competitions/$C/leaderboard, /lifts, /lifting/result/<id>  # fresh truth (GET only)
```
Outputs in `proof/`: `browser-<WxH>-result.json` (run 3, the numbers below), `run1-`/`run2-<WxH>-result.json` (earlier runs, same results), `browser-<WxH>-requests.json` (every request URL, method, phase), screenshots `browser-<WxH>-NN-*.png`.

## Canary for the write guard
Before the app loads, the script POSTs from the page to `$BE/__prove_canary_never_sent`: the guard recorded it (1) and answered 204 (status seen by the page: 204). So the guard was able to see and stop a non-GET.

## Viewport and service workers
Service worker registrations on the challenge page: 0 (both viewports), so every request went through the page/context route guard.
`window.innerWidth/innerHeight` read [390, 844] and [1280, 800].

## Data moved since the gate snapshot
`/lifts` now 182 attempts vs 176 in lifts-before.json: 6 new, all by the other athlete (Toka, 7844e26d) on 2026-12-13 16:03-16:36Z: Situp, Auto, Auto, Pushup, Situp, Plank. Toka's week-6 board lifts moved 261.5 -> 360 (= 261.5 + 34.5 + 21 + 38 + 5; the two Auto uploads report lift_type `auto` and show `pick lift type`, counted 0 by board and page alike). Viewer still 94 attempts.

## Results (identical on both viewports and both runs unless noted)
- B1 load: 94 `/lifting/result/<id>` requests, 94 unique ids, all owned by the viewer (b7bb417c) per the page's own `/lifts` payload; 0 of the viewer's 94 attempts were not requested; 0 for any other athlete. "Same set as before the change" is from reading `syncResults` at ca0a9ca (filters to the viewer's videos) — the old build was not run.
- B2: Toka's podium chip (`Toka · weeks`) -> week table; live week 6 was already open (aria-expanded true, 1 tap). Panel rows: 21. My count from a fresh `/lifts` (participant = Toka, week 6 in America/New_York, has video or deleted, status != failed): 21 of 21 attempts. All 21 are links (`<a>`), href = `/challenges/32ca7bad.../participants/7844e26d.../video/<attempt id>` for every row (0 mismatches). Statuses: 19 counted, 2 pick-lift.
- B3: opening requested exactly 21 result ids, all in that week's set; 0 outside the week, 0 of the week missing. 0 leaderboard refetches (check settled `same` first time).
- B4: check line `Uploads add up to 360, same as the board`, data-state `same` after ~1.3 s. Board payload week 6 lifts = 360. My own sum from `/lifting/result/<id>` (plank floor(s/10); situp clean + 0.5 x sloppy at form >= 70; pushup reps; auto = not counted) = 360. Per upload (id prefix, type, raw, lifts): 1b6f0a91 Situp 31 -> 30.5; a3ee7ec4 Plank 71.4 s -> 7; e30fd801 Pushup 9; 11ab154f Situp 34 -> 33.5; 350a0a18 Plank 68.2 s -> 6; 52d2016a Pushup 24; 917d18e4 Situp 30 -> 29.5; 96160b4c Plank 79.1 s -> 7; 222b1383 Situp 26 -> 24; 10727c6e Pushup 5; 5876ddb2 Plank 53.7 s -> 5; 68e67542 Pushup 15; 44e68089 Situp 34; 8d57855d Plank 88.1 s -> 8; 76fbdc88 Pushup 24; c74eb4fa Situp 37 -> 34.5; 0f5d4a21 Auto -> none; 51b96fb3 Auto -> none; b1d8fc5f Pushup 21; 2a094b00 Situp 38; b37e7533 Plank 54.0 s -> 5. No data disagreement.
- B5: followed b37e7533 (Toka's Plank): URL is the link's path, page shows `Toka's Plank`, `Counted as Plank · Automatic`, `+5 lifts banked`, `Toka: Quota met · 360 / 225 this week`, one `<video>`; 0 console errors, 0 page errors. Video element: error null, readyState 0, networkState 2 (loading), canPlayType H.264 `probably`; GCS media requests show net::ERR_ABORTED. Playback not proven, cause not verified.
- B6: viewer's podium chip (`caleb.li.larson · weeks`) opened with live week 6 open; tapping `week-toggle-5` opened week 5 and closed week 6. Panel 21 rows = my count 21; 11 `video deleted` rows are `<div data-link="false">` (no link, `deletedStyle="plain"`), 10 are links, each href `/challenges/32ca7bad.../participants/b7bb417c.../video/<attempt id>` (0 mismatches); check `Uploads add up to 468, same as the board` = board 468 = my sum 468. 0 new result requests (already loaded on page load).
- B7 taps (script clicks from page load): other athlete's live-week uploads 1 (chip), a live-week video 2 (chip, row); Toka's past week 5 video 3 (chip, `week-toggle-5`, row 51d98a80; URL matched; live panel closed); viewer's past week uploads 2 (chip, chevron). Spec section 5 (from the challenge page): 1 / 2 / 3 / 2. Match. Not measured: the From Home column, the featured clip, totals rows.
- B8 (browser): 390 sticky button `Log this week's lifts`, 1280 header button `Log this week's lifts` -> form opens (`form #challenge-video-camera` 0 before the tap, 1 after). Before and after the tap: `in-app-recorder` 0, `upload-more-options`/`header-upload-more-options` 0, `mobile-upload-cta-button`/`header-upload-cta` 0 (canaries in the same query: `mobile-upload-cta` 1, `podium` 1). Form: `label[for=challenge-video-camera]` text `Record now`, input `capture="user"` `accept="video/*"`, `record-in-app` button 0. `?record=1`: URL became `/challenges/32ca7bad...` (record removed), form open (1), recorder 0. The capture label was not clicked.
- B9: console errors 0, page errors 0, HTTP >= 400 responses 0 on every page visited (challenge x5, video x2, /, /lift). Non-GET part does NOT hold as worded: Non-GET attempted: 1 per run, `POST $BE/log-error` in the load phase — the app's once-per-session boot ping (`lib/telemetry.ts` initTelemetry, sendBeacon; present at ca0a9ca, last changed 2026-11-13 in 4a7de41), not from this change. It was fulfilled 204 by the guard, so it never reached the backend.
- Home (390): to-do row `The 100 … 497 / 225 · 1 day left` is one link to `/challenges/32ca7bad...` with the arrow; `home-club-open-*`/`home-club-record-*` 0; 0 links with `record=1`. Lift (390): one club link `The 100 Club · Log this week's lifts Open` -> `/challenges/32ca7bad...`, `lift-club-record` 0. "As before" is from reading the code's browser branch, not from the old build.

## Visible differences vs mockups
- DEFECT (390x844): the week table's chevron column is off the visible area. Measured: wrapper (overflow-x-auto) client width 324 px (x 33-357), table scrollWidth 352, `week-toggle-*` buttons at x 341-385, so the chevron icons (centre x 363) are hidden and the upload rows' arrows are cut at the right edge (screenshots 02, 02b). W1/W2 show chevrons and arrows at 390. The row itself still opens on click, and the script reached the toggle only because Playwright scrolled the wrapper. At 1280 the same -5 px margin gives a 5 px overflow (scrollWidth 1155 vs 1150) but the icon is visible.
- At 390 the live-week row is 89 px tall (bonus `Situp, Plank · locks Sun` wraps to 4 lines in the narrow Bonuses column); W1's spec says 46 px rows. Consequence of the same narrow table.
- The expanded chip `Toka · weeks ▴` is grey; W1 draws it blue-tinted. Minor.
- Clipping measured in desktop Chromium at a 390x844 viewport, not on a phone.
- 1280 screenshots have no mockups (all mockups are phone-size): checked for breakage only (load, week table, panels, video, form, ?record=1 all render).
- CTA `Log this week's lifts` instead of `Record now / More options`: expected for a browser (the mockups are the app).
- Not compared: R1-R7 (recorder), C1-C4, H1 record variants — app only, not reachable in a browser.

## Not covered
- The recorder and its timer (the user's actual request) — app only; not exercised here.
- The old build was not run; "unchanged" claims rest on the code at ca0a9ca.
- Video playback (codec), the `differs`/`unknown`/`loading` check states on live data (only `same` occurred), a table-row (non-podium) athlete's `Weeks` pill.

## Page texts 390x844 (run 3)

### Challenge page load (first 1500 chars)
```
Back to Challenges
Ongoing · ends Sun 27 Dec
The 100 Club

100 lifts a week. Situps, pushups, squats or planks. Hit it and the bar rises.

Every rep is a lift (sloppy situps count half) and every 10 s of plank is one. Hit the weekly quota for +50 and next week's goes up 25; miss it and it resets to 100. +25 extra for each lift type you log that week where nobody logs more, up to +100; any mix counts toward the quota.

6 uploaded today · 5 joined
WEEKLY QUOTA
Week 6 of 8 · 1 day left
497 / 225
LIFTS
Quota met — the bar rises next week.
🔥 6-week streak
Situp
224
LEAD
Pushup
131
LEAD
Squat
107
LEAD
Plank
35
· 366.1 s
POINTS THIS WEEK
Lifts banked
225 of 225
+225
Quota met
+50
Situp lead
· locks Sun
+25
Pushup lead
· locks Sun
+25
Squat lead
· locks Sun
+25
275 pts this week
350 if the leads hold · 1650 overall
This week's uploads · 21
▾
Situp
caleb.li.larson & Toka 224
LEADING
Pushup
caleb.li.larson 131
LEADING
Squat
caleb.li.larson 107
LEADING
Plank
Toka 414.5 s
LEADING
+25 extra for each lift type you log that week where nobody logs more, locked in when the week ends on Sunday.
Toka
1375pts
🔥6
360/225 this week
2
caleb.li.larson
1650pts
🔥6
497/225 this week
1
amanda
150pts
🔥1
104/100 this week
3
caleb.li.larson
· weeks ▾
Toka
· weeks ▾
amanda
· weeks ▾
Everyone else
POINTS
4
animalpryncess
9/100 this week
Weeks ▾
67.5pts
5
codyfab
39/100 this week
Weeks ▾
39pts
Log this week's lifts
```
### Other athlete week panel
```
Uploads add up to 360, same as the board SUN 13 DEC Plank 54.0 s 11:36 am +5 Situp 11:35 am +38 Pushup 11:06 am +21 Auto 11:05 am pick lift type Auto 11:05 am pick lift type Situp 11:03 am +34.5 SAT 12 DEC Pushup 8:44 am +24 Plank 88.1 s 8:43 am +8 Situp 8:41 am +34 FRI 11 DEC Pushup 4:38 pm +15 Plank 53.7 s 4:37 pm +5 Situp 4:36 pm +24 THU 10 DEC Pushup 8:36 am +5 Plank 79.1 s 8:36 am +7 Situp 8:34 am +29.5 TUE 8 DEC Pushup 1:26 pm +24 Plank 68.2 s 1:25 pm +6 Situp 1:24 pm +33.5 MON 7 DEC Pushup 10:30 am +9 Plank 71.4 s 10:29 am +7 Situp 10:27 am +30.5
```
### Viewer week 5 panel
```
Uploads add up to 468, same as the board SUN 6 DEC Plank 95.2 s 11:38 pm · video deleted +9 Situp 11:33 pm · video deleted +30 SAT 5 DEC Plank 42.3 s 10:24 pm · video deleted +4 Pushup 10:19 pm · video deleted +22 Situp 10:17 pm · video deleted +34 FRI 4 DEC Plank 45.5 s 11:56 pm · video deleted +4 Plank 77.7 s 11:50 pm · video deleted +7 Situp 11:46 pm · video deleted +31 Pushup 11:42 pm · video deleted +27 Plank 72.5 s 11:29 pm · video deleted +7 Situp 11:26 pm · video deleted +35 Pushup 11:18 pm +25 MON 30 NOV Pushup 9:14 am +8 Plank 69.8 s 9:13 am +6 Situp 9:10 am +26 Squat 9:08 am +60 Pushup 9:06 am +28 Plank 76.0 s 9:03 am +7 Situp 9:01 am +32 Squat 8:58 am +50 Pushup 8:56 am +16
```
### Video page
```
Tom's Gym Back to Challenge Original Annotated Toka's Plank Share Counted as Plank · Automatic +5 lifts banked Toka: Quota met · 360 / 225 this week · 1 day left See the board → 72 Steady 🔥 Phoenix Wobbled, recovered, finished strong. STEADINESS OVER TIME — TAP TO JUMP THE VIDEO form held 27s 0:30 Holding Settling Lost you HOLDS — 2 RUNS Longest hold: 53s 54.0s Total time held Form 81% LONGEST UNBROKEN 53.7s PLANK STYLE Forearm POSE DETECTION 98% BODY LINE (MEDIAN) 178.7° Report a bug · Request a feature · Terms · Privacy v2026-12-13 17:56 UTC Home Lift Champions Me
```
### Result requests in the other-athlete open phase
```
1b6f0a91-b16c-4dcc-98dd-ed4496d3660a
a3ee7ec4-f732-4577-9a6e-6f4e9529758d
e30fd801-57a2-442d-8854-9ca2d35431a6
11ab154f-dd6e-4a14-a407-d5ae549adbbf
350a0a18-dcee-44a9-93b1-d5998a9034a0
52d2016a-eaa9-4e42-8d7d-82a9082beaa3
917d18e4-fba8-4d47-acb5-065753f420c5
96160b4c-2db5-4fd2-b980-292d007a10d4
222b1383-5d38-43cf-b388-c7a4d4f40783
10727c6e-e09c-403b-850f-864cf89ad054
5876ddb2-9aa3-478d-a316-ca95c8fc7d19
68e67542-2853-4f7a-ae0a-c087e886df9d
44e68089-f6a2-4957-82e8-3fdbc5ff9b2e
8d57855d-7727-4d44-bd30-0a0a06e8163e
76fbdc88-13a6-4d7f-bff3-5f35c455b137
c74eb4fa-203c-45c6-87dd-85636285b174
0f5d4a21-f986-474e-9ff6-85a4e8174f70
51b96fb3-4f8d-469c-8a47-2e1294f264fa
b1d8fc5f-0632-4050-9a04-807f056df991
2a094b00-f153-4062-92ae-40e4664f58cc
b37e7533-cae1-4719-b635-97604ad1b7ae
```
### Table layout
```
{"innerWidth": 390, "table": {"x": 33, "y": 491, "w": 347, "h": 1879, "right": 380}, "wrap": {"x": 33, "y": 491, "w": 324, "h": 1879, "right": 357}, "tableScrollWidth": 352, "wrapClientWidth": 324, "wrapScrollWidth": 352, "toggles": [{"id": "week-toggle-1", "x": 341, "y": 523, "w": 44, "h": 44, "right": 385}, {"id": "week-toggle-2", "x": 341, "y": 595, "w": 44, "h": 44, "right": 385}, {"id": "week-toggle-3", "x": 341, "y": 666, "w": 44, "h": 44, "right": 385}, {"id": "week-toggle-4", "x": 341, "y": 749, "w": 44, "h": 44, "right": 385}, {"id": "week-toggle-5", "x": 341, "y": 832, "w": 44, "h": 44, "right": 385}, {"id": "week-toggle-6", "x": 341, "y": 924, "w": 44, "h": 44, "right": 385}], "liveRow": {"x": 33, "y": 902, "w": 347, "h": 89, "right": 380}}
```
### Non-GET log
```
[{"phase": "load", "method": "POST", "url": "https://my-python-backend-quyiiugyoq-ue.a.run.app/log-error"}]
```
### Tap log
```
[{"phase": "other-open", "n": 1, "label": "podium chip Toka"}, {"phase": "video", "n": 2, "label": "video /challenges/32ca7bad-a970-4a09-acec-02b768793063/participants/7844e26d-e65c-4e9e-a4f6-9678041e61b4/video/b37e7533-cae1-4719-b635-97604ad1b7ae"}, {"phase": "other-past", "n": 1, "label": "podium chip Toka"}, {"phase": "other-past", "n": 2, "label": "week-toggle-5"}, {"phase": "other-past", "n": 3, "label": "video /challenges/32ca7bad-a970-4a09-acec-02b768793063/participants/7844e26d-e65c-4e9e-a4f6-9678041e61b4/video/51d98a80-63fe-4bc4-804a-7bd8a38fd9bc"}, {"phase": "own", "n": 1, "label": "podium chip caleb.li.larson"}, {"phase": "own", "n": 2, "label": "week-toggle-5"}, {"phase": "cta", "n": 1, "label": "upload CTA (sticky)"}]
```

## Page texts 1280x800 (run 3)

### Challenge page load (first 1500 chars)
```
Back to Challenges
Ongoing · ends Sun 27 Dec
Log this week's lifts
The 100 Club

100 lifts a week. Situps, pushups, squats or planks. Hit it and the bar rises.

Every rep is a lift (sloppy situps count half) and every 10 s of plank is one. Hit the weekly quota for +50 and next week's goes up 25; miss it and it resets to 100. +25 extra for each lift type you log that week where nobody logs more, up to +100; any mix counts toward the quota.

6 uploaded today · 5 joined
WEEKLY QUOTA
Week 6 of 8 · 1 day left
497 / 225
LIFTS
Quota met — the bar rises next week.
🔥 6-week streak
Situp
224
LEAD
Pushup
131
LEAD
Squat
107
LEAD
Plank
35
· 366.1 s
POINTS THIS WEEK
Lifts banked
225 of 225
+225
Quota met
+50
Situp lead
· locks Sun
+25
Pushup lead
· locks Sun
+25
Squat lead
· locks Sun
+25
275 pts this week
350 if the leads hold · 1650 overall
This week's uploads · 21
▾
Situp
caleb.li.larson & Toka 224
LEADING
Pushup
caleb.li.larson 131
LEADING
Squat
caleb.li.larson 107
LEADING
Plank
Toka 414.5 s
LEADING
+25 extra for each lift type you log that week where nobody logs more, locked in when the week ends on Sunday.
Toka
1375pts
🔥6
360/225 this week
2
caleb.li.larson
1650pts
🔥6
497/225 this week
1
amanda
150pts
🔥1
104/100 this week
3
caleb.li.larson
· weeks ▾
Toka
· weeks ▾
amanda
· weeks ▾
Everyone else
RANK
ATHLETE
POINTS
CLIP
4
animalpryncess
9/100 this week
Weeks ▾
67.5pts
5
codyfab
39/100 this week
Weeks ▾
39pts
```
### Other athlete week panel
```
Uploads add up to 360, same as the board SUN 13 DEC Plank 54.0 s 11:36 am +5 Situp 11:35 am +38 Pushup 11:06 am +21 Auto 11:05 am pick lift type Auto 11:05 am pick lift type Situp 11:03 am +34.5 SAT 12 DEC Pushup 8:44 am +24 Plank 88.1 s 8:43 am +8 Situp 8:41 am +34 FRI 11 DEC Pushup 4:38 pm +15 Plank 53.7 s 4:37 pm +5 Situp 4:36 pm +24 THU 10 DEC Pushup 8:36 am +5 Plank 79.1 s 8:36 am +7 Situp 8:34 am +29.5 TUE 8 DEC Pushup 1:26 pm +24 Plank 68.2 s 1:25 pm +6 Situp 1:24 pm +33.5 MON 7 DEC Pushup 10:30 am +9 Plank 71.4 s 10:29 am +7 Situp 10:27 am +30.5
```
### Viewer week 5 panel
```
Uploads add up to 468, same as the board SUN 6 DEC Plank 95.2 s 11:38 pm · video deleted +9 Situp 11:33 pm · video deleted +30 SAT 5 DEC Plank 42.3 s 10:24 pm · video deleted +4 Pushup 10:19 pm · video deleted +22 Situp 10:17 pm · video deleted +34 FRI 4 DEC Plank 45.5 s 11:56 pm · video deleted +4 Plank 77.7 s 11:50 pm · video deleted +7 Situp 11:46 pm · video deleted +31 Pushup 11:42 pm · video deleted +27 Plank 72.5 s 11:29 pm · video deleted +7 Situp 11:26 pm · video deleted +35 Pushup 11:18 pm +25 MON 30 NOV Pushup 9:14 am +8 Plank 69.8 s 9:13 am +6 Situp 9:10 am +26 Squat 9:08 am +60 Pushup 9:06 am +28 Plank 76.0 s 9:03 am +7 Situp 9:01 am +32 Squat 8:58 am +50 Pushup 8:56 am +16
```
### Video page
```
Tom's Gym Home Lift Challenges Feedback Store My Profile Forget Me Back to Challenge Original Annotated Toka's Plank Share Counted as Plank · Automatic +5 lifts banked Toka: Quota met · 360 / 225 this week · 1 day left See the board → 72 Steady 🔥 Phoenix Wobbled, recovered, finished strong. STEADINESS OVER TIME — TAP TO JUMP THE VIDEO form held 27s 0:30 Holding Settling Lost you HOLDS — 2 RUNS Longest hold: 53s 54.0s Total time held Form 81% LONGEST UNBROKEN 53.7s PLANK STYLE Forearm POSE DETECTION 98% BODY LINE (MEDIAN) 178.7° Report a bug · Request a feature · Terms · Privacy v2026-12-13 17:56 UTC
```
### Result requests in the other-athlete open phase
```
1b6f0a91-b16c-4dcc-98dd-ed4496d3660a
a3ee7ec4-f732-4577-9a6e-6f4e9529758d
e30fd801-57a2-442d-8854-9ca2d35431a6
11ab154f-dd6e-4a14-a407-d5ae549adbbf
350a0a18-dcee-44a9-93b1-d5998a9034a0
52d2016a-eaa9-4e42-8d7d-82a9082beaa3
917d18e4-fba8-4d47-acb5-065753f420c5
96160b4c-2db5-4fd2-b980-292d007a10d4
222b1383-5d38-43cf-b388-c7a4d4f40783
10727c6e-e09c-403b-850f-864cf89ad054
5876ddb2-9aa3-478d-a316-ca95c8fc7d19
68e67542-2853-4f7a-ae0a-c087e886df9d
44e68089-f6a2-4957-82e8-3fdbc5ff9b2e
8d57855d-7727-4d44-bd30-0a0a06e8163e
76fbdc88-13a6-4d7f-bff3-5f35c455b137
c74eb4fa-203c-45c6-87dd-85636285b174
0f5d4a21-f986-474e-9ff6-85a4e8174f70
51b96fb3-4f8d-469c-8a47-2e1294f264fa
b1d8fc5f-0632-4050-9a04-807f056df991
2a094b00-f153-4062-92ae-40e4664f58cc
b37e7533-cae1-4719-b635-97604ad1b7ae
```
### Table layout
```
{"innerWidth": 1280, "table": {"x": 65, "y": 423, "w": 1150, "h": 1812, "right": 1215}, "wrap": {"x": 65, "y": 423, "w": 1150, "h": 1812, "right": 1215}, "tableScrollWidth": 1155, "wrapClientWidth": 1150, "wrapScrollWidth": 1155, "toggles": [{"id": "week-toggle-1", "x": 1176, "y": 455, "w": 44, "h": 44, "right": 1220}, {"id": "week-toggle-2", "x": 1176, "y": 527, "w": 44, "h": 44, "right": 1220}, {"id": "week-toggle-3", "x": 1176, "y": 598, "w": 44, "h": 44, "right": 1220}, {"id": "week-toggle-4", "x": 1176, "y": 669, "w": 44, "h": 44, "right": 1220}, {"id": "week-toggle-5", "x": 1176, "y": 740, "w": 44, "h": 44, "right": 1220}, {"id": "week-toggle-6", "x": 1176, "y": 811, "w": 44, "h": 44, "right": 1220}], "liveRow": {"x": 65, "y": 809, "w": 1150, "h": 46, "right": 1215}}
```
### Non-GET log
```
[{"phase": "load", "method": "POST", "url": "https://my-python-backend-quyiiugyoq-ue.a.run.app/log-error"}]
```
### Tap log
```
[{"phase": "other-open", "n": 1, "label": "podium chip Toka"}, {"phase": "video", "n": 2, "label": "video /challenges/32ca7bad-a970-4a09-acec-02b768793063/participants/7844e26d-e65c-4e9e-a4f6-9678041e61b4/video/b37e7533-cae1-4719-b635-97604ad1b7ae"}, {"phase": "other-past", "n": 1, "label": "podium chip Toka"}, {"phase": "other-past", "n": 2, "label": "week-toggle-5"}, {"phase": "other-past", "n": 3, "label": "video /challenges/32ca7bad-a970-4a09-acec-02b768793063/participants/7844e26d-e65c-4e9e-a4f6-9678041e61b4/video/51d98a80-63fe-4bc4-804a-7bd8a38fd9bc"}, {"phase": "own", "n": 1, "label": "podium chip caleb.li.larson"}, {"phase": "own", "n": 2, "label": "week-toggle-5"}, {"phase": "cta", "n": 1, "label": "upload CTA (header)"}]
```

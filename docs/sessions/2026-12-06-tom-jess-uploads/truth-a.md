# Ground truth A (blind frame count), 2026-12-06

Counter: independent, blind. Sources: only truth-input/c1..c6.mp4 via ffmpeg/ffprobe and eyes.
Work files: truth-a-work/ (contact sheets, slit-scan time images, stills).

All six files are stored 720x1280 portrait with no rotation tag/side data.

Method
- Pass 1: 1 fps overview of every clip, then 5 fps contact sheets (c1, c5) or 20 fps slit-scans
  (one 8-px column per frame tiled left-to-right, 8 s per image, red tick every 1 s, yellow every 0.5 s)
  through the moving body part (c2, c4). Index/rate = time; tick marks confirm the mapping.
- Pass 2: a different sampling rate and a different column: 12 fps slit-scans for c1, c2, c4, c5
  (red tick 1 s, yellow 5 s). Planks: 1 fps sheets + 4/8 fps whole-clip slits + 10 fps sheets at
  each transition.
- Ambiguous transitions re-sampled at 10 fps (c2 start/end, c3 start/drop/end, c6 start/end) and
  full-res stills (c3, c4, c5).
- Both passes agree on every rep count; rep times agree within ~0.1 s.

Times are seconds from the start of the file (as stored). Precision ~ +/-0.15 s for reps.

---------------------------------------------------------------------------------------------------
## c1  — Jess, SQUATS, 12 reps
- floor_edge: bottom (upright as stored; no transpose).
- exercise: bodyweight squat, hands clasped in front of chest at the bottom, wide stance.
  NOT situps: she stands, sits down to ~thighs parallel, stands back up, facing the camera.
- reps: 12 (pass 1 = 12 via 5 fps sheets, pass 2 = 12 via 12 fps slit at x=360).
- rep tops (standing again after the descent):
  7.2, 9.4, 11.8, 14.2, 16.6, 18.8, 21.2, 24.0, 26.8, 29.2, 32.0, 34.6
- rep bottoms (12 fps slit): 6.4, 8.8, 11.3, 13.7, 16.0, 18.2, 20.6, 23.3, 26.1, 28.6, 31.2, 34.1
- not reps: 0-2.0 s setup (kneels at the camera, then stands up, ~1.8-2.0 s standing);
  standing still 2.0-5.8 s; 34.6-~38 s standing; ~38.4 s to end walks toward the camera
  (legs/feet fill frame) to stop the recording.
- framing: phone on the floor, very low angle, ~1.5-2 m away, facing her. Whole legs and feet in
  frame; when standing the head and most of the shoulders are CUT OFF at the top edge (only visible
  at the bottom of each squat). Strongly backlit by bright shoji windows behind her (dark
  silhouette, black leggings on dark floor). Not mirrored as far as can be told.
- confidence: high on count and times.

---------------------------------------------------------------------------------------------------
## c2  — Tom, PUSHUPS, 29 reps (last one marginal)
- floor_edge: right. Working copy rotated with ffmpeg `transpose=1` (90 deg clockwise).
- exercise: standard pushup on toes, side view, head toward the right of the rotated frame.
- reps: 29 (pass 1 = 29 via 20 fps slits at x=800 (tops) and x=1150 (head bottoms), 29 bottoms and
  29 tops interleaved; pass 2 = 14 + 15 via 12 fps slit at x=650).
- rep tops (arms extended after a descent):
  4.69, 5.53, 6.40, 7.25, 8.15, 8.94, 9.78, 10.63, 11.44, 12.28,
  13.09, 13.94, 14.75, 15.59, 16.40, 17.25, 18.06, 18.87, 19.69, 20.50,
  21.31, 22.12, 22.94, 23.75, 24.62, 25.50, 26.34, 27.19, 28.15
- rep bottoms: 4.25, 5.13, 5.97, 6.81, 7.66, 8.50, 9.34, 10.16, 11.00, 11.81, 12.66, 13.47, 14.31,
  15.13, 15.94, 16.80, 17.62, 18.43, 19.25, 20.06, 20.87, 21.69, 22.53, 23.34, 24.15, 25.03, 25.87,
  26.75, 27.70
- not reps: 0-2.6 s setup (kneeling, hands placed, knees bent); ~2.8-3.9 s holding top of plank
  (start position, not counted); after 28.2 s knees drop and he crawls to the camera.
- uncertain: rep 29 — deepest descent of the set (bottom ~27.6-27.8), arms come back to ~straight at
  ~28.1-28.2 s while the knees are already bending toward the floor (knees down by ~28.4). Counted as
  complete; a strict judge could make the total 28.
- framing: camera on the floor ~1 m from the hands, side-on. Feet and lower legs cut off at the left
  edge; at every top the head and upper shoulders leave the frame at the TOP edge (head only visible
  near the bottom of each rep). Good indoor light. Fast cadence (~0.83 s/rep).
- confidence: high (29, +/-1 on the final rep).

---------------------------------------------------------------------------------------------------
## c3  — Jess, FOREARM PLANK (on toes), then KNEELING forearm plank
- floor_edge: right. Working copy rotated with `transpose=1`.
- exercise: forearm plank (elbows/forearms on the floor, hands clasped), side view, head right.
- hold (knees off the floor): start ~6.0 s (knees leaving the floor 5.3-6.3 s, body straight by
  ~6.4 s), end ~22.4 s (knees bend and drop at 22.4-22.8 s). Full plank ~16.4 s.
- then: 22.8 s to ~44.5 s she holds a KNEELING forearm plank — knees on the floor, shins raised with
  white socks in the air at the top-left (not a valid knees-off hold). At ~44.6 s hips rise and she
  pushes back; 45-51.6 s gets up and walks to the camera.
- setup: 0-~3.0 s camera placement/kneeling; 3.0-5.3 s on knees and forearms (tabletop, hips high).
- framing: camera on the floor ~1.5 m away, side-on; legs leave the frame at the LEFT edge (feet
  never visible during the full plank, only during the kneeling phase when the shins are raised);
  strongly backlit by bright windows, dark leggings against dark furniture. Face toward camera.
- confidence: high that the knees-off hold is ~6.0 -> ~22.4 s (+/-0.5 s at the start, +/-0.2 s at the
  end); high that 22.8-44.5 s is a kneeling plank.

---------------------------------------------------------------------------------------------------
## c4  — Tom, SITUPS (crunch-style partial situps), 39 reps
- floor_edge: right. Working copy rotated with `transpose=1`.
- exercise: situp/crunch, lying on the back, knees bent, feet flat, hands behind the head. At each
  top the torso rises roughly 30-45 deg off the floor (shoulders and head well clear of the floor);
  it never comes close to upright. All reps look like the same movement; the early reps (4-13 s)
  look a little shallower at the mid-torso column than the later ones.
- reps: 39 (pass 1 = 39 via 20 fps slits at x=200; pass 2 = 18 + 21 via 12 fps slit at x=420).
- rep tops (torso highest):
  4.05, 5.65, 7.20, 8.78, 10.19, 11.69, 13.16, 14.75, 16.20, 17.69,
  19.13, 20.59, 22.03, 23.50, 24.72, 26.12, 27.50, 28.90, 30.28, 31.66,
  33.03, 34.38, 35.69, 37.00, 38.25, 39.50, 40.81, 42.13, 43.47, 44.69,
  46.00, 47.25, 48.59, 49.84, 51.13, 52.50, 54.19, 55.69, 57.40
- not reps: 0-~2.5 s setup (sits up after starting the camera, lies back ~1.5-2.5 s); ~52.9-53.9 s a
  longer pause lying flat; from ~59 s he sits up and reaches for the camera (end of recording, NOT a
  rep).
- framing: camera on the floor ~1.5 m away, side-on, head at the LEFT edge. At every top the head
  and upper back leave the frame through the top-left corner (head usually cut off); feet and knees
  in frame. Warm indoor light, decent contrast.
- confidence: high on count (both passes 39) and times (+/-0.1 s); moderate on what to call "complete"
  since no rep reaches upright — all 39 are the same partial-situp depth.

---------------------------------------------------------------------------------------------------
## c5  — Jess, KNEE PUSHUPS, 5 reps
- floor_edge: right. Working copy rotated with `transpose=1`.
- exercise: pushup from the KNEES (likely): hips high, knees near the left edge on the floor, shins
  raised behind with a white sock visible at the top-left in brightened crops (10.8 s). Elbows bend to
  roughly 90 deg at the bottom, chest well down.
- reps: 5 (pass 1 = 5 via 5 fps cropped sheets + full-res stills; pass 2 = 5 via 12 fps slit at x=720).
- rep tops (arms extended after the descent): 9.1, 11.6, 13.9, 16.1, 18.7
- rep bottoms: 8.3, 10.8, 13.2, 15.3, 17.95
- not reps: 0-2.4 s camera placement; 2.4-4.7 s tabletop on knees; 4.8-7.5 s settling with arms
  straight (small body sway, no elbow bend — checked in stills at 5.3, 6.0, 6.8, 7.4); ~19.6-20.4 s head
  drops with arms straight and hips up (not a dip); from ~20.6 s gets up and reaches for the camera.
- framing: camera on the floor ~1 m away, side-on, head right. Knees/feet mostly cut off at the LEFT
  edge; dim, flat lighting; black leggings against a dark background; a chair leg sits right next to
  her hands. Face visible.
- confidence: high on the count (5); medium on knees-vs-toes (knees themselves are at/over the frame
  edge; the raised shin and sock make knee pushups the more likely reading).

---------------------------------------------------------------------------------------------------
## c6  — Tom, FOREARM PLANK (on toes)
- floor_edge: right. Working copy rotated with `transpose=1`.
- exercise: forearm plank on toes, side view, head right.
- hold: start ~2.0 s (knees leave the floor at ~1.6 s, short pike, body straight by ~2.3 s), end
  ~107.1 s (hips pike up at 107.2 s, knees on the floor by ~107.7 s). Hold ~105 s.
- continuity: whole-clip slits at the hip (x=500) and leg (x=150) columns show the body and legs off
  the floor the entire time from ~1.7 to ~107.2 s — no knee drop, no rest. Minor hip height wobble.
- setup/end: 0-1.6 s kneeling after placing the camera; 107.7-110 s kneels and reaches for the camera.
- framing: camera on the floor ~1.2 m away, side-on; feet cut off at the LEFT edge; good indoor
  light; face toward camera.
- confidence: high (+/-0.4 s at the start, +/-0.2 s at the end).

---------------------------------------------------------------------------------------------------
## Observations relevant to the request
- No clip shows Jess doing situps. The two people: Tom (c2 pushups, c4 situps, c6 plank) and Jess
  (c1 squats, c3 plank, c5 knee pushups). c1 is unambiguously a squat set (upright, standing/sitting
  down), so if c1 is the upload labelled as Jess's situps, the content itself is squats.
- Five of six clips (c2-c6) are stored with the floor at the RIGHT edge and need a 90 deg clockwise
  rotation (`transpose=1`) to be upright; only c1 is upright as stored.

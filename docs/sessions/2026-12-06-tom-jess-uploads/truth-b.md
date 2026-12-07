# Blind frame count, counter B (2026-12-06)

Inputs: truth-input/c1.mp4 .. c6.mp4. Work files: truth-b-work/.
Tools: ffmpeg/ffprobe only, plus my own reading of the extracted images. I read no other file under the session folder or docs/, ran no engine or pose model, and queried no database, API, log or bucket.

## Method
- ffprobe: every clip is stored 720x1280 (portrait) with no rotation side data, start_time 0, variable frame rate around 24 fps (c3 is 24/1).
- Overview sheets at 1 frame per 4 s to find the floor edge and the exercise. c2-c6 have the floor at the RIGHT edge of the stored picture, so I rotated working copies with `transpose=1` (90 deg clockwise; right edge becomes bottom). c1 is already upright.
- Count 1, frame contact sheets: 5 fps (c1, c2, c5), 4 fps (c4), 2 fps (c3), 1 fps (c6). Index/rate = time. 10-20 fps windows where a transition was unclear.
- Count 2, slit-scans (ffmpeg only): a 16 px column through the body taken from every frame at 10-20 fps and laid side by side in time, with a red `drawgrid` line every 1 s (c4: 1 s; c1: 0.1 s per 3 px). Each rep shows as one wave, so I could count and time it separately from the sheets.
- Timing: seeking with `-ss` on the output put my 10 s segment about 0.2 s late (checked against a 20 fps sheet), so every timed segment uses `trim=start=..` after `fps`, which keeps the source timestamps. Times are seconds from the first frame; I think they are within about +-0.15 s.
- People: a woman in a grey tee and black leggings (c1, c3, c5), and a man in a black tee and blue track pants with a light stripe (c2, c4, c6).

## c1: squat, 12 reps
- floor_edge: bottom (upright, no transpose).
- Woman, front-on view, bodyweight squat (wide stance, hands together at the chest at the bottom). Setup: crouched next to the camera 0-1.6 s, stepped back and standing at 1.8-5.4 s.
- Rep tops (standing after the descent), s: 7.0, 9.4, 11.8, 14.3, 16.6, 18.8, 21.1, 24.0, 26.7, 29.1, 31.9, 34.7
- Bottoms, s: 6.2, 8.8, 11.1, 13.4, 15.9, 18.1, 20.5, 23.2, 26.1, 28.5, 31.0, 34.0
- Count 1 (5 fps sheets) = 12. Count 2 (10 fps slit, centre column) = 12 bottoms at 6.3, 8.8, 11.2, 13.7, 16.0, 18.2, 20.5, 23.3, 26.0, 28.5, 31.0, 34.0. The two agree.
- No partial reps. 35-37.8 s she stands still. 38-40 s she walks up to the camera (legs and socks fill the frame).
- framing: phone on the floor pointing up. When she stands, the head and shoulders are cut off at the top edge (the face shows only at the bottom of each squat). Feet and legs are always in frame. A bright window behind her backlights the body, which is dark against it. The first and last ~2 s are close-ups of her body at the camera.
- confidence: high.

## c2: pushup, 29 reps (28 certain, last one likely)
- floor_edge: right. Working copy rotated with transpose=1.
- Man, side view, head on the right, standard pushups on his toes. Setup: kneeling 0-2.6 s, then in a high plank with arms straight at 3.0-3.8 s. Fast pace, about 0.83 s per rep.
- Rep tops (arms extended after a descent), s: 4.65, 5.5, 6.4, 7.25, 8.1, 9.0, 9.8, 10.65, 11.5, 12.3, 13.15, 13.95, 14.8, 15.6, 16.45, 17.3, 18.1, 18.9, 19.7, 20.55, 21.4, 22.2, 23.0, 23.8, 24.65, 25.5, 26.4, 27.2, 28.1
- Count 1: 5 fps sheets (0-24 s), a 10 fps sheet (23-29 s) and 20 fps windows (9.5-12 s and 27.4-28.4 s) = 29. Count 2: 20 fps slit through the mid-torso, column x=700 of the upright frame = 28 clear peaks from 4.55 to 27.2 s, plus the final rise at ~28.05 s just before he collapses. Reconciled at 29.
- Rep 29 is uncertain: he goes deep at 27.55-27.7 s and is back to near-full arm extension at 28.05-28.15 s. The knees drop at about 28.2 s, so the lockout lasts only ~0.1 s. A strict counter could score 28.
- Reps 25-26 (24.65 s, 25.5 s) top out a little lower in the slit but still reach arm extension in the frames. Bottoms are chest-near-floor throughout. Knees are on the floor from 28.3 s to the end (31 s).
- framing: phone on the floor, side view, the whole body in frame (feet at the far left edge). Good daylight from the windows. His head reaches the top-right of the frame at the top of each rep. Motion blur at this pace.
- confidence: high on 28, medium on the 29th.

## c3: plank (forearms), hold on toes 6.3 s to 22.9 s
- floor_edge: right. Working copy rotated with transpose=1.
- Woman, side view, head on the right, forearm plank (hands clasped).
- 0-2.5 s getting down; 3.0-6.0 s on her forearms with knees down and hips high (setup). 6.0-6.3 s she straightens her legs back.
- hold_start = 6.3 s (straight-body forearm plank, knees off the floor). hold_end = 22.9 s: at 23.0 s her knees are down and her feet are up in the air.
- After that she holds a kneeling forearm plank (knees down, feet raised) from 23.0 s to ~44.7 s. At 44.8-45.5 s her hips go up and back, and from 46 s she reaches to the camera (close-up to the end at 51.6 s).
- If kneeling counts as holding, the whole time on forearms is 6.3-44.7 s. On toes only, it is 6.3-22.9 s (~16.6 s).
- Checked in a 2 fps sheet, a 10 fps slit (a leg column steps up at ~22.5-23.0 s when the feet lift, and the band ends ~44.5-45 s), and 10 fps windows at 5-7, 22-24 and 43.8-45.8 s.
- framing: her feet and lower legs are off the left edge, so during the toe plank toes vs knees has to be inferred from the leg line (it leaves the frame well above the floor). Once the knees are down, her feet show at the top-left. Dim room, strong window backlight, so the body is dark and low in contrast. Phone on the floor close to her head.
- confidence: high on both transitions (+-0.2 s).

## c4: situp, 39 reps
- floor_edge: right. Working copy rotated with transpose=1.
- Man, side view, head on the left, knees bent (knees at the top-right), hands behind his head, elbows forward. Situps with a steady ~1.45 s rhythm. Setup: thumbs-up at the camera 0-1.3 s, lying down 1.5-3.3 s.
- Rep tops (torso most upright), s: 4.05, 5.55, 7.1, 8.55, 10.05, 11.5, 13.1, 14.6, 16.2, 17.65, 19.1, 20.55, 22.0, 23.4, 24.65, 26.05, 27.45, 28.8, 30.15, 31.6, 33.05, 34.3, 35.65, 36.95, 38.2, 39.5, 40.75, 42.1, 43.45, 44.7, 45.95, 47.25, 48.55, 49.8, 51.1, 52.45, 54.15, 55.65, 57.25
- Count 1 (4 fps sheets, one per 12 s): 6 + 8 + 9 + 9 + 7 = 39. Count 2 (20 fps slits at columns x=150 and x=400 in four 15 s segments): 8 + 11 + 11 + 9 = 39. The tops agree within ~0.15 s.
- Each top lifts the torso well off the floor (roughly 45-60 deg), and each rep returns to lying flat. No partial reps found.
- The last rep (57.25 s) twists as he turns toward the camera but still rises like the others. From 58 s he rolls over and reaches to the camera.
- framing: phone on the floor, side view. At the top of each rep his head and elbows reach the top-left corner and partly leave the frame. Knees are at or past the top edge. Bright window backlight; the lying torso is dark. Motion blur on the arms.
- confidence: high (39 +-0). Rep 39 is medium.

## c5: pushup, 5 reps
- floor_edge: right. Working copy rotated with transpose=1.
- Woman, side view, head on the right, pushups with arms straight at the top. Setup: getting down 0-1.8 s, on hands and knees 2.0-4.8 s, then in a straight-arm plank (hips higher) 5.0-7.8 s with no movement. First descent at ~7.8 s.
- Rep tops (arms extended after a descent), s: 9.35, 11.85, 14.15, 16.5, 19.1
- Bottoms, s: 8.2, 10.8, 13.1, 15.4, 17.9 (the chest drops close to the floor with elbows bent ~90 deg, checked in a brightened frame at 13.1 s).
- Count 1 (5 fps sheets) = 5. Count 2 (20 fps slits at x=450 and x=650) = 5 valleys and 5 peaks at 9.4, 11.9, 14.2, 16.5, 19.2. The two agree.
- After the last top she holds until ~19.6 s, pushes her hips back with knees down at ~19.8 s, and reaches to the camera from 20.2 s (hand close-up to the end).
- framing: phone on the floor close to her. Her legs leave the left edge just past the hips, so I cannot see the knees. The thigh line drops steeply to the floor just out of frame, which suggests knee pushups, but that is not verified. Dim room with window backlight, dark leggings on a dark floor. The head is near the top-right.
- confidence: high on 5. The knee vs toe stance is unknown.

## c6: plank (forearms), hold 2.6 s to 106.8 s
- floor_edge: right. Working copy rotated with transpose=1.
- Man, side view, head on the right, forearm plank on his toes (fists on the floor), body straight. 0-1.3 s kneeling on his hands; 1.4-2.4 s knees up, moving to his forearms with hips piked; hips level by ~2.6 s.
- hold_start = 2.6 s. hold_end = 106.8 s: hips start to rise at 106.8-106.9 s, he is piked at 107.0 s, and his knees are down by 108 s. Hold ≈ 104.2 s.
- The 1 fps sheet and a 5 fps slit through the legs and hips show a continuous hold. Small posture shifts at ~27 s, ~40 s, ~66 s and ~93 s are head or hip adjustments with no knee touch (10 fps windows at 26.5-28.5 and 92-94 s). From 109 s he reaches to the camera.
- framing: phone on the floor, side view, the whole body in frame except the feet, which are at or just past the left edge. Good daylight. Steady.
- confidence: high (+-0.2 s on each end).

## Summary table
| clip | person | floor_edge | exercise | count / hold |
|---|---|---|---|---|
| c1 | woman, grey tee | bottom | squat | 12 |
| c2 | man, blue track pants | right | pushup | 29 (28 certain) |
| c3 | woman | right | forearm plank | toes 6.3-22.9 s; kneeling 23.0-44.7 s |
| c4 | man | right | situp | 39 |
| c5 | woman | right | pushup (stance unclear) | 5 |
| c6 | man | right | forearm plank | 2.6-106.8 s |

None of the six clips shows the woman doing situps. Her clips are a squat set (c1), a forearm plank (c3) and a pushup set (c5). The only situp clip, c4, is the man.

## Corrections and additions (after a review pass, from uncropped stills in truth-b-work/c_stills.png)
- Grid spacing in the slit-scans was not always 1 s: c2 and c5 used 1 s, c4 1 s, c3 5 s, c6 10 s, and c1 had no grid (I read c1 at 0.1 s per 3 px).
- Mirroring:
  - c2, c4, c6 (man): not mirrored. The red wall sign beginning "ST..." and the plate lettering read left to right in the upright copies.
  - c5: not mirrored. The same "ST..." sign reads normally in the brightened frames, truth-b-work/c5_legs.png.
  - c3: same camera spot as c5 (chairs, shoji screen), so probably not mirrored, but I did not check text in c3 itself.
  - c1: not verified. No legible text at the sizes I sampled.
- c2 framing (corrects the line above): the whole body is NOT in frame. Feet and lower shins are off the left edge throughout. At arm lockout the top of his head is cut off by the top edge (13.15 s still); at the bottom (13.55 s) the head is in frame.
- c6 framing: feet and lower shins are off the left edge throughout the hold. Head, torso and forearms are fully in frame.
- c4 torso angle: in an uncropped still at the top of rep 13 (22.0 s), the torso is about 50-60 deg from the floor. That is a full sit-up off the floor, but not vertical. The top of his head and his hands touch or leave the top edge. Socks and feet are in frame at the lower right; knees are near the top-right edge. This replaces the earlier "roughly 45-60 deg", which came from cropped sheets.
- c5 stance: a 10 fps slit at the left-edge columns x=30 and x=60 shows the dark leg mass meeting the floor line with no light gap under it during the reps. That suggests knees or thighs on the floor at the frame edge, so probably knee pushups. Confidence is low to medium: the floor is dark too, and the knee itself is never visible.

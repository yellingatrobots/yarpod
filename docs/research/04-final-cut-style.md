## Summary

- **Two-up dominates e28:** 53,627 of 56,392 frames (95.10% of the episode; 98.01% of host footage). Only four single-host inserts interrupt established two-up conversation. `python3 counts.py 28`
- **The split is a center crop, not a resize.** Each 1280×720 camera contributes its middle 640×720 pixels. No gutter, border or background. Five adjacent-shot comparisons independently recover source x=320 and output split x=640. `python3 counts.py 28`
- **Host positions change between episodes.** e28 has Ian left, Josh right; e27 and e26 reverse this. Host identification inferred from e28 closing character credits, **UNVERIFIED**. `28full95.png`, `27full850.png`, `26full35.png`, `28full2337.5.png`, `28full2340.png`, `28full2343.png`
- **Opening picture is frame-identical in duration across all three episodes:** 417 frames, 17.375 seconds. Cold-open duration and the camera layout on either side vary. `python3 opener3.py 27`, `python3 opener3.py 26`
- **The paired-single convention holds in both e28 instances, in opposite orders.** Individual legs last 3.708–5.292 seconds. e26 also contains unpaired singles lasting 15–17 seconds. `28edges.png`, `26order.png`, `python3 counts.py 28`, `python3 counts.py 26`
- **Bumpers aren't fixed-length:** e28 has five, lasting 192 or 193 frames; e27 has two, lasting 211 and 229 frames. Their repeated audio extends beyond their picture. `28bumps.png`, `27bumps.png`, `python3 tails.py 28`
- **Independent pane animation occurs:** e27 progressively enlarges the right host while leaving the left pane and divider fixed. `27zoom.png`, `27return.png`
- **Loudness varies substantially:** e28 −23.1 LUFS, e27 −23.4, e26 −15.8. All three measured true peaks exceed 0 dBTP. FFmpeg measurements below.

## Evidence conventions

Inputs are `yelling_at_robots_s01_e{28,27,26}.mp4` under `/home/jshlyd/sbox/yellingatrobots/FINAL_CUTS/`. All named images and measurement scripts are under `/tmp/yarpod-scouts/04-final-cut-style/`.

Times are **MM:SS:FF at 24 fps**, zero-based, end-exclusive. `python3 pts.py` verified every video packet timestamp: time base 1/12288, first PTS 0, differences exclusively 512 ticks (56,391 / 49,336 / 33,030 differences respectively).

## 1. Technical

| Measurement | e28 | e27 | e26 |
|---|---:|---:|---:|
| Container duration (s) | 2349.674 | 2055.722 | 1376.298 |
| Video frames | 56,392 | 49,337 | 33,031 |
| Video bitrate (kb/s) | 1,418.217 | 1,584.721 | 1,655.941 |
| Audio bitrate (kb/s) | 159.012 | 159.113 | 159.255 |
| Container bitrate (kb/s) | 1,582.822 | 1,749.415 | 1,820.792 |
| Integrated loudness (LUFS) | −23.1 | −23.4 | −15.8 |
| Loudness range (LU) | 7.4 | 7.1 | 7.2 |
| True peak (dBTP) | +0.2 | +0.8 | +0.6 |

All three: MP4, 1280×720, 24/1 fps, H.264 High, AAC-LC stereo 48 kHz. e28 additionally reports progressive, square pixels, BT.709, `yuv420p`, two streams, no subtitle stream. Video duration 2349.666667 s; audio 2349.674 s.

Commands, with `$F` set to each input:

```bash
ffprobe -v error -show_streams -show_format "$F"
ffmpeg -hide_banner -n -i "$F" -an \
  -vf scale=160:90:flags=area -fps_mode passthrough \
  -pix_fmt yuv420p -f rawvideo 28.yuv \
  -vn -af ebur128=peak=true:framelog=verbose -f null -
```

For e27/e26 the corresponding raw filename was substituted and `-vn -ar 8000 -f s16le 27.pcm` or `26.pcm` appended.

## 2. e28 structure

Evidence: `python3 counts.py 28`; `28opening.png` (0–59 s, one-second intervals), `28opcut.png` (adjacent opening frames), `28bumps.png` (two rows per bumper, starting one second before each), `28closing.png` (2316 s onward), `28edges.png` (adjacent boundary frames).

| Start | End | Picture | Duration |
|---|---|---|---:|
| 00:00:00 | 00:13:11 | Cold open: Josh single; physical clapperboard | 13.458 s |
| 00:13:11 | 00:30:20 | Opening montage | 17.375 s |
| 00:30:20 | 09:25:06 | Conversation 1; Josh single until 00:44:19, then two-up | 534.417 s |
| 09:25:06 | 09:33:06 | Bumper 1: children, bubbles, park | 8.000 s |
| 09:33:06 | 15:24:04 | Conversation 2 | 350.917 s |
| 15:24:04 | 15:32:05 | Bumper 2: dancing caricatures, money, kiss | 8.042 s |
| 15:32:05 | 19:39:16 | Conversation 3 | 247.458 s |
| 19:39:16 | 19:47:17 | Bumper 3: drinks spill in server room | 8.042 s |
| 19:47:17 | 23:54:06 | Conversation 4 | 246.542 s |
| 23:54:06 | 24:02:07 | Bumper 4: toga-clad man and penguin | 8.042 s |
| 24:02:07 | 35:27:06 | Conversation 5 | 684.958 s |
| 35:27:06 | 35:35:07 | Bumper 5: crab shovelling money into furnace | 8.042 s |
| 35:35:07 | 38:57:09 | Conversation 6; clapperboard near end | 202.083 s |
| 38:57:09 | 39:09:16 | Closing, including fade and black | 12.292 s |

Conversation numbers denote uninterrupted stretches between interstitials, not confirmed editorial segment names.

**Opening:** four full-frame scenes: unicorn, police car, fantasy encounter, cyborgs. Cuts at frames 323, 436, 538, 648; return at 740. Shot lengths 113/102/110/92 frames. No opening text visible in sampled frames. `28opcut.png`, `28opening.png`.

**Closing:** laboratory scene with *Yelling at Robots* logo, followed by animated yellow/orange character credits for Joshua, Ian and Carl. Text enters over the picture, then holds. Near-static credit intervals measured at 38:59:23–39:01:11, 39:02:22–39:04:02 and 39:06:11–39:08:11. Fade begins 39:08:11; fully black 39:08:22 through EOF (18 frames). `28credits.png`, `28fade.png`, `python3 counts.py 28`, `python3 rooms.py 28`.

## 3. Picture grammar

Coordinates `(x,y,width,height)` in output pixels.

| Layout | Geometry | e28 evidence |
|---|---|---|
| Two-up | Ian `(0,0,640,720)`; Josh `(640,0,640,720)` | 01:35:00, `28full95.png` |
| Josh single | `(0,0,1280,720)`; white headphones, striped microphone, attic room | 16:15:00, `28full975.png` |
| Ian single | `(0,0,1280,720)`; clear glasses, dark microphone, guitars | 16:19:00, `28full979.png` |
| Montage/interstitial/credits | Full-frame replacement, no host panes | `28opening.png`, `28bumps.png`, `28closing.png` |
| Black | Entire frame | 39:08:22, `28fade.png` |

`python3 counts.py 28` searched horizontal crop offsets 0–640 against adjacent full-resolution singles. At frames 1075, 23370, 23570, 44810 and 45041 the best offset was **320 in every case**, grayscale mean absolute differences 2.39, 3.68, 0.91, 1.50 and 2.03 respectively. Strongest central vertical edge at x=640 throughout.

No decorative frame, logo bug, host label, lower third or caption observed during conversation in the inspected frames. `28grid0.png`, `28grid1000.png`, `28grid2000.png`: row-major, ten-second spacing, starting at the filename's indicated second.

## 4. Cut patterns

`python3 counts.py 28`:

- 20 structural layout changes, **5.11 per ten minutes**, counting entry/exit of full-screen sequences but excluding their internal edits.
- Seven host-layout changes, **1.79 per ten minutes**, including the initial single-to-two-up.
- Four mid-conversation single shots: **minimum 3.708, median 4.479, maximum 5.292 seconds**.
- Including the cold open and post-opening single: six shots, minimum 3.708, median 4.958, maximum 13.958 seconds.

| Two-up ends | First single | Second single | Two-up resumes |
|---|---|---|---|
| 16:13:18 | Josh, 111f / 4.625 s | Ian from 16:18:09, 89f / 3.708 s | 16:22:02 |
| 31:07:02 | Ian, 127f / 5.292 s | Josh from 31:12:09, 104f / 4.333 s | 31:16:17 |

`28edges.png`, `28singles.png`: both sequences are direct cuts, with no intervening two-up or visible dissolve. Whether material was actually removed at either single-to-single boundary is **UNVERIFIED** from a finished render.

Detection: `python3 scan.py 28` measured adjacent-frame luma differences across all 56,392 frames. `python3 rooms.py 28` independently classified host frames against layout references; 13 mismatches, all around the moving clapperboard (`28slates.png`). The additional high-difference host frame 55730 is slate motion, not a layout change.

## 5. Audio timing

Audio was measured, not auditioned. Spoken words, voice identity, exact music/SFX attribution and recorded-versus-generated provenance are **UNVERIFIED**.

- Opening audio continues across the picture cut. `python3 overlap.py`: comparing e27/e28 48 kHz mono samples aligned on the return to camera gives waveform projection gain 1.000 immediately before, 0.876 across the following 1.75 s, falling to 0.021 across 1.75–3.5 s. `28spec10.png` shows sustained harmonics overlapping speech-like modulation. Exact tail endpoint not measured.
- All five bumpers contain a common stereo component and differing central audio. `python3 match.py 28`: first-half-second left-minus-right correlations against bumper 1 are 0.892, 0.891, 0.979, 0.979 at zero lag. Spectrograms show repeated pitched patterns and varying speech-like passages: `28spec564.png`, `28spec923.png`, `28spec1179.png`, `28spec1433.png`, `28spec2126.png`. Music plus separate voice-over is consistent with these measurements, **UNVERIFIED** by listening.
- `python3 tails.py 28`: the repeated ending component moves by +22, +1, −17, −17 frames relative to bumper 1. Aligned stereo-difference correlations remain 0.65–0.93 in half-second windows covering the first two seconds **after** picture returns. Audio timing is not locked to bumper length.
- Closing contains sustained pitched audio decaying through the black tail. `28spec2335.png`; 100 ms RMS measurements at 2349.0–2349.5 s: −60.7, −66.0, −71.7, −84.2, −100.6, ≤−120 dBFS.

## 6. Cross-episode consistency and exceptions

**e27:** two-up cold open and immediate return to two-up, Josh left/Ian right. Opening 00:13:16–00:31:01, **417 frames exactly**. Aligned opening luma differences against e28: median 0, maximum 0.253 on an 8-bit scale. `27opcut.png`, `python3 opener3.py 27`.

`python3 counts.py 27`, `27edges.png`, `27bumps.png`, `27endcut.png`, `27black.png`:

- Two bumpers, 02:02:23–02:11:18 (211f), 23:44:20–23:54:09 (229f).
- One paired insert, Ian 4.875 s then Josh 10.042 s, 20:38:21–20:53:19.
- Different closing imagery from 34:03:20; picture cuts to black at 34:11:21, leaving 92 black frames. Total closing including black 11.875 s.
- Two-up occupies 96.96% of video.

**e26:** opening 00:11:08–00:28:17, again 417 frames. One 202-frame *Dopamine Farm* bumper at 10:10:10. Thirteen conversation singles, min/median/max 1.833/5.167/16.958 s. Exceptions include Ian single directly into bumper and two separate Ian-only inserts at 16:36:07 and 17:05:14, each returning directly to two-up. `26edges.png`, `26extras.png`, `26order.png`, `python3 counts.py 26`, `python3 opener3.py 26`.

## 7. Screen sharing and flourishes

- **No screen-share layout found** in any of the three passes. The monitor in e27's 23:44:20 interstitial belongs to the depicted scene (`27bumps.png`). Screen-share geometry not measured.
- **Single-pane zoom:** e27 approximately 14:07–14:32; right pane progressively enlarges and then rapidly returns, while the left pane remains independently live. `27zoom.png`, `27full850.png`, `27full860.png`, `27full870.png`, `27return.png`.
- **Costume/background effects:** e26 moonlit background, vampire appearance and oversized yellow hat in singles and split. Whether composited in editing or already recorded is **UNVERIFIED**. `26full35.png`, `26full120.png`.
- e28's apparently motionless Ian reaction at 16:18:09 contains detectable movement: `28face.png`, `python3 still_detail.py` reports first-to-last face-region grayscale difference 8.12. Not a confirmed freeze.
- No separate picture-in-picture, visual bleep treatment or conversational dissolve observed. Speed changes, sound effects and brief overlays below visual detection sensitivity remain **UNVERIFIED**.

## 1. Summary

One commit (`9b6f5ac`) adds `src/render`: `plan.ts` (timeline range to ffmpeg arguments and cache key), `layout.ts` (two-up, single and share presets), `run.ts` (deadline, output-length check, atomic cache), `still.ts`, and `final.ts` (240-frame chunks, concat, PCM `.mov`).

Checks run: `plan.test.ts` passes (9 of 9). I also ran the real functions from a scratch folder in `/tmp`, since removed:
- The final's video timestamps are contiguous across chunk joins (720 packets, no discontinuities).
- The 23.976 fps opening picture is identical under 48- and 7-frame chunkings (frame hashes).
- 44.1 kHz PCM joins are bit-exact.

`media.test.ts` was not run. `HEAD` moved during the review; the render files did not change.

## 2. Correctness

1. **`plan.ts:64-78,165-166`: sound is placed by counting samples from the first one ffmpeg delivers, which is not always at `-ss`.**
   - **Raw takes** (`ep30/pt1/josh.mp4`, ep29 `josh.mp4`; Lavf-muxed AAC, first packet pts −1024): a `-ss 0` read differs from a mid-file read by exactly 1024 samples. Seek is 0 whenever source start is 14 frames or less, so the start of every part is affected (ep30 has two). Host sound plays 21.3 ms early to the end of that chunk, then 1024 samples repeat at the join.
   - **Audio-only AAC `.m4a`** (synthetic): every seeking chunk is off by a different amount (576, 704, 960 samples measured), so there is a discontinuity at every join.
   - **WebM/Opus** (synthetic): the first chunk is 960 samples early, later ones 48 late.
   - The audio-only cases matter for voice-over, which the server does not ingest yet; a browser recording would be one of these formats.
   - No test covers it: the media tests use PCM takes and a Mainconcept AAC opening, which are exact.

2. **`layout.ts:32-33,41-42`: rail and shelf scale the share to fixed rectangles and ignore its aspect.**
   - The pair rectangles fit 1920×970; the solo ones fit 1470×1078.
   - ep30/pt2 holds 1920×970, 1372×1078, 1918×1058 and 1840×1078 shares with one camera.
   - `pt2/screenshare1.mp4` in solo rail becomes 982×720, 69% of its correct width.
   - This is from the filter strings and probed sizes; I did not render it.

3. **`plan.ts:171` with `run.ts:24-28`: a sound that runs past its file renders as silence, passes the length check and is cached.**
   - The `anullsrc` track with `duration=first` always supplies the full length, so the check cannot fail for audio.
   - Reproduced: a 10 s sound from a 6 s file, and a source start past the end of the file, both succeed.
   - A short picture source fails loudly; sound does not.

4. **`plan.ts:127`: a picture source with a gap of more than 3 frames shows the next frame early, depending on the chunk.**
   - Accurate seek drops the frame on screen at the seek point, and `fps=…:start_time=0` pads with the following one.
   - Reproduced: a VFR file with frames at 0 s and 3 s shows the 3 s frame from frame 48 in chunk [48,96); a 5 fps clip differs by one frame between chunkings.
   - Today's sources are constant 24 or 23.976 fps, so exposure is low.

No security findings: paths are asserted absolute, commands are argument arrays, and the concat list holds only hex filenames.

## 3. Design

1. **The cache has no bound or eviction.**
   - Every scrubbed still (frame × width) adds a JPEG.
   - The server asks on a fixed 48-frame output grid (`server/app.ts:677`), so an edit that shifts the show by anything but a multiple of 48 frames gives every later chunk a new key and orphans the old files.
   - The property test "unrelated edits can move a chunk" assumes shifted requests the server never makes.
   - `.render-*` folders survive a killed process.

2. **The key depends on how shots are split, not only on what shows.** One two-up shot and the same frames as two contiguous shots give different keys (reproduced), plus an extra decoder pair per split. The brief asks for "nothing else".

3. **`final.ts:22,34`: the final uses a private scratch folder as its cache and deletes it.** A failure at the last chunk or in the concat discards everything. I measured 8.7 s per 30 s of show, about 11 minutes for a 39-minute episode. There is no way to cancel.

4. **Machine facts are constants** (opinion): `-threads 6`, `-threads 3`, `batchSize = 2` ("ten logical CPUs"). One 90 s deadline serves both 48-frame preview chunks and 240-frame final chunks.

## 4. Health impact (opinion)

The structure is sound: a pure planner, a thin runner, and tests on the command plus real media. Picture timing is robust. The weakness is the sound path, which trusts sample counts over timestamps, and the tests exercise only the two source formats where that happens to hold. The share presets carry numbers measured from two files as if they were general.

## 5. Verdict

**Accept with changes.** Finding 1 is a real audio defect on raw takes at part starts, and finding 3 hides bad input. The fix for 1 is to trim by timestamp (for example `aresample=async=1:first_pts=0` before `atrim`), with a test on a raw `.mp4` take at source frame 0.

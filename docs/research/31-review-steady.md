## 1. Earlier findings 1–3

**Not closed.** The check rejects ordinary concatenated recordings exhibiting all three faults. I reproduced all three corruptions on recordings that pass the new check, using FFmpeg 9.0.2 and the renderer’s actual commands, including `-xerror` and duration checks.

Colour-only changes passed. The named test suite passed: 106 tests across 12 files.

## 2. Correctness findings

1. **High — `src/ingest/steady.ts:44`. MP4 edits hide incompatible frames.** Concatenate two two-second H.264 encodes, then trim with `-ss 1 -c copy`. The first visible second contains no visible keyframe. The scan accepts a subsequent resolution or pixel-format change. A shrinking camera rendered with missing picture; a 10-bit switch produced alternating luminance values near 69 and 0 instead of 81. A widening share placed its centred stripe at x=900–1019 instead of preview’s x=580–699. HEVC also passed a trimmed resize.

2. **High — `src/ingest/steady.ts:30,44`. Checking the first visible frame as well would still be insufficient.** An MP4 edit list exposed 24 consecutive 1920×720 frames between two 1280×720 keyframes, hiding the wider segment’s keyframe. Both ingest’s check and `probeVideo` accepted it. The slot rendered all 120 expected frames with its middle second shifted 320 pixels right.

3. **Medium — `src/ingest/steady.ts:88`. Valid steady clips are refused.** Stream-copy the last second of a two-second, single-GOP H.264 recording. The scan reports “no frame of its picture could be read.” All 24 rendered frames were pixel-identical to the corresponding interval rendered from the uncut source. A valid slot video becomes unusable.

4. **Medium — `src/ingest/steady.ts:93–98`. Incorrect change time.** Joining two four-second open-GOP H.264 encodes of different sizes produced a refusal at 5.833 s. Full decoding showed the first change at 4.000 s. The keyframe scan returned timestamps out of order, directing the operator to the wrong location.

## 3. Verdict

**Rework.** Keyframe-only decoding cannot establish the required invariant; check every visible frame or establish an equally reliable alternative.

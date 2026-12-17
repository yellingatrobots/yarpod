## Done

- `src/ingest/steady.ts` (new): `requireSteadyPicture(path)` rejects at the first frame whose width, height or pixel format differs from the frame before it. Colour tags are not compared.
  - H.264 and HEVC: keyframes only (`-skip_frame nokey`, 2 min deadline). Any other codec: every frame (15 min deadline).
  - Refusal, as produced: `<path>: its picture changes size at 2.000 s, from 160x90 to 320x180. yarpod needs one size and pixel format throughout: re-encode the file and start again.`
- `loadEpisode` applies it to each take as rendered, each share, the opening and the closing, before the cache is written.
- `probeVideo` in `src/server/probe.ts` applies it after measuring.
- **Beyond the brief:** `CACHE_VERSION` 3 → 4. Otherwise an episode cached before the check would never be checked. Every cached episode is read afresh once.

## Evidence

- Baseline `nix develop -c pnpm check`: 657 passed, 6 skipped.
- Tests first: all 16 of `steady.test.ts` failed against a stub; the `loadEpisode` and server tests failed with `promise resolved … instead of rejecting`.
- Final `nix develop -c pnpm check`, on the committed tree: `Test Files 66 passed (66)`, `Tests 676 passed | 6 skipped (682)`, exit 0. No `SKIPPED` line, so the real-media suites ran.
- With the pixel-format comparison removed, 2 tests fail (the property and the made file); restored, 17 pass.
- Made files (two encodes joined with `-f concat -c copy`):
  - steady passes;
  - a size change and a pixel-format change (yuv420p → yuv444p) are refused at 2.000 s with both values;
  - a colour-tag change alone passes, and the test asserts the file really carries two `color_space` values;
  - an MJPEG `.mov` size change is refused.
- Real recordings pass, all H.264:
  - ep30 pt1's four `.mp4`, including `screenshare1.mp4` (keyframe scan run directly: 1.65 s);
  - ep30's prepared takes under `pt1/yarpod/prep`;
  - ep29's prepared takes.
- Scratch episode with a share that changes size at 5 s: `loadEpisode` throws the refusal and neither cache path exists; with a steady share the same folder is cached.
- Cold `loadEpisode` on scratch folders of links, two runs each:

| Episode | Before | After |
| --- | --- | --- |
| ep29 | 2.1 s, 2.1 s | 4.9 s, 5.0 s |
| ep30 pt1 | 31.8 s, 38.7 s | 34.4 s, 33.8 s |

The check adds about 2.8 s to ep29; on ep30 it is inside the spread of the share scans.

## Contract

- `docs/design/modules.md` does not list `requireSteadyPicture` among ingest's exports. The server needs it, so `src/ingest/index.ts` exports it.
- The check reads the first picture that is not cover art (`V:0`), as `mediaOfProbe` does. `videoOfProbe` and the renderer (`0:v:0`) take the first video stream. They differ only for a file whose first video stream is cover art.

## Not done

- "A cached episode is not checked again" has no test of its own: the check sits after the cache return.
- The every-frame path was never timed on a long file, since every real recording is H.264. Its output is held in memory, one line per frame.
- For H.264 and HEVC the reported time is that of the keyframe where the change starts.
- When the check refuses, the episode's other measurements (share scan, claps) run to their end unobserved, as with any other ingest failure.
- Slot videos placed before this change are not re-measured.
- Per-file timings of the real-media tests were not captured: vitest does not print their `console.info`.

## Commits

```
b5de9ac Refuse a recording whose picture changes size or pixel format part way through
```

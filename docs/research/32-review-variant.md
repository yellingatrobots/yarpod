## 1. Summary

Adds revision-scoped timelines excluding one decision, with a four-entry cache and shared chunk rendering. Adds on-demand fine peaks at eight values per source frame, limited to 2,880 frames per request.

`nix develop -c pnpm vitest run test/server test/ingest`: 278 passed across 35 files.

## 2. Correctness and security findings

1. **High — `src/ingest/peaks.ts:83`, `src/ingest/run.ts:182`.** A track starting 250 ms after video, as in `test/render/audio.test.ts:135`, loses its leading silence when decoded to raw samples. For `[0,96)`, the 2.5-second impulse appears at frame 60 instead of 66. The renderer preserves that delay. The waveform directs the editor six frames early.

2. **High — `src/ingest/run.ts:188–189`.** `-copyts` preserves absolute timestamps, but `atrim` receives part-relative times. With both streams starting at timestamp 1 s, requesting `[2,8)` trims timestamps `[0.041667,0.375)`, entirely before the recording. The endpoint reports silence for audible frames. Ingest does not reject nonzero start timestamps.

3. **Medium — `src/ingest/peaks.ts:117–123`, `src/server/app.ts:1236`.** Every request starts two FFmpeg processes per intersected part, without concurrency limits, deduplication or cancellation on disconnect. Twenty simultaneous requests crossing a part boundary launch 80 decoders. Superseded requests continue consuming resources, potentially starving playback and exceeding deadlines.

4. **Medium — `src/ingest/peaks.ts:84–102`.** A successful short decode leaves missing values at zero. Replace a 96-frame take with a 72-frame file after ingest: the remaining 24 frames appear silent rather than reporting missing audio. `test/ingest/fine-peaks.test.ts:170–171` explicitly accepts this behavior.

5. **Medium — `src/ingest/run.ts:188`.** Seeking into raw AAC breaks the required equality between coarse peaks and aggregated fine peaks. The worker measured discrepancies in 65 of 240 ep30 peaks, up to 0.021 (`docs/build/reports/variant.md:14`). Zooming changes the displayed level.

6. **Low — `src/server/app.ts:1310–1314`.** Core accepts `..` as a decision ID. Browsers normalize `/api/without/../chunk/audio/10` to `/api/chunk/audio/10`, returning the edited show instead of the requested variant.

## 3. Verdict

**Rework.** Fine peaks can misplace audible events by multiple frames, defeating the cut-tuning feature’s primary requirement.

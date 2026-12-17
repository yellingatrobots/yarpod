## Done

**Chunked preview works with fragmented MP4, H.264 and FLAC.** AAC failed the audio-continuity measurement despite apparently uninterrupted playback.

| Question | Measured result |
|---|---|
| Can independent chunks play without gaps? | Yes with FLAC. All 90 s, 2,160 frames, zero dropped frames, zero `waiting` or `stalled` events, zero accumulated audio offset. |
| How quickly does an edit play again? | **515–685 ms** from a fully buffered timeline; **873 ms** while playing the affected footage. Only **1 of 45 chunks** re-rendered. |
| How quickly does an uncached seek show its first frame? | **646 ms median** across 12 seeks, range 488–1,048 ms. Host footage took 488–790 ms; the insert took 989–1,048 ms. |

The machine was busy throughout: 10 logical CPUs, 92–96% utilization during FLAC playback, 85–92% during edits and 87–94% during cold seeks. Timings include competing jobs.

**Start from the repository root:**

```bash
node prototypes/chunked-preview/serve.mjs
```

Open **http://127.0.0.1:8414/**.

## Evidence

### Playback and audio continuity

Both codecs were tested in headless Chromium 159 using separate audio and video SourceBuffers, `timestampOffset` and append windows.

| Measurement | H.264 + AAC | H.264 + FLAC |
|---|---:|---:|
| Final `currentTime` | 89.999999 s | 89.999999 s |
| Continuous audio and video ranges | 45/45 appends | 45/45 appends |
| Waiting / stalled / dropped frames | 0 / 0 / 0 | 0 / 0 / 0 |
| Accumulated audio offset at 88 s | 234.7 ms | **0 ms** |

AAC playback accumulated **256 extra samples per chunk** despite trimming the encoder's 1,024-sample priming delay. The browser's buffered ranges concealed the problem. Capturing decoded audio exposed it on both runs.

FLAC used 4,000-sample blocks, exactly 24 blocks per chunk. Opus was unnecessary.

### Offline comparison

A single FFmpeg process rendered the complete reference timeline: 4,320,000 audio samples. The cached chunks were decoded, trimmed and stitched independently.

Across all 44 boundaries, using 20 ms comparison windows:

- **FLAC browser capture versus offline stitch:** maximum RMS difference **0.133** signed-16 units.
- **FLAC stitch versus single-pass reference:** maximum RMS difference **61.223** signed-16 units (−54.6 dBFS).
- Decoding the source microphones directly to PCM reproduced that worst difference exactly, without FLAC or Chromium. Independent source AAC decoding accounts for the difference; it is not accumulated playback padding.

Video comparison against the single-pass reference:

| Boundary | Frame before, PSNR | Frame after, PSNR |
|---|---:|---:|
| 2 s — ordinary join | 46.45 dB | 47.11 dB |
| 34 s — cut | 46.14 dB | 48.63 dB |
| 70 s — insert | 45.04 dB | 39.09 dB |

### Edit and cache

Moving both ends of the skipped interval 12 frames later preserves the 30-second skip. Only chunk 17 (34–36 s) changes.

The live edit took 846 ms to render and 873 ms to present the changed frame, at 92% CPU utilization. Chunk 18 remained byte-identical and reused its cache entry. The edited chunk contained Josh for its first 12 frames, then Ian.

### Commands run

From `prototypes/chunked-preview/`:

| Command | Result |
|---|---|
| `node --check serve.mjs`, `watch.mjs`, `compare.mjs` | Passed |
| `node watch.mjs aac` | Two complete runs; reproduced accumulating audio offset |
| `node watch.mjs flac` | Two complete runs; continuous playback and zero sample offset |
| `node watch.mjs flac seek` | 12 uncached seeks across two runs; live edit verified |
| `node watch.mjs aac seek` | Six uncached seeks completed |
| `ffprobe` and inline Node/FFmpeg comparisons | Verified packet counts, cache reuse, source-decoding difference and edited frames |

## Files changed

Under `prototypes/chunked-preview/`:

- `serve.mjs` — timeline, rendering, in-memory cache and HTTP server.
- `index.html` — MSE playback, seeking, edit button and live diagnostics.
- `watch.mjs` — headless Chromium measurements.
- `compare.mjs` — offline audio and video comparisons.

No installed packages, persistent media cache or source-file changes.

## Not verified

- Other browsers, physical audio output or an hour-long editing session.
- Idle-machine latency.
- Bit-identical preview and final render. Independent H.264 encoding and source AAC decoding produce measurable differences.

## For review

For the real editor:

1. **Use H.264 + FLAC for local preview.** Keep AAC for the uninterrupted final export.
2. Decode microphone audio to sample-addressable PCM at ingest for consistent preview and export audio.
3. Prioritize seeks and edits over speculative rendering, with bounded caching and cancellation of obsolete work.
4. Keep decoded-audio comparison as a verification method. MSE buffered ranges alone gave a false positive for AAC.

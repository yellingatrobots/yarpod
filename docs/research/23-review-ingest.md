## 1. Summary

The batch adds folder scanning, media measurement, transcript and bleep alignment, clap detection, screen-share activity, speaker turns, waveform peaks and episode caching. It runs podio in separate preparation folders, with a fallback for read-only recordings.

The three authorized test suites passed: 30 tests.

## 2. Correctness and security findings

1. **High — `src/ingest/episode.ts:253–254`.** A pre-existing `yarpod/episode.json.partial` symlink pointing to the owner's WAV causes `writeFile` to truncate the recording and replace its contents with JSON. The subsequent rename does not prevent the data loss.

2. **High — `src/ingest/podio.ts:345–348`.** Preparation checks only whether a `_prepped.mov` exists. Replace `ian.wav` after preparation, or change the censor settings in `audio.toml`, and the next start silently reuses the old audio, transcript and bleeps. Invalidating the episode cache does not regenerate them.

3. **High — `src/ingest/episode.ts:183–188,419–429`.** Rename a cached, manually prepared `ep29` folder to `ep30`. Recording paths in the key are relative, and sizes and modification times survive the rename. The cache returns episode 29 with its old absolute media paths. Playback fails or uses the wrong recordings.

4. **High — `src/ingest/podio.ts:299–312,368–370`.** Linking `audio.toml` unchanged breaks valid podio settings. A relative censor wordlist beside the original configuration is looked up inside the prep folder instead. Likewise, `[takes.foz]` overrides are silently ignored when `foz.mp4` becomes `ian.mp4`. Podio resolves both by the supplied camera path (`podio/config.py:74,119–126`).

5. **High — `src/ingest/run.ts:35–38,60`.** The deadline kills only the immediate child. Two-host podio preparation launches worker processes (`podio/prep.py:215–217`). A stuck worker survives on Linux and can retain the output pipes, preventing `close` and leaving startup blocked beyond the deadline.

6. **Medium — `src/ingest/scan.ts:122–155`.** Interrupt preparation after the transcript is written but before the MOV is renamed. Make the folder read-only and retry. The new external preparation and old local intermediates share one candidate bucket. Duplicate transcripts cause a scan error after the expensive retry finishes.

7. **Medium — `src/ingest/episode.ts:145`, `src/ingest/probe.ts:66–70`.** A ten-second screen share with one second of audio is measured as 24 frames rather than 240. The share falls below the 96-frame display threshold and disappears from the edit.

8. **Medium — `src/ingest/probe.ts:66–69`.** Exactly 52,000 samples at 48 kHz span 26 frames. An ffprobe duration of `1.083333` produces 25 after flooring. The rounding error drops a usable frame and shifts subsequent part offsets.

## 3. Design findings

- `src/ingest/episode.ts:267–403,429`: Two episode parsers remain. A damaged cache with `hasAudio:false` passes the local parser but fails core validation outside cache recovery, blocking startup instead of rebuilding.
- `src/ingest/episode.ts:154–158,431–434`: Unbounded parallel probing and decoding lets a large folder exhaust processes and memory before core enforces its part limit.
- `src/ingest/run.ts:103–110`, `src/ingest/shares.ts:30–43`: No tests assert the constructed ffmpeg arguments, contrary to `AGENTS.md`. Command regressions depend on optional real-media coverage.

## 4. Verdict

**Rework.** Destructive cache writes, stale prepared media and ineffective subprocess deadlines must be resolved before acceptance.

## 1. Earlier findings

- **1 — Partly closed.** Numbered runs preserve earlier outputs, but podio’s temporary output remains unchecked.
- **2 — Partly closed.** Raw and working directories are confined; the temporary output can still redirect writes outside the state folder.
- **4 — Partly closed.** Identical path strings are rejected. File aliases and other unbleeped files still pass.
- **Peaks — Partly closed.** The 32-measurement bound and 503 work. Cache eviction can still discard pending measurements and permit duplicate work.
- **Stat errors — Partly closed.** Permission and I/O errors retain their cause; `ENOTDIR` still becomes “is gone.”
- **Podio test — Partly closed.** Nonzero exits and timeouts fail. An installed executable with a missing interpreter also produces `ENOENT` and skips.
- **Core import — Closed.** The server uses the public index.

The eight-frame decision is implemented for first recordings and retakes.

## 2. New correctness findings

1. **High — `src/server/voice.ts:238–239`.** An existing `.line_final_1_prepped.wav` is not checked. Installed podio writes this hidden file with ffmpeg `-y`, then renames or deletes it (`podio/ffmpeg.py:451–476`). A symlink there can overwrite another decision’s recording or an unrelated file outside the episode. **Likelihood: very low.**

2. **High — `src/core/parse.ts:452`, `src/server/voice.ts:158`.** Submit `recorded.path` as `/…/line_prepped.wav` and `finalized.path` as `/…/./line_prepped.wav`, with identical metadata. Both name the same file. Render accepts uncensored audio without Finalize. **Likelihood: low; malformed client request or edited state.**

3. **High — `src/server/voice.ts:238–239`.** Two same-named recordings in separate folders whose `kept` links share one directory can concurrently select run 1. Podio reuses that directory (`podio/prep.py:135–147`). Their intermediate audio can overwrite each other; equal-length takes can put the wrong speech in a slot. **Likelihood: very low.**

4. **Medium — `src/server/files.ts:41,134`.** A valid recording directly inside the state folder receives 409 because its parent equals the root rather than being a descendant. Finalize is blocked. **Likelihood: low; manually placed recordings.**

Approved tests: **469 passed across 45 files** on `ccfe965`.

## 3. Verdict

**Rework.** Finalize still permits destructive writes, and render still accepts unbleeped recordings.

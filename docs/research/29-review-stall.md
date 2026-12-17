## 1. Cause and fix

**Confirmed for episode 30; unsafe as a general fix.** FFmpeg 9.0.2 logged both first-shot decoders reaching EOF before the share changed from unspecified colour properties to `tv, bt470bg` at 883.167 s. The graph rebuilt and stalled. Disabling reinitialization on the share alone completed all 48 frames.

With the fix, all 96 unencoded frames of preview chunks 408–409 matched the corresponding final-render frames. The isolated share matched all 19 overlapping frames.

`nix develop -c pnpm vitest run test/render`: 41 passed.

## 2. Correctness findings

The following failures were reproduced with `planChunk` commands and synthetic 24 fps MP4s accepted by `mediaOfProbe`, changing properties at frame 24.

1. **High — `src/render/plan.ts:92`, `src/render/layout.ts:32`. Silent corruption after a camera shrinks.** A 1280×720 camera switching to 640×360 retains its 640×720 crop. Previously FFmpeg rejected the invalid crop. Now the five-second final unit completes successfully, but only 51% of the expected solid-red host rectangle remains red. A preview starting after the change still fails.

2. **High — `src/render/plan.ts:92`, `src/render/layout.ts:80`. Pixel-format changes corrupt two-up pictures.** Switching one camera from `yuv420p` to `yuv420p10le` produced alternating luminance values of 67 and 2 instead of uniform 81. Switching to `yuv444p` turned a blue region dark red. The old renderer and a fresh preview decode both regions correctly.

3. **High — `src/render/layout.ts:14`. Resized shares lose their centred crop.** A 1280×720 share switching to 1920×720 placed a centred white stripe at x=900–1019 in the final unit instead of x=580–699 in preview. The final picture silently loses 320 pixels of intended horizontal positioning.

4. **Medium — `src/render/plan.ts:92`. Genuine colour changes are not safe either.** A two-up camera switching from limited to full range rendered the same grey patch as RGB (17,17,17) in final versus (31,31,31) in preview. The old renderer preserved the latter.

5. **Medium — `test/render/media.test.ts:342–359`. Repeatability is not picture correctness.** The tests catch the original stall and flag removal, but compare each render only against repetitions of itself. Deterministic corruption passes. Compare overlapping pre-encode frames across actual preview and final unit boundaries.

## 3. Verdict

**Rework.** Preserve the demonstrated metadata-only fix, but normalize or reject incompatible property changes before disabling graph reinitialization universally.

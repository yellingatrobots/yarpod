## Done

Implemented and committed the render module on `fp/render`.

- Cached, fragmented H.264 and FLAC preview chunks keyed by clipped content and source file metadata.
- All requested layouts, JPEG stills, and final-quality export using parallel ten-second chunks, copied H.264 and continuous 24-bit PCM.
- Atomic publication, encoder deadlines, concurrent cache-miss sharing and rejection of truncated outputs.

## Evidence

- `nix develop -c pnpm test`: **22/22 passed**, including 15 render tests.
- `nix develop -c prettier --check src/render test/render`: passed.
- `git diff --cached --check`: passed.
- `nix develop -c pnpm check`: typecheck and lint passed; existing formatting failures prevented completion:

```text
[warn] docs/build/briefs/_common.md
[warn] docs/build/briefs/core.md
[warn] Code style issues found in 2 files. Run Prettier with --write to fix.
[ELIFECYCLE] Command failed with exit code 1.
```

**Real media:** FFprobe verified all 15 preview pairs at 48 frames and 96,000 samples/channel each. The concatenated audio matched the single-pass decode byte-for-byte across all 1,440,000 samples/channel. Two-up crop PSNR: Josh 42.53 dB, Ian 44.04 dB. Cache repeats returned identical paths at 0 ms.

The 30-second MOV contained exactly **720 frames and 1,440,000 samples/channel**. Verified unity-gain microphone summation. Inspected all four ep30 preset frames; overlay fills the frame without letterboxing.

Uncached two-second timings (`nix develop -c node --input-type=module -e …`):

| Content | Video ms | Audio ms |
|---|---:|---:|
| Two-up | 311 | 51 |
| Single | 270 | 77 |
| Source jump | 535 | 83 |
| Opening | 664 | 151 |
| Opening overhang | 355 | 168 |
| Insert | 397 | 136 |
| Black | 186 | 33 |
| Overlay | 667 | — |
| Rail | 617 | — |
| Shelf | 676 | — |
| Loupe | 586 | — |

## Contract

`Part.takes` requires both hosts. Solo share layouts support an audio-only take or absent camera. The existing `overlaps` helper incorrectly reports some empty ranges as overlapping; render uses `intersect`.

## Files changed

`src/render/{index,layout,plan,run,final,still}.ts`  
`test/render/{fixtures,plan.test,media.test}.ts`

## Not done

Loupe deliberately renders as overlay. The repository-wide check remains blocked by the two out-of-scope briefs.

## Not verified

Browser playback and a full-hour export.

## For review

Resolve the baseline formatting failures and the intermittent empty-range property failure in core during integration.

## Commits

```text
9b6f5ac Render timeline ranges as cached preview streams, stills and a PCM master input
```

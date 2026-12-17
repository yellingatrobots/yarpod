## Done

Fixed all five requested findings on `fp/render2`.

- Audio follows source timestamps. Stateful codecs decode from the beginning to preserve priming and decoder history; confirmed PCM retains efficient seeking.
- Every sound must supply its last requested sample before cache publication. Failures name the file and source range.
- Rail and shelf preserve and center the share’s aspect ratio.
- Continuous adjacent shots merge before command generation and cache hashing.
- Chunks and stills share a 20 GB LRU cache, configurable through an optional trailing byte limit. Abandoned `.render-*` directories expire after 24 hours.

## Evidence

- Reproduced each finding with failing tests before fixing it.
- `nix develop -c pnpm vitest run test/render`: **38 passed**.
- `nix develop -c pnpm check` on committed `9fb9f01`: typecheck, lint and formatting passed.

```text
Test Files  43 passed (43)
     Tests  374 passed | 5 skipped (379)
  Duration  31.21s
```

- All five audio formats: identical samples across chunkings; impulse at sample 120,000. A delayed track landed at sample 132,000.
- Real ep30 Josh AAC: first 240,000 samples matched uninterrupted decoding. At 1,000 seconds, two joined chunks matched all 192,000 samples of one continuous 24-bit render.
- Real ep29: 15 preview pairs and 30-second export passed, with 720 frames and 1,440,000 samples.
- All 20 synthetic share-size/layout combinations and four real ep30 presets passed.
- `git diff --check first-pass..HEAD`: clean. Working tree clean.

## Contract

**Strict audio validation exposes three real source overruns:**

| Source | Missing samples |
|---|---:|
| Stock opening, 529 frames | 944 |
| Music tail, frames 5322–5450 | 800 |
| ep30 Josh, final frame | 16 |

Frozen rules remain unchanged. The positive render fixture uses 528 complete opening frames; separate tests enforce rejection of the stock overruns.

## Files changed

- `src/render/{cache,final,layout,plan,run,still}.ts`
- `test/render/{audio.test,cache.test,fixtures,media.test,plan.test}.ts`

## Not done

Intentionally left VFR picture gaps, final-render resumability/cancellation, and machine-specific encoder settings unchanged.

## Not verified

Full-episode export with corrected source ranges; cross-process cache contention.

## For review

Resolve the stock audio durations before full-episode delivery. Late raw AAC chunks take approximately one second each because exact decoding requires decoder history.

## Commits

```text
9fb9f01 Align and verify source audio, fit shares and bound the render cache
```

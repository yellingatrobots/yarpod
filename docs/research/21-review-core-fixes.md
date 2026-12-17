## 1. Summary

Commit `7799f59` changes cover allocation, marker-only segments, media validation and duration limits. It replaces repeated cover and picture painting with ordered overlays and adds regression and property tests.

`nix develop -c pnpm vitest run test/core`: **105 passed, 4 files**. Counterexamples below were checked against the real functions with Node.

## 2. Correctness and security — verified facts

**Disposition of review 19:**

| Finding | Result and input checked |
|---|---|
| 1. Disappearing covers | Fixed for `[200,220)` and `[320,340)`: 100-frame requests split 50/50. Exceptions below. |
| 2. Empty segments | Fixed. Markers at 490 and 610 around `[500,600)` preserve both 100-frame legs and four host sounds. |
| 3. Missing streams | Fixed. Audio-only video and silent voice-over both rejected. |
| 4. Media bounds | Original cases fixed. A 10-frame opening, 5,450-frame head against 5,450 frames, and `[500,600)` on a 200-frame share all rejected. Music exception below. |
| 5. Shortened parts | Fixed. One declared frame against two 6,000-frame takes rejected. |
| 6. Sound levels | Resolved by specification. A voiced bumper retains 0 dB for both sources, as instructed. |
| 7. Arithmetic precision | Fixed. `Number.MAX_SAFE_INTEGER` video frames rejected on a one-frame show. |
| 8. Absolute paths | Fixed. `relative-dir`, `op` and `clip` rejected. |

**Open findings, most severe first:**

1. **High — `src/core/parse.ts:491–496`, `src/core/derive.ts:370–386`. Covered joins can still expose jump cuts.** Touching cuts `[200,220)` Josh→Ian and `[220,240)` Ian→Josh produce Josh immediately before and after the join. A single Josh→Josh cover also passes. Neither hides the discontinuity required by `decisions.md:126–127`.

2. **High — `src/core/derive.ts:140–148,515–517`. Episode guarantees are not asserted.** Directly supply a 1,000-frame part with a one-frame Josh take and a silent opening. `derive` emits 1,000 frames of Josh sound and 529 frames of nonexistent opening sound. Only decisions undergo shared validation.

3. **Medium — `src/core/derive.ts:332–333`. The earlier leg exceeds its specified half.** With 100 intervening frames and requests of 100 and 10, the result is 90/10, not the 50/10 ceiling in `core2.md:14`. Forty additional frames lose their underlying layout. `test/core/derive.test.ts:549` codifies this departure.

4. **Medium — `src/core/parse.ts:53,271`, `src/core/derive.ts:159`.** A 5,449-frame music file passes and produces a 127-frame ending instead of 128. This accommodates the library’s rounded-down measurement but contradicts `core2.md:28` and `rules.ts`. Every bumper loses the final partial frame.

5. **Medium — `src/core/parse.ts:57`.** A video path `"/clip\u0000.mp4"` passes parsing and reaches the timeline. Node rejects that exact path with `ERR_INVALID_ARG_VALUE`. Invalid media survives until file access.

## 3. Design findings — verified facts

- **Earlier D1 partially fixed — `test/core/derive.test.ts:228–233`.** Three-frame gaps split 1/2 correctly. But with cold open `[0,221)`, show `[221,1000)` and cuts `[200,220)`, `[221,240)`, the property exempts frame 220 despite its belonging exclusively to the earlier cover. A regression there escapes detection.
- **D2 fixed — `test/core/scenario.ts:58–61`.** Takes of 6,000 and 6,003 frames correctly produce a 6,000-frame part.
- **D3 fixed for overrides; remaining quadratic work — `src/core/derive.ts:268,424`.** 1,999 overrides derive; 10,000 are rejected. But one share with 10,000 disjoint 96-frame activities spaced 100 frames apart passes. Derivation took 558 ms versus 141 ms for 5,000. Browser edits repeat that cost.
- **D4 partially fixed — `src/core/parse.ts:140–141,409–416`.** Direct `derive` now rejects an empty video path, but accepts `width: -1` where `parseDecisions` rejects it. Validation still depends on entry point.

## 4. Health impact — opinion

The overlay algorithm and regression properties reduce risk. Incomplete assertion parity and tests encoding departures from the written rules weaken confidence in future changes.

## 5. Verdict

**Accept with changes.** Resolve the remaining cover failures, validation discrepancies and explicit departures from the timing contract before merging.

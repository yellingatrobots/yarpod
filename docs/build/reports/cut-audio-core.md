## Done

- `CutAudio` and `CutDecision.audio` are in `src/core/types.ts` as the record gives them.
- `parseDecisions` reads a cut with no `audio` as 0 for both hosts and refuses the four cases the record lists. Each message names the field, for example `decisions[1].audio.josh.in is 3, later than its out of 2`.
- `derive` makes the hosts' sounds from each stretch and the joins beside it. Silence at the two ends of a stretch is shared with `shareGap`, as cover legs are. Run-on and early-entry audio is never longer than that silence, which keeps each host on one track.
- `defaultCutAudio()` in `src/core/defaults.ts` is the one maker of zeros. The proposer, `src/ui/app.ts` and the tests' helpers use it.

## Evidence

- `nix develop -c pnpm check` on the final tree: 89 files, 910 passed, 6 skipped. The baseline before any edit was 884 passed, 6 skipped.
- The first commit, with zeros everywhere and no test changed, passed the full existing suite.
- A scratch test, not committed, compared the whole timeline at zero with `derive` from `6e8a318` on generated scenarios: equal.
- Every new test failed against at least one of 20 deliberately broken versions, each restored afterwards:
  - `derive`: run-on one frame out of sync; run-on not limited to the silence; own audio a frame late; own audio dropped where trimmed; run-on heard after a bumper; `shareGap` removed; cut marker moved by `in`; a join using its last cut's `in`; early entry ignored; no split at a part boundary; `out` ignored.
  - `parse`: each rule removed in turn; missing audio refused; null audio accepted; a missing offset read as 0; Ian read from Josh.

## Files changed

- `src/core/`: `types.ts`, `parse.ts`, `derive.ts`, `defaults.ts`, `index.ts`
- `src/assist/decisions.ts`, `src/ui/app.ts`
- `test/core/`: `derive.audio.test.ts` (new), `scenario.ts`, `derive.test.ts`, `parse.test.ts`
- Eight test helpers the compiler flagged, under `test/assist`, `test/server` and `test/ui`

## Not verified

- No render on real media: sounds were checked on the timeline only.
- The comparison with the old `derive` is not in the suite. The committed zero property checks host sounds against an oracle in the test.

## For review

1. **An existing property was narrowed.** "Each host is heard once, in sync, exactly where shown" is false by design when audio is not 0. It now runs with audio at 0; the new properties cover the rest.
2. **`derive` now works from what `parseDecisions` returns.** Before, it only asserted that parse would accept the decisions. Without this, a cut handed over with no `audio` passed the assertion and then crashed. `decisionsProblem` had no other caller and is deleted. Media objects in a timeline are now copies, equal by value.
3. **Audio is also shortened at a part boundary.** The record says "the stretch it is in", and a stretch ends at a part boundary. Run-on across a part boundary inside the cut does work, as two sounds.
4. **Touching cuts whose offsets cross** (first `in` 5, last `out` -3): neither crosses the join. The record does not cover this case.
5. **A cut at the first or last frame of the show** still plays its own audio inside the show when asked. It crosses no edge, so it is not shortened.
6. **A bumper at a join**: nothing runs on or comes in early there. Stopping early and coming in late still apply.
7. **Two rules the record lacks**: an offset over 24 hours of frames is refused, and `audio: null` or one host missing is refused.
8. **For step 2**: trimming a cut shorter than its `in` or `-out` makes it invalid. `src/ui/trim.ts` and `src/server/fit.ts` do not adjust `audio`. `src/ui/proposals.ts` does not compare `audio`.

## Commits

```
6d7ff48 Tests for a cut's audio: properties on generated offsets, then examples
ab1069a A cut has audio for each host: the contract, parse and derive
6e8a318 Design: a cut's audio, set for each host, and the brief for its first step
```

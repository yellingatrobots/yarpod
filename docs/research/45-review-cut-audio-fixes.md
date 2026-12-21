## Earlier findings

1. **Partly closed — setup.** Per-host filtering fixes both reported examples, but restored audio can still expose off-air words.
2. **Closed — cold open.** Bumper checks now distinguish the show from the cold open.
3. **Closed — reopening.** Shortened cuts retain valid audio offsets. Adjustments are logged and saved.
4. **Closed — test gap.** The new property checks that changing show bumpers cannot change cold-open sounds.
5. **Closed — browser work.** Empty ranges skip part scans; retained audio uses the stretch’s own part.
6. **Closed — parsed decisions.** `derive` retains parsed defaults for legacy cuts.

## New correctness findings

1. **High — `src/assist/setup.ts:84–90`, `src/ingest/turns.ts:37–41`.** Josh records 1,000 frames, Ian 1,040. A cut `[990,1000)` with Ian `{in:-1,out:-1}` restores frame 999. `turnsOf` clamps Ian’s word at `[1020,1025)` to `[999,1000)`. Setup sends speech that never plays. **Likelihood: low**; requires unequal takes and restoration at the part boundary.

2. **Medium — `src/assist/setup.ts:88–90`.** A cut `[400,500)` with Ian `{in:-6,out:-6}` restores a span containing a fully bleeped word at `[495,499)`. Setup sends the uncensored transcript although listeners hear only a tone. The transcript retains censored words (`docs/research/03-podio.md:80`). **Likelihood: low**; requires a restored bleep.

3. **Medium — `src/server/fit.ts:66–68,154–164`.** A ten-frame cut stored with `{in:-9,out:-10}` is invalid before remeasurement. Shortening it to nine frames produces `{-9,-9}`, passes parsing and commits a new revision. Recovery masks an existing ordering error and plays all nine removed frames. **Likelihood: low**; requires malformed saved state.

**Verification:** Allowed Vitest run: 270 passed, 6 skipped. Checkout includes a later audio-property test optimization; reviewed production files match `c0654f1`.

**Verdict: Accept with changes — prevent off-air transcript disclosure and restrict automatic repair to previously valid audio.**

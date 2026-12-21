## 1. Correctness findings

1. **Muted speech reaches the setup model.** `src/assist/setup.ts:47–59,73–78`  
   Show `[0,1000)`, segment at 0, cut `[400,500)`, Ian `{in:0,out:12}`. Ian’s word at `[502,510)` is absent from the finished audio but included in the model prompt. Conversely, words restored by run-on audio are excluded. Setup still filters both microphones by picture cuts. This violates its existing on-air-only guarantee. **Likelihood: moderate** when tuning overlapping speech before requesting setup.

2. **A show bumper silences unrelated cold-open audio.** `src/core/derive.ts:481,708–710`  
   Cold open `[0,300)`, show `[300,1000)`, cold-open cut `[200,300)`, Ian `{in:-4,out:-4}`, bumper at 300. Ian stops at output 196. Source `[296,300)` should play at `[196,200)` but is silent. The bumper starts at output 617, after the opening. The global `videoAts` lookup mistakes equal source positions for adjacent output events. **Likelihood: low**; requires touching containers, a trailing cold-open cut and a first-frame bumper.

3. **Remeasurement can prevent reopening an episode.** `src/server/fit.ts:59–61,104–105`; `src/core/parse.ts:377`  
   Show `[0,1000)`, cut `[990,1000)`, Josh `{in:-10,out:-10}`. Remeasure the episode at 999 frames. The server shortens the cut to nine frames without adjusting audio. Parsing rejects `out:-10`, `fitSaved` returns the original invalid decisions, and `src/server/app.ts:303–308` aborts startup. **Likelihood: low**, but requires manual recovery.

## 2. Design and conventions

- **Opinion — keep the parsed result.** `src/core/derive.ts:686–698`. The previous `decisionsProblem` already called `parseDecisions` on every derivation. This adds no parsing pass and prevents accepted legacy cuts from reaching audio calculation without defaults.
- **Test gap.** `test/core/derive.audio.test.ts:189–211,235–248`. The synchronization oracle repeats the global bumper lookup. The silence property requires retained audio but not restored audio. Both miss finding 2. Add a property that changing a show bumper cannot change cold-open sounds.
- **Avoidable browser work.** `src/core/derive.ts:446–449,488–503`. Between two ordinary cuts, even with zero offsets, each stretch scans every part six times. Skip empty ranges and use `stretch.part` directly for retained audio.

**Verification:** `nix develop -c pnpm vitest run test/core` — 157 passed. Findings verified by source tracing; no real-media render.

## 3. Verdict

**Accept with changes** — fix the cold-open audio loss, off-air transcript disclosure and saved-edit recovery before release.

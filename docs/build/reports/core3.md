## Done

- **Cuts that touch (finding 1).** Cuts of one container with no played frame between them are one join in `src/core/derive.ts`. The leg before is the first cut's before-host; the leg after is the last cut's after-host, or the other host when the leg before shows the same person.
- **A path is a real path (finding 5).** `parseEpisode` and `parseDecisions` refuse any path with a control character (Unicode `Cc`, which includes NUL, DEL and C1), for the episode folder and every media file.
- **One checker (D4).** `decisionsProblem`, which `derive` asserts on, now runs `parseDecisions` itself. The value checks that duplicated the shape readers are deleted.
- **Tests.** The cover properties use joins worked out from the decisions alone, and the frame-220 exemption is replaced by what that frame must show. The two-cut property runs from gap 0 with random hosts. The generator also makes cuts 1–3 frames long and apart. A new property mutates one field of one decision and requires `derive` and `parseDecisions` to accept or refuse identically.

## Evidence

- **Red first:** 12 tests failed before the implementation (6 path refusals, 3 cover properties, the mutation property, the touching-cuts example, `width: -1`).
- **`nix develop -c pnpm check`** on the committed tree:
  ```
  All matched files use Prettier code style!
  Test Files  52 passed (52)
       Tests  494 passed | 6 skipped (500)
  ```
- **ep29:** `derive` on `~/.cache/yarpod/research/ep29-prep/` gives 12 decisions, 79732 frames, 19 shots, 16 sounds, 12 markers. The JSON is byte-identical before and after (`cmp`; sha256 `a8918bfe…` both).
- **Generator coverage** (2000 samples, throwaway test, not committed): 543 scenarios with touching cuts, 70 with a one-frame gap. Of 2000 mutated sets, 1807 were refused for 53 distinct reasons, with 0 disagreements between `derive` and `parseDecisions`.

## Contract

- `types.ts` documents `Cover` as "one host before it, the other after" but nothing enforces it. `derive` now enforces it when showing, and parse still accepts a same-host cover.
- `decisions.md` (Cut) does not mention joins or the other-host rule; it needs a sentence.

## Not done

- **A jump cut can still show one frame apart.** With one played frame between two covered cuts, that frame goes to the later cut's before-leg. If its host equals the earlier cut's before-host, the same person is on both sides of the earlier cut for one frame. I left it because the brief scoped the fix to touching cuts; the property asserts the current behaviour.
- **Two tests passed before the change.** The frame-220 example and "keeps the after-host of a join that nothing alone comes before" are regression guards, not reproductions.
- **Findings 2, 3 and 4:** untouched, as instructed.

For review:
- A single cut whose cover names one host twice now shows the other host after it. I read the brief's rule as covering a join of one; ep29 has no such cover.
- In a join, the covers of middle cuts are ignored, and a first or last cut without a cover gives no leg on that side.
- The other-host rule looks only at the legs the covers place. A picture override on the leg before does not undo it.
- `derive` now re-reads every decision's shape on each call (at most 2000 decisions); I did not measure the cost.

## Commits

```
ec677f6 core: touching cuts are one join, paths hold no control character, one checker for decisions
```

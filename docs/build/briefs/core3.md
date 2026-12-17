# Brief: core, what the second review left open

You own: `src/core/derive.ts`, `src/core/parse.ts`, `src/core/clock.ts`,
`src/core/defaults.ts`, `src/core/index.ts`, and `test/core/**` except
`time.test.ts`.

The second review of core is `docs/research/21-review-core-fixes.md`. Fix
these of its findings, each reproduced as a failing test first:

1. **Cuts that touch** (finding 1): two cuts with no played frame between
   them are one join. The picture before the first shows the first cut's
   before-host; the picture after the last shows the last cut's after-host,
   or the other host when that would be the same person on both sides. The
   property test covers cuts at every distance including zero, and the
   exemption the reviewer points at (its design note on frame 220) goes.
2. **A path is a real path** (finding 5): no NUL and no other control
   character.
3. **One checker** (its design note D4): whatever `parseDecisions` refuses
   in a decision, `derive` refuses too, through the same code.

Leave findings 2, 3 and 4 as they are; they were decided.

The timeline of the real episode must not change: before you start, save
what `derive` gives for `~/.cache/yarpod/research/ep29-prep/` with the
decisions in its `yarpod/decisions.json` (load the episode with ingest's
`loadEpisode`), and confirm it is identical afterwards.

Budget: 25 minutes.

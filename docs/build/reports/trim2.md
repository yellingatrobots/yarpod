## Done

All seven items, one commit each, `pnpm check` green on each.

1. **Loop survives a change.** `apply` now calls `hearing.revise`: a loop over the decision still selected starts again at the new revision in its mode; the next decision selected loops too.
2. **Gathered move kept.** On release the cut is found by id and the gathered move is applied to it. A save in flight is waited for.
3. **Pass ends when playback leaves it.** Seek, reverse and bleep go through the listening pass. A restored cut returns to the finished show at the same source frame.
4. **Alt released first.** A held key repeats only the action it went down with; Alt up releases the trim keys, so the move saves.
5. **Alt+arrow** is always `preventDefault`ed; it trims from the page and non-text controls, and does nothing in a text box.
6. **`finally`** around the save; the error is said and the move dropped.
7. **Tests** for listening and the player's pass and loop, through the real player on a fake browser (`test/ui/stage.ts`).

## Evidence

- Final `nix develop -c pnpm check`: `Test Files 77 passed (77)`, `Tests 773 passed | 6 skipped (779)` (baseline 745).
- Red first: findings 1, 2, 3 and 6 failed on the old behaviour. The tests for 4 and 5 failed only because their helpers did not exist yet.
- Headless Firefox over BiDi with real key presses, scratch episode 29, port 4987, `cut-10058`:
  - Alt+← with focus in `beforeRoll`: URL unchanged, focus kept, start 10058 → 10057, revision 15 → 16.
  - R, then cover leg 100 → 102 (revision 17): still "Stop loop", playing, banner kept, playhead wrapping 272.5 → 269.7 s.
  - ↓ to the next decision: still looping and playing.
  - 0 console errors.
- Server stopped, port 4987 free; servers on 4950, 4951 and 4931 untouched.

## Files changed

`src/ui/{app,listening,trim,keys}.ts`; `test/ui/{trim,keys}.test.ts`; new `test/ui/{stage.ts,listening.test.ts,player.test.ts}`.

## Contract

Nothing wrong or missing in the frozen files. `.oxlintrc.json` is untouched.

## Not done / not verified

- In Firefox I did not exercise Alt released first (no auto-repeat over BiDi), Alt+arrow in a text box, J, a bleep click, or a seek outside the span. These are unit-tested only.
- `app.ts` wiring has no unit test; only the two Firefox scenarios cover it.
- I ran a few minutes over the 25-minute budget.
- Scratch left at `/tmp/yarpod-trim2-twhOmn`.

## For review

- **The loop restarts from the top on every accepted change**, including a job's. Before cut tuning it continued in place.
- **A word click inside the span keeps the pass.** I read "seek outside the span" as the rule for words; a bleep always ends it.
- **Two more give-up cases than the brief's "only when the cut is gone":** the wait for a save in flight is bounded at about 100 s, and a refused or failed save still drops the move. Each says its reason.
- A pass played once still ends, and pauses, on any accepted change. This is unchanged.
- A trim saved while looping Uncut or Cut only fetches the restored timeline twice; the later request wins.
- A bleep that exists only inside a restored cut now ends the pass and says "This bleep is not in the finished show."
- Pass state still has several owners: the ruler's pass and `trim.replay` follow by call order.

## Commits

```
362a4f2 Test the transitions of the listening passes and the player's pass and loop
36063d4 A save that fails does not wedge trimming
c7d77fd Alt with an arrow never leaves the page
502f048 Letting go of Alt first ends the trim and saves it
545aa96 A pass ends when playback leaves it
bfb7c51 A gathered move is not lost to another save
fb3768a A loop survives a change to the decisions
e187430 wip: the brief for cut tuning's fixes
```

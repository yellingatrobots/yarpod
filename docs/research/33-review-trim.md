**Checks:** `nix develop -c pnpm vitest run test/ui` passes (8 files, 57 tests). `pnpm check` and the browser were not run. One read-only node probe of `gather` was run; a stray one-line scratch file in `/tmp` was created and deleted.

## 1. Summary

The change adds a zoomable ruler with fine-peak tiles (`zoom.ts`, `waves.ts`), three audition passes over the show or `/api/without/:id` (`listening.ts`, player `pass`/`looping`), and keyboard/stepper trimming gathered into one save with auto-replay (`trim.ts`). I found no double save, no save against a stale revision, and no path that leaves the player on the without-timeline unlabelled.

## 2. Correctness

1. **`src/ui/app.ts:297` — regression.** `apply` now calls `hearing.clear()` on every revision. Loop a cut (R), then change its certainty or a cover leg: playback pauses and the loop is off, and the next `]` no longer loops. At cfbdd78 the loop survived through `setLoop(audition(...))`. Any other revision does the same, e.g. an enhance result (`slots.ts:203`). Cost: the review-board loop, judge, next flow breaks on every accept.
2. **`src/ui/app.ts:188` — gathered trim dropped.** `includes(base)` is object identity and `apply` replaces every decision. Hold Alt+→ while an enhance result saves: on release you get "The cut changed while trimming" and the edge reverts. If that commit is still in flight, you get "Still saving" and the draft is dropped. Announced, but the adjustment is lost; rebasing by id would keep it.
3. **`src/ui/player.ts:68` — pass lost on reverse.** J inside a pass calls `setLoop(null)`, but `hearing.pass` and the banner stay. Space or L then plays past Out without stopping, until an arrow step re-supplies the span (`app.ts:85`). A bleep click does the same (`app.ts:458`).
4. **`src/ui/app.ts:55-58` — Alt released first.** Auto-repeat continues as a plain arrow, so `forward`/`back` pauses and steps the playhead; the save waits for the arrow keyup.
5. **`src/ui/app.ts:45-57` — Alt+←/→ is Back/Forward** (browser behaviour from memory). Outside inputs it is always swallowed, even with no cut selected. In a focused input, such as the roll field after a spinner click, it is not prevented and navigates away from the editor.
6. **`src/ui/trim.ts:38-40` — latent.** There is no `try/finally` around the save. Probe: a save that rejects once leaves `saving` true; later moves show as pending and never save, with no message. No rejecting path exists today because `commit` catches.

## 3. Design

- **Pass state has three owners.** Player `pass`/`looping`, `hearing.pass`/`pending` and the ruler's `pass` (plus `trim.replay`) are kept in step only by call order in `app.ts`. Finding 3 is one result. Another: after any trim the auto-replay sets a pass, so clicking a script word and pressing Space jumps back to the cut (`player.ts:69`) until Esc. This is deliberate (e45b090). Opinion: a seek outside the span should end the pass.
- **The riskiest state machines are untested.** `listening.ts` (serial, pending, leave) and the player's pass/loop transitions have no tests. The gather tests cover neither a rejecting save nor a stale base.

## 4. Verdict

Accept with changes: the save path is sound, but fix findings 1 and 2 and add the `finally` before the owner relies on looped review.

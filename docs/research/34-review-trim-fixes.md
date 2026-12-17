## 1. Earlier findings

1. **Partly closed.** Loops survive one revision, but not another during a restored-timeline fetch.
2. **Partly closed.** Relative moves survive local saves; incoming revisions and absolute placements remain unsafe.
3. **Partly closed.** Reverse, bleeps and outside seeks end the pass. Clicking a word inside it still leaves Space bounded by Out (`src/ui/listening.ts:168`), contrary to the brief.
4. **Closed.** Alt release schedules the save and suppresses plain-arrow repeats.
5. **Closed.** Browser navigation is prevented before focus checks; number fields permit trimming.
6. **Closed.** A rejected save releases the writer in `finally`.
7. **Design: partly closed.** Pass exits are centralized, but loop and replay intent still have multiple owners.
8. **Design: closed.** Listening, player, stale-base and rejection transitions have tests.

## 2. New correctness findings

1. **`src/ui/trim.ts:51–52` — Wrong edge saved.** In is 1000. Press E at source frame 990. Another revision moves In to 1010 before flush. Rebasing treats the absolute placement as −10 and silently saves 1000 instead of 990.

2. **`src/ui/app.ts:201,322–338`; `src/ui/trim.ts:84` — Gathered move lost.** A video job announces revision 8 while revision 7 is displayed. Release the trim before `/api/state` returns. `saving` is false, so the trim posts revision 7. The server rejects it with 409; refresh succeeds but the draft is discarded.

3. **`src/ui/trim.ts:72,84` — Subsequent correction lost.** Submit an invalid In past Out, then move In back to a valid position while the request is pending. The first refusal discards both edits, although the corrected range was never submitted.

4. **`src/ui/listening.ts:146–154` — Loop lost.** Loop Uncut, change certainty, then receive another revision before `/api/without` returns. The first restart cleared `preview.looping`; the second revision cancels the pending restart without replacing it. The next decision no longer loops.

5. **`src/ui/listening.ts:170`; `src/ui/watch.ts:153,163` — Scrubbing jumps.** Drag across an automatically zoomed pass boundary. Leaving refits the entire episode mid-drag; the next pointer movement maps to the whole show instead of the nearby frames.

`nix develop -c pnpm vitest run test/ui`: 85 passed, 10 files. Browser not run.

## 3. Verdict

**Rework.** A valid adjustment can still disappear or silently save the wrong source frame.

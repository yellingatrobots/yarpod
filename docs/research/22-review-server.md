## 1. Summary

The batch adds the loopback HTTP server, episode persistence, revisioned edits, event streams, preview delivery and browser-side TypeScript loading. It connects preparation, proposals, generation, recording, rendering, mastering and Learn through asynchronous jobs.

`nix develop -c pnpm vitest run test/server`: 93 tests passed across 13 files.

## 2. Correctness and security findings — verified

1. **High — Multiple servers can overwrite edits and exceed the credit ceiling.** `src/server/main.ts:152–184`, `src/server/store.ts:128–145`. Open the same episode twice. The second server takes another port, independently loads the revision and ledger, and accepts changes against stale state. Both can acknowledge revision 2 or spend the same remaining credits.

2. **High — Saving can overwrite an unrelated file.** `src/server/store.ts:111–119`. If an episode contains a `decisions.json.tmp` symlink to another writable file, opening it with `"w"` follows the link and truncates its target. The subsequent rename does not undo that damage.

3. **High — Decision updates bypass media confinement.** `src/server/app.ts:316–319,491–494`. A submitted slot can name a readable video outside both permitted folders. Core checks that its path is absolute, not where it resides (`src/core/parse.ts:138,409–435`). Preview rendering then exposes its contents through the chunk endpoint.

4. **High — Generated video length uses the wrong clock.** `src/server/probe.ts:28–34`. The recorded Wan 3.0 Prime bake-off result is eight seconds at 30 fps. Its 240 native frames become ten seconds on the 24 fps timeline. The renderer converts to 24 fps and rejects short output, breaking preview and final rendering.

5. **High — Read-only episodes can share state accidentally.** `src/server/store.ts:79`. Opening read-only `ep29/pt1` and `ep30/pt1` selects the same fallback directory. Compatible decisions silently cross episodes; proposals, recordings and credit reservations share storage.

6. **Medium — Proposal application can report failure after committing.** `src/server/app.ts:396–405`. If appending `proposal-applied` fails, the new decisions are already saved and broadcast. The caller receives 500, and Learn can compare against the previous proposal.

7. **Medium — Concurrent lesson acceptance can install the wrong draft.** `src/server/learn.ts:269–276`, `src/server/store.ts:111–119`. Two accepts can pass the same base-hash check and write the same temporary file. One request can successfully rename the other draft while the other reports failure.

8. **Medium — Invalid microphone input permanently blocks recording.** `src/server/app.ts:722–732`, `src/server/voice.ts:143`. A device string containing `\u0000` passes validation. Node’s `spawn` throws synchronously outside the cleanup block, leaving recording in `starting`. Subsequent starts return 409 until restart.

## 3. Design findings — assessment

- `src/server/app.ts:835–868`: No concurrency limit for distinct preview renders. Rapid scrubbing can launch competing encoders and exhaust CPU or memory.
- `test/server/helpers.ts:98–122`: The substitute parser accepts empty ranges and invalid segment placements. Passing HTTP and property tests therefore establish weaker guarantees than production requires.
- `src/server/deps.ts:52–64`: Dynamic imports and unchecked signature casts remain despite both functions being exported by `src/assist/index.ts`. Interface changes can escape compile-time detection.

## 4. Verdict

**Rework.** State ownership, filesystem confinement and generated-media timing require correction before this server can safely manage real episodes.

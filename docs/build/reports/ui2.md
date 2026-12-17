## Done

Connected the watch room and review board to the real server: proposal comparison and application, segment and closing setup, Enhance/Undo, still selection, video generation, model gates and prices, bake-offs, the job tray, credit meter, and render/master progress.

Fixed the player’s 16:9 sizing. Added clickable bleep markers in the script and waveform. Removed the stand-in server and its dedicated chunk renderer and tests.

Committed on `fp/ui2`. Worktree clean.

## Evidence

- `nix develop -c pnpm check` — passed unchanged after one occurrence of the documented server-event timeout. Final lines:
  ```
  Test Files  41 passed (41)
       Tests  357 passed | 5 skipped (362)
    Duration  29.86s
  ```
- `nix develop -c pnpm vitest run test/ui` — 16 passed.
- `nix develop -c pnpm vitest run test/server/events.test.ts` — 3 passed.
- Headless Chromium and Firefox against the episode 29 copy on port 14947: playback advanced during generation; each browser cut 12 frames and restored all 79,732 frames. No browser errors.
- Both browsers displayed 94 script bleeps and 88 retained waveform bleeps. Bake-off playback differed by under 1 ms between candidates.
- One authorized real setup returned five bullets; one real Enhance returned an expanded prompt. Undo restored the original.
- Intercepted job responses verified generation, refusals, synchronized comparison, proposal application, rendering and mastering. Predicted and applied running times matched at 80,445 frames.
- All ten requested screenshots inspected. Real episode decisions and timeline restored; zero reserved credits.

## Contract

- `/api/state` omits bleeps. **Script → Load bleeps** reads the episode’s local `yarpod/episode.json` without uploading it.
- `Slot` has no still-path field. Still selections remain browser-session state.
- Setup accepts segment IDs only. Closing uses the last segment’s setup.

## Files changed

`src/ui/**`, `test/ui/tools.test.ts`, and ten images under `test/ui/screenshots/`. Removed `test/ui/{serve,chunks,chunks.test}.ts`.

## Not done

Automatic bleep loading requires server support. Still selections do not survive page reload.

## Not verified

Live generation, bake-off, proposer reruns, and final render/master were not executed; their responses were intercepted as requested.

## For review

Expose bleeps through `EpisodeView` and consider persisting the chosen still in `Slot`.

## Commits

`git log --oneline first-pass..HEAD`

```text
b194674 Connect the editor to proposals, generation jobs and mastering
```

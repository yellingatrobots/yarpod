## Done

Implemented the watch room, review board and shared script pane on `fp/ui`. Both views share one revisioned state and Media Source player. All six decision inspectors, keyboard controls, covered cuts, word selection, waveforms, captions and join looping are present.

Added an in-memory episode 29 stand-in with FFmpeg chunk rendering. Committed four inspected browser screenshots. Worktree clean.

## Evidence

- `nix develop -c pnpm vitest run test/ui` — **10/10 passed**.
- `nix develop -c prettier --check src/ui test/ui` — passed.
- `git diff --check first-pass...HEAD` — passed.
- Real ep29 library test — 48 H.264 frames at 1280×720 and 96,000 stereo FLAC samples across a source jump.
- Chromium CDP — playback, seeking, looping, frame stepping, script dragging, prompt undo, picture overrides, SSE updates and server errors verified. `I O X` produced a `put` removing source frames `[4929,4977)`, with 100-frame cover legs. Decoded output frames 4031 and 4032 matched the expected before/after stills, jumping from source frame 4928 to 4977.
- Firefox headless — both views rendered; muted playback advanced 61 and 60 frames respectively. FLAC worked.

`nix develop -c pnpm check` — typecheck and lint passed; failed on the same formatting errors present before editing:

```text
[warn] docs/build/briefs/_common.md
[warn] docs/build/briefs/core.md
[warn] Code style issues found in 2 files. Run Prettier with --write to fix.
[ELIFECYCLE] Command failed with exit code 1.
```

## Contract

Frozen `src/core/time.ts` incorrectly reports that `[0,18)` overlaps empty `[17,17)`. The full suite exposed this with seed `613272755`. The script uses `intersect()` instead; Chromium verified empty words are neither struck nor selected. No frozen files changed.

## Files changed

- `src/ui/` — 11 application files.
- `test/ui/` — stand-in, FFmpeg argument builder, two test suites and four screenshots.

## Not done

Repository-wide green gate blocked by the two formatting errors and intermittent core property failure.

## Not verified

Integration with the production server, real multipart shares and bumper playback. Generation, enhancement and recording remain explicitly unconnected as requested.

## For review

Resolve the frozen empty-range defect and baseline formatting during integration. The temporary server starts with `node test/ui/serve.ts` on port 4939.

## Commits

```text
5e4d899 Require a shared frame when highlighting cut or selected words
285c911 Edit the finished show in a shared watch room and review board
```

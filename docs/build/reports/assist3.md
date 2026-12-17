## Done

Fixed all six findings on `fp/assist3`.

- Recording overshoots are clamped and reported in `log.clamped`. Playable shows and cold opens survive.
- `learn` saves the reviewed Markdown draft and prints its path. `learn --accept <file>` verifies the draft and original instructions against their hashes, then installs the reviewed bytes without a model call.
- Learn uses the last `proposal-applied` event and labels legacy ID-based guesses.
- Replay runs both instruction sets afresh, with the same runner and no note.
- Model text is sanitized and bounded before storage and display.
- **No model runner passes prompt text on argv.** Claude, Codex and pi use stdin; Claude and pi also use private system-prompt files.

## Evidence

- `claude --help`, `codex exec --help`, `pi --help`: checked installed interfaces.
- `nix develop -c pnpm vitest run test/assist`: 74 passed before changes; 24 failures reproducing the findings; final 94 passed, 6 skipped.
- `YARPOD_LIVE_ASSIST=1 nix develop -c pnpm vitest run test/assist/live.test.ts`: **2/2 passed**, 122.25 seconds, two authorized calls. Both Claude and Codex met episode 29’s cold-open end (15.5 ± 1 s), show start (178.8 ± 3 s), show end (3562.5 ± 3 s), and required-cut assertions.
- `nix develop -c pnpm check`: typecheck, lint and formatting passed. Final lines:

```text
Test Files  52 passed (52)
     Tests  510 passed | 6 skipped (516)
  Duration  31.44s
```

- `git diff --cached --check`: passed. `git status --short --branch`: clean.

## Contract

No frozen-file changes required. The server’s existing `proposed` replay option remains accepted for compatibility but is ignored. `docs/design/modules.md` still omits Learn and other assist exports.

## Files changed

19 files under `src/assist/` and `test/assist/`, including new `drafts.ts` and `text.ts`.

## Not done

No requested finding remains open. Left the review’s separate observations about server-side state reconstruction, unused pi routing, and inconsistent ingest imports unchanged.

## Not verified

Live pi, Learn, setup and Enhance calls were outside the authorization. Tested with executable stand-ins.

## For review

The server can now remove its duplicate event reader and fabricated application state. Its legacy-log output does not yet expose the CLI’s guess warning.

## Commits

```text
50ee416 assist: preserve usable boundaries and install only reviewed Learn drafts
```

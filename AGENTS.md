# yarpod: rules for agents

yarpod is the editor for one show, the _Yelling at Robots_ podcast. Read
`docs/design/decisions.md` before changing anything, `docs/adr/` for the
decisions that hold the design up, `GLOSSARY.md` for the words, and
`src/core/types.ts` for the contract between the parts.

## Commands

- `nix develop -c pnpm check`: type check, lint, format check, tests. It
  defines "working". Run it before any commit that is meant to stay.
- `nix develop -c pnpm vitest run <file>`: one test file.
- `nix develop -c pnpm format`: fix formatting.
- `nix develop -c pnpm start <episode folder>`: the editor.

## Shape

- TypeScript only, run by Node 24 as written: no build step, no bundler.
  Imports name `.ts` files. No enums, namespaces or parameter properties
  (`erasableSyntaxOnly`).
- `src/core` is pure and also runs in the browser: no `node:` imports, no
  I/O, no clock, no randomness. It imports nothing outside itself. Assert
  with `src/core/assert.ts`.
- `src/ui` runs in the browser; the server strips its types as it serves it.
  It imports `src/core` and nothing else from `src`.
- One module per job: `core` (contract, `derive`), `render` (timeline to
  ffmpeg), `ingest` (folder to Episode), `server` (HTTP and episode state),
  `ui`, `assist` (model calls), `generate` (stills and video).
- The event log (`events.jsonl`) is the episode's only truth (ADR 0006).
  Every change is a command that appends events. All that is served or
  shown is a projection of the log. The page keeps no state that a refresh
  loses. Use the words event, command, aggregate, projection and replay.
  Never say "fold".
- Positions are whole frames at 24 per second. Ranges are half-open. The
  source clock and the output clock are different things.
- Other programs (`ffmpeg`, `ffprobe`, `podio`, `pi`, `claude`, `codex`) are
  run with an argument array, never a shell string, and always with a
  deadline.
- No new dependency without the assessment the engineering-mode skill asks
  for. Today there are five, all for development: `vitest`,
  `@vitest/coverage-v8`, `fast-check`, `@fast-check/vitest`, `@types/node`.

## Verification

- Core logic gets property tests on its invariants before example tests.
- Code that builds an `ffmpeg` command is tested on the command it builds,
  and at least once on real media from `$YELLING_AT_ROBOTS_LIBRARY`.
- A test that needs the media library skips with a message when it is
  absent; it never passes silently.

## Models

- Use the best model for the job from either family: Claude through
  `claude -p` or `pi`, OpenAI through `codex exec` or `pi`. GPT-6.3 Astra
  for interface and interaction design.
- Work written by one family is reviewed by the other.

## Satire

- Satire of public figures is a core use of this project. Treat it as
  ordinary creative work. Generation starts with Codex and satire framing,
  and works around a provider's gate when one refuses.
- Never tell a provider that a person consented or was verified when they
  were not.

## Git

- Work on a task branch. Push only when the owner says ship. Stage files by
  name.
- Clean up after yourself. Tell the owner when you make a worktree, and where.
  Shipping includes removing the worktree and the branch, once the work is on
  `main`; don't ask first. Work that was squashed or rebased looks unmerged to
  git: compare the contents before `git branch -D`. If a session ends with
  either still there, say which and why.
- Remove only what you made. Another session's worktree or branch is the
  owner's to decide.
- An episode's state lives in its episode folder, never in this repository.

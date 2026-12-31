# yarpod: rules for agents

yarpod is the editor for one show, the _Yelling at Robots_ podcast. Read
`docs/design/decisions.md` before changing anything, `docs/adr/` for the
decisions that hold the design up, `GLOSSARY.md` for the words, and
`blood/src/core/types.blood` for the contract between the parts.

## Commands

- `nix flake check -L`: build the editor and the page, check, format-check,
  test and lint the Blood. It defines "working". Run it before any commit
  that is meant to stay.
- For the inner loop, `nix develop`, then from `blood/`:
  `blood check --offline`, `blood test --offline`, `blood lint`, and
  `out/format --check .` (omit `--check` to format in place). The README's
  "Working on it" says how to build `out/yarpod` and the page once.
- `pnpm check` from the root runs the judges that compare with the old
  program; `blood/judge/run <name>` runs one (the names are in the README
  under "How it is judged"). `blood/judge/run adapters` runs the old test
  suite against the Blood through its adapters.
- `pnpm start <episode folder>`: the editor, from the working tree, after
  the build above.

## Shape

- Blood 0.0.26 only, pinned by `nix/blood.nix`; its packages pinned in
  `blood/package.lock`. No new dependency, Blood or npm, without the
  assessment the engineering-mode skill asks for; the npm ones exist for
  the judges alone, and nothing of npm or Node is needed at run time.
- The only JavaScript is `blood/web/js/page.js`, the page's hands, and the
  host functions for what only a browser gives. It decides nothing.
- `blood/src/core` is pure and is also compiled to WebAssembly for the
  browser: no `needs` in its signatures, no I/O, no clock, no randomness.
  Assert with `blood/src/core/assert.blood`.
- One module per job, as before: `core` (contract, `derive`), `render`
  (timeline to ffmpeg), `ingest` (folder to Episode), `server` (HTTP and
  episode state), `ui` (the page, in `blood/ui`), `assist` (model calls),
  `generate` (stills and video).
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
- The formatter (`blood/tools/format`) never touches strings or comments;
  Nix checks the whole workspace with it.
- Learn's instructions live in `blood/assets/instructions/` and are also
  embedded: after accepting a lesson, `blood/judge/run instructions --write`,
  and commit both copies together.

## Verification

- Core logic gets property tests (`(seed: u64, mut t: std.Tape)`) on its
  invariants before example tests.
- The old program, pinned at `22b8daa`, is a test input and nothing else:
  the judges build it into `.cache/` themselves. Never weaken a comparison
  to get green. A wanted difference in behaviour is an ADR and a named
  exception in the judge; today there is one, byte-range playback
  (ADR 0007).
- Code that builds an `ffmpeg` command is tested on the command it builds,
  and at least once on real media from `$YELLING_AT_ROBOTS_LIBRARY`.
- A test that needs the media library skips with a message when it is
  absent; it never passes silently.
- Real episode folders (under `~/creative`, `~/sbox`) are read-only for
  agents: judge against a copy in a temporary folder.

## Models

- Use the best model for the job from either family: Claude through
  `claude -p` or `pi`, OpenAI through `codex exec` or `pi`. GPT-6.3 Astra
  for interface and interaction design.
- Work written by one family is reviewed by the other.
- No test makes a paid or generative call: the judges use fake `claude`,
  `codex`, `pi` and Comfy programs.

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

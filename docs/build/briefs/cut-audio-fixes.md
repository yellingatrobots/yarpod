# Brief: a cut's audio, the review's findings in core, assist and the server

The current directory is a git worktree on the branch `cut-audio-fixes`.
The interface's worker changes `src/ui` in another worktree at the same
time. You own `src/core/**`, `src/assist/**`, `src/server/**` and their
tests. `src/ui/**` and `docs/design/**` are frozen.

Read first: `AGENTS.md`; `docs/design/cut-audio.md`;
`docs/research/43-review-cut-audio-core.md` (the other family's review);
`docs/build/reports/cut-audio-core.md`.

Mode: changelord (see the me-engineering-mode skill): each finding
reproduced as a failing test first, each fix its own commit.

## Fix

1. **Finding 2**: a bumper of the show does not touch the cold open's
   audio. A join is beside a bumper only when the two are neighbours on
   the output clock. Add the property the review names: changing the show's
   bumpers changes no sound of the cold open.
2. **Finding 1**: a segment's setup is told what is on air. A host's words
   that his audio at a cut leaves out are not in it; words his audio brings
   back are. `src/assist/setup.ts` takes them from what `derive` says each
   host is heard saying, not from the picture's cuts. With every cut's
   audio at 0 the setup's prompt is what it was.
3. **Finding 3**: an episode measured shorter still opens. Where
   `src/server/fit.ts` shortens a cut, it pulls the cut's audio inside
   core's bounds in the same step, and its log line says so.
4. **The design finding on work in the browser**: `derive` does not scan
   every part for an empty range, and takes a stretch's own part where it
   has it. No behaviour changes; the properties hold.

`nix develop -c pnpm check` passes on each commit. Never weaken a check. No
model call; no server left running. Time: 35 minutes. Finish in the order
given; say what is missing.

Report under 300 words: `## Done`, `## Evidence`, `## Not done`,
`## For review`, `## Commits` (`git log --oneline main..HEAD`, yours only).

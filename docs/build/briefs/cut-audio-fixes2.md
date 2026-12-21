# Brief: a cut's audio, the last fixes in assist and the server

The current directory is a git worktree on the branch `cut-audio-fixes`.
Another worker changes `src/ui` in another worktree. You own
`src/assist/**`, `src/server/**`, `src/ingest/turns.ts` and their tests.
Everything else is frozen.

Read first: `AGENTS.md`; `docs/research/45-review-cut-audio-fixes.md`;
`src/assist/setup.ts`; `src/server/fit.ts`.

Mode: changelord: each fix reproduced as a failing test first, each its own
commit.

## Fix

1. **Finding 1.** A word is in a segment's setup only when all of it, as
   the recognizer timed it, is heard. A word that reaches past its part is
   not made to fit and then counted.
2. **Finding 3.** `fit` pulls a cut's audio inside core's bounds only for a
   cut whose audio was valid before the cut was shortened. Audio that was
   wrong already is left wrong, and the server stops and names it as it
   does for any decisions it cannot read.

Finding 2 (a bleeped word in the setup's transcript) is how the setup has
always treated bleeps. Leave it.

`nix develop -c pnpm check` passes on each commit. No model call. Time: 20
minutes. Report under 200 words: `## Done`, `## Evidence`, `## Not done`,
`## Commits`.

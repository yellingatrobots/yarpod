# Brief: bumper audio, the server, last pass

The current directory is a git worktree on the branch
`bumper-audio-server`, which holds the joined work. Another worker changes
`src/ui` and `src/core` at the same time. You own `src/server/**` and
`test/server/**`. Everything else is frozen.

Read first: `AGENTS.md`; `docs/research/41-review-bumper-server-fixes.md`;
`src/server/files.ts` and `src/server/voice.ts`.

Mode: changelord: each fix reproduced as a failing test first, each its own
commit. The rules of `docs/build/briefs/bumper-server.md` bind here too.

## Fix

1. **Finding 4**: a recording that lies directly in the state folder can be
   finalized. Inside means the folder itself or below it.
2. **Finding 2**: the server refuses a decision whose voice-over's
   `finalized` is the same file as its `recorded` by another spelling of
   the path (`./`, a link). Compare what the two paths resolve to, where
   the server already confines slot media. 400, naming the field.
3. **Stat errors**: `ENOTDIR` is not "is gone"; it says what it is.

Findings 1 and 3 need a link planted inside the episode's own state
folder. They are left and will be listed as known. Do not work on them.

`nix develop -c pnpm check` passes on each commit. No model call, nothing
recorded, no server left running. Time: 20 minutes.

Report under 250 words: `## Done`, `## Evidence`, `## Not done`,
`## Commits`.

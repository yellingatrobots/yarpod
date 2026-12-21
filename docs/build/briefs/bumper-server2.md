# Brief: bumper audio, the server, second pass. The review's findings

The current directory is a git worktree on the branch
`bumper-audio-server`, which holds the joined work. Another worker changes
`src/ui` at the same time in its own worktree. You own `src/server/**`,
`src/ingest/peaks.ts`, `src/ingest/index.ts`, `test/server/**`,
`test/ingest/**`, and in `src/core` only `parse.ts` with its tests, for
finding 4. `src/ui/**` and `docs/design/**` are frozen: say what is wrong
with them under "Contract" in your report.

Read first: `AGENTS.md`; `docs/design/bumper-audio.md`;
`docs/research/39-review-bumper-core-server.md` (the other family's
review); `docs/build/reports/bumper-server.md`; `src/server/voice.ts` and
the "Voice-over" part of `src/server/app.ts`.

Mode: changelord (see the me-engineering-mode skill): each finding
reproduced as a failing test first, each fix its own commit. The rules of
`docs/build/briefs/bumper-server.md` under "Rules" bind here too.

## Fix

1. **Finalize destroys nothing** (finding 1). It never deletes or rewrites
   a file that a decision may name. Each run writes under a name no earlier
   run used; what a failed run left is not in its way and is not mistaken
   for its result. A finalized file that one slot names stays whole when
   another slot's finalize of the same recording fails.
2. **Finalize stays inside the state folder** (finding 2). The file the
   microphone gave, the second name and the folder podio keeps its
   intermediates in are each checked, links followed, to lie inside the
   episode's state folder before anything is written or removed. Outside
   it: a 409 that names the path, and nothing touched.
3. **A voice-over is not finalized by saying so** (finding 4). A decision
   whose `finalized` is the same file as its `recorded` is refused by
   `parseDecisions`, with a message that names the field.
4. **Design findings**: a `stat` that fails for another reason than a
   missing file says that reason; the real-podio test skips only when podio
   or the media is absent and fails when podio is there and broken; the
   server reaches core's voice-over helpers through `src/core/index.ts`;
   measurements that wait for a file's peaks have a bound, and one past it
   is a 503.

Finding 3 (a job that ends after its server closed) is an older fault of
every job and is on the list in `docs/design/decisions.md`. Leave it.

`nix develop -c pnpm check` passes on each commit. No paid or generative
model call; nothing recorded from a microphone; no server left running.

Time: 30 minutes. Finish in the order given; say what is missing.

Your final message is the report, under 400 words: `## Done` (each finding:
closed, and by what), `## Evidence`, `## Contract`, `## Not done`,
`## For review`, `## Commits` (`git log --oneline eeadc03..HEAD`).

You are an independent code reviewer. You have no context beyond this
message. Do not modify anything. Read-only commands only: nothing that
writes to the working tree or `.git` (that includes worktrees, builds into
the repo, and formatters). You may run the tests named below; they write
nothing to the repository.

Repo: /home/jshlyd/tech/yarpod (branch `cut-tuning`; run every command here)
Change: one batch of work, judged as a whole.
- Diff: `git diff cfbdd78..b94df2e -- src test`
- Commits: `git log --oneline cfbdd78..b94df2e`
- Tests: `nix develop -c pnpm vitest run test/ui`

Brief (the worker's was `docs/build/briefs/trim.md`; its report, with the
keys it chose, is `docs/build/reports/trim.md`):
- The browser editor of a podcast: plain TypeScript modules served with
  their types stripped, no framework. The owner fine-tunes cuts by ear.
- This change adds zoom on the timeline, three ways to play a cut in the
  main monitor (uncut, cut only, around the join, the first two from the
  server's "show without one decision" routes), and trimming the cut's
  active edge from the keyboard, replaying after every accepted change.
  Held keys are gathered into one save.
- What costs most here: a change to a cut that is lost, saved twice or
  saved against the wrong revision; a player left on the wrong timeline
  after an audition; and key handling that fires inside a text box or
  swallows a browser shortcut it should not.

Conventions to judge against: load the `me-engineering-mode` skill by name,
with the files it references that the review needs, plus the repo's
`AGENTS.md`. Repo rules win over engineering-mode where they conflict. The
contract with the server is `docs/design/api.md`.

Read the whole diff, then as much surrounding code as you need. Hunt for
correctness defects first, and report only what you can substantiate with a
concrete failing input or scenario.

Report, under 450 words, in this order:

1. Summary of the change, in a few lines.
2. Correctness findings, most severe first, at most six. Each: file:line,
   the concrete failing input or scenario, and the cost.
3. Design findings, at most two, each with its cost.
4. Verdict: accept, accept with changes, or rework, with a one-line reason.

Be direct. No praise or padding.

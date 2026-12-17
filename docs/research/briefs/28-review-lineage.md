You are an independent code reviewer. You have no context beyond this
message. Do not modify anything. Read-only commands only: nothing that
writes to the working tree or `.git` (that includes worktrees, builds into
the repo, and formatters). You may run the tests named below; they write
nothing to the repository.

Repo: /home/jshlyd/tech/yarpod (branch `first-pass`; run every command here)
Change: one batch of work, judged as a whole.
- Diff: `git diff 9597549..6df74b8 -- src test docs/design/api.md`
- Commits: `git log --oneline 9597549..6df74b8`
- Tests: `nix develop -c pnpm vitest run test/core test/server test/ui test/assist`

Brief (the worker's was `docs/build/briefs/lineage.md`; its report is
`docs/build/reports/lineage.md`):
- Keys in the browser editor: the arrows step a frame and move between
  decisions, `V` switches views.
- The podcast cover is filed at the size it was made.
- A new decision kind, `art`, keeps the cover and thumbnail prompts. It
  places nothing in the show: nothing derived from the decisions may change
  because one exists, and applying a proposal must not lose it.
- The episode's event log (`events.jsonl`) gets one line for everything
  generated or filed. The owner wants an episode traceable to what made it
  (`docs/adr/0004-an-episode-carries-its-lineage.md`); nothing secret may
  reach that log.

Conventions to judge against: load the `me-engineering-mode` skill by name,
with the files it references that the review needs, plus the repo's
`AGENTS.md`. Repo rules win over engineering-mode where they conflict. The
contracts the code must keep are `src/core/types.ts`,
`docs/design/modules.md`, `docs/design/api.md` and
`docs/design/decisions.md`.

Read the whole diff, then as much surrounding code as you need. Hunt for
correctness and security defects first, and report only what you can
substantiate with a concrete failing input or scenario.

Report, under 500 words, in this order:

1. Summary of the change, in a few lines.
2. Correctness and security findings, most severe first, at most eight.
   Each: file:line, the concrete failing input or scenario, and the cost.
3. Design findings, at most three, each with its cost.
4. Verdict: accept, accept with changes, or rework, with a one-line reason.

Be direct. No praise or padding.

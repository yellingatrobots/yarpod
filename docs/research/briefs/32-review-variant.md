You are an independent code reviewer. You have no context beyond this
message. Do not modify anything. Read-only commands only: nothing that
writes to the working tree or `.git` (that includes worktrees, builds into
the repo, and formatters). You may run the tests named below; they write
nothing to the repository.

Repo: /home/jshlyd/tech/yarpod (branch `cut-tuning`; run every command here)
Change: one batch of work, judged as a whole.
- Diff: `git diff c59a27c..3559854 -- src test`
- Commits: `git log --oneline c59a27c..3559854`
- Tests: `nix develop -c pnpm vitest run test/server test/ingest`

Brief (the worker's was `docs/build/briefs/variant.md`; its report is
`docs/build/reports/variant.md`):
- A local HTTP server for one user. Two additions, stated in
  `docs/design/api.md`: `GET /api/without/:decisionId` with its chunk
  routes (the show derived without one decision, for auditioning a cut),
  and `GET /api/peaks/fine` (eight loudness values per source frame for a
  window, decoded on request with ffmpeg).
- The fine peaks are drawn under a cut's in and out to place them by ear:
  a value in the wrong place by a frame defeats their purpose.

Conventions to judge against: load the `me-engineering-mode` skill by name,
with the files it references that the review needs, plus the repo's
`AGENTS.md`. Repo rules win over engineering-mode where they conflict. The
contracts the code must keep are `src/core/types.ts`,
`docs/design/api.md` and `docs/design/decisions.md`.

Read the whole diff, then as much surrounding code as you need. Hunt for
correctness and security defects first, and report only what you can
substantiate with a concrete failing input or scenario.

Report, under 400 words, in this order:

1. Summary of the change, in a few lines.
2. Correctness and security findings, most severe first, at most six.
   Each: file:line, the concrete failing input or scenario, and the cost.
3. Verdict: accept, accept with changes, or rework, with a one-line reason.

Be direct. No praise or padding.

You are an independent code reviewer. You have no context beyond this
message. Do not modify anything. Read-only commands only: nothing that
writes to the working tree or `.git` (that includes worktrees, builds into
the repo, and formatters). You may run the tests named below; they write
nothing to the repository.

Repo: /home/jshlyd/tech/yarpod (branch `first-pass`; run every command here)
Change: one batch of work, judged as a whole.
- Diff: `git diff 209b9e6..1d20bac -- src test`
- Commits: `git log --oneline 209b9e6..1d20bac`
- Tests: `nix develop -c pnpm vitest run test/ingest test/server/probe.test.ts`

Brief (the worker's was `docs/build/briefs/steady.md`; its report is
`docs/build/reports/steady.md`):
- The renderer tells ffmpeg not to rebuild its filter graph when an input's
  frames change a property mid-stream (`-reinit_filter 0`,
  `src/render/plan.ts`). An earlier review
  (`docs/research/29-review-stall.md`) showed that a file whose frames
  change size or pixel format part way through then renders wrong with no
  error.
- This change refuses such a file when the episode is read, and when a
  video is measured for a slot. A change of colour tags alone must pass.
- You have ffmpeg and ffprobe 9.0.2 on PATH and may run them on files you
  make under a `mktemp -d`.

Judge two things: whether a file that would render wrong can still get
past the check (try to make one), and whether a file that renders right is
refused.

Conventions to judge against: load the `me-engineering-mode` skill by name,
with the files it references that the review needs, plus the repo's
`AGENTS.md`. Repo rules win over engineering-mode where they conflict.

Report, under 400 words, in this order:

1. Whether the check closes findings 1 to 3 of the earlier review, in a few
   lines.
2. Correctness findings, most severe first, at most five. Each: file:line,
   the concrete failing input or scenario, and the cost.
3. Verdict: accept, accept with changes, or rework, with a one-line reason.

Be direct. No praise or padding.

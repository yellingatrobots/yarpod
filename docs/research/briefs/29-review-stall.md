You are an independent code reviewer. You have no context beyond this
message. Do not modify anything. Read-only commands only: nothing that
writes to the working tree or `.git` (that includes worktrees, builds into
the repo, and formatters). You may run the tests named below; they write
nothing to the repository.

Repo: /home/jshlyd/tech/yarpod (branch `first-pass`; run every command here)
Change: a fix for a defect, judged as a whole.
- Diff: `git diff d35511d..37796b3 -- src/render test/render`
- Commits: `git log --oneline d35511d..37796b3`
- Tests: `nix develop -c pnpm vitest run test/render`

Brief (the worker's was `docs/build/briefs/stall.md`; its report is
`docs/build/reports/stall.md`):
- On one episode ffmpeg stalled on every render unit in which the picture
  changes from the two hosts to a screen share with no cut. The worker
  found that the share's frames gain a colour range and space mid-stream,
  that ffmpeg then rebuilds the filter graph, and that `concat` starts
  over on inputs that have closed. The fix is `-reinit_filter 0` on every
  picture input.
- The renderer turns a timeline into ffmpeg commands for two-second preview
  chunks and for the final render; the two must give the same pictures.
- You have ffmpeg 9.0.2 on PATH and may run it on files you make under a
  `mktemp -d`. The real recordings are under `~/.cache/yarpod/research/`
  (read only).

Judge three things: whether the stated cause is the cause; whether
`-reinit_filter 0` is safe for inputs whose frames change size, pixel
format or colour properties mid-stream, given the filters in the graph
(`fps`, `trim`, `crop`, `scale`, `hstack`, `overlay`, `concat`);
and whether the tests would catch the defect coming back.

Report, under 450 words, in this order:

1. Whether the cause and the fix hold, in a few lines.
2. Correctness findings, most severe first, at most five. Each: file:line,
   the concrete failing input or scenario, and the cost.
3. Verdict: accept, accept with changes, or rework, with a one-line reason.

Conventions to judge against: load the `me-engineering-mode` skill by name,
with the files it references that the review needs, plus the repo's
`AGENTS.md`. Repo rules win over engineering-mode where they conflict. The
contracts the code must keep are `src/core/types.ts`,
`docs/design/modules.md`, `docs/design/api.md` and
`docs/design/decisions.md`.

Read the whole diff, then as much surrounding code as you need. Report only
what you can substantiate with a concrete failing input or scenario.

Be direct. No praise or padding.

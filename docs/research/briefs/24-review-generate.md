You are an independent code reviewer. You have no context beyond this
message. Do not modify anything. Read-only commands only: nothing that
writes to the working tree or `.git` (that includes worktrees, builds into
the repo, and formatters). You may run the tests named below; they write
nothing to the repository.

Repo: /home/jshlyd/tech/yarpod (branch `first-pass`; run every command here)
Change: one batch of work, judged as a whole.
- Diff: `git diff 1159b52..HEAD -- src/generate test/generate`
- Commits: `git log --oneline 1159b52..HEAD -- src/generate test/generate`
- Tests: `nix develop -c pnpm vitest run test/generate`

Brief:
- Generates stills through `codex exec` (three alternates, the owner's
  prompt in the show's scaffold) and videos through Comfy Cloud from a
  catalogue of models, under a per-episode credit ledger with a ceiling;
  files results in the media library without overwriting.
- It spends money: the ledger must refuse before anything is sent, and an
  API key must never reach a log, an error or a file.
- Out of scope: the server routes that call it.

Conventions to judge against: load the `me-engineering-mode` skill by name,
with the files it references that the review needs, plus the repo's
`AGENTS.md`. Repo rules win over engineering-mode where they conflict. The
contracts the code must keep are `src/core/types.ts`,
`docs/design/modules.md`, `docs/design/api.md` and
`docs/design/decisions.md`.

Read the whole diff, then as much surrounding code as you need. Hunt for
correctness and security defects first, and report only what you can
substantiate with a concrete failing input or scenario.

Report, under 600 words, in this order:

1. Summary of the change, in a few lines.
2. Correctness and security findings, most severe first, at most eight.
   Each: file:line, the concrete failing input or scenario, and the cost.
3. Design findings, at most three, each with its cost.
4. Verdict: accept, accept with changes, or rework, with a one-line reason.

Be direct. No praise or padding.

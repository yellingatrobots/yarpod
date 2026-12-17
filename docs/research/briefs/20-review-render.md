You are an independent code reviewer. You have no context beyond this
message. Do not modify anything. Read-only commands only: nothing that
writes to the working tree or `.git` (that includes worktrees, builds into
the repo, and formatters). You may run the tests named below; they write
nothing to the repository.

Repo: /home/jshlyd/tech/yarpod (branch `first-pass`; run every command here)
Change: one batch of work, judged as a whole.
- Diff: `git diff 1159b52..HEAD -- src/render test/render`
- Commits: `git log --oneline 1159b52..HEAD -- src/render test/render`
- Tests: `nix develop -c pnpm vitest run test/render/plan.test.ts`

Brief:
- The renderer turns a timeline and a range of it into an `ffmpeg` argument
  array: preview chunks (H.264, and FLAC at exactly 2000 samples per frame)
  that a browser joins, and a final render built from ten-second chunks.
- A chunk is cached under a key that must depend on everything the chunk
  shows and on nothing else.
- Sources: two hosts' takes (picture and sound in one file), clips, black.
  Some clips are 23.976 fps; the output is 24 fps.
- Out of scope: `derive`, the server, the interface.

Conventions to judge against: load the `me-engineering-mode` skill by name,
with the files it references that the review needs, plus the repo's
`AGENTS.md`. Repo rules win over engineering-mode where they conflict. The
contract the code must keep is `src/core/types.ts`, `src/core/rules.ts`,
`docs/design/modules.md` and the section "The show's rules, as derive
applies them" of `docs/design/decisions.md`.

Read the whole diff, then as much surrounding code as you need. Hunt for
correctness defects first: write small inputs in your head (or run them with
`node` against the real functions, writing nothing to the repository) that
would break an invariant, and report only what you can substantiate with a
concrete failing input or scenario.

Report, under 700 words, in this order:

1. Summary of the change, in a few lines.
2. Correctness and security findings, most severe first, at most eight.
   Each: file:line, the concrete failing input or scenario, and the cost.
3. Design findings, at most four, each with its cost.
4. Health impact: your opinion, labelled as opinion.
5. Verdict: accept, accept with changes, or rework, with a one-line reason.

Be direct. No praise or padding.

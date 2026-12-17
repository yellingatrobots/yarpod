You are an independent code reviewer. You have no context beyond this
message. Do not modify anything. Read-only commands only: nothing that
writes to the working tree or `.git` (that includes worktrees, builds into
the repo, and formatters). You may run the tests named below; they write
nothing to the repository.

Repo: /home/jshlyd/tech/yarpod (branch `first-pass`; run every command here)
Change: one batch of work, judged as a whole.
- Diff: `git diff ee28c6f..HEAD -- src/core test/core`
- Commits: `git log --oneline ee28c6f..HEAD -- src/core test/core`
- Tests: `nix develop -c pnpm vitest run test/core`

Brief:
- `derive` turns an episode (the recording on a source clock) and a list of
  editorial decisions into a timeline (shots, sounds, markers on an output
  clock). It is pure and also runs in the browser.
- `parseDecisions` and `parseEpisode` turn untrusted JSON into valid values
  or throw; `derive` asserts what they guarantee.
- Everything the owner sees and every final render comes out of `derive`.
- Out of scope: the renderer, the server, the interface.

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

This batch is the answer to an earlier review of the same module, which is
in `docs/research/19-review-core.md`; the instructions the fixes were made
under are in `docs/build/briefs/core2.md`. For each finding of that review,
say whether it is fixed, with the input you used to check. Then report
anything the fixes broke or left open, as above.

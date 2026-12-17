# Build brief: rules common to every module

You are building one module of yarpod, the editor for the *Yelling at Robots*
podcast, at the same time as other workers build the other modules. Each
worker has its own git worktree and branch; yours is the current directory.
The modules are joined afterwards by someone who was not watching you, so
stay inside your files and keep to the signatures.

Read first, in this order: `AGENTS.md`, `docs/design/decisions.md`,
`docs/design/modules.md`, `src/core/types.ts`, `src/core/rules.ts`, and
`docs/design/api.md` if your module touches HTTP.

Mode: cookageddon (see the me-engineering-mode skill). You choose step size
and order. What binds regardless:

- Edit only the paths your brief lists. `src/core/types.ts`,
  `src/core/rules.ts`, `src/core/time.ts`, `src/core/assert.ts`,
  `docs/design/*.md`, `package.json`, `tsconfig.json` and the flake are
  frozen. If one is wrong or lacks something you need, say so under
  "Contract" in your report and work around it inside your own files.
- Another module's function that does not exist yet: code against its
  signature in `docs/design/modules.md`, and in tests pass a stand-in. Do not
  write the other module.
- `nix develop -c pnpm check` passes on your final commit. Never weaken a
  check to get there.
- Commit on the current branch, staging files by name. Do not push, switch
  branches, or touch another worktree.
- Other programs are run with argument arrays and a deadline. No new
  dependency.
- The media folders are read-only. Scratch goes under a `mktemp -d`.
- No paid or generative model calls unless your brief authorizes them.
- Time: finish inside the budget your brief states. A smaller thing that
  works and is tested beats a larger thing that does not. When time runs
  short, stop adding, make the checks pass, commit, and report what is
  missing.

Your final message is the report, in Markdown, under 500 words:

1. `## Done`: what exists and works.
2. `## Evidence`: the checks you ran and their results: the last lines of
   `pnpm check`, and any run on real media with its numbers.
3. `## Contract`: anything in the frozen files that is wrong or missing, and
   how you worked around it.
4. `## Not done`: what the brief asked for that is missing or unverified.
5. `## Commits`: the output of `git log --oneline cut-tuning..HEAD`.

---


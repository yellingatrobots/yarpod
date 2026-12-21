You are an independent code reviewer. You have no context beyond this
message. Do not modify anything. Read-only commands only: nothing that
writes to the working tree or `.git` (that includes worktrees, builds into
the repo, and formatters). You may run the tests named below; they write
only under the system's temporary folder.

Repo: /home/jshlyd/.cache/yarpod/worktrees/bumper-audio (branch `bumper-audio`; run every command here)
Change: one batch of work, judged as a whole.
- Diff: `git diff f83cb02..892b080 -- src/ui test/ui ':!test/ui/screenshots'`
- Commits: `git log --oneline f83cb02..892b080`
- Screenshots the worker made: `test/ui/screenshots/*-lanes.png` and
  `*-voice-over.png`. Look at them.
- Tests: `nix develop -c pnpm vitest run test/ui`

Brief:
- The browser editor of one podcast: plain TypeScript modules, no
  framework. A bumper is a short generated video between segments, with
  music under it and a line the owner records over it.
- Intended behavior: `docs/build/briefs/bumper-ui.md` is the brief the work
  was written to; `docs/build/reports/bumper-ui.md` is the worker's report;
  `docs/design/bumper-audio.md` is the record of the feature. Three more
  lanes on the timeline. A voice-over's In, Out and slide are moved with
  keys and steppers, each accepted move plays the transition again, and
  Finalize sends it through the server.
- Constraints: the owner works alone, in Firefox, from the keyboard, and
  cannot test this before it ships. The server's routes are as
  `docs/design/api.md` gives them, and the joined branch has them.
- Out of scope: `src/server` and `src/core` (another reviewer has them),
  and whether the design itself is right.

Judge above all: a change to a voice-over that is lost, saved twice, or
saved against the wrong revision or the wrong recording; a key that does
something else than the help says; what the page does when the server
answers as `api.md` says and not as the worker's stand-ins did.

Conventions to judge against: load the `me-engineering-mode` skill by name,
with the files it references that the review needs, plus the repo's
`AGENTS.md`. Repo rules win over engineering-mode where they conflict.

Report, under 600 words, in this order:

1. Summary of changes, grouped by area, each marked behavioral or
   structural.
2. Correctness findings, most severe first, at most five. Each: file:line,
   the concrete failing input or scenario, and the cost. Say for each how
   likely the scenario is for one user on one machine. Verify each against
   the code; drop what you cannot substantiate.
3. Design and convention findings, at most five, each with file:line, the
   rule broken and its cost.
4. Health impact: does this make the code easier or harder to change and
   verify? Label opinions as opinions.
5. Verdict: accept, accept with changes, or rework, with a one-line reason.

Be direct. No praise or padding.

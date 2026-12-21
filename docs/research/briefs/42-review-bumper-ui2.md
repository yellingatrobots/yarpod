You are an independent code reviewer. You have no context beyond this
message. Do not modify anything. Read-only commands only: nothing that
writes to the working tree or `.git` (that includes worktrees, builds into
the repo, and formatters). You may run the tests named below; they write
only under the system's temporary folder.

Repo: /home/jshlyd/.cache/yarpod/worktrees/bumper-audio (branch `bumper-audio`; run every command here)
Change: three pieces of work by one author, judged in the end state.
- Tracks and the answers to an earlier review: `git show 9925f72 -- src test ':!test/ui/screenshots'`
- The microphone in a settings file: `git diff 9712f97..42f0c4b -- src test`
- `H` for the music's hit, and sound on a one-frame step: `git diff c01f0ca..c043844 -- src test`
- Screenshots: `test/ui/screenshots/*-tracks.png`, `*-voice-over.png`. Look at them.
- Tests: `nix develop -c pnpm vitest run test/ui test/server/settings.test.ts test/server/main.test.ts`

Brief:
- The browser editor of one podcast: plain TypeScript modules, no
  framework. The owner works alone, in Firefox, from the keyboard, and
  cannot test this before it ships.
- The earlier review is `docs/research/40-review-bumper-ui.md`. The briefs
  the work was written to: `docs/build/briefs/bumper-ui2.md`,
  `bumper-settings.md`, `bumper-hit.md`; the reports beside them in
  `docs/build/reports/`. What the owner settled is in
  `docs/design/bumper-audio.md`, items 9 to 18.
- Constraints: `src/ui` imports `src/core` and nothing else from `src`. No
  test may read or write `~/.config`. The settings file is written by the
  server and read as untrusted input.

Judge: whether each finding of the earlier review is closed; a change to a
decision that is lost, saved twice or saved against the wrong revision
(the `H` key and the voice-over moves share one save path); a key that does
something else than the help says; a settings file that can be lost or
half-written; sound on a step that can pile up or play when muted.

Conventions to judge against: load the `me-engineering-mode` skill by name,
with the files it references that the review needs, plus the repo's
`AGENTS.md`. Repo rules win over engineering-mode where they conflict.

Report, under 500 words, in this order:

1. For each finding of the earlier review: closed, partly closed or not
   closed, in one line each.
2. New correctness findings, most severe first, at most five. Each:
   file:line, the concrete failing input or scenario, the cost, and how
   likely it is for one user on one machine.
3. Design and convention findings, at most three.
4. Verdict: accept, accept with changes, or rework, with a one-line reason.

Be direct. No praise or padding.

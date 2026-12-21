You are an independent code reviewer. You have no context beyond this
message. Do not modify anything. Read-only commands only: nothing that
writes to the working tree or `.git`. You may run:
`nix develop -c pnpm vitest run test/ui`.

Repo: /home/jshlyd/.cache/yarpod/worktrees/cut-audio (branch `cut-audio`; run every command here)
Change: one batch of work, judged as a whole.
- Diff: `git show 8cc5bf1 -- src test ':!test/ui/screenshots'`
- Screenshots: `test/ui/screenshots/{chromium,firefox}-cut-audio.png`. Look at them.

Brief:
- The browser editor of one podcast with two hosts: plain TypeScript
  modules, no framework. The owner works alone, in Firefox, from the
  keyboard; he tunes a cut by ear. He was asleep while this was built and
  cannot test it before he uses it.
- Intended behavior: `docs/design/cut-audio.md` (the record; "The
  contract" and "The interface"); `docs/build/briefs/cut-audio-ui.md` (the
  brief); `docs/build/reports/cut-audio-ui.md` (the worker's report). Each
  host's audio at a cut can stop and start at frames of its own; the
  hosts' tracks show what is heard; six things are picked with the keys 1
  to 6 and moved with the keys that move a cut's edges.
- Constraints: `src/ui` imports `src/core` and nothing else from `src`.
  The words on the screen are the owner's (`GLOSSARY.md`); he objected to
  invented words before.
- Out of scope: `src/core`, `src/server`, and whether the design is right.

Judge above all: a change to a cut that is lost, saved twice, or saved
against the wrong revision (picture moves and audio moves share one save);
a move that leaves a cut the server refuses; a key that does something
else than the help says, or that collides with a key the editor already
had; a host's track that shows audio that is not heard, or hides audio
that is.

Conventions: the `me-engineering-mode` skill and the repo's `AGENTS.md`.

Report, under 500 words: correctness findings, most severe first, at most
five, each with file:line, the concrete scenario, the cost and how likely
it is; design findings, at most three; a one-line verdict: accept, accept
with changes, or rework.

Be direct. No praise or padding.

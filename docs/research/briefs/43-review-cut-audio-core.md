You are an independent code reviewer. You have no context beyond this
message. Do not modify anything. Read-only commands only: nothing that
writes to the working tree or `.git`. Another worker is editing `src/ui`
in this worktree while you read: ignore `src/ui` and `test/ui`, and read
the commits, not the working tree, where they differ. You may run:
`nix develop -c pnpm vitest run test/core`.

Repo: /home/jshlyd/.cache/yarpod/worktrees/cut-audio (branch `cut-audio`; run every command here)
Change: one batch of work, judged as a whole.
- Diff: `git diff 6e8a318..6d7ff48 -- src test`
- Commits: `git log --oneline 6e8a318..6d7ff48`

Brief:
- The editor of one podcast with two hosts, each on his own microphone. A
  cut removes a stretch of the recording from the picture and the sound.
- Intended behavior: `docs/design/cut-audio.md`, "The contract": each
  host's audio at a cut can stop and start at frames of its own, in sync on
  both sides. `docs/build/briefs/cut-audio-core.md` is the brief;
  `docs/build/reports/cut-audio-core.md` the worker's report, with eight
  points it raised itself.
- Constraints: `src/core` is pure and also runs in the browser, where
  `derive` runs on every change. The timeline feeds ffmpeg: a sound that
  reads past its file, two sounds of one host at once, or a sound out of
  sync with the picture is a fault in the finished show. With every cut's
  audio at 0 the timeline must be what it was before. The owner cannot
  test this before he uses it.
- Out of scope: the interface, and whether the design itself is right.

Conventions to judge against: load the `me-engineering-mode` skill by name,
plus the repo's `AGENTS.md`. Repo rules win where they conflict.

Read the whole diff, then as much surrounding code as you need. Try to
break `derive` with decisions that `parseDecisions` accepts: cuts that
touch, cuts beside a bumper, at each edge of the show, across a part
boundary, in the cold open, with a cover and a picture override. Report,
under 500 words:

1. Correctness findings, most severe first, at most five. Each: file:line,
   the concrete decisions that fail and what comes out, and how likely it
   is in an edit of a real episode. Verify each; drop what you cannot
   substantiate.
2. Design and convention findings, at most three. Say what you think of
   `derive` now parsing its own input (the report's point 2).
3. Verdict: accept, accept with changes, or rework, with a one-line reason.

Be direct. No praise or padding.

# Brief: bumper audio, step 1. The contract in core, and everything else kept working

You build the first of three parts of one feature of yarpod, the editor for
the _Yelling at Robots_ podcast. The current directory is a git worktree on
the branch `bumper-audio`. Two other workers start from your last commit, so
that commit must pass `nix develop -c pnpm check`.

Read first, in this order: `AGENTS.md`; `docs/design/bumper-audio.md` (the
record of this feature; its section "The contract" is what you build);
"The show's rules, as derive applies them" in `docs/design/decisions.md`;
`src/core/types.ts`, `src/core/parse.ts`, `src/core/derive.ts`;
`test/core/scenario.ts`.

Mode: cookageddon (see the me-engineering-mode skill). You choose step size
and order. What binds regardless is under "Rules" below.

## Build

1. **`src/core/types.ts`**: `VoiceOver`, `Slot.voiceOver`, `SoundRole`,
   `Sound.role` and `Sound.decision`, as the record's "The contract" gives
   them, comments included.
2. **`src/core/parse.ts`**: the new shape and the rules the record lists
   under the contract. A stored voice-over of the old shape, a bare `Media`,
   is read as that recording, whole, at `VOICE_OVER_OFFSET_FRAMES`, not
   finalized. Messages name the field, as the others in that file do.
3. **`src/core/derive.ts`**: a voice-over plays `finalized ?? recorded` from
   `range.start`, for the length of `range`, starting `offset` frames after
   the first frame of its slot. Every sound gets its `role` and `decision`
   as the record says.
4. **Everything else keeps compiling and keeps its behaviour.** The smallest
   change that does it:
   - `src/server/app.ts`: Stop puts
     `{ recorded, finalized: null, range: <whole>, offset: VOICE_OVER_OFFSET_FRAMES }`.
     The check that confines a slot's media to the state folder and the
     library covers `recorded` and `finalized`.
   - `src/ui`: where it used the voice-over as a `Media`, it uses the file
     that plays, `finalized ?? recorded`. No new control.
   - `src/assist`, `src/render`, `src/ingest`: only what the compiler asks.
   - Tests and their fixtures: brought to the new shape. An expectation
     changes only where the contract changes it; list each one in your
     report.

## Tests

Property tests first, in `test/core`:

- Extend `test/core/scenario.ts` so that a generated voice-over has a valid
  `range` and `offset` picked at random and is sometimes finalized.
- `derive`, for any valid decisions: each voice-over that plays is one sound
  of role `voiceOver` with its slot's decision; it reads `finalized ??
  recorded` from `range.start`; it starts at the slot's first output frame
  plus `offset`; it lasts the length of `range`, or to the end of the show
  when that comes first. Every sound has the role and the decision the
  record gives it. State these against the decisions, not by calling the
  code under test.
- `parseDecisions`: what it returns parses to itself; each rule refuses with
  a message that names the field; the old shape is read as stated.

Then examples for what a reader would look for: a finalized file plays in
place of the recorded one; a moved In, Out and offset move the sound.

See every new test fail for the right reason, against a deliberately broken
version, and say in the report how you broke it.

## Not yours

Finalize, the routes, the render guard, the lanes, the keys: the next two
workers. Do not start them. `docs/design/*.md` are written: if one is wrong
or lacks something, say so under "For review" and do not edit it.

## Rules

- `nix develop -c pnpm check` passes on your final commit. Never weaken a
  check to get there: no skipped or deleted test, no loosened assertion, no
  lint disable, no type escape.
- `src/core` stays pure: no `node:` import, no I/O.
- Commit on the current branch, staging files by name. Do not push, switch
  branches or touch another worktree. Commit messages say what changed and
  why; no attribution lines.
- No new dependency. No model call. No recording from a microphone. No
  server left running.
- Other programs are run with argument arrays and a deadline.
- The media folders are read-only. Scratch goes under a `mktemp -d`.
- Time: 35 minutes. A smaller thing that works and is tested beats a larger
  thing that does not. When time runs short, stop adding, make the checks
  pass, commit, and report what is missing.

Your final message is the report, in Markdown, under 500 words: `## Done`,
`## Evidence` (the last lines of `pnpm check`, and how each new test was
seen to fail), `## Files changed`, `## Not verified`, `## For review`,
`## Commits` (`git log --oneline main..HEAD`).

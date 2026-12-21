# Brief: a cut's audio for each host, step 1. The contract in core, and everything else kept working

You build the first of two parts of one feature of yarpod, the editor for
the _Yelling at Robots_ podcast. The current directory is a git worktree on
the branch `cut-audio`. The interface's worker starts from your last
commit, so that commit must pass `nix develop -c pnpm check`.

Read first, in this order: `AGENTS.md`; `GLOSSARY.md`;
`docs/design/cut-audio.md` (the record of this feature; "The contract" is
what you build); "The show's rules, as derive applies them" in
`docs/design/decisions.md`; `src/core/types.ts`, `parse.ts`, `derive.ts`
(how a cover's legs are shortened to fit is the model for what does not
fit); `test/core/scenario.ts` and `test/core/derive.test.ts`.

Mode: cookageddon (see the me-engineering-mode skill). What binds
regardless is under "Rules".

You own `src/core/**`, `test/core/**`, and elsewhere only what the compiler
asks for. `docs/design/**` is written: if it is wrong or lacks something,
say so under "For review" and do not edit it.

## Build

1. **`src/core/types.ts`**: `CutAudio` and `CutDecision.audio`, as the
   record gives them, comments included.
2. **`src/core/parse.ts`**: the rules the record lists. A stored cut with
   no `audio` is read as 0 for both hosts.
3. **`src/core/derive.ts`**: the hosts' sounds follow each host's `in` and
   `out` at every join, as the record states it, shortened to fit as the
   record states it. A host's sounds never overlap each other on the output
   clock. The picture, the markers and every other sound are untouched.
4. **`src/core/defaults.ts`** (or beside it): the one place that makes a
   cut's audio of all zeros; every part of the program that makes a cut
   uses it (`src/assist/decisions.ts`, `src/ui/app.ts`, the tests'
   helpers). No behaviour of those parts changes.

## Tests

Property tests first, with `test/core/scenario.ts` extended so that
generated cuts have valid audio offsets at random, often 0:

- **Unchanged at zero**: for any valid decisions, the timeline with every
  cut's audio at 0 equals the timeline `derive` gave before this work.
  Keep the old computation of the hosts' sounds in the test as the oracle,
  or state it from the stretches; do not call the code under test.
- **In sync**: every host sound plays a source frame at the output frame
  the picture's own mapping gives that source frame on one side of a join,
  or would give it were the cut not there (the audio the cut removed).
  State it against the decisions.
- **One track**: no two sounds of one host overlap on the output clock.
- **What is heard is what was asked**, where nothing had to be shortened:
  for a lone cut far from everything, each host is heard up to `J + in` and
  from `J + out`, from the source frames the record names.
- **Shortened, never refused**: with offsets as large as parse allows next
  to another cut, a bumper and each edge of the show, `derive` does not
  throw and the properties above hold.
- `parseDecisions`: what it returns parses to itself; each rule refuses
  with a message that names the field; a cut with no `audio` reads as 0.

Then examples a reader would look for: Ian comes in 12 frames late; Josh
runs on 6 frames; two cuts that touch.

See every new test fail for the right reason, against a deliberately broken
version, and say in the report how you broke it.

## Rules

- `nix develop -c pnpm check` passes on your final commit. Never weaken a
  check to get there. A lint holds every function to a cyclomatic
  complexity of 20; `src/core/parse.ts` has a higher figure of its own that
  may not rise.
- `src/core` stays pure: no `node:` import, no I/O.
- Commit on the current branch, staging files by name. Do not push or
  switch branches. Commit messages say what changed and why; no
  attribution lines.
- No new dependency. No model call. No server left running.
- Time: 45 minutes. When time runs short, stop adding, make the checks
  pass, commit, and report what is missing.

Your final message is the report, in Markdown, under 500 words: `## Done`,
`## Evidence`, `## Files changed`, `## Not verified`, `## For review`,
`## Commits` (`git log --oneline main..HEAD`).

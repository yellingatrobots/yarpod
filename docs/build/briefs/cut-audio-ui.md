# Brief: a cut's audio for each host, step 2. Seeing it and setting it

The current directory is a git worktree on the branch `cut-audio`, which
holds core's part: a cut has `audio`, and `derive` gives each host's
sounds from it. You own `src/ui/**` and `test/ui/**`. Everything else is
frozen: say what is wrong with it under "Contract" in your report.

Read first, in this order: `AGENTS.md`; `GLOSSARY.md` (the owner's words:
track, cut, cover, sting; "lane" and "hit" were a builder's words and he
asked where they came from); `docs/design/cut-audio.md` (the record of
this feature); item 14 under "Settled with the owner" in
`docs/design/decisions.md` (tuning a cut by ear); `src/core/types.ts`
(`CutAudio`, `CutDecision`, `Sound`); then `src/ui/trim.ts`,
`listening.ts`, `inspector.ts`, `waves.ts`, `tracks.ts`, `keys.ts`.

Mode: cookageddon (see the me-engineering-mode skill).

## What the owner said, in his words

> the cuts need work. i need to be able to have the cuts of the audio be
> aligned differently for each host. i.e bring ians audio in while only
> just plays. and that needs to be visually represented.

He edits alone, in Firefox, from the keyboard; his habits are Premiere's.
He tunes a cut by ear: select it, play around the join, move an edge, hear
it again. He was asleep while this was built and cannot be asked.

## Build

1. **The hosts' audio tracks draw what is heard.** Today Josh's and Ian's
   waveforms follow the picture's cuts (`visible` in `waves.ts` walks the
   shots). They follow each host's own sounds on the timeline instead (the
   `Sound`s of role `host`, by `source.host`): a host who is silent near a
   join shows nothing there; one who runs on or comes in early shows that
   audio there. With every cut's audio at 0 the tracks look as they do
   today.
2. **Each host's track marks his audio at a cut** whose audio differs from
   the cut: where it stops and where it starts, so that a look at the join
   tells who is heard when. A cut whose audio is where the picture is
   shows no extra mark.
3. **Setting it**, for the selected cut, in the idiom of cut tuning:
   - In the cut's inspector, for each host, where his audio stops ("Josh
     audio · In") and starts ("Josh audio · Out"), in frames from the cut's
     own In and Out, with steppers like the ones there.
   - From the keyboard: the same keys that move the cut's In and Out move
     the picked one of these (`Alt+←/→` a frame, with `Shift` five; `E`
     puts it at the playhead). How the six things are picked is yours to
     design; it must be quick for the common case, which is one host's Out
     moved a few frames later, and the help must say it.
   - Moves made while a key is held are gathered and saved once through
     `POST /api/decisions`, as `src/ui/trim.ts` does. Each accepted move
     plays around the join again.
   - The bounds are core's (`docs/design/cut-audio.md`): whole numbers,
     `in <= out`, `in` at most the cut's length, `out` at least minus it. A
     move past a bound stops at it and says so. A move the server refuses
     is put back and the reason said.
   - One action puts a cut's audio back where the picture is, for both
     hosts.
   - Moving the cut's own In or Out can leave its audio outside core's
     bounds (a cut made shorter than a host's `in`). The audio is pulled in
     with it in the same save, and that is said.
4. **The cut says so in the list**: a cut whose audio is set for a host
   shows it in its line of the decisions (`description` in `view.ts`).
5. The review board offers what the watch room does. The help dialog lists
   every key.

## Tests

Tests first for the logic, each seen failing against a deliberately broken
version; say in the report how you broke it.

- The moves: after any sequence the bounds hold; a move of one host changes
  nothing of the other; the action that puts the audio back gives all
  zeros.
- The hosts' tracks as data: from a `State`, where each host is heard on
  the output clock. For a timeline whose cuts' audio is all 0 it equals
  what the shots give today. For a cut with Ian's Out at +12, Ian's track
  is empty for 12 frames after the join and Josh's is not.
- The marks; the key map and the picking; the gathering of held-key moves.

## Check

`nix develop -c pnpm check` passes on your final commit. A lint holds every
function to a cyclomatic complexity of 20; some files of `src/ui` have
higher figures of their own in `.oxlintrc.json` that may not rise.

In Firefox, with real key presses, against a real server on a scratch copy
of episode 29 with its decisions (copy `yarpod/decisions.json`,
`events.jsonl` and `proposals/` from
`~/.cache/yarpod/research/ep29-prep/yarpod` into the scratch folder's
`yarpod/`: it has five cuts): pick a cut, bring Ian's audio in 12 frames
late, see the decision change once, see Ian's track empty there and Josh's
not, and hear nothing break: the sound chunk around the join is rendered
and fetched without an error. Run on, come in early, and put it back.
Screenshots looked at, in Chromium and in Firefox, saved as
`test/ui/screenshots/{chromium,firefox}-cut-audio.png`. No paid or
generative model call. Stop your server when done.

## Rules

- Never weaken a check to get to green.
- `src/ui` imports `src/core` and nothing else from `src`. No framework, no
  bundler, no new dependency.
- Use the owner's words on the screen. Invent none: where a new word is
  needed, say in the report which and why.
- Commit on the current branch, staging files by name. Do not push or
  switch branches. Commit messages say what changed and why; no
  attribution lines.
- Time: 50 minutes. Finish in the order given; say what is missing.

Your final message is the report, in Markdown, under 600 words: `## Done`,
`## Evidence`, `## Design` (how the six things are picked, as a table of
keys; the fewest keystrokes to bring Ian in 12 frames late), `## Contract`,
`## Not done`, `## For review`, `## Commits`
(`git log --oneline main..HEAD`).

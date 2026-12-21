# Brief: bumper audio, the interface. Three more lanes, and a voice-over that is trimmed, slid and finalized

You build one of two parts of a feature of yarpod, the editor for the
_Yelling at Robots_ podcast, while another worker builds the server's part
in its own worktree. The current directory is a git worktree on the branch
`bumper-audio-ui`. The two are joined afterwards by someone who was not
watching you, so stay inside your files and keep to the contract.

Read first, in this order: `AGENTS.md`; `docs/design/bumper-audio.md` (the
record of this feature: what the owner asked for, what he settled, what is
assumed); item 14 under "Settled with the owner" in
`docs/design/decisions.md` (tuning a cut by ear: this work follows its
idiom); in `docs/design/api.md` the sections "Voice-over", the `peaks`
routes and "Work that takes time"; `src/core/types.ts` (`VoiceOver`,
`Sound`, `Shot`) and `src/core/voice.ts`; then `src/ui/index.html`,
`watch.ts`, `waves.ts`, `voice.ts`, `trim.ts`, `listening.ts`, `keys.ts`.

Mode: cookageddon (see the me-engineering-mode skill). You choose step size
and order. What binds regardless is under "Rules" below.

You own: `src/ui/**` and `test/ui/**`. `src/core/**`, `src/server/**` and
`docs/design/**` are frozen: if one is wrong or lacks something, say so
under "Contract" in your report and work around it inside your own files.
The server's new routes (`POST .../voice-over/finalize`,
`GET /api/peaks/file`, the render's 409) do not exist in your worktree:
code against `docs/design/api.md`, and in tests pass a stand-in.

## Who uses it, and how

Josh edits the show alone, in Firefox, mostly from the keyboard; his habits
are Premiere's. A bumper is about 8 seconds of generated video with music
under it. He records one line over it, usually a few takes. He then wants
to cut the breath off the front and the tail off the end, move the line
against the picture and the music until the transition lands, hear it each
time, and press one button when it is right. He cannot test this work
before it ships.

## Build

1. **Three lanes more** in the watch room's timeline, on the output clock,
   sharing the ruler's zoom, its playhead and its scrub:
   - **Video**: the opening, each bumper, the closing. They are the
     timeline's `clip` shots. A block names what it is: a bumper by its
     segment's title.
   - **Music & credits**: the sounds of role `opening`, `music`, `closing`.
   - **Voice-over**: the sounds of role `voiceOver`. A block shows where
     its In and Out are in the recording, and whether it is finalized.

   The two sound lanes draw the sound, from `GET /api/peaks/file`, and are
   blocks alone until it has answered. A click on a block selects its
   decision (a `Sound` and a `Shot` name it). Each of the three lanes can be
   shown and hidden; the choice is kept in the browser, as the rolls in
   `listening.ts` are; all three show at first. The hosts' two lanes stay
   as readable as they are. The design is yours.
2. **In, Out and the slide**, for the selected slot's voice-over (a segment
   or the closing whose `voiceOver` is not null), in the idiom of cut
   tuning: `T` picks In, Out or Slide; `Alt+←/→` moves the picked one a
   frame, `Alt+Shift+←/→` five; `E` puts it at the playhead; steppers in the
   inspector do the same. Moves made while a key is held are gathered and
   saved once, as `src/ui/trim.ts` does for a cut, through
   `POST /api/decisions`. What a move means, in frames, with `s` the first
   output frame of the slot:
   - **In by d**: `range.start += d` and `offset += d`. What is still heard
     stays where it was.
   - **Out by d**: `range.end += d`.
   - **Slide by d**: `offset += d`.
   - **`E` at playhead `p`**: In moves by `p - (s + offset)`; Out becomes
     `range.start + p - (s + offset)`; Slide makes `offset = p - s`.
   - The bounds are core's: `0 <= range.start < range.end <=
     recorded.frames`, and `offset >= 0`. A move past a bound stops at it. A
     move the server refuses is put back, and the reason said.
3. **Hear it again.** Every accepted move plays the transition again by
   itself: from a little before the bumper, through the voice-over, to a
   little after the later of the two ends. The passes of `listening.ts` are
   the model. `Play take` plays In to Out.
4. **Finalize.** A voice-over that is not finalized says so and has a
   Finalize button: `POST /api/slots/:decisionId/voice-over/finalize`, a job
   of kind `finalize` with `result` `{ media, bleeps }`, shown in Jobs as
   the others are. When it ends the slot says that it is finalized, and how
   many words were bleeped when this page saw the job end. Record again and
   Remove work as before. When Render & master answers 409 because a
   voice-over is not finalized, the owner reads the server's words.
5. **The microphone that was picked last is picked again**, found by its
   name in what `/api/devices` lists: the numbers shift when a device is
   plugged in, the names do not. Kept in the browser.
6. The help dialog lists every key. The review board offers what the watch
   room does, where it shows a slot.

## Tests

Tests first for the logic, each seen failing against a deliberately broken
version; say in the report how you broke it. Properties where there is an
invariant:

- The moves of item 2: after any sequence of them the bounds hold; an In
  move leaves every frame still heard at the output frame it had; a Slide
  changes nothing but `offset`.
- The lanes as data: a function from a `State` to the lanes and their
  blocks. Blocks of one lane do not overlap unless the timeline's do; each
  block has the decision its shot or sound names.
- The key map; the gathering of held-key moves; the microphone found again
  by name, and the default when that name is gone.
- Finalize against a stand-in for the jobs: the button, the running state,
  the end, a failure said.

## Check

`nix develop -c pnpm check` passes on your final commit. A lint holds every
function to a cyclomatic complexity of 20; `src/ui/app.ts`, `slots.ts`,
`inspector.ts` and `voice.ts` have higher figures of their own that may not
rise.

In a browser, against a real server on your own scratch copy of episode 29
(`docs/build/reports/art.md` says how to make one). It has no bumper and no
voice-over: give one segment's slot a short video, cut from the library's
`opening_sequence.mp4` into the scratch state folder, and a voice-over, cut
from a few seconds of Josh's sound and prepared with the real
`podio prep NAME.wav --rig josh --no-bleep`, then put through
`POST /api/decisions`. With real key presses in Firefox, the owner's
browser: the three lanes show and hide; `T`, `Alt+←`, `Alt+→` and `E` move
In, Out and the slide, the decision changes once for each held move, and
the transition plays again. Screenshots looked at, in Chromium and in
Firefox, saved as `test/ui/screenshots/{chromium,firefox}-lanes.png` and
`...-voice-over.png`. No paid or generative model call; nothing recorded
from a microphone. Stop your server when done.

## Rules

- Never weaken a check to get to green: no skipped or deleted test, no
  loosened assertion, no lint disable, no type escape.
- `src/ui` imports `src/core` and nothing else from `src`. No framework, no
  bundler, no new dependency.
- Commit on the current branch, staging files by name. Do not push, switch
  branches or touch another worktree. Commit messages say what changed and
  why; no attribution lines.
- Other programs are run with argument arrays and a deadline. The media
  folders are read-only. Scratch goes under a `mktemp -d`.
- Time: 45 minutes. A smaller thing that works and is tested beats a larger
  thing that does not. When time runs short, finish in the order given,
  make the checks pass, commit, and report what is missing.

Your final message is the report, in Markdown, under 600 words: `## Done`,
`## Evidence` (the last lines of `pnpm check`; what you did and saw in each
browser; how each new test was seen to fail), `## Design` (the lanes in a
few lines; the keys as a table; trimming and sliding one voice-over in the
fewest keystrokes), `## Contract` (anything in the frozen files that is
wrong or missing, and how you worked around it), `## Not done`,
`## For review`, `## Commits` (`git log --oneline bumper-audio..HEAD`).

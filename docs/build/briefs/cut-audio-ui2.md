# Brief: a cut's audio, the interface, the review's findings

The current directory is a git worktree on the branch `cut-audio`. Another
worker changes `src/assist` and `src/server` in another worktree. You own
`src/ui/**` and `test/ui/**`. Everything else is frozen.

Read first: `AGENTS.md`; `GLOSSARY.md`; `docs/design/cut-audio.md`;
`docs/research/44-review-cut-audio-ui.md` (the other family's review);
`docs/build/reports/cut-audio-ui.md`.

Mode: changelord (see the me-engineering-mode skill): each finding
reproduced as a failing test first where it is logic.

## Fix

1. **Finding 1.** The keys `1` to `6` pick also while Alt is held, and Alt
   with a digit never reaches the browser (Firefox on Linux switches tabs
   with it). Selecting another cut says which of its six things is picked,
   where he looks: the picked stepper is the one highlighted, and it is
   never one he did not pick without that being visible before he moves it.
2. **Finding 2.** No key puts a cut's audio back: `0` does nothing. The
   button stays, reads in the owner's words ("Put audio back at the cut",
   not "Reset audio"), and says what the four values were when it is used,
   so that they can be set again.
3. **Finding 3.** Within one held move the audio is fitted to the cut as it
   ends up, from the values it had before the move: an overshoot and back
   leaves the audio as it was.
4. **Finding 4.** A move stops where more of it would not be heard, and
   says so: the timeline already says where each host is heard. The
   inspector never shows a value larger than what plays.
5. **Finding 5.** `E` and a click on a value, for a cut that is not in the
   show, change nothing and say why.
6. **Design 1.** The In and Out labels on a host's track do not cover the
   audio they mark: they sit in the gap or clear of the waveform.
7. **Design 3.** A committed test for the path from a pick, through a move,
   to the one save, on the stage `test/ui/stage.ts` gives.

`nix develop -c pnpm check` passes on your final commit; the complexity
figures may not rise. In Firefox with real key presses on a scratch copy of
episode 29 with its decisions (as the first pass made it): items 1, 2, 4
and 6. The two screenshots made again and looked at. No paid or generative
model call. Stop your server when done.

Time: 40 minutes. Finish in the order given; say what is missing.

Report under 350 words: `## Done`, `## Evidence`, `## Not done`,
`## For review`, `## Commits`.

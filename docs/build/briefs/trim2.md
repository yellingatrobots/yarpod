# Brief: cut tuning, fixes from an independent review

Mode: changelord (this replaces the mode line above).

You own: `src/ui/**` and `test/ui/**`.

The review is `docs/research/33-review-trim.md`. The owner tunes cuts by
ear from the keyboard, in Firefox: select a cut, play around it, move an
edge, hear it again, loop it while he judges. Fix these, each reproduced as
a failing test first and each its own commit.

1. **A loop survives a change** (finding 1). Loop edit keeps looping the
   selected decision after any accepted change to the decisions, his own or
   a job's, as it did before cut tuning came in. The next decision selected
   while looping loops too.
2. **A gathered move is not lost** (finding 2). When another change is
   saved while keys are held, the gathered move is applied to the cut as it
   now is, found by its id. It is given up, with the reason said, only when
   the cut is gone.
3. **A pass ends when playback leaves it** (finding 3). Reverse (`J`), a
   click on a bleep or a word, or a seek outside the span ends the pass and
   its banner; Space then plays the show on, not back at the cut.
4. **Letting go of Alt first** (finding 4) does not turn the repeat into
   steps of the playhead, and the move is saved.
5. **Alt with an arrow never leaves the page** (finding 5). It is always
   kept from the browser. It trims when the focus is anywhere but a text
   box, a number field included; in a text box it does nothing.
6. **A save that fails does not wedge trimming** (finding 6): `finally`.
7. Tests for the transitions of `src/ui/listening.ts` and of the player's
   pass and loop, which have none (design finding 2).

`nix develop -c pnpm check` passes on each commit. A lint holds every
function to a cyclomatic complexity of 20; `src/ui/app.ts`, `slots.ts`,
`inspector.ts` and `voice.ts` have higher figures of their own that may not
rise. In Firefox with real key presses, against a real server on your own
scratch copy of episode 29 (`docs/build/reports/art.md` says how to make
one; `/tmp/yarpod-scouts/ffbidi/trim.mjs`, if it is still there, drives
headless Firefox over WebDriver BiDi and can be copied): Alt+← with the
focus in the "s before" field trims and stays on the page; a loop goes on
after a cover leg is changed. No model calls. Stop your server when done.

Budget: 25 minutes. If time runs short, finish in the order given and say
what is missing.

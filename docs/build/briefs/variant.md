# Brief: the show without one decision, and sound drawn closely

Mode: changelord (this replaces the mode line above).

You own: `src/server/**`, `test/server/**`, `src/ingest/**`,
`test/ingest/**`.

Why. The owner fine-tunes the cuts the proposer makes: "good in principle
but the audio is a bit off". He asked to see a cut three ways: what the show
looks like uncut, the cut portion alone, and around the join while he moves
its in and out. The interface for that is another worker's, after you. You
build what it needs from the server, as `docs/design/api.md` now states it
under "The show without one decision" and `GET /api/peaks/fine`.

## What to build

1. **`GET /api/without/:decisionId`** and its two chunk routes. The timeline
   is derived from the current decisions with that one left out; its chunks
   are rendered and cached by the same code as the show's own (most are the
   very same chunks). Derive it once per revision and decision, and keep
   only a few: an old revision's is never served.
2. **`GET /api/peaks/fine?start=S&end=E`**: eight loudness values per source
   frame for a window of at most 2880 frames, on the source clock, across
   parts where the window crosses one. Decode only the window, with a
   deadline. Same measure as `GET /api/peaks`: a value of the fine peaks and
   the coarse peak of the same stretch agree (the coarse one is the highest
   of the fine ones it covers).

## Check

Tests first, each seen failing:

- the timeline without a cut holds the frames the cut removed, and its
  chunk routes ask the renderer for that timeline; without a decision that
  cannot be left out it answers 422; an unknown id 404;
- a property: for any valid set of decisions and any removable one, the
  answer equals `derive` of the set without it;
- fine peaks on a sound made with ffmpeg in a scratch folder (a tone that
  starts at a known sample): the values rise at the right place to within
  one value; a window past the end is cut down; too long a window is 400;
- on the real recording, skipping with a message when absent: the fine and
  the coarse peaks of ep29 agree as stated above for one minute of the show,
  and a fine window of 20 seconds answers in under a second (report the
  time).

`nix develop -c pnpm check` passes. A lint holds every function to a
cyclomatic complexity of 20; `src/server/app.ts` has a higher figure of its
own that may not rise. No model calls.

Budget: 20 minutes.

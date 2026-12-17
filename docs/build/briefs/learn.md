# Brief: Learn (corrections into the proposer's instructions)

You own: `src/assist/learn.ts`, `src/assist/instructions/learn.md`,
additions to `src/assist/index.ts`, `src/assist/routes.ts` and
`src/assist/main.ts`, and `test/assist/learn*.test.ts`.

Model calls are authorized: at most 8.

## What the owner asked for, in his words

> We will iterate until we get to a SOLID starting point. We should also
> have a button to learn. i.e. keep a log of how we got to the right
> starting point and then alter any system instructions to the decision
> maker.

Settled with him: every proposer run is stored with its inputs, its note and
its output; every change he makes is stored as an event. Learn has a model
read this episode's notes and changes and draft an edit to the proposer's
instruction file, shown as a diff. Before he accepts, the edited
instructions are replayed on earlier episodes and he sees what would change
there. Accepting writes the file; nothing else ever changes it.

## What exists

- `src/assist/proposer.ts` and its standing instructions,
  `src/assist/instructions/proposer.md`.
- An episode's state folder (see `src/server/store.ts`): `decisions.json`
  (the decisions as they stand), `events.jsonl` (one line per accepted
  change, with its ops), `proposals/<n>.json` (decisions, log, note).
- A real one to develop against:
  `~/.cache/yarpod/research/ep29-prep/yarpod/`. It holds one proposal and,
  so far, one change (the proposal being applied). Make your own copy of the
  folder in a scratch directory and add realistic corrections to it by hand
  for your runs: a cut removed, a segment moved 20 seconds, a cut added over
  a stretch of setup chatter, a note "the cold open should start at the
  second 'nope'".

## Build

```ts
/** What the owner changed after the last applied proposal, in words a model and a person can read. */
export function correctionsOf(state: EpisodeState, episode: Episode): Correction[];

/** A proposed edit to the proposer's instructions, with the reasons, and nothing written. */
export function draftLesson(
  corrections: readonly Correction[],
  notes: readonly string[],
  instructions: string,
  options?: { runner?: RunnerChoice },
): Promise<{ instructions: string; diff: string; reasons: string[]; log: unknown }>;

/** Run the proposer with other instructions on an episode and compare with what was accepted there. */
export function replay(
  episode: Episode,
  accepted: readonly Decision[],
  instructions: string,
  options?: { runner?: RunnerChoice },
): Promise<{ before: Score; after: Score; changes: string[] }>;
```

- `correctionsOf` is deterministic: it pairs the proposal's decisions with
  the current ones (by id, and for cuts and segments by nearness in time)
  and says what was removed, added, moved and by how much, with the words
  spoken around each, so a correction reads like "removed the cut of
  36:03 to 36:21 (the doorbell)".
- `draftLesson` asks for the smallest edit to the instructions that would
  have avoided these corrections on this show in general. A lesson is about
  the show, never about one episode: no timecodes, no episode numbers. The
  answer is the whole new file; the diff is computed here, not by the model.
- `Score`: how close a proposal is to the accepted decisions: for cuts and
  segments, how many match within two seconds, how many are missing, how
  many are extra; the difference in show start, show end and cold open.
- `main.ts` gains `learn <episode folder>`, which prints the corrections,
  the diff and the reasons, and writes nothing unless `--accept` is given;
  with `--accept` it replaces `src/assist/instructions/proposer.md`.

## Tests

- Pure: `correctionsOf` on hand-made states (each kind of correction, and no
  correction); the diff; the score (property: a set scores perfectly against
  itself, and removing one cut costs exactly one missing).
- With a stand-in runner: the prompt carries the corrections, the notes and
  the current instructions; an answer that mentions a timecode or an episode
  number is refused.
- With real models (opt-in by environment variable): on your scratch copy,
  draft a lesson and put the diff in your report.

Budget: 35 minutes.

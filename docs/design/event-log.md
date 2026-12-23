# The event log as the episode: where the system stands, and the build order

Status: **decided** on 2026-12-23 (ADR 0006), **not built**. This page is the
working plan. Read ADR 0006 first for the decision and the words.

## The owner's answers, 2026-12-23

1. `decisions.json` is never edited directly. It is output.
2. The owner's actions are events too ("we can consider all of the actions
   to be the record of a decision"). The size of the log is to be watched.
   After a restart it is fine that the editor goes to the decision that was
   made or changed last.
3. A paid video job that runs in Comfy when the server restarts is picked up
   again. The start of a job writes all its details to the log.
4. The stills work of that day was shipped as a stop-gap (`5d9f6fd`).

## Where each piece of state is today

| State                                       | Where it is                                     | Lost on           | In the log                         |
| ------------------------------------------- | ----------------------------------------------- | ----------------- | ---------------------------------- |
| Decisions (cuts, audio, segments, prompts)  | `decisions.json`, read at start                 | nothing           | yes: `change`, with its ops        |
| Finished sets of stills, with their prompts | newest set of each target, in server memory     | nothing (re-read) | yes: `stills`, written at the end  |
| A set that is being made                    | server memory                                   | server restart    | no                                 |
| The picked still of a slot                  | page memory                                     | refresh           | no                                 |
| The model and length chosen for a slot      | page memory                                     | refresh           | no                                 |
| Bake-off results to compare                 | page memory                                     | refresh           | yes: `bakeoff`, at the end         |
| The prompt before Enhance (Undo)            | page memory                                     | refresh           | yes: `enhanced`                    |
| A segment's setup                           | server memory                                   | server restart    | no                                 |
| The jobs                                    | server memory                                   | server restart    | ends only                          |
| A video that runs in Comfy                  | server memory                                   | server restart    | no                                 |
| Selection, marks, open view                 | page memory                                     | refresh           | no                                 |
| Replay seconds, shown tracks, stills count  | the browser's storage                           | another browser   | no                                 |
| Credits reserved and spent                  | `ledger.jsonl`, a second log, replayed at start | nothing           | in its own stream                  |
| Proposals                                   | `proposals/N.json`                              | nothing           | `proposer` names the number        |
| Lessons                                     | `lessons/N.md`                                  | nothing           | `lesson-accepted` names the number |
| Measured episode, preview cache             | `episode.json`, `cache/`                        | nothing           | derived from the media             |

Paths in events are absolute today. An episode folder that is moved breaks
them.

## Events

Today's events, as `src/server/lineage.ts` types them: `change`, `proposer`,
`proposal-applied`, `lesson-accepted`, `decisions-trimmed`, `stills`,
`video`, `bakeoff`, `enhanced`, `still-filed`, `art-filed`, `voice-over`,
`voice-over-finalized`, `rendered`. They stay readable for good. Where a
name or a shape changes, the old one is upcast.

Events to come. The names are proposals; each is fixed when its slice is
built.

- Start of an episode with no log: `decisions-imported`, with the decisions
  of `decisions.json`.
- Work that takes time, for each kind (`stills`, `video`, `bakeoff`,
  `voice-over`, `render`): `…-requested` with all details, `…-started`, one
  event for each result (`still-made`, `still-refused`, `still-failed`),
  `…-ended`, and `…-interrupted`. A video also has `video-submitted`, with
  the id that Comfy gave: that id is what a restart picks the job up by.
- A segment's setup: `setup-made`.
- The owner's actions that are not edits: `decision-selected`, `marks-set`,
  `view-opened`, `preference-set`. Not the playhead as it moves, and not the
  zoom: the log would grow by an event for each frame.

A pick is an edit: the picked still, the model and the length become fields
of the slot in its decision, and so `change` events.

## Projections

Each is a pure function of the events, in `src/core`, with property tests:
the decisions and their revision; the sets of stills of each target, all of
them, in order; the jobs and their state; the prompt history of each prompt
box; the setups; the place of the editor (the decision made or changed
last); the size of the log by kind of event.

## Build order

Each slice is shipped by itself and leaves the editor working.

1. **The aggregate from the log.** Replay of `change` events in `src/core`.
   The server starts from the log. An episode with no log imports
   `decisions.json`. `decisions.json` becomes output. The rule for an
   unfinished last line. The size of the log reported at start.
2. **Generation as events.** Lifecycle events for stills. The stills
   projection, with every set. The gallery shows all sets. It replaces
   `src/server/stills.ts` and its reader of the log, and their tests. Jobs
   become a projection. A video is picked up again after a restart.
3. **The slot's choices.** Picked still, model and length in the decision.
   Bake-off results, Undo and setups from projections.
4. **The owner's place.** Selection, marks and preferences as events. The
   editor opens at the decision made or changed last.
5. **One stream.** `ledger.jsonl` and the contents of proposals in the event
   log, or a written reason to keep them as streams of their own.

## Open

- Slice 4: which actions are events. The reading above (discrete actions,
  not the playhead) is the session's, from "let's monitor how large the
  event log becomes". The owner has not seen the list.
- Slice 5: one stream or three.
- The Comfy key is struck out of every event. A prompt that held the key is
  replayed with the key struck out.
- Known faults in `decisions.md` that this ends when built: a reload that
  loses a running recording's Stop and a finished lesson's Accept; a slot
  that does not keep its picked still.

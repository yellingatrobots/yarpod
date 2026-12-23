# The event log as the episode: what is in it, and what is not

Status: **decided** on 2026-12-23 (ADR 0006), **built** on 2026-12-24. Read ADR
0006 first for the decision and the words, and "The event log" in `api.md` for
each event.

## The owner's answers

1. `decisions.json` is never edited directly. It is output.
2. The owner's actions are events too ("we can consider all of the actions
   to be the record of a decision"). The size of the log is to be watched.
   After a restart it is fine that the editor goes to the decision that was
   made or changed last.
3. A paid video job that runs in Comfy when the server restarts is picked up
   again. The start of a job writes all its details to the log.
4. "do it all! [...] bakeoff and all the other bits should also be
   events/recoverable" (2026-12-24).
5. Events are: to select a decision, to set marks, to open a view, to change a
   preference. Not the playhead as it moves, and not the zoom (2026-12-24).

## Where each piece of state is

| State                                                     | Projection                                  |
| --------------------------------------------------------- | ------------------------------------------- |
| Decisions: cuts, audio, segments, prompts, picks, lengths | `projectDecisions` (`src/core/events.ts`)   |
| What Undo gives for a prompt                              | `projectUndo` (`src/core/editor.ts`)        |
| What Undo and Redo take back and do again                 | `projectHistory` (`src/core/history.ts`)    |
| Selection, marks, view, preferences                       | `projectPlace` (`src/core/editor.ts`)       |
| Every set of stills, video and bake-off                   | `src/core/generation.ts`                    |
| Credits reserved and released                             | `projectCredits` (`src/core/generation.ts`) |
| The jobs, and what a start has to go on with              | `projectWork` (`src/core/work.ts`)          |
| What was said in a segment                                | `projectSetups` (`src/core/setups.ts`)      |
| What a proposer's run proposed                            | `proposalInLog` (`src/server/proposals.ts`) |
| A lesson's draft                                          | `lessonsInLog` (`src/server/learn.ts`)      |

Files that events name: stills, videos, recordings, renders. Files that are
made again from the media: `episode.json`, `cache/`.

To undo a change is a new `change` with `undoes: <revision>`, and to do it
again one with `redoes`: the log only grows. Undo goes back to the
`episode-started` event.

## Not in the log, on purpose

- **The playhead and the zoom.** A page that is loaded again opens at the
  selected decision, at the zoom that shows the whole show.
- **The conversation with a model** of a proposer's run, in
  `proposals/<n>.json`: it is long, and for the owner's eyes only.
- **The microphone** the owner picked last: it is this machine's, for every
  episode (`GET /api/settings`).
- **What a page is asking for at the moment**: an Enhance or a segment setup
  that a model works on when the server stops is asked for again by a click.
- **A recording that is cut off** by a server that stops: its file is kept and
  named, and it is recorded again.

## Limits

- A log is read whole at every start, and each projection reads it again when
  it is asked for. Episode 29 had 61 events in 38 KB after two days. The size
  is printed at every start.
- Slots in the decisions, and results of a bake-off, name files by their whole
  path. An episode folder that is moved breaks those. Events name files in the
  state folder by their path from it.
- The Comfy key is struck out of every event. A prompt that held the key is
  replayed with the key struck out.
- A slot that gets another id when a proposal is applied takes its stills and
  videos along (`carried` in `change`). One whose decision the owner removes
  does not: its sets stay in the log and on disk, and no page shows them.

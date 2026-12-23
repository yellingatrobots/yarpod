# 0006: The event log is the episode; all that is shown is a projection of it

ADR 0004 used to treat the event log as a trace kept beside the state, and
said that the decisions and the files are what the episode is. Those
sentences are gone from it. This record says what the log is.

## Context

Until now an episode had two records. `decisions.json` was read when the
server started and was the state. `events.jsonl` was written for every
action and was never read back. What was not a decision had no record that
the page was built from: the stills on the screen, the still that was
picked, the model that was chosen and the jobs lived in the memory of the
page or of the server.

On 2026-12-23 a set of stills for episode 29 was made and written to the
log, and the page showed none of it. The owner then said:

> the state of the episode should be entirely determinable from the state of
> the logs, decisions and filesystem. any generation should generate state
> (fine if it's just jsonl). actually, this system should likely be cqrs
> designed, with the event log recreating the state that is rendered. all
> stills and prompts that created them should be in the log. I should be
> able to generate more at any time and none of them are lost. A refresh of
> the browser should do nothing in particular. [...] this goes for any
> change in the system and the entire state of the edit (including cuts,
> audio trims, etc.)

> this should be a proper event driven architecture. so there is a derived
> aggregate state of the application (decisions is the starting state if
> there is no log but it is derived and decisions change. we can consider
> all of the actions to be the record of a decision.

The edit was already close. The 57 `change` events of episode 29, replayed
in order, give the 11 decisions of its `decisions.json`. The one difference
is a value that the parser gives to a field added later.

## Decision

The episode is event-sourced, with commands and queries kept apart (CQRS).
There is one aggregate: the episode.

- **The event log** (`yarpod/events.jsonl`) is the only source of truth for
  an episode. It is only appended to. An event is a fact, named in the past
  tense, that holds all that is needed to know what happened.
- **Commands.** Every action of the owner, of the proposer and of a job
  reaches the server as a command. The server checks the command against
  the aggregate. It then appends one or more events, or refuses. State
  changes in no other way.
- **The aggregate** is the state of the episode. The server rebuilds it when
  it starts, by replaying the log. For an episode that has no log,
  `decisions.json` is the starting state where there is one, and is
  written to the log as the event that starts it.
- **Projections.** All that the server serves and the page shows is a
  projection of the log: the decisions, the timeline, every set of stills of
  a slot, the jobs, the credits spent, the place of the editor.
  `decisions.json` is a projection written to disk. It is not read while
  there is a log, and nobody edits it.
- **Work that takes time** (stills, video, a bake-off, a voice-over, a
  render) is recorded as it goes. Its start is an event with all its
  details: what was asked, the prompt as it was sent, the model, the ids
  that another service gave, where its files go. Each result is an event.
  Its end is an event. Work that has a start and no end when the server
  starts is gone on with, under the same job: a video that is running in
  Comfy by its id, other work from its last step. What cannot be gone on
  with is ended by an event that says why.
- **The page** keeps no state that a refresh loses. It sends commands and
  shows projections. An action of the owner that is not an edit of a
  decision (to select, to mark, to pick) is an event too. When the editor
  starts it opens at the decision that was made or changed last.
- **Files** (pictures, videos, recordings) are named by events, with a path
  from the folder the log is in. The log says which files matter.
- **Old events** are read by upcasting: an event of an earlier shape is
  turned into the present shape when it is read. The log is never rewritten.
- **The size of the log** is measured and reported at every start. Episode
  29 had 61 events in 38 KB after two days of editing.

## Words

Use the words of event-driven design, with these meanings: event, command,
aggregate, projection, replay, upcast, process manager (the part that runs
work that takes time and turns what happens into events). The word "fold" is
not used.

## Alternatives rejected

- **`decisions.json` as the truth and the log as a trace**, as it was. Two
  records can disagree, and what is not a decision has no home.
- **A memory in the server for each feature, rebuilt from the log.** The
  stop-gap for stills of 2026-12-23 is one. Each feature then makes its own
  recovery, and each one can be wrong in its own way.
- **A database or a message broker.** One owner and one folder for each
  episode: a text log that travels with the recording is enough, as ADR 0004
  found.

## Consequences

- An action whose event cannot be written fails.
- A start replays the whole log. Its cost grows with the log. A snapshot is
  added only when the measured cost asks for one.
- The shape of an event is a contract for good. A change of shape needs an
  upcaster.
- A last line that a write left unfinished is dropped at the start, with a
  report: its change was never confirmed to anyone. Any other line that
  cannot be read stops the start.
- A test of behaviour that this removes (state held by the page, a memory
  that the server rebuilds by itself) is deleted with that behaviour.
- What is in the log, what is not, and why, is in
  `docs/design/event-log.md`.

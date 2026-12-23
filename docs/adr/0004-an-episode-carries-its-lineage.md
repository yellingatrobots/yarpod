# 0004: An episode carries its own lineage

## Context

The owner wants to trace any finished episode back to what made it: which
prompt produced a picture, what was asked again, which model refused, what
the proposer suggested and what he changed. The edit is a list of decisions
(ADR 0001), and every change to it is an event in the episode's log.

This record used to treat the log as a trace beside the state. It is not:
the log is the episode, and the state is a projection of it (ADR 0006).
What stands here is what the log must hold for the episode to be traced.

## Decision

Everything that shapes an episode is an event in its own folder, in
`yarpod/events.jsonl`, written when it happens and not only when the work
ends:

- every change to the decisions;
- every proposer run, with its note, and every proposal applied;
- every prompt as it was sent, and what came back: the candidates, the
  refusals and failures, the model and the cost;
- every Enhance, with the text before and after;
- every file filed in the library, every voice-over placed, every final
  render.

The prompts as last written are in the decisions, which are a projection of
the log like all other state. The log is only appended to.

## Alternatives rejected

- **Keep only the current state.** The current state does not say where a
  picture came from or what was tried first.
- **Write the prompt into the generated file**, as the bumper videos made
  before yarpod carry it in their tags. That covers the file that was kept:
  not the ones refused or passed over, and not the prompts before the last.
- **A database.** One owner and one folder per episode: a text log that
  travels with the recording is enough, and can be read without yarpod.

## Consequences

- An action whose line cannot be written fails. A lineage with holes
  answers nothing.
- The log holds prompts and model replies in plain text. It never holds a
  key.
- The log grows by a line per action and is never compacted.

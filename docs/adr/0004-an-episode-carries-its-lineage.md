# 0004: An episode carries its own lineage

## Context

The owner wants to trace any finished episode back to what made it: which
prompt produced a picture, what was asked again, which model refused, what
the proposer suggested and what he changed. The edit is already a list of
decisions with an event log beside it (ADR 0001).

## Decision

Everything that shapes an episode is recorded in its own folder, in
`yarpod/events.jsonl`, when it happens:

- every change to the decisions;
- every proposer run, with its note, and every proposal applied;
- every prompt as it was sent, and what came back: the candidates, the
  refusals and failures, the model and the cost;
- every Enhance, with the text before and after;
- every file filed in the library, every voice-over placed, every final
  render.

The prompts as last written live in the decisions themselves. The log is
only appended to.

## Alternatives rejected

- **Keep only the current state.** The decisions and the files say what the
  episode is, not where a picture came from or what was tried first.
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

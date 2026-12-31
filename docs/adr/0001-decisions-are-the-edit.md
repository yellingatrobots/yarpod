# 0001: Decisions are the edit; the timeline is derived

## Context

The show was edited by hand in Kdenlive from a template. Measured from
finished episodes, an edit is small and regular: about 20 picture changes in
39 minutes, 95% of the frames one layout, every opening, transition and
closing placed by the same rule (`docs/research/04`, `13`).

## Decision

An episode's edit is a short list of decisions (show, cold open, segments,
cuts, picture overrides, closing), stored as JSON in the episode's folder.
The timeline is never stored or edited: `derive` computes it from the
recording and the decisions, by the show's rules. yarpod does not read or
write Kdenlive projects.

## Alternatives rejected

- **A Kdenlive project as the source of truth.** The format has no schema,
  `kdenlive --verify-file` passed files that were deliberately broken, and a
  flat timeline cannot say which cut was made by a rule and which by hand
  (`docs/research/01`, `06`).
- **A general timeline editor.** It rebuilds part of Kdenlive and leaves the
  mechanical work with the owner.

## Consequences

- A rule changes once, in `blood/src/core`, on both targets, and every episode follows.
- The proposer, the owner and Learn all speak in decisions, so a correction
  is a small, readable difference.
- What the rules cannot express has no place to go. It becomes a new kind of
  decision, or it is not done. There is no hand-finishing in another editor.

# Brief: assist (model runners and the proposer)

You own: `src/assist/**` and `test/assist/**`.

Build what `docs/design/modules.md` lists under assist: the proposer that
makes a starting point for an episode, on top of runners that call models.

Model calls are authorized for this brief: at most 20 calls in total across
`claude -p`, `codex exec` and `pi`, for developing and checking the proposer
on episode 29.

## Runners: `src/assist/runners.ts`

One function per way of reaching a model, each taking a system prompt, a
user prompt, an optional JSON Schema for the answer and a deadline, and
returning the parsed answer with the model's name and the time taken. A
non-zero exit, a deadline or an answer that fails the schema is an error
with the program's last output in it; nothing is retried silently.

- `claude`: `claude -p --model <m> --effort <e> --tools "" --no-session-persistence --output-format json [--json-schema <schema>]`.
  The validated answer is in `structured_output` of the JSON it prints.
- `codex`: `codex exec -m <m> -s read-only --skip-git-repo-check --ephemeral --output-schema <file> -o <file> <prompt>`.
- `pi`: `pi --print --no-session --no-extensions --no-skills --no-prompt-templates --no-context-files --no-tools --model <provider/id:level> --system-prompt <text> <prompt>`;
  it has no schema option, so the answer is parsed as JSON and checked here.

Check each flag against the program's `--help` before relying on it. Which
runner and model a job uses is a table in `src/assist/routes.ts`: the best
model for the job from either family. Start with the proposer on
`claude` with model `fable` at effort `high`, and make `codex` with its
default model the alternative a caller can choose.

## The proposer: `src/assist/proposer.ts`

`propose(episode, { note, runner })` returns decisions valid for the
episode, each with a one-line `reason` and `origin: "proposer"`, and a log
(the prompt, the model, the raw answer, the time).

What it has to find is laid out, with the evidence, in
`docs/research/13-show-anatomy.md`. In short:

- **Cold open**: the performed introduction at the top of the recording:
  greeting, show name, an episode-number joke, "action" and a clap. It ends
  just after the clap, before whatever is said next.
- **Show start**: after the cold open the hosts usually chat about setup;
  the show starts at the fresh greeting that addresses the audience.
- **Show end**: the last "that's a wrap" with its clap, after final
  thoughts, followed by talk that is plainly off the air. Earlier wraps can
  be jokes; a wrap that the conversation carries on from is not the end.
- **Segments**: where a new topic starts: a hand-off, a named topic, "up
  next", "moving on". Give each a short title. Slots start empty.
- **Cuts**, `certain`: stretches a host says to cut ("I'm gonna cut there"),
  technical interruptions, talk about the recording itself. `judgment`:
  repeats, tangents that go nowhere, slow stretches. Be sparing with
  judgment cuts; a finished episode has a handful.

How:

1. Deterministic first: merge the two hosts' words into turns with times;
   list the claps; list silences of both hosts longer than 2 s.
2. Give the model the whole conversation in a compact form it can cite
   (numbered turns, each with host and start time in seconds; about 20,000
   tokens for an hour) together with the claps, the standing instructions
   and the owner's note when there is one. Ask for the decisions as JSON
   under a schema: times in seconds, every item with the turn numbers it
   rests on and a reason.
3. Deterministic again: turn seconds into frames; move every boundary to the
   nearest gap between words within half a second, preferring a gap where
   both hosts are silent; give every cut the default cover; drop or repair
   whatever would make the set invalid, and say what was dropped in the log.
   Validate with core's `parseDecisions` when it is passed in; until it
   exists in your worktree, check the same rules in a small local function
   and say so under "Contract".

The standing instructions are a Markdown file,
`src/assist/instructions/proposer.md`, loaded at run time: it is what the
owner's Learn step will edit later, so write it for a reader, in plain
sentences, with the show's regularities and no episode-specific facts.

`src/assist/main.ts`: `node src/assist/main.ts propose <episode folder> [--note TEXT] [--runner claude|codex]`
prints the decisions as a table (kind, timecode, title or reason) and writes
them with the log to `<episode folder>/yarpod/proposals/<n>.json` (under
`$XDG_STATE_HOME/yarpod/<folder name>/proposals/` when the folder is
read-only).

Ingest's `loadEpisode` is being written at the same time. For your own runs
build the `Episode` for `~/.cache/yarpod/research/ep29-prep/` with a small
loader under `test/assist/` that reads the two transcript files (add the
host's audio delay: Josh 4 frames, Ian 0) and takes the claps from report 13.

## Tests

- Pure tests for the deterministic steps: snapping to gaps, turns to the
  compact form and back to times, repair of an invalid set (property tests
  where they fit).
- Runners: with a stand-in program on PATH that prints a canned answer, the
  argument arrays are as stated, a schema failure and a deadline are errors.
- On episode 29, with real models (skipped with a message when the folder is
  absent): the proposer's cold open ends within one second of 15.5 s, the
  show starts within three seconds of 178.8 s and ends within three seconds
  of 3562.5 s (report 13's reading), the two joke wraps at 543.6 s and
  2173.6 s are not taken for the end, and the stretch around 2173 to 2180 s
  where Josh says he will cut is covered by a cut. Run it once with each
  runner and put both tables in your report.

Budget: 45 minutes.

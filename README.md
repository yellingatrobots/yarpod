# yarpod

The editor for one show, the _Yelling at Robots_ podcast. Point it at the
folder a recording was downloaded to: it prepares the audio, reads the
episode, asks a model for a first edit, and opens an editor in the browser
where the show is watched down, the edit changed, slot media generated, and
the result rendered and mastered.

## Start

```sh
export YELLING_AT_ROBOTS_LIBRARY=~/sbox/yellingatrobots   # the show's assets
nix run . -- <episode folder>       # from this repository
nix profile install .               # or once, then: yarpod <episode folder>
```

`yarpod --help` lists the options. Node and ffmpeg come with the command.
Taken from your `PATH`: `podio` (it lives in `/home/jshlyd/tech/podio`;
`just install` there), and the model runners `claude`, `codex` and `pi`.

Learn's Accept rewrites `src/assist/instructions/proposer.md`, which a built
copy cannot do: to accept a lesson, start the editor from the sources (see
"Working on it") and commit the change.

The first start on a new recording runs `podio prep` on every part that is
not prepared: it cleans and levels the sound, transcribes it and bleeps it.
An hour of recording takes from 25 minutes to an hour, with progress in the
terminal. An interrupted run is picked up at the next start; takes that were
finished are not done again. `--no-prep` skips this: the episode opens with
the raw takes and no words, and no edit can be proposed.

## An episode folder

Named for its episode (`ep30`), holding the recording flat or in one folder
per part (`pt1`, `pt2`, ...):

- `josh.mp4`, `josh.wav`, `ian.mp4`, `ian.wav`: each host's camera and sound.
  The second host's files may be named `foz`. The names Riverside gives them
  (`riverside_josh_raw-video-cfr_…_2561.mp4`) are read as they are.
- A second file of one host in a part, where Riverside started a new one while
  the other host's ran on: the two are joined, one from the start and one to
  the end. Which came first is judged from who talks when and said in the
  terminal; `--first 2561` corrects it.
- `screenshare*.mp4`: any screen shares.
- `audio.toml`: podio's settings for the part, if any.
- after a run of `podio prep --keep-temp kept` by hand, `<host>_prepped.mov`
  and `kept/`. These are used as they are.

yarpod renames and changes none of these.

## Where yarpod writes

- `<part>/yarpod/prep/`: links to the part's four files under the names
  podio expects, and what podio makes of them (`<host>_prepped.mov`,
  `kept/<host>/` with the transcript, the bleeps and the analysis).
- `<episode folder>/yarpod/`: the event log (`events.jsonl`), the decisions
  it gives (`decisions.json`), proposals, generated media, the preview cache, the
  measured episode (`episode.json`), and the finished show in `final/`.
- When the episode folder cannot be written to: state under
  `$XDG_STATE_HOME/yarpod/<folder name>/` (default `~/.local/state`), the
  measured episode and the prep folders under
  `$XDG_CACHE_HOME/yarpod/<folder name>-<hash>/` (default `~/.cache`).

Nothing about an episode is kept in this repository.

## Working on it

```sh
nix develop -c pnpm check                     # types, lint, format, tests
nix develop -c pnpm vitest run <test file>    # one test file
nix develop -c pnpm start <episode folder>    # the editor, from the sources
nix develop -c pnpm coverage                  # what the tests run, in coverage/
```

TypeScript run by Node 24 as written: no build step. `AGENTS.md` has the
rules, `docs/design/decisions.md` the design, `GLOSSARY.md` the words.

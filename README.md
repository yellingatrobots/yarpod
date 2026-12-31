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

`yarpod --help` lists the options. Nix builds the native editor and the
WebAssembly page from Blood 0.0.26. The command includes ffmpeg, ffprobe and
the browser assets. It serves the editor at `/` and needs neither Node nor
a compiler at run time. Existing episode folders and logs need no migration.
The only intended change in behaviour is [byte-range playback](docs/adr/0007-blood-native-and-wasm.md):
a browser can fetch part of a movie rather than downloading it all again.

- To open a browser yourself, pass `--no-open` and visit the printed loopback URL.
- Preparation, recording and mastering use `podio` on `PATH` (see
  [ADR 0005](docs/adr/0005-podio-becomes-a-component.md)).
- Model work uses the signed-in `claude`, `codex` or `pi` commands on `PATH`.
  `--no-propose` skips the automatic proposal on first open. Video generation
  uses Comfy Cloud and requires a configured account.

Learn's Accept rewrites `blood/assets/instructions/proposer.md`. A Nix store
copy is read-only. To accept a lesson, run the editor in a writable checkout
(see [Working on it](#working-on-it)) and commit the change.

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
  `$XDG_STATE_HOME/yarpod/<folder name>-<hash>/` (default `~/.local/state`), the
  measured episode and the prep folders under
  `$XDG_CACHE_HOME/yarpod/<folder name>-<hash>/` (default `~/.cache`).
- Save copies the current deliverables to `ASSETS/episodeNN/` and
  `FINAL_CUTS/` in the library. You do not need to press Save to keep an
  edit: the server records the change in the event log as you make it.

Nothing about an episode is kept in this repository.

## Working on it

From the repository root:

```sh
nix flake check -L    # build native + Wasm; check, format-check, test and lint Blood
pkg=$(nix build --no-link --print-out-paths)
"$pkg/bin/yarpod" --help
```

Nix pins the compiler and uses a fixed-output fetch for the packages in
`blood/package.lock`. The builds and Blood tests use a private package
cache offline. To run a writable checkout instead:

```sh
nix develop
cd blood
blood pkg fetch            # once, to fill the local cache
blood check --offline && blood test --offline && blood lint
mkdir -p out
blood build format.main --offline --release -o out/format
out/format --check .       # omit --check to format the workspace in place
blood build yarpod.main --offline --release -o out/yarpod
ui/build                   # out/ui.wasm
out/yarpod <episode folder>
```

After this build, `pnpm start <episode folder>` from the repository root is
also a shortcut to that same native `blood/out/yarpod`, as suggested by Learn.
Keep it there: it finds the page, fonts, model catalogue and instructions
relative to itself. Do not put Nix result links
under `blood/`; the compiler rejects symlinks in a package. After accepting
a lesson, refresh the embedded defaults with `blood/judge/run instructions --write`
from the repository root before rebuilding. Commit both copies together.

The [Blood formatter](blood/tools/format/) takes files or directories. It
leaves strings (including interpolation and raw text) and comments intact,
so an indivisible literal can exceed 120 columns. Nix checks the entire
workspace, including the formatter. After changing the Unicode name matcher,
`blood/judge/run name-data` regenerates its tables from Node 24; see the
[Unicode licence](blood/UNICODE-LICENSE.txt).

See the [modules](docs/design/modules.md), [design decisions](docs/design/decisions.md)
and [glossary](GLOSSARY.md).

## How it is judged

`nix flake check` needs neither Git history, Node, media nor an account.
The development judges compare the native editor and Wasm page with the
original Node 24 program at `22b8daa`. [The runner](blood/judge/run) verifies
and caches just the Git archive under `.cache/`, then extracts a private
copy for each run. Keep that commit locally. Run the judges through the
runner, not directly in the checkout. There is no second implementation to
maintain.

From the repository root in `nix develop`, with the Blood package cache
filled as above:

```sh
pnpm install --frozen-lockfile
pnpm check                        # build, Blood checks, assets, processes, HTTP, reference and adapters
blood/judge/run adapters server   # or core, ingest, render, assist, generate, ui
blood/judge/run derive --wasm     # omit --wasm to check native
blood/judge/run browser           # Chromium: record Node, then compare Wasm
```

`blood/judge/build` builds the two editor targets and the test entry points
in `blood/out/`. `blood/judge/run reference` checks the archived program.
`git ls-tree -r --name-only 22b8daa test` lists its 125 test files. The
`vitest-*.ts` adapters keep the original assertions, generators, clocks and
stand-ins. With all media they exercise 1,372 cases: core 326, ingest 151,
render 48, assist 113, generate 101, server 334 and UI 299. Core also runs
on Wasm. These are not counts of native Blood tests. The stage Wasm module
and the server and generation fixtures are for tests only.

Use `blood/judge/run NAME` for the individual comparisons:

- `events`, `parse --sweep`, `derive`, `work`, `editor`, `names`, `edit`:
  parsing, replay, projections, clocks and commands, native and `--wasm`.
- `scan`, `measure`, `ingest`: file selection, joins, fake prep, cold
  measurement, byte-identical `episode.json` and cache hits. `plan`, `cache`,
  `clip` and `render` compare arguments, concurrent requests, decoded frames,
  PCM samples and the final assembly.
- `runners`, `conversation`, `assist`, `learn`, `cli`, `instructions`:
  invocations, schemas, results, replay, saved proposals, drafts and embedded
  instructions. `generate`, `comfy`, `stills` and `jobs` check graphs,
  pricing, credit reservations, secret removal, queue limits, cancellation,
  recovery and filing with fake commands and a loopback service.
- `server` compares HTTP responses, ordered event streams, handoffs and
  files. `server-media` and `server-large` exercise disconnects, replacement,
  concurrent readers, a sparse 2 GiB body and byte ranges including 416.
  `server-cli`, `server-browser`, `server-master`, `server-art`, `server-assist`,
  `server-probe`, `server-voice`, `server-native`, `server-stills` and
  `server-deadline` exercise the public command, locks and workers.
  `server-speed` measures startup, editing and preview. To check the package,
  prefix `assets`, `server-cli` or `server-browser` as in
  `YARPOD_BIN="$pkg/bin/yarpod" blood/judge/run assets`.
- `delivery` takes a generated two-minute recording through prep, open, a
  three-second cut, render, `podio master` and Save in two private libraries.
  `blood/judge/run delivery` builds this checkout and both podio packages
  with Nix. It needs `/home/jshlyd/tech/podio` at `a16e909` for the Node
  reference and `/home/jshlyd/tech/podio-blood` (branch `blood`, `5bf796e`)
  for the installed editor. Both editors run with `--no-propose`. Fixed
  alignments stand in for WhisperX, not for podio's detection or bleeping.
  The judge compares 60 words and 20 censor spans, every decoded frame and
  sample of the export and master, podio's loudness report, an independent
  measurement of the saved AAC, and the paths and SHA-256 digests of the
  saved notes and master.

### Cold measurement

The server measures the recording **before listening**. A bounded task pool
works across parts and shares. On failure it cancels later inputs but lets
earlier ones finish so the reported error does not depend on scheduling.
`blood/judge/run ingest-cancel` reverses two failures and checks the earlier
input wins and the third probe is reaped.

`blood/judge/run ingest-speed` generates two ten-minute parts with seven
ten-minute 1280 × 720 H.264 shares (three and four). It alternates Node and
Blood on the same files, moving the cache away and using a fresh fallback
cache each time. It checks all six `episode.json` files byte for byte and
requires Blood's median to be no higher. On a ten-core aarch64 Linux host,
Node / Blood took **7.378 / 7.170**, **7.337 / 7.079** and **7.246 / 7.280**
seconds. Medians were **7.337 / 7.170 s**; each cache was 4,562 bytes.
This measures cold episode caches, not a cold OS cache or episode 30.

### Browser

The browser judge compares 269 checkpoints across 25 scenarios: the DOM,
live form values, video properties, API queries and ordered writes. It
normalizes scratch paths, loopback origins, blob URLs and generated take
suffixes. Concurrent reads can start in either order. The page must load the
Wasm and browser bridge, not TypeScript. To repeat a scenario, run both
halves, for example:

```sh
blood/judge/run ui --record --movies
blood/judge/run ui --movies
blood/judge/run ui --record --damaged
blood/judge/run ui --damaged
```

These compare the two public servers. Node returned the whole movie; Blood
can return a byte range. **Only the count of Chromium Media GETs with a
Range header to `/api/file` for MP4 may differ.** At every checkpoint the
set of exact movie addresses seen so far, including queries, must match.
Full GETs, chunk, image and peak requests, ordered writes and the DOM must
still match. HTTP judges check status, headers, offsets, lengths and bytes.
The recordings of each run are under `blood/out/ui-{old,blood}/`.

### Real inputs

Archived media tests skip with a reason when inputs are missing. Differential
judges requiring media fail instead. To combine the two local libraries
without writing to either, create a private test home in `nix develop`:

```sh
scratch=$(mktemp -d "$PWD/node_modules/.blood-tests-XXXXXX")
mkdir -p "$scratch/home/creative/yellingatrobots" "$scratch/library/ASSETS/episode28/BUMPERS"
ln -s "$HOME/creative/yellingatrobots/ep29" "$HOME/sbox/yellingatrobots/ep31" "$scratch/home/creative/yellingatrobots/"
ln -s "$HOME/creative/yellingatrobots/ep30" "$HOME/sbox/yellingatrobots/"{opening_sequence.mp4,hackers_opening_sequence.mp4,closing_credits.mp4,MX} "$scratch/library/"
ln -s "$HOME/sbox/yellingatrobots/ASSETS/episode28/BUMPERS/crab_fired_compute.mp4" "$scratch/library/ASSETS/episode28/BUMPERS/"
env TMPDIR="$scratch" HOME="$scratch/home" YELLING_AT_ROBOTS_LIBRARY="$scratch/library" pnpm check
```

With the normal home restored and `pkg` set above, run
`YARPOD_BIN="$pkg/bin/yarpod" blood/judge/run episode` with about 14 GiB
free. It refuses outstanding work and opens only disposable copies of
episode 29. It compares 919 events at revision 582, a one-second Josh mute, the
frame and both preview chunks, a ten-second final render, reopen, Undo at
584 and 13 saved files by digest. The original log must remain unchanged.

## What is not verified

- The browser checks the DOM, not canvas pixels or decoded audio. The real
  media judges decode selected windows, not the entire show. `delivery`
  decodes the whole generated show but does not test speech recognition.
  Stand-ins do not establish live TLS, accounts, provider behaviour or real
  microphones.
- The archived tests still check Node's retired loader and JavaScript object,
  promise and map identities. The native fixtures compare values, mappings
  and observable behaviour; JSON does not retain those identities.
- The comparisons do not cover every ICU filename ordering, V8 date spelling,
  JSON syntax diagnostic, Unicode boundary, encoding change between keyframes,
  source symlink during exclusive filing, malformed HTTP stream or partial
  disk failure. Timing is host-sensitive. The figures here are for
  `aarch64-linux`, not builds on the other supported systems.
- Formatting was checked by a clean second pass, identical release Wasm and
  identical native release IR (205 shards). The linked native executable is
  **not** byte-identical: Blood embeds source locations in `.blood_loc` and
  `.blood_blame`.
- The unmodified reference once failed `test/core/share.test.ts:79`, seed
  `-1802457567`: a 240 × 2828 overlay drag gave `0.5000000000000071` against
  `< 0.5`. Neither program nor threshold was changed for that case.

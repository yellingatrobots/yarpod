# Brief: prepare the audio at start, and a command to run

You own: `src/server/main.ts`, `src/server/prepare.ts`,
`src/ingest/scan.ts`, `src/ingest/podio.ts`, their tests
(`test/server/prepare*.test.ts`, `test/ingest/scan*.test.ts`,
`test/ingest/podio*.test.ts`), `flake.nix`, and a new `README.md`.

## What the owner asked for, in his words

> I see starting up the app and pointing it to a browser or the downloaded
> dir and it get's cracking (calling out to AI as needed).

Today `node src/server/main.ts <episode folder>` works only on a folder
where `podio prep --keep-temp kept` has already been run by hand. Make it
get cracking on a folder that holds only what was downloaded.

## Build

1. **Prepare at start.** For each part whose takes are not prepared,
   `main.ts` runs podio before it loads the episode, and prints progress to
   the terminal with the elapsed time (podio prints a line every 15 s while
   it transcribes; an hour of recording takes from 25 minutes to an hour).
   `--no-prep` skips it: the episode then loads with raw takes and no words,
   and the terminal says that no edit can be proposed without them.
2. **Do not write into the owner's recording folders, and do not rename his
   files.** The downloaded files are sometimes misnamed (`foz.mp4` is Ian's
   camera, beside `ian.wav`), and podio pairs a camera with its sound and
   picks its settings by file name. So prepare in a folder of yarpod's own
   inside the part, `<part>/yarpod/prep/`, holding links to the four files
   under the names podio expects (`josh.mp4`, `josh.wav`, `ian.mp4`,
   `ian.wav`), and run `podio prep josh.mp4 ian.mp4 --keep-temp kept`
   there. `scan.ts` then finds a part's prepared takes, transcripts,
   manifests and analysis files in `<part>/yarpod/prep/` as well as in the
   part folder itself (where a run by hand leaves them); the part folder
   wins when both exist. When the episode folder is read-only, use the same
   fallback folder the cache and the state already use.
3. A run that is interrupted leaves no half-written `_prepped.mov` that a
   later start would take for finished: check how podio writes its outputs
   (`/home/jshlyd/tech/podio/src/podio/`) and rely on that, or prepare into
   a temporary name and rename.
4. **A command.** `flake.nix` gains `packages.default` and `apps.default`: a
   `yarpod` command that runs `src/server/main.ts` with this flake's node
   and ffmpeg on its PATH, so `nix run . -- <episode folder>` works from the
   repository and `nix profile install .` puts `yarpod` on PATH. podio is
   taken from the caller's PATH; when it is missing and a part needs
   preparing, stop with a message that says where podio lives
   (`/home/jshlyd/tech/podio`, `just install`).
5. **`README.md`**, short: what yarpod is, how to start it, what an episode
   folder holds, where its state goes, the checks. For a reader who has not
   seen the design documents.

## Tests

- With a stand-in `podio` on PATH that writes the files the real one writes:
  a raw flat folder is prepared and then loads with words; a part with
  `foz.mp4` and `ian.wav` is prepared under the right names; a second start
  prepares nothing; `--no-prep` loads raw; a missing `podio` gives the
  message; an interrupted run is run again.
- Pure: `scan.ts` on listings with a `yarpod/prep/` folder.
- `nix build .` and `nix run . -- --help` work (add `--help` to `main.ts`
  if it has none). Do not run the real `podio prep`; it takes too long.

Budget: 35 minutes.

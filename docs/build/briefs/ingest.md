# Brief: ingest (an episode folder to an Episode)

You own: `src/ingest/**` and `test/ingest/**`.

Build everything `docs/design/modules.md` lists under ingest, for the folder
layout it describes.

## Shape

- `scan.ts`, pure over a directory listing: which parts there are (flat, or
  `pt1`, `pt2`, ... in order), and in each part which file is which host's
  camera, raw sound, prepped take, transcript, manifest and analysis, and
  which are screen shares. The second host's files are named `ian` or `foz`;
  both mean Ian. Exact duplicate files (same size and same first and last
  megabyte) count once. A part without both hosts is an error that names the
  part and the missing host.
- `probe.ts`: `ffprobe` JSON to `Media`, with a deadline. `frames` is the
  picture's frame count at 24 fps; a picture that is not 24 fps constant is
  an error that names the file.
- `podio.ts`: read `kept/<host>/<host>_transcript.json` and
  `<host>_manifest.json` into `Word[]` and `Bleep[]` on the part clock.
  podio's times are on its cleaned-audio clock; in the `.mov` the sound is
  later by the take's audio delay, a whole number of frames recorded in
  `kept/<host>/audio_analysis.toml` (see `docs/research/03-podio.md` and
  podio's source at `/home/jshlyd/tech/podio/src/podio/` for the field).
  Add `delay / 24` seconds to every time. Also a `runPodioPrep` that starts
  `podio prep <cameras> --keep-temp kept` in a part folder with a deadline
  and reports progress lines; do not call it in tests.
- `claps.ts`: clapperboard claps in Josh's sound, as frames. The method that
  worked is in `docs/research/13-show-anatomy.md`, section 1: 5 ms windows,
  broadband energy against its surroundings; the five real claps scored
  -11.7 to -13.0 dB and the next candidate -22.2 dB.
- `shares.ts`: for each screen share, the ranges where it is not black
  (`ffmpeg` `blackdetect`).
- `peaks.ts`: `peaksOf`.
- `turns.ts`, pure: `turnsOf`. A turn ends when the other host starts a
  stretch of speech and this one has stopped; short interjections while the
  other keeps talking become their own one-word turns and do not split the
  longer turn.
- `episode.ts`: `loadEpisode`: assemble the `Episode` (part offsets and
  lengths on the source clock, the show's assets from the library), cache it
  as JSON in `<dir>/yarpod/episode.json` keyed on the paths, sizes and
  modification times it was made from. When `<dir>` is read-only, cache
  under `$XDG_CACHE_HOME/yarpod/` instead.
- `main.ts`: `node src/ingest/main.ts <folder>` prints a summary: parts,
  takes, lengths as timecode, words per host, claps, share activity.
- `index.ts`: the exports in `docs/design/modules.md`.

Until core's `parseEpisode` exists, validate the cached JSON yourself in
`episode.ts`.

## Tests

- Pure tests for `scan.ts` (flat, two parts, `foz`, duplicates, a missing
  host) and `turns.ts` (property: every word appears in exactly one turn,
  turns are in time order per host).
- On real media, skipped with a message when absent:
  - `~/.cache/yarpod/research/ep29-prep/`: one part, both takes are the
    `_prepped.mov`, word counts match the transcript files, claps within 2
    frames of 14.660, 543.634, 2173.576 and 3561.025 s and no others, a
    second `loadEpisode` comes from the cache.
  - `/home/jshlyd/sbox/yellingatrobots/ep30/pt1/` as a one-part episode:
    takes are the raw `.mp4` (no words), a clap within 2 frames of 58.839 s,
    `screenshare2` active from 728.000 s and `screenshare1` from 883.125 s
    (within 2 frames).
  - `/home/jshlyd/sbox/yellingatrobots/ep30/` as a whole: the error for
    `pt2` names Ian as missing.

Report the wall time of a cold `loadEpisode` on ep29.

Budget: 40 minutes.

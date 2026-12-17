## Done

- **Not working end to end on this branch:** `yarpod <raw folder>` prepares, then stops with exit 1, because `loadEpisode` does not read the prep folders. The fix is two lines in `src/ingest/episode.ts`, outside my paths (see Contract).
- **Prepare at start** (`main.ts`, `prepare.ts`): podio runs per unprepared part before loading, and its lines print with elapsed time. `--no-prep` and `--help` are new.
- **Prep folder** (`podio.ts`): `<part>/yarpod/prep/` holds links `josh.mp4`, `josh.wav`, `ian.mp4`, `ian.wav` (plus `audio.toml` when the part has one, which the brief did not ask for). Nothing is written beside the recording.
- **Interrupted runs**: podio writes `.NAME_prepped.mov` and renames it last (`ffmpeg.whole`), so I rely on that. Only takes without a `_prepped.mov` go to podio, so a part with one finished take gets `podio prep ian.mp4 …` rather than both.
- **`scan.ts`**: reads prepared takes from `yarpod/prep/` and from a prep folder outside a read-only episode folder. The part folder wins a whole take at a time.
- **Missing podio**: stops before touching anything, naming `/home/jshlyd/tech/podio` and `just install`.
- **`flake.nix`**: `packages.default` and `apps.default`. **`README.md`** is written.

## Evidence

- `nix develop -c pnpm check`: `Test Files 42 passed (42)`, `Tests 367 passed | 5 skipped (372)`.
- The stand-in-podio tests cover every case the brief lists, plus by-hand parts, the read-only folder and podio failing.
- Three deliberately broken versions each made tests fail; a fourth showed a redundant guard in `scan.ts`, which I removed.
- `nix build .` succeeds; `nix run . -- --help` prints usage, exit 0.
- Real media (links to `ep30/pt1`: `foz.mp4` beside `ian.wav`, with a stand-in podio muxing the real files):
  - As committed: prepared under `ian.mp4 -> foz.mp4`, then exit 1 with "loadEpisode does not read yarpod's prep folders".
  - With the two-line change applied temporarily, then restored: the second start prepared nothing and served episode 30. It had 24938 frames, a clap at frame 1412, two shares, and both takes from `yarpod/prep/*_prepped.mov` with words; `/api/turns` returned them.

## Contract

- **`src/ingest/episode.ts`** makes the listing, not `scan.ts`. `podio.ts` exports `listEpisode` (the same listing plus prep folders). The hookup is to import it and replace `listFolder(folder)` with `listEpisode(folder)` in `loadEpisode`.
- **Read-only fallback**: the cache and the state use different folders. I used the cache one (`$XDG_CACHE_HOME/yarpod/<name>-<hash>/prep/<part>/`), because ingest can find it unaided. Prepared takes there are lost if the cache is cleared.
- **`runPodioPrep`** changed signature to `(episodeDir, options)`. It had no callers, and `index.ts` exports nothing else I could use.
- **`test/server/main.test.ts`** pins the shape `parseArguments` returns, so `--no-prep` and `--help` are parsed by a new `parseCommand` around it.
- `docs/design/modules.md` does not mention `yarpod/prep/`.

## Not done

- "Prepared, then loads with words" and "`--no-prep` loads raw" are tested through `listEpisode`, `scan`, `readPodio` and `parseCommand`, not through `loadEpisode` or `main()`.
- Real `podio prep` was not run, as instructed; the six-hour deadline per part is my guess.
- `nix profile install .` was not run.
- A take prepared by hand without `--keep-temp` counts as prepared and loads without words; the terminal says so.

## Commits

```
af9b531 Prepare: a property test on scan, a test for a missing output
8b37b38 Prepare the audio at start, and a yarpod command
```

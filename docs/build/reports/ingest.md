## Done

`src/ingest/**` is built as the brief describes and committed, but `pnpm check` does not pass on the final commit, for two reasons outside my paths (see Contract).

- `scan.ts`, `probe.ts`, `podio.ts`, `claps.ts`, `shares.ts`, `peaks.ts`, `turns.ts`, `episode.ts`, `main.ts` and `index.ts` exist as the brief describes. I added `run.ts` for the argument-array and deadline runner.
- `runPodioPrep` is written but has never been run.
- Tests cover the pure pieces, the runner, the cache, and real media through folders of symlinks. The media folders were not written to.

## Evidence

- `nix develop -c pnpm check`: typecheck and lint pass, then `prettier --check .` fails on `docs/build/briefs/_common.md` and `docs/build/briefs/core.md`, so the tests never run. The same failure is there on `first-pass`.
- Run separately: `pnpm typecheck` clean, `pnpm lint` exit 0, `prettier --check src test` clean, `pnpm test` gives `Test Files 8 passed (8)`, `Tests 58 passed (58)`, 30.9 s.
- **ep29:** one part, both takes are the `_prepped.mov`, 85941 frames. Josh has 6036 words and 55 bleeps, Ian 4894 and 39, matching podio's files. Claps at 00:14:16, 09:03:15, 36:13:14 and 59:21:01, and no others. The second load returned an edit I made to the cached file.
- **Cold `loadEpisode` on ep29:** 1.9 s in the test, 2.8 s through `main.ts`, both with the OS file cache warm.
- **ep30/pt1:** raw `.mp4` takes (`foz.mp4` for Ian), no words, clap at 00:58:20. `screenshare2` is active from frame 17472 (728.000 s) and `screenshare1` from 21195 (883.125 s). 15.9 s cold.
- **ep30 whole:** `pt2 is missing Ian: no camera file (ian.mp4 or foz.mp4) in pt2`.
- Breaking the delay, the interjection rule and the clap threshold on purpose failed six tests; restored afterwards.

## Contract

- **Format check:** the two brief files above fail prettier and I may not edit them.
- **`test/core/time.test.ts` fails intermittently:** it failed once in about eight runs, with `overlaps({345591,345591}, {0,345592})` true while `intersect` gives null. `overlaps` in the frozen `time.ts` counts an empty range.
- **Show assets are not 24 fps:** `opening_sequence.mp4` and `closing_credits.mp4` are 24000/1001. I probe library assets without the 24 fps demand; `frames` is the picture's own count (528 and 295).
- **Claps are on the raw sound's clock,** which is what the brief's times require. In a prepped take Josh's sound is 4 frames later, so a clap frame is about 4 frames ahead of the prepped sound. Decide whether ingest should add the delay.
- **`Episode.number`** has no stated source. I read it from the nearest folder named `ep<N>`; no such folder is an error.
- **A flat episode's part id** is `pt1`.
- **`index.ts`** also exports `runPodioPrep` and `ScanError`, which `modules.md` does not list.

## Not done

- The `$XDG_CACHE_HOME` fallback is tested on the cache functions with a read-only folder, not through `loadEpisode`.
- No real two-part episode loads, so part offsets across parts are covered only by pure tests.
- `peaksOf` ran only on prepped takes.
- The turn thresholds (an interjection is at most 3 words; the holder resumes within 2 s) are my guesses.
- Screen-share scanning decodes the whole file, about 16 s for pt1. The hour-long shares in pt2 will take minutes.
- I ran `main.ts` once directly on the real `ep30` folder. It stopped at the scan error and wrote nothing.

## Commits

```
62bba14 Ingest: an episode folder to an Episode
```

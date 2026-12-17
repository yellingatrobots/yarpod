## Done

- **`GET /api/without/:decisionId`** and its two chunk routes work as `api.md` states. The timeline is derived once per revision and decision in `src/server/without.ts`; four are kept, all of the current revision. Chunks go through the show's own `chunk` code and cache dir. Unknown id is 404; an invalid remainder is 422.
- **`GET /api/peaks/fine?start=S&end=E`** works: `finePeaksOf(episode, window)` in ingest decodes only the window, across parts, with a 15 s deadline. A window over 2880 frames as asked, a reversed one, or a missing or non-whole bound is 400.
- **Seek fix, found on the way:** ffmpeg's input seek is not exact on AAC (raw takes). It starts up to 1024 samples late, and `-ss 0` drops the first packet. Windows are now cut by timestamp (`-copyts` + `atrim`), which measured lag 0 on PCM and AAC.
- **Router:** `route` sat exactly at its ceiling of 49. A structural commit first took it to 44; it is now 47.

## Evidence

- `nix develop -c pnpm check` on the final tree: `Test Files 70 passed (70)`, `Tests 697 passed | 6 skipped (703)`. Baseline was 676 passed, 6 skipped.
- All new tests were seen failing before the code existed, and again under eight deliberate breaks (no decode margin, values shifted, part end ignored, cache kept across revisions, parse skipped, no eviction, chunk routes rendering the show itself, no window limit).
- ep29, one minute from frame 28800: fine and coarse peaks are exactly equal for both hosts.
- ep29, 20 s window, both hosts: **64 ms**.
- ep30/pt1 raw AAC, one-off run, not committed: aligned, exact at the file start; elsewhere up to 65 of 240 coarse peaks differ, worst by 0.021.

## Contract

- `FinePeaks` is not in `src/core/types.ts`. It lives in `src/ingest/peaks.ts`; the server imports it type-only, and the UI will have to restate it.
- `docs/design/modules.md` does not list `finePeaksOf(episode, window: Range): Promise<FinePeaks>`.
- `api.md` does not say whether the 2880 limit applies before or after the window is cut down to the episode. I applied it before.
- `.oxlintrc.json` could drop `src/server/app.ts` from 49 to 47. It is outside my paths, so I left it.

## Not done

- No run of the real server with the real renderer on the new routes: starting an episode with no decisions triggers the proposer, a model call. The joining of the modules is covered by the type check only.
- Exact fine/coarse agreement does not hold for AAC takes, only to within a few hundredths. I believe the cause is decoder state after a seek, but did not confirm it.
- Fine peaks assume the sound stream starts at the file's time 0 and is 48 kHz, as every measured take is.
- Fine peaks are neither cached nor limited in concurrency: each request starts one ffmpeg per host per part touched.

## For review

- `stretchArgs` in `src/ingest/run.ts`: the seek workaround, verified on ffmpeg 9.0.2 only.
- The coarse `peaksOf` and the renderer were not checked for the same seek error; the renderer is outside my paths and worth a look.
- Eviction in `without.ts` is oldest-first, not least-recently-used.

## Commits

```
07fac77 server: the show without one decision, and fine peaks
ed24cf2 ingest: fine peaks, eight loudness values a frame for a window
8b612c2 server: take the request line apart outside the router
```

Files changed:
- `src/ingest/{index,peaks,run}.ts`
- `src/server/{app,deps,without}.ts`
- `test/ingest/fine-peaks.test.ts`
- `test/server/{helpers,fine-peaks.test,without.test,without.property.test}.ts`

## Done

All four parts are built and tested; `nix develop -c pnpm check` passes on `2e2b30b`.

- **Stop** keeps the offset the slot's voice-over had; the new recording plays whole, not finalized.
- **Finalize** (`POST /api/slots/:id/voice-over/finalize`, job kind `finalize`) links `NAME.wav` to `NAME_final.wav` (copy when a link fails) after clearing files an earlier run left. It runs `podio prep NAME_final.wav --rig josh --keep-temp <folder>/kept` with a 20-minute deadline, counts the manifest's spans and measures the result. It places the result only when the slot still holds the same `recorded`, with `range` and `offset` as they are then. It writes the `voice-over-finalized` line.
- **Render** answers 409 naming each decision, for example `the segment "The Tax Audit!", the closing`.
- **Peaks**: `filePeaksOf` in `src/ingest/peaks.ts`; `GET /api/peaks/file` through new `src/server/file-peaks.ts`.

## Evidence

- `pnpm check`: `Test Files 80 passed (80)`, `Tests 802 passed | 6 skipped (808)`. Before the work: 783 passed, 6 skipped. The complexity limit of `src/server/app.ts` is unchanged at 47.
- Real podio, 4 s of ep29 `josh.wav` in a `mktemp -d` folder: recording 192000 samples, finalized 192000, 96 frames, about 7 s. By hand on 6 s: 288000 = 288000, 0 spans, and the manifest is written even with no bleeps.
- 29 deliberate breaks, each run against its test file and restored; every one failed the expected test. Examples:
  - Stop returns the whole voice-over: the offset test fails.
  - `--keep-temp` dropped, or the first name prepped: the argument-array assertion fails.
  - Leftovers not removed: the second-finalize test fails.
  - `recorded` check removed or inverted: the replaced and removed tests fail (`expected 'done' to be 'failed'`).
  - Render guard off, or judged by decisions instead of sounds: the render test fails.
  - Keeping ignores the file's stamp: `length 12 but got 48`.
  - Level halved: `expected 0.25…`.
  - Real podio given a truncated second file: `expected 99980 to be 192000`.

## Contract

- No fault found in the frozen files.
- 409s that `api.md` does not list: a `recorded` not named `NAME_prepped.wav` (the brief asks for it), and a microphone file already being finalized for another slot.
- `GET /api/peaks/file` answers 404 when a file on the timeline is missing on disk, and 400 without `path`.
- Peak values are rounded to thousandths.
- `bleepsOfManifest` is now exported from `src/ingest/index.ts`.
- `src/ui/api.ts` does not list the `finalize` job kind; the interface worker must add it.

## Not done

- A finalize that is running when the server closes is not cancelled; podio runs to its end or its deadline.
- The slot lock for finalize is in memory only.

## For review

- `6288e8f` has a checkpoint message; I did not amend it because history was not to be rewritten. Squash the two commits at the join.
- I read "one measurement of a file at a time" both ways: requests for one file join, and files are measured one after another. At most 64 files are kept.
- The stand-in podio refuses to start over files of an earlier run, which the real podio does not. That is how the test sees that the leftovers were cleared.
- A finalize run again after `finalized` was set back to null deletes the old `NAME_final_prepped.wav` before podio rewrites it.

## Commits

```
2e2b30b Finalize: a podio result of another length fails the job
6288e8f checkpoint: finalize, the render's refusal, a file's peaks
```

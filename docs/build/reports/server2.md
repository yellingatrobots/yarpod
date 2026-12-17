## Done

- All routes of `api.md` from "The starting point" to the end, plus `GET /api/jobs`, are in `src/server/app.ts`.
- **Start-up fails on this branch**, as the brief specifies: `src/assist/index.ts` does not export `setupFor`/`enhance` yet. It starts once assist2 is joined.
- Jobs of every kind go through one registry (`jobs.ts`), reported on `/api/events` and listed by `/api/jobs`.
- A proposer run is kept as `<state>/proposals/<n>.json` and logged in `events.jsonl` with its note, whether it worked or failed.
- Applying a proposal carries each filled slot to the nearest free segment, and the closing's to the closing.
- First open starts one starting-point job and applies it; `--no-propose` turns that off. If the owner edits meanwhile, the proposal is kept unapplied (`applied: false`).
- A finished video is filed, probed and set as the slot's video in a new revision; its still is filed once per run.
- Ledger is `<state>/ledger.jsonl`, scratch is `<state>/generated/<kind>-XXXXXX/`.
- `podio master <mov> --out <stem>_mastered.mp4` (its default name, per `--help`), 30-minute deadline.
- `deps.ts` imports the modules plainly.

## Evidence

- `nix develop -c pnpm check`: exit 0, `Test Files 35 passed (35)`, `Tests 325 passed | 2 skipped (327)`; baseline was 303 passed, 2 skipped.
- Every test the brief lists is in `test/server/starting-point.test.ts` and `generation.test.ts`. The ceiling test runs the real ledger over a counting Comfy stand-in: job failed with "Nothing was sent.", 0 client calls.
- Mutation: with link resolution removed, the `/api/file` test fails (`expected 200 to be 403` on the `..` path).
- By hand on ep29, `--no-open --no-propose --port 4975`:
  - `main.ts` exits 1: "…does not export a function named setupFor…".
  - Through the exported `serve()` with stand-ins for those two only:
    - `/api/models` 200, 19 models
    - `/api/ledger` `{"creditsPerUsd":211,"ceilingCredits":6330,"reservedCredits":0}`
    - `/api/proposals` `[{"n":1,"note":"","runner":"codex","createdAt":"2026-12-16T22:12:50.317Z","frames":79732,"cuts":5,"segments":5}]`
  - The state folder's entries were unchanged afterwards.

## Contract

- `generate/index.ts` `openGenerator` fixes the ledger at `<episode>/yarpod/credits.jsonl`, so I composed generation from its other exports (`generation.ts`), still through its `Jobs` limits.
- generate does not export `SEED_MAX` or `episodeDir`, so both are restated; a test compares the folder with real `fileVideo`.
- `VideoModel` has no output or audio field, so `ModelView.output` is read from `generate/catalogue.json`.
- ingest does not export `probe`, so `src/server/probe.ts` restates it for videos.
- `api.md` has no shape for a still alternate or bake-off model that broke; I added `{ failed: string }`.
- Proposals saved by `assist/main.ts` carry no note or date: note reads `""`, `createdAt` is the file's mtime.
- The render result keeps `path` and `revision` beside `mov` so the first interface still works.

## Not done

- `setupFor`/`enhance` are unverified against real code.
- `podio master` was not run on real media, only a stand-in program; `ffprobe` parsing has no test.
- Bake-off videos stay in `<state>/generated/` unfiled; no route picks one.
- `/api/file` serves pictures and videos only (stricter than `api.md`) and has no Range support.
- A still is filed again after a restart (`_2`).
- Setup and Enhance logs are discarded.
- Bake-off `seconds` is elapsed wall time: my reading.

## For review

- `test/server/main.test.ts`: the `loadModules` test is replaced by one for `loadSetupAndEnhance`, since by-path loading is gone.
- The stand-in parser in `test/server/helpers.ts` now accepts segments and closings.
- `carrySlots` in `proposals.ts`: a filled slot with no free segment stays as its old decision.

## Commits

```
ae1eccb server: the starting point, setups, Enhance, generation, files and the master
```

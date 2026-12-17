## Done

`src/generate/**` with tests; `pnpm check` green on the final commit.

- **`stills.ts`**: `generateStills` puts the owner's prompt in the show's scaffold per kind with satire framing, three alternates by default, each its own `codex exec -s read-only`. Each alternate ends as image, refused (Codex's words) or failed, independently.
- **`routes.ts`**: Codex first; five Comfy image routes listed with gates, and choosing one is an error.
- **`catalogue.ts` / `catalogue.json`**: the 19 models, parsed into types; gate kind, sentence and source; `priceOf`, `buildGraph`.
- **`comfy.ts`**: the client and key loading; the key is struck out of every error.
- **`video.ts`**: `generateVideo` gives accepted or refused (stage and words); past its deadline the job is cancelled and a `DeadlineError` raised.
- **`ledger.ts`**: 211 credits per dollar, $30 ceiling, JSONL in `<episode>/yarpod/credits.jsonl`; a reservation that would pass the ceiling is refused before anything is sent.
- **`jobs.ts`**: queued, running, done, failed, refused, with a listener; 5 videos and 2 still sets at once.
- **`bakeoff.ts`**: reserves the whole set, uploads once, one job per model through the same `animate` as a single video.
- **`filing.ts`**: `GFX` and `BUMPERS`, never overwriting (`_2`, `_3`).
- **`index.ts`**: `openGenerator({ episodeDir })` gives `models()`, `startStills`, `startVideo`, `startBakeoff`.

## Evidence

- `nix develop -c pnpm check`: `Test Files 24 passed (24)`, `Tests 258 passed (258)`; 95 of them in `test/generate`.
- Three deliberate breaks (ceiling comparison, cancel call, refusal branch) each turned the matching tests red, then were restored.
- Real Codex, 3 generations (the limit): one alone in 50 s, then two at once in 53 s. All three came back as images, 1672x941 PNG, about 2 MB each.
- I looked at all three: boardroom, Capitol in the window, a giant suited hand lowering the CEO by his leather jacket into the chair. Files: `/tmp/yarpod-real-still-8LBR0o/`, `/tmp/yarpod-real-still-A4NsqV/`.
- Nothing was submitted to Comfy.

## Contract

- `tsconfig.json` has no `resolveJsonModule`, so `catalogue.json` is read with `readFileSync` at load.
- `docs/design/modules.md` has no `generate` section; `index.ts` defines the interface.
- `src/ingest/index.ts` does not export its program runner, so `src/generate/run.ts` is a second one, which also returns the exit code.

## Not done

- **Codex refusal texts are not recorded ones.** No real run refused, so `isRefusal` is tested on wording I wrote from memory. The video side uses the one real Seedance refusal from the bake-off output.
- **Refusal versus failure is a keyword match.** A refusal it misses is reported as a failure with the same words; a submit-time miss also releases the credits.
- **The Comfy client has not touched the network in this form.** Only its submit and cancel error paths ran, against a fake `fetch`; upload, status, outputs and download are unexercised.
- **Live graph check not ported.** The prototype's check of graphs and price constants against `/api/object_info` before submission is missing.
- **Reservations are never trued up to actual cost.** A finished or execution-refused job keeps its guard estimate, so the meter can overstate spend.
- **Smaller gaps**:
  - No `ffprobe` check of a downloaded video.
  - No cover or thumbnail finishing (resize, JPEG under 2 MB, archive of the old file).
  - No `codex exec resume` for corrections.
  - Jobs cannot be cancelled by the owner and do not survive a restart.
- **Assumptions to confirm**: `closing` uses the bumper seed scaffold; Krea 2 and Ideogram V4 gates are `unknown` because their terms were not read.
- 1672x941 is Codex's native size, not exactly 16:9.
- No review by the other model family.

## Commits

```
910d786 generate: one Generator per episode for the server, with a test
87e47a2 generate: stills through Codex, video through Comfy, the catalogue, the ledger, jobs and the bake-off
```

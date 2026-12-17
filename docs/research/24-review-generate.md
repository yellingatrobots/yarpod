## 1. Summary

Adds Codex still generation with three parallel alternates, a 19-model Comfy Cloud catalogue, video generation and bake-offs, a persistent credit ledger, concurrent jobs and non-overwriting library filing.

`nix develop -c pnpm vitest run test/generate`: 95 tests passed across six files. No live generation tested.

## 2. Correctness and security findings

1. **Critical — `src/generate/comfy.ts:139–147,196–198`.** Redaction precedes JSON decoding. For key `abc-123`, an execution error containing JSON `"invalid token abc\u002d123"` survives redaction. Parsing restores the key, which `video.ts:143` includes in the job error.

2. **High — `src/generate/stills.ts:273–286`, `run.ts:29–31`.** Codex inherits `COMFY_CLOUD_API_KEY` through the default process environment. A child that prints the key to stderr and exits unsuccessfully exposes it verbatim in the alternate's error. Replies also reach `last.md` without filtering.

3. **High — `src/generate/ledger.ts:70–87,151–160`.** Each ledger instance reads the file once and reserves against its own cached total. Open the same episode twice with 633 credits available; both instances can reserve 560.80 credits independently. Together they authorize 1,121.60 credits. Nothing enforces exclusive ownership.

4. **High — `src/generate/comfy.ts:181–182`, `video.ts:176`.** A successful submission returning `202 {"job_id":"j"}` instead of `prompt_id` becomes a rejection and releases the reservation. An accepted, billable job can disappear from the ledger, permitting another submission beyond the ceiling.

5. **High — `src/generate/video.ts:106–139`.** Five consecutive status errors abandon a GPU-billed job without attempting cancellation. MiniMax H3 can continue beyond its 600-second budget while the ledger holds only 159.60 credits. Even successful polling can cross the deadline during sleep or a status request.

6. **High — `src/generate/video.ts:95,167`, `catalogue.json:1068–1076`.** An eight-second FLUX 3.1 job reserved immediately before 2026-12-23 UTC costs 144.84 credits. If uploaded or queued until after midnight, submission costs 217.25 credits. The price is never rechecked.

7. **Medium — `src/generate/video.ts:141`.** A failed status reporting `"blocked by content policy"` followed by a 503 fetching job details discards the original refusal. The owner receives a transport failure instead of the provider's explanation.

8. **Medium — `src/generate/filing.ts:53–57`.** Concurrent PNG and JPEG filings named `hand` can both read an empty directory and successfully create `hand.png` and `hand.jpg`. Exclusive copying protects filenames, not the promised cross-extension stem uniqueness.

## 3. Design findings

- **`src/generate/index.ts:86`** — The exported generator uses `credits.jsonl`; the actual server integration uses `ledger.jsonl` (`src/server/generation.ts:114`). Switching entry points resets the apparent episode spend.
- **`src/generate/catalogue.ts:239–273`** — Parsing discards resolution and audio metadata required by the picker. The server consequently reparses private catalogue JSON, duplicating validation and coupling modules to its storage format.
- **`src/generate/jobs.ts:49,71,110`** — Completed jobs retain their work closures indefinitely. Every scheduling pass scans the entire history, increasing memory and scheduling costs throughout a session.

## 4. Verdict

**Rework.** The credit ceiling and API-key confidentiality guarantees both have concrete failure paths.

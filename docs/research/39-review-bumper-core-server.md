## 1. Summary of changes

- **Core — behavioral:** Adds voice-over In, Out, offset and finalized media. Migrates old recordings on read, validates both files, and derives playback from the selected file and range.
- **Core — structural:** Adds sound roles, decision IDs and shared voice-over helpers.
- **Server — behavioral:** Preserves the offset on rerecording, runs Finalize through podio, records its outcome, rejects obsolete results and blocks rendering for audible unfinalized recordings.
- **Ingest/server — behavioral:** Measures, caches and serves per-frame peaks for non-host timeline files.
- **Tests — structural:** Updates fixtures and adds property, HTTP, concurrency, failure-recovery and real-media tests.

## 2. Correctness and security findings

1. **High — `src/server/voice.ts:298–300`.** Finalize deletes existing output files and the entire matching manifest directory before running podio. Two slots can share a recording. Finalize the first, then finalize the second and let podio fail. The first slot still claims to be finalized, but its file is gone or incomplete. Preview and rendering can fail. **Likelihood: low**, but shared recordings are explicitly supported.

2. **High — `src/server/app.ts:1140–1167`, `src/server/voice.ts:298–305`.** Confinement checks the prepared recording, not the derived raw file or output directories. For example, a `kept` symlink pointing outside the episode lets Finalize recursively delete the matching directory there. **Likelihood: very low** on this machine; the cost is unrelated data loss.

3. **High — `src/server/app.ts:1169,1612–1615`, `src/server/main.ts:185`.** Closing the application does not stop a running Finalize or prevent its later commit. A programmatic server restart can release the episode lock, accept new edits, then have the old job overwrite them using its previous revision. **Likelihood: very low**; requires closing the server without terminating its process.

4. **Medium — `src/core/parse.ts:445–451`, `src/server/voice.ts:140`.** A decisions request can set `finalized` to `recorded` itself. It passes validation and the render guard without podio ever bleeping it. **Likelihood: low**; requires a malformed client request or manually edited state. Cost: uncensored published audio.

## 3. Design and convention findings

- **`src/server/file-peaks.ts:78–88` — Design: bound external growth.** The 64-entry cache does not bound queued measurements. Evicting pending entries also permits duplicate work. Large request bursts leave unnecessary decoding queued.
- **`src/server/app.ts:1156–1162` — Always: fail loudly.** Every `stat` failure becomes “file is gone,” including permission and I/O errors. The owner receives the wrong recovery instruction.
- **`test/server/finalize-podio.test.ts:21–26` — Always: never mask failures.** Any failed version check skips the integration test as though podio were absent. A broken installation or timeout escapes detection.
- **`src/server/app.ts:25` — Module interface rule (`docs/design/modules.md:8`).** Imports `core/voice.ts` directly despite its public export. This couples the server to core’s internal file layout.

## 4. Health impact

**Opinion:** Playback rules are easier to change and verify. Finalize makes filesystem ownership and job lifetime harder to reason about because recording identity, output ownership and cleanup are inferred from filenames.

**Verified:** `nix develop -c pnpm vitest run test/core test/server test/ingest` — 456 passed across 44 files.

## 5. Verdict

**Rework.** Finalize must not destroy existing media or write through unconfined paths, even when preparation fails.

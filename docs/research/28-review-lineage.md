## 1. Summary

Remaps editor shortcuts, files covers at native dimensions, persists art prompts in a non-timeline decision, preserves them across proposal application, and records generation and filing outcomes in `events.jsonl`.

Authorized tests: 396 passed, 6 skipped, 1 failed. The failure was a PNG byte-preservation test added to the working tree after the reviewed commit.

## 2. Correctness and security findings

1. **High — `src/server/app.ts:601–602,672,822,863`; `src/server/lineage.ts:39`.** Prompts and errors enter the log verbatim. Paste the configured Comfy key into a prompt, or have Enhance’s subprocess report it on stderr (`src/assist/runners.ts:55`). Both bypass generation’s redaction and permanently expose the key.

2. **High — `src/server/app.ts:565`; `src/server/store.ts:166,174`.** A valid 600 KiB `coverPrompt` produces a change exceeding Node 24’s 512 KiB write limit. A concurrent generation completion can append between writes. Both operations succeed, but the corrupted JSONL prevents Learn from reading the episode.

3. **High — `src/core/parse.ts:491`.** A previously valid saved cut with ID `art` now fails parsing. Without migration, the server refuses to open that episode.

4. **High — `src/ui/art.ts:165–166`.** Start Enhance in one tab, then save a newer prompt in another. Once the first tab receives that revision, its delayed Enhance response overwrites the newer prompt using the latest revision. The edit is silently lost.

5. **Medium — `src/server/app.ts:514–518`.** Save a cover prompt while the first-open proposer runs. The revision advances, automatic application fails its revision check, and the episode retains the unedited recording despite no editorial change.

6. **Medium — `src/server/app.ts:750,758,806`.** Filing a chosen still records its library destination only in memory. A collision producing `GFX/foo_2.png` leaves no permanent mapping to its candidate. If filing fails after video placement, the video event also loses its credits and structured file path.

7. **Medium — `src/server/app.ts:851–865`.** One unprobeable bake-off video discards every model’s results from the event, including successful files and refusals. The failure line does not even identify the requested models.

8. **Medium — `src/ui/art.ts:186–187`.** Double-click Generate while a prompt save is pending. Both handlers await the save before marking generation pending, starting two three-image jobs.

## 3. Design findings

- `src/server/lineage.ts:9`: Arbitrary event names and fields prevent compile-time enforcement of the documented lineage schema.
- `src/server/app.ts:672`; `src/generate/stills.ts:370`: Recording only the owner’s text omits the actual scaffold sent to Codex. Changing that scaffold prevents historical prompt reconstruction.
- `src/server/generation.ts:194–203`: Bake-off adaptation discards per-model credits, preventing the cost accounting required by ADR 0004.

## 4. Verdict

**Rework.** Secret exposure, corruptible lineage, and silent prompt loss violate the central persistence guarantees.

## Done

All eight fixes, each reproduced as a failing test first and committed separately on `fp/lineage2`.

1. **No key in the log.** The store strikes the Comfy key out of every string and field name of every line, `change` lines included, at the one place lines are written.
2. **Lines never interleave.** Store writes queue in the order asked; a failed write does not block the next.
3. **`still-filed`** `{ slot, still, file }` is written when a slot's chosen still goes to the library, with `error` in place of `file` on failure.
4. **Bake-off.** `models` is in the line on success and failure. A video that cannot be measured becomes that model's `failed` (file named); the job now ends `done`, not `failed`.
5. **One click, one job.** The Art panel marks the part from the click, before the prompt save.
6. **`sent`** is on every `stills` line, from generate's own `scaffold`.
7. **`LogLine`** is a union with one member per type; `Store.record` takes nothing else.
8. **First starting point** is applied when only the art decision differs from the decisions the job started from; the art decision is kept.

Left alone: findings 3 and 4, and design finding 3 (per-model bake-off credits).

## Evidence

- `nix develop -c pnpm check` on final commit `1cbd355`: `Test Files 65 passed (65)`, `Tests 653 passed | 6 skipped (659)`. Baseline was 638 passed, 6 skipped.
- Each of the eight commits passed the full `pnpm check`, run on a `git archive` copy of that commit.
- Red first:
  - Item 1: the key appeared in all four written lines.
  - Item 2: with three lines over 1 MB, one came back 302,941 characters long.
  - Item 5: the extracted helper with the old ordering failed the two-click test.
  - Item 7: six unused `@ts-expect-error` directives before the union existed.
  - Item 6: checked by breaking it — `sent` is compared with what a stand-in Codex is actually handed.
- `.oxlintrc.json` is untouched.
- No run on real media and no model calls.

## Contract

- `src/generate/index.ts` does not export `redactorOf`, `redactValue` or `apiKeyIfAny`. The server imports them from `../generate/redact.ts` and `../generate/comfy.ts` directly.
- `docs/design/api.md`, `POST /api/bakeoff` (outside my section): the result shape omits `failed?: string`, which the server sends.
- "The starting point" in `api.md` does not mention the new first-open rule; that section is also outside mine.

## Not done

- **A pasted key still lands in `decisions.json`.** Only the log is redacted, so the log's `change` line and the stored decision then differ. Should `decisions.json` be redacted too?
- **Item 5 is not checked in a browser.** The tests cover the extracted `startStillsOnce`; its wiring into the click handler is only type-checked.
- **`main.ts` key wiring has no test.** No test calls `serve`; only the types check it.
- **The key is found as written or JSON-escaped only.** Percent- or base64-encoded forms pass, as in generate's redactor.
- **Item 8 compares content, not history.** A timeline edit made and then undone while the proposer runs counts as no change, so the proposal is applied.
- **A `still-filed` log failure reads oddly.** The job message becomes "its still was not filed: the still is filed at …, but the event log could not be written".
- **A crash mid-append can still leave a torn last line.**

## Commits

```
1cbd355 The first starting point is applied over art prompts written meanwhile
9324102 The lines of the event log are one type
57d6603 A stills line carries the prompt as it was sent
366c41b Art panel: one click on Generate starts one stills job
e414a67 A bake-off's line says which models were asked for, and keeps what it has
9aa245d A chosen still that is filed has a line in the event log
77a1323 The store writes its lines one after another
e5c689e The Comfy key is struck out of every line of the event log
```

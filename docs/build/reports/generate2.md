## Done

Findings 1–5 of `docs/research/24-review-generate.md` are fixed, each reproduced as a failing test first (20 new tests failed before the fixes).

1. **Key never leaves.** New `src/generate/redact.ts` finds the key raw and as JSON writes it (`\uXXXX` in either case, short escapes, and re-escaped any number of times). The client redacts response text before cutting or quoting it, decoded values after `JSON.parse`, and every error through one guard per method. The guard throws a new error, so no `cause` passes through.
2. **Codex.** The child environment has `COMFY_CLOUD_API_KEY` removed. Reply, stderr, thread id and errors are redacted with the key from the environment or the sops file.
3. **Ledger.** `openLedger` takes `<path>.lock` and re-reads the file under it before every reserve and release.
4. **Reservation.** `submit` throws `ComfyRejection` only for 400, 401, 402, 403, 404, 405, 413, 415, 422 and 429. Anything else keeps the reservation; the error says a job may be running and quotes what came back.
5. **Abandoned job.** Five failed status checks now send a cancel, and both that error and the deadline error say whether it was taken. Waits are clipped to the remaining deadline, which is checked before and after each wait.

## Evidence

- `nix develop -c pnpm check`: `Test Files 53 passed (53)`, `Tests 515 passed | 6 skipped (521)`. I added no skips.
- `pnpm vitest run test/generate`: 120 passed (95 before).
- Redaction property: 300 runs of generated keys × embeddings through all seven client methods, plus 100 runs for network errors. With the redactor deliberately reduced to plain `replaceAll(key)`, the properties failed; restored afterwards.
- Ledger across processes: four node processes, 40 attempts each, ceiling 100. Before the fix 160 reservations got through; after, exactly 100 with unique ids.
- Nothing was submitted to Comfy and no model was called.

## Contract

- No frozen file needed changing.
- New `StillsOptions.environment` and `openLedger`'s `lockWaitMs` are optional; existing callers are unaffected.
- `Ledger.totalCredits` is as of this holder's last reserve or release, so the server's ledger view can lag a second holder.
- `src/server/generation.ts` builds its own jobs, so redaction is done at the sources (client, stills) and not in `Jobs`.

## Not done

- Findings 6, 7, 8 and the three design findings are untouched.
- Redaction does not look for percent-encoded or base64 forms of the key.
- Codex's read-only sandbox can still read the sops secrets file; only its output is redacted.
- A status request already in flight can run past the deadline, by up to the client's 60 s request limit.

For review:
- **Stale lock.** A lock held longer than 5 s is an error naming the file and is never taken over. A process killed inside the millisecond critical section leaves a lock that must be deleted by hand.
- **Refusal allowlist.** A 409 or 408 at submission now keeps the reservation. This list is my choice, not the brief's.
- **Cancel at the deadline.** After the last wait the job is cancelled without a final status check, as the brief words it. A job that finished in the last 5 s is reported as a deadline error.
- **Short keys.** `makeComfyClient` throws for a key that is a substring of `<redacted>`.

## Commits

`git log --oneline first-pass..HEAD` shows only this brief's commit:

```
b7e6360 generate: the key stays in, the ledger is shared, an abandoned job is cancelled
```

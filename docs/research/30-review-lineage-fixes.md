## 1. Earlier findings

- **1 — Partly closed.** Central redaction covers every event, but key lookup can fail open.
- **2 — Closed.** The store serializes concurrent changes and recorded events, regardless of length.
- **5 — Closed.** First-open application tolerates art-only changes and preserves the prompts.
- **6 — Partly closed.** `still-filed` records the destination, but filing failure still loses the placed video's structured path and credits (`src/server/app.ts:797,845–862`).
- **7 — Closed.** Requested models survive failure; probe errors affect only their own entries.
- **8 — Closed.** Generate marks the part pending before awaiting the save.
- **Design 1 — Partly closed.** `record` requires `LogLine`, but `append(line: object)` still accepts a malformed `change` without `ops` (`src/server/store.ts:180,207`).
- **Design 2 — Closed.** `sent` records the scaffold used by generation.

## 2. New correctness and security findings

1. **High — `src/server/main.ts:200`, `src/generate/comfy.ts:96–98`, `src/server/store.ts:155`.** A transient error reading `comfy.env` becomes `null`, disabling redaction. An error or prompt containing the configured key is then permanently logged verbatim. Likewise, reopening without credentials and applying a proposal copies a previously saved plaintext art prompt back into the log (`src/server/app.ts:473–476`).

2. **High — `src/server/store.ts:181,196`.** Exhaust disk space midway through a multi-chunk append, then free space. The queue resumes without detecting the incomplete tail. The next successful event joins the fragment, leaving invalid JSON that prevents Learn from reading the episode.

3. **Medium — `src/server/app.ts:772–789,845–850`.** If the still copy succeeds but its log append fails, `stillsFiled` is never updated. The job reports that filing failed despite the existing file. Reusing the candidate after recovery creates another numbered copy, leaving the first untracked.

4. **Medium — `src/server/art.ts:93,117–118`.** A truncated candidate containing only the eight-byte PNG signature passes `isPng`. The new copy path bypasses decoding, files an unreadable cover and records success.

## 3. Verdict

**Rework** — Key exposure and unrecoverable malformed log lines remain possible despite all 191 authorized server and UI tests passing.

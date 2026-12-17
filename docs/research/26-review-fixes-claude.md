## 1. Earlier findings

**Core — review 21**

- 1 — Partly closed. Touching cuts are grouped, but a picture override can defeat the host switch.
- 5 — Closed. Control characters are rejected in paths.
- D1 — Closed. The property now checks frame 220 across containers.
- D4 — Closed. Derivation uses the decision parser.

**Server — review 22**

- 1 — Partly closed. Separate paths to one read-only episode get independent locks.
- 2 — Closed. Temporary files are unpredictable and exclusive.
- 3 — Partly closed. `app.ts:335` permits another slot to reuse an existing outside path.
- 4 — Closed. Generated video duration uses the 24 fps clock.
- 5 — Closed. Different absolute paths no longer share basename-only fallback folders.
- 7 — Partly closed. Temporary files are independent, but concurrent accepts can still both pass the base-hash check and overwrite each other.
- 8 — Closed. Invalid devices are rejected; synchronous failures restore idle state.

**Ingest — review 23**

- 1 — Closed. Cache writes use exclusive temporary files.
- 3 — Closed. Cache identity includes the episode folder.
- 5 — Closed. Deadlines terminate podio’s process group.
- 7 — Closed. Screen shares retain their picture length.
- 8 — Closed. Take audio duration uses exact rational arithmetic.

**Generate — review 24**

- 1 — Partly closed. Nested JSON escapes survive rejection redaction.
- 2 — Partly closed. The environment is stripped, but `run.ts:44` truncates stderr before redaction; a 16-character key followed by 1,985 characters exposes its last 15.
- 3 — Closed for holders of the same ledger path.
- 4 — Closed. Ambiguous submissions retain reservations.
- 5 — Partly closed. Cancellation is attempted, but a status request starting at 599 seconds can delay it until 659 seconds.

## 2. New correctness and security findings

1. **High — `src/generate/comfy.ts:198`.** With key `abc-123`, HTTP 400 body `{"error":"\"abc\u005cu002d123\""}` survives redaction. Decoding the nested JSON restores the complete key from the logged rejection.

2. **High — `src/server/store.ts:92`.** Upgrading a read-only episode ignores its existing unhashed fallback folder. Saved edits disappear from view and previously reserved credits no longer count against the ceiling.

3. **High — `src/generate/ledger.ts:118,191`.** Rotate the ledger while running after reserving 560.80 of 633 credits. Replay treats the missing file as empty and authorizes another 560.80.

4. **High — `src/server/main.ts:184`.** Close the server during video generation, reopen and edit. The unfinished job can still commit against its old revision, overwriting the new server’s edit.

5. **Medium — `src/core/derive.ts:424`.** A Josh→Josh cover on `[200,220)` with frame 199 overridden to Ian now shows Ian on both sides, exposing the jump.

6. **Medium — `src/server/app.ts:430`.** Shorten an episode with a proposal ending at its old length. Startup repairs decisions, but that proposal still makes the entire proposal listing return 422 and blocks Learn.

## 3. Verdict

**Rework.** Credit enforcement, key confidentiality and acknowledged edits remain vulnerable despite all 437 authorized tests passing.

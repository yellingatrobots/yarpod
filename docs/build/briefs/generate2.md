# Brief: generate, fixes from an independent review

You own: `src/generate/**` and `test/generate/**`.

The review is `docs/research/24-review-generate.md`. This module spends
money and holds an API key. Fix these findings, each reproduced as a failing
test first; leave the others and say which.

1. **The key never leaves** (finding 1): redaction is applied to every
   string that leaves the module (errors, job results, logs), after any
   decoding, and covers the key as it appears escaped in JSON. A property
   test: for generated keys and generated ways of embedding one in a
   response, nothing that leaves contains it.
2. **Codex does not get the key** (finding 2): the child's environment has
   `COMFY_CLOUD_API_KEY` removed, and its error output is redacted like any
   other string.
3. **The ledger is read from the file under its lock before every
   reservation** (finding 3), so two holders of one episode cannot both
   reserve what only one could.
4. **A reservation is released only when it is certain nothing was
   submitted** (finding 4): an answer that is not a clear refusal keeps the
   reservation, and the error says the job may be running and names what
   came back.
5. **An abandoned job is cancelled** (finding 5): when polling gives up, for
   a deadline or for repeated errors, a cancel is sent, and whether it
   succeeded is in the error. The deadline is checked before and after each
   wait.

Submit nothing to Comfy and call no model: use the stand-ins.

Budget: 30 minutes.

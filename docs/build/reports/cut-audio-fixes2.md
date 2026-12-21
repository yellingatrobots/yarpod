## Done

- **Finding 1.** `turnsOf` takes `{ pastPart: "held" | "left-out" }`, default `"held"`. The setup asks for `"left-out"`, so a word timed past the end of its part is never counted.
- **Finding 3.** `fit` pulls a host's audio only when it was valid at the cut's stored length. Audio that was wrong stays as stored, nothing is saved, and the server stops with core's message, e.g. `decisions[1].audio.josh.in is -9, later than its out of -10`.

## Evidence

- Each fix was reproduced first: the new tests in `test/assist/setup.test.ts`, `test/ingest/turns.test.ts` and `test/server/fit.test.ts` failed before the change and pass after.
- Removing either new condition in `fit.ts` makes the fit tests fail.
- `nix develop -c pnpm check` at HEAD: 942 passed, 6 skipped.

## Commits

- `7b776fb` — setup: `src/ingest/turns.ts`, `src/assist/setup.ts`, their tests.
- `40f43a2` — fit: `src/server/fit.ts`, its test.

## Not done

- The full check was not rerun on `7b776fb` after un-exporting one type; typecheck, lint, format and the ingest and setup tests were.
- No test on real media.

## For review

- Finding 1 needs no cut: the widened property failed with none, on a segment that plays to its part's last frame.
- Validity is judged per host, not per cut; the server's outcome is the same.
- `/api/turns` still holds such words inside the part.

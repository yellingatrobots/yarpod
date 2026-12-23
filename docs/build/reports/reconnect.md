## Done

The page replaces a closed event stream after five seconds and leaves native retries to Firefox. Both stop after two minutes. **Try again** or **Y** starts another attempt.

The warning identifies the episode, server address and save limitation. Recovery is announced for four seconds. State and jobs refresh once.

## Evidence

- `nix develop -c pnpm check` — final commit: 970 passed, 6 skipped. Baseline: 965 passed, 6 skipped.
- `nix develop -c pnpm vitest run test/ui/reconnect.test.ts` — all four regressions observed failing before fixes, then passing.
- `nix develop -c oxlint --config /tmp/tmp.rmOeNOIY44/complexity.json --format json src/ui test/ui` — no existing maximum increased. App 54, API 7.
- `node /tmp/tmp.rmOeNOIY44/firefox.ts --full` — Firefox 162, scratch episode 29, port 4960. Normal restart and two consecutive 503s recovered without reload. A missed edit changed the displayed duration from 60:10 to 60:09.
- Same driver with `--manual` — button and Y recovered after separate two-minute outages. Servers stopped, lock released.

## Files changed

`src/ui/{api.ts,app.ts,index.html,keys.ts,tools.css,watch.css}` and three UI test files.

## Contract

No server changes. The first stream event is the revision preceding the snapshot request.

## Not done

A separate preview-chunk network failure can leave the player unavailable after reconnection. Outside this change.

## Not verified

Live job completion during an outage; covered with stand-ins.

## For review

Five-second spacing and two-minute deadline.

## Commits

`0a9b3b5` — Recover the episode event stream when Firefox stops retrying. Clean `reconnect` worktree.

## Second pass, after the other family's review

## Done

Fixed all four findings. Firefox retains control while `CONNECTING`. Only consecutive `CLOSED` replacements have a two-minute limit, starting with the first replacement. Scheduled attempts run before stopping.

Changed the property test that required native retries to stop. Added coverage for missed revisions, restart advice, and Y routing.

## Evidence

- `nix develop -c pnpm check` — 975 passed, 6 skipped on `bec09be`.
- Regression tests failed before each fix, then passed.
- Firefox 162, scratch episode 29 — recovered after 125 seconds offline without input or reload. Also recovered from a startup 503 and displayed a missed edit after a failed state read.
- Oxlint comparison — no increased complexity.
- `git diff --check` — clean. Servers stopped.

## Files changed

`src/ui/{api,app,connection}.ts`, `test/ui/reconnect.test.ts`.

## Not done

No paid or generative calls.

## Not verified

One-hour outage tested with a fake clock, not wall time.

## For review

A second consecutive state-read failure still reports an error.

## Commits

- `418869b` — retry policy
- `1a9c56d` — revision recovery
- `debcecf` — isolate connection UI
- `96bbd3b` — warning and routing
- `bec09be` — revision dispatch complexity

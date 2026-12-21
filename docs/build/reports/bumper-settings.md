## Done

The microphone name is now saved atomically in `settings.json` and restored across browsers. Invalid settings are rejected. Failed saves notify the owner without losing the page’s selection. Record still resolves the name against fresh devices.

## Evidence

- `nix develop -c pnpm check` — final commit: **843 passed, 6 skipped**, typecheck, lint and formatting passed.
- `nix develop -c pnpm vitest run test/server/{settings,main}.test.ts test/ui/{microphone,voice-learn,finalize}.test.ts` — 29 passed. All 12 new tests observed failing first.
- `nix develop -c node --input-type=module` — 5,000 seeded JSON cases passed.
- `oxlint -c /tmp/tmp.4BtMRuyWqq/complexity.json` — server maximum 47→41; voice unchanged at 19.
- `node /tmp/tmp.4BtMRuyWqq/firefox.ts` — Firefox 162 selected MacBook Pro J316 Microphone by keyboard on scratch ep29. Confirmed `config/yarpod/settings.json` and restoration in a fresh profile. Zero jobs.
- `ss -ltn` — server and browser listeners stopped.
- `git diff --check 9712f97..HEAD` — clean.

## Contract

No issues. Core and design files unchanged.

## Files changed

- `src/server/{app,main,settings}.ts`
- `src/ui/voice.ts`
- `test/server/{helpers,main.test,settings.test}.ts`
- `test/ui/microphone.test.ts`

## Not done

No recording, model calls or push.

## Not verified

Six pre-existing skipped tests remain skipped.

## For review

Settings load once per page. Already-open pages retain their selection until reload.

## Commits

Branch `bumper-audio-ui`, base `9712f97`, clean worktree.

- `649b59a` — Settings API and disk persistence.
- `299510b` — Browser-independent picker.
- `42f0c4b` — Seeded parser regression coverage.

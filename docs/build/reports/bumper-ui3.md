## Done

- `E` refuses In at or beyond Out without saving.
- `H` targets the bumper under the playhead, or the selected segment while its music still plays.
- Default microphone clears the saved name, including when that device is disconnected.
- Empty `HOME` resolves like unset `HOME`.
- Core distinguishes `music` from `hit`. The interface uses those roles.
- Escape closes Tracks and render refusals. Accepted renders clear old refusals. Tracks no longer covers the transport or clock.
- Added regression tests and replaced all four screenshots.

## Evidence

`nix develop -c pnpm check` on committed HEAD passed, including server compilation, lint and formatting:

```text
Test Files  88 passed (88)
     Tests  881 passed | 6 skipped (887)
  Duration  45.38s
```

`nix develop -c pnpm vitest run test/ui`: 152 passed.

Negative checks reproduced the original defects. Deliberately disabling replay, stale-save guards and early-completion dismissal failed their respective tests.

`oxlint` with a stricter scratch configuration: no file maximum increased. Hit 8 → 7; keyboard handler 20 → 18.

`node /tmp/tmp.fZHklIRCz4/browser.ts firefox <mode>`: trusted keys verified both invalid In positions, held `H` saving once, the last audible and first silent frames, microphone clearing and persistence, and Escape dismissal. Real Render & master completed after refusal.

Firefox and Chromium screenshots inspected: both labels visible in all four. Server stopped; port and lock released.

## Files changed

`src/ui/**`, `test/ui/**`, `src/core/{types,derive}.ts`, `test/core/derive.test.ts`, `src/server/main.ts`.

## Not done

No requested implementation outstanding.

## Not verified

Firefox BiDi delivered Enter and Space to Tracks without native activation. Pointer opening and keyboard dismissal passed. No microphone recording or model calls.

## For review

Check native keyboard opening in interactive Firefox. The empty-`HOME` fix uses the OS account home because Node 24’s `homedir()` also returns an empty string.

## Commits

`bumper-audio-ui`, clean, base `578d1a5`:

`ee695a6` trim · `d2102bf` reach · `e3ad4fe` microphone · `9ba16f7` HOME · `1675be3` roles · `bc12605` dismissal · `49072b0` replay tests · `4823dfa` complexity · `c40c362` screenshots.

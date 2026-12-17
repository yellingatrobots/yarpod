## Done

- **Bleeps in the state.** `EpisodeView` parts carry `bleeps: { host, range, term }[]` on the source clock, rounded outwards (`src/server/api.ts`).
- **Interface reads them from the state**, on load and on every state change. The "Load bleeps" button, the file input, `readBleeps` and `BleepPart` are gone.
- **Bleep click** already sought to one second before the marker and played, so that code is unchanged.
- **Decisions that no longer fit** (`src/server/fit.ts`, called from `serve` in `main.ts`). When the stored decisions fail to parse:
  - ranges ending past the episode are trimmed, and a decision starting at or past the end is dropped;
  - if the result parses, it is saved as the next revision, with a `change` line and a `decisions-trimmed` line (old and new ranges, dropped ones) in the event log, and one terminal line per decision;
  - otherwise the server stops with the same message as before and the file is untouched.

## Evidence

- `nix develop -c pnpm check` on the committed tree: `Test Files 58 passed (58)`, `Tests 590 passed | 6 skipped (596)`; typecheck, oxlint and prettier clean. Baseline was 584 passed, 6 skipped.
- New `test/server/fit.test.ts` (6 tests) covers the three cases the brief names, plus core's real parser and a property on the trimming. With the trim end and the bleep rounding deliberately broken, 4 of 6 failed; restored, 6 pass.
- Real server on a scratch copy of ep29 (port 4950, `--no-open --no-propose`), show end set to 85944 against 85941 frames:
  - terminal: `yarpod: show "show" (frames 4296..85944) reached 3 frame(s) past the end of the episode at 85941: trimmed to 4296..85941`;
  - state at revision 11 (was 10), both event lines written;
  - 94 bleeps in the state (josh 55, ian 39), matching podio's manifests.
- Headless Chromium against that server:
  - 94 markers in the script (88 enabled), 88 on the waveform, no file input, no console errors;
  - the screenshot shows ♪ before "fucking", "shit", "fucking" at 03:26–03:31 (`/tmp/yarpod-last-9a9myk/script-pane.png`, not committed);
  - clicking the bleep at source 5007 put the clock at 00:59:15 (output frame 1431; I worked the bleep out to be at 1455) and it kept playing.
- My server is stopped and its lock released; the original folder's `decisions.json` is still revision 10.

## Contract

- `docs/design/api.md` "State" does not list `bleeps`; it is frozen, so the type lives only in `src/server/api.ts`.
- Beyond the brief's wording, a bleep is clamped to its part's length and omitted if it lies wholly past it. A take can outrun its part, and those frames belong to the next part.
- A segment's `at` past the end is a point, not a range, so it is not repaired and the server stops as before.
- The trim is logged as a `change` that puts the show, so Learn (`src/assist`, outside my paths) may read it as an owner's correction.

## Not done

- Nothing was listened to; a bleep outside the show stays a disabled marker.
- The servers on 4940, 4941 and 4943 were listening before my run and were gone after it. I sent one signal, to pid 1493651 (my server on 4950), and do not know what stopped the others.
- Seen in the screenshot, not touched: Josh's line at 03:24 is split into one-word turns.
- `HANDOFF.md` at the root is stale (it describes `first-pass` mid-build); not touched.

## Commits

```
d1904fc Bleeps in the state, and stored decisions trimmed to an episode measured shorter
```

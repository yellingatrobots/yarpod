## Done

Committed per-host audio tuning in both the watch room and review board. Each host’s waveform shows his actual sound, with gaps and In/Out marks. The inspector, decision list and keyboard help reflect the edit.

Picture and audio moves share one gathered save. Shortening a cut pulls its audio within bounds. Refused changes roll back with the server’s reason.

## Evidence

- `nix develop -c pnpm check` — passed before commit and on `8cc5bf1`: 90 files, 929 tests passed, 6 skipped. Types, lint and formatting passed.
- `nix develop -c pnpm vitest run test/ui` — 171 passed.
- `nix develop -c oxlint --config /tmp/tmp.sekqkZdZSq/complexity.json --format json …` — changed functions at most 17; existing file-level exceptions unchanged.
- `node /tmp/tmp.sekqkZdZSq/check.ts firefox` — trusted key presses on scratch episode 29, cut `cut-10058`. Ian Out +12 produced one POST and one revision. Ian’s canvas had twelve blank frames; Josh’s had none. Audio chunk 135 returned HTTP 200 and playback advanced. Run-on, early entry, `E` during Uncut, both resets, review board and HTTP 422 rollback passed.
- `node /tmp/tmp.sekqkZdZSq/check.ts chromium` — steppers, single save, waveform pixels, playback and reset passed.
- `node /tmp/tmp.sekqkZdZSq/check.ts firefox narrow 1280 720` — no inspector overflow.
- `git diff --cached --check` — clean. Server stopped; port 4960 free.

Tests failed deliberately with incorrect host routing and source positions, missing marks, a baseline across silence, incorrect picks and clocks, unclamped moves, premature saves, partial reset, conflicting revisions and incorrect list labels.

## Files changed

- `src/ui/{app.ts,index.html,inspector.ts,keys.ts,tracks.ts,trim.ts,view.ts,watch.css,waves.ts}`
- `test/ui/{audition,cut-audio,keys,tracks}.test.ts`
- Viewed and saved `test/ui/screenshots/{chromium,firefox}-cut-audio.png`.

## Design

| Keys | Action |
|---|---|
| `1` / `2` | Cut In / Out |
| `3` / `4` | Josh audio In / Out |
| `5` / `6` | Ian audio In / Out |
| `T` | Switch within the picked pair |
| `Alt+←/→` | Move one frame |
| `Alt+Shift+←/→` | Move five frames |
| `E` | Set at playhead |
| `0` | Reset both hosts |

Ian twelve frames late from zero: **five commands** — `6`, `Alt+Shift+→` twice, `Alt+→` twice. If the playhead is already twelve frames past the join: `6`, `E`.

## Contract

No frozen files changed. Host tracks already followed sounds; the canvas incorrectly painted through missing audio. The baseline core audio test timed out once, then passed alone and in both final checks.

## Not done

No requested feature omitted. No paid or generative calls.

## Not verified

No subjective listening assessment. Verified actual rendered chunks, successful decoding and advancing playback.

## For review

Confirm the numbered pairs and `0` reset with the owner. No new domain terms introduced.

## Commits

`git log --oneline main..HEAD`

```text
8cc5bf1 Tune each host’s audio at a cut and show where it stops and starts
e515c82 A cut's audio: the core worker's report, and the brief for the interface
6d7ff48 Tests for a cut's audio: properties on generated offsets, then examples
ab1069a A cut has audio for each host: the contract, parse and derive
6e8a318 Design: a cut's audio, set for each host, and the brief for its first step
```

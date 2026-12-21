## Done

Committed the three timeline lanes, voice-over trimming and sliding, transition replay, Finalize, microphone persistence, and updated keyboard help. Both workspaces use the same controls.

Branch `bumper-audio-ui` is clean. No frozen files changed. No push.

## Evidence

`nix develop -c pnpm check` on committed HEAD passed type checking, lint, formatting and tests:

```text
Test Files  80 passed (80)
     Tests  798 passed | 6 skipped (804)
  Start at  16:52:50
  Duration  41.77s (tests 94%, import 5%)
```

`nix develop -c pnpm vitest run test/ui`: 101 passed.

All 15 new tests failed against deliberately broken versions:

- **Lanes:** omitted clips, names and file offsets.
- **Moves:** removed bounds and offset compensation, ignored edge selection, saved on keydown, allowed stale retakes and compared revisions by object identity.
- **Replay:** ignored the stop boundary and used the old picture-only duration.
- **Microphone:** matched by number instead of name.
- **Finalize:** ignored completion and failure events, allowed duplicate starts and exposed Finalize before the revision arrived.

**Browser checks:** scratch episode 29, port 4968, eight-second opening clip and seven-second WAV prepared with `podio prep line.wav --rig josh --no-bleep`. Added through `/api/decisions`.

- Firefox BiDi: trusted held-key repeats produced one revision each. `T`, both arrow directions, Shift, `E` on all three controls, steppers in both views, scrubbing, lane persistence, refusal rollback, replay and Play take passed. Replay stopped at 227.333 s, the expected final frame.
- Firefox restored the microphone across eight successive reloads and a device-number change from 1 to 3.
- Chromium and Firefox: inspected both workspaces, waveforms, timing controls and transition playback. Four screenshots committed.
- Simulated Finalize updated Jobs, the inspector and lane. Simulated Render 409 displayed the server message.
- `git diff --check` passed. Server stopped; port and lock released.

## Design

The lanes share the existing ruler. Overlapping sounds occupy separate rows. Selecting a recorded slot focuses its transition unless zoom was set manually.

| Key | Action |
|---|---|
| `T` | Cycle In → Out → Slide |
| `Alt+←/→` | Move one frame |
| `Alt+Shift+←/→` | Move five frames |
| `E` | Set at playhead |
| `R` | Loop transition |
| `Esc` | Leave pass |

Select the bumper, `Alt+→`, `T`, `Alt+←`, `T`, `Alt+→`, then Finalize. Hold arrows for larger changes.

## Files changed

`src/ui/` — new `lanes.ts`, `voice-trim.ts`; updated API, app, jobs, listening, trim, voice, ruler, help and styles.

`test/ui/` — three test files and four screenshots.

## Contract

The new server routes are absent as expected. Browser checks used ffmpeg-measured file peaks and stand-ins for Finalize and Render 409. No frozen-contract changes needed.

## Not done

No paid calls, model calls or microphone recording.

## Not verified

Real Finalize processing and integrated server responses await the server branch. Six existing tests skipped.

## For review

Check the combined server/UI implementation, especially file peaks and Finalize event ordering. One earlier microphone reload fell back to default; subsequent checks confirmed the device list itself changes.

## Commits

```text
892b080 ui: trim, slide and finalize voice-overs against the bumper and music
```

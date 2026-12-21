## Done

Committed all eight independently visible tracks and the nine review fixes. The ruler and decision flags remain visible with every track hidden. Block clicks select their decision and seek to the clicked frame.

Branch `bumper-audio-ui` is clean. No push.

## Evidence

`nix develop -c pnpm check` passed before committing and on committed HEAD:

```text
Test Files  83 passed (83)
     Tests  826 passed | 6 skipped (832)
  Start at  14:22:03
  Duration  44.96s (tests 94%, import 5%)
```

`nix develop -c pnpm vitest run test/ui`: 110 passed.

`oxlint` with a stricter scratch configuration: no UI file’s maximum complexity increased. Tracks 11, voice trimming 15, voice 19, app 54.

Regression tests failed against missing picture and host tracks, Ian omitted from share shots, permanently cached peaks failures, stale microphone selection, silent clamps, invalid Out placement, missing reconnect refresh, cut-only key routing, discarded busy drafts, retained refused drafts and shared replay rolls. TypeScript rejected nullable draft recordings.

**Real server, scratch episode 29, port 4971:**

- Firefox and Chromium: all eight toggles, persistence across reload, four decision flags with all tracks hidden, exact clicked frames and real file waveforms passed. Inspected four replacement screenshots.
- Firefox: four held keydowns produced one revision. `T`, both arrow directions, Shift, `E`, bounds and transition replay passed.
- Render returned 409 before Finalize. The refusal remained visible after 6.5 seconds and closed explicitly.
- Real podio Finalize completed in 8.1 seconds, preserved timing and switched the waveform to the finalized WAV. Render and master then completed successfully.
- Chromium fault injection: reconnect fetched jobs again; failed peaks recovered on redraw; microphone selection resolved 3 → 7 → Default without sending a recording request. Dragging scrubbed without selecting.

`git diff --cached --check` passed. Server stopped; port and episode lock released.

## Design

`src/ui/tracks.ts` maps picture layouts and sound sources to eight output-clock tracks. Host waveforms share detailed peak requests. Overlapping file sounds retain separate selectable rows.

Track visibility and independent transition rolls persist in the browser. Replay defaults to two seconds before and after.

## Files changed

`src/ui/` — tracks, waveforms, ruler, controls, recording, replay, jobs, API and styles.

`test/ui/` — regression tests, property tests, playback fixture and four screenshots.

## Contract

No frozen files changed. The server already replays jobs on connection; the UI also explicitly refreshes them after reconnect. The design document’s final exclusions still contradict settled item 9 about host picture tracks.

## Not done

No requested implementation outstanding.

## Not verified

Episode 29 has no screen share; share coverage was property-tested. No physical microphone recording or paid or generative calls. Six existing tests skipped.

## For review

Check the eight-track density on smaller displays and the two-second transition replay defaults.

## Commits

`git log --oneline eeadc03..HEAD`

```text
9925f72 ui: show all eight tracks and seek at the click, not the decision
f16f5ce Bumper audio: every asset on a track, in the owner's words, and the briefs for the second pass
```

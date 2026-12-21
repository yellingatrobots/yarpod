## Done

`H` places the hit at the playhead, validates both music limits, saves once and replays the transition. The Music track, inspector and shortcut help use the new terminology.

Single-frame steps play the landing frame’s preview audio. New steps cancel previous sound. Mute and ordinary jumps remain silent.

## Evidence

- All 22 new tests failed before their corresponding fixes.
- `nix develop -c pnpm check` on committed HEAD: **865 passed, 6 skipped**, types, lint and formatting passed.
- `nix develop -c pnpm vitest run test/ui`: 136 passed.
- `oxlint` with a stricter scratch configuration: no existing complexity maximum increased.
- `node /tmp/tmp.rSN06pk9IN/firefox.ts --paced`: Firefox 162, real scratch episode 29. Four `H` keydowns produced one revision, moved both music blocks and replayed the transition. All 122 held steps sounded in order. All four step keys produced 2,000 samples matching the expected preview audio exactly.
- `git diff --check c01f0ca..HEAD`: passed. Worktree clean. Server stopped; port and lock released.

## Files changed

`src/ui/{app,hit,inspector,keys,listening,player,scrub,tracks}.ts`, `src/ui/index.html`, `test/ui/{hit.test,keys.test,scrub.test,stage}.ts`.

## Contract

No frozen files changed. Existing preview chunks and decision APIs were sufficient.

## Not done

No implementation outstanding.

## Not verified

**I did not hear the audio.** Firefox’s analyser measured the rendered waveform, beyond observing playback calls.

## For review

Subjective scrub sound and transition replay timing.

## Commits

Branch `bumper-audio-ui`, base `c01f0ca`.

- `44cd684` — Place the bumper music hit with `H`.
- `c043844` — Sound the landing frame on a single-frame step.

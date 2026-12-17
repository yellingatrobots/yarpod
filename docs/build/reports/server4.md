## Done

- **Voice-over**, routes as in `api.md`:
  - `GET /api/devices` lists podio's microphones.
  - `start` spawns `podio bumper` on a pipe as a `voice-over` job; a second start is 409.
  - `stop` writes `q\n`, runs `podio prep --rig josh --no-bleep`, measures with ffprobe (frames rounded down) and puts the slot through the usual change path, so it is logged and the revision rises.
  - Files go to `<state>/generated/voice-over/<stem>-XXXXXX/`.
  - `DELETE` clears the slot and leaves the file; 404 when there is nothing to remove.
- **Five-minute limit**: the recording is stopped and not placed. The job fails and names the raw file. This is my choice, so a forgotten microphone does not change the show; say if it should be placed instead.
- **Learn**:
  - `POST /api/learn` does what the `learn` command does without `--accept`, and keeps the draft in `<state>/lessons/<n>.md`.
  - `POST /api/learn/accept` replaces the instructions file and logs `lesson-accepted`. A missing or malformed name is 404.
  - Beyond the brief: accept answers 409 when the instructions changed since the draft was made, using a hash kept in `<n>.json`. Otherwise an older draft would silently undo a newer accepted one.
- `propose` takes an optional `instructions` string.
- The `proposal-applied` event already carried the proposal's number; Learn's job now uses it when present.

## Evidence

- `nix develop -c pnpm check`: `Test Files 50 passed (50)`, `Tests 461 passed | 6 skipped (467)`.
- New tests: `test/server/voice-over.test.ts`, `learn.test.ts` and `proposer-instructions.test.ts`. They run over real HTTP with a stand-in podio and real ffprobe on its WAV, and cover every case the brief lists.
- Seven deliberate breaks each failed a test: rounding, the limit timer, the 409 on a second start, the draft-name check, the use of the recorded proposal, and the changed-instructions check.
- `podio devices`, run once by hand (nothing recorded):
  ```
  capture devices (openal):
     0  MacBook Pro J316 Microphone
     1  Raw Mic Device (do not use)
     2  Monitor of Raw Speaker Device (do not use)
     3  Monitor of Built-in Audio Headphones
     4  Built-in Audio Headset Microphone
     5  Monitor of MacBook Pro J316 Speakers
  ```

## Contract

- `src/assist/index.ts` does not export `scoreLines`, `appliedProposal` or `differences`.
  - The score's text is restated in `src/server/learn.ts` (`scoreText`).
  - To use the recorded number, the server hands `correctionsOf` a state holding only that proposal.
  - `src/assist/learn.ts` itself is unchanged.
- `api.md` does not say what `lesson` is when no edit is drafted; it is `""`.
- The new `voice-over` and `learn` job kinds, and the 409 on accept, are not in `api.md`.

## Not done

- `replay` still builds its own prompt: `learn.ts` is outside my paths.
- The comparison test the brief says to keep, `test/assist/learn.replay.test.ts`, does not exist in this worktree, so nothing checks that `replay`'s prompt matches `propose`'s.
- The real `podio bumper` stopped by `q` on a pipe and the real `podio prep --rig josh --no-bleep` are unverified; only the stand-in ran.
- Learn was not run against the real assist functions or any model.
- The test for `instructions` sits in `test/server`, importing `test/assist` helpers, because `test/assist` is not mine.
- When the server closes mid-recording it tells podio to stop but does not wait for it.

## Commits

```
a60e7eb Test: propose with given instructions
a18f230 Server: voice-over through podio, and Learn as a job
```

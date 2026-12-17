## Done

All four fixes are in, each reproduced as a failing test first. One commit, `dad487b`, fails the lint on its own; see Not done.

1. **Sound is drawn where it is heard** (`src/ingest/run.ts`). `decodeSound` now asks ffmpeg for what the renderer's graph asks (`aresample=…:async=1:first_pts=0`), and cuts a stretch by sample instead of `-copyts` with a cut by timestamp. `test/ingest/peaks-heard.test.ts` renders three takes with `renderChunk` (plain, sound 250 ms late, both streams from 1 s) and compares where the render is loud with fine and coarse peaks.
2. **Bounded decodes** (new `src/server/fine.ts`, wired in `app.ts`). Two windows decode at once and the rest wait in order. A window decodes once for all who ask, and the last 8 are kept. A waiting window whose last asker closed its connection is not started.
3. **A short decode is an error** (`src/ingest/peaks.ts`). Fine and coarse peaks fail with `short sound: <path> …` when a take has frames for which the file gives no sample.
4. **`.` and `..`** (`src/server/without.ts`). Both `/api/without/` routes answer 404 for them, plain or percent-encoded.

## Evidence

- Baseline `nix develop -c pnpm check`: 697 passed, 6 skipped.
- Final `nix develop -c pnpm check`, exit 0:
  ```
  Test Files  72 passed (72)
       Tests  725 passed | 6 skipped (731)
  ```
- Reproductions before each fix:
  - Fix 1: 8 failures, all on the late and shifted takes; the plain take passed.
  - Fix 2: 8 decodes started at once, and the abandoned window was started.
  - Fix 3: `promise resolved … instead of rejecting`.
  - Fix 4: `expected 200 to be 404`.
- Real media, ep29 prepared: coarse and fine agree for one minute of the show; 20 s for both hosts decoded in 52 ms.
- Breaking `fine.ts` on purpose (no drop on leave, no refresh on ask) failed 2 of its 5 unit tests.
- The complexity lint passed; `app.ts` stays within 47.

## Contract

- `docs/design/api.md` is frozen and does not mention two new answers: 503 from `/api/peaks/fine` when more than 32 windows wait, and 404 for `.` and `..` under `/api/without/`.
- The 32-window limit is my addition, so the wait has a bound.

## Not done

- **`dad487b` fails `pnpm check` alone**: five `no-useless-spread` lint warnings in its test. My command piped the check through `tail`, which hid the exit code, so the commit went in. `7f12412` fixes it. I did not amend, since history rewrites were not authorized; squashing the two would restore "check passes on each commit".
- Claps use the same decode, so they move to the renderer's clock too. No clap test covers a late or shifted take.
- The "asker has gone" HTTP test relies on 100 ms sleeps for the server to see the request and the hang-up. The unit test covers the same rule without timing.
- A decode already running is not cancelled when its asker leaves; it finishes and is kept.
- Kept windows are not invalidated if a take's file changes while the server runs; the coarse peaks already behave this way.
- A frame counts as given when it has at least one sample, so a partial last frame passes.
- The old fixture claimed 96 frames for a 72-frame file and expected silence. Its take now says 72; the expectations are unchanged.
- No test ran against a real late or shifted take; none exists.

## Commits

```
88b9e26 server: fine peaks are decoded two windows at a time, once each, and kept
a0096ed peaks: a decode that comes up short is an error that names the file
f7c9761 without: . and .. are not decisions under /api/without/
7f12412 peaks: the heard-sound test builds its ffmpeg arguments without spreads of literals
dad487b peaks: a take's sound is measured on the clock the renderer plays it by
```

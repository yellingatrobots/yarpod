## Done

All six findings fixed, each reproduced as a failing test first (the lock tests were instead seen failing against a deliberately broken lock).

1. **One server per episode.** New `src/server/lock.ts`: `server.lock`, created exclusively, holds the pid and URL. A second start stops, naming the first server's URL. A lock whose process is gone is taken over and the start says so. The lock is released on server close, clean exit, SIGINT and SIGTERM. `serve()` now takes the port, then the lock, then reads state; requests in between get 503.
2. **Temporary files.** `writeWhole` uses a random name created exclusively in the same folder, and removes it on failure.
3. **Generated video length.** `videoOfProbe` computes duration × 24, rounded down, from the stream's `duration_ts` and `time_base`.
4. **Read-only fallback.** The folder is `<name>-<16 hex of sha256(absolute path)>`.
5. **Microphone.** A NUL in `device` returns 400, and any synchronous failure to start a recording returns the state to idle.
6. **Slot media.** `POST /api/decisions` refuses slot media outside the state folder and the library root (403), or missing (422), after following links. Paths the decisions already hold are not rechecked.

## Evidence

- `nix develop -c pnpm check`: `Test Files 54 passed (54)`, `Tests 509 passed | 6 skipped (515)`. Typecheck, lint and format check were clean.
- Server tests went from 93 to 112.
- **Real 30 fps file:** an 8 s file made by `ffmpeg` has 240 frames of its own, probes as 192, and the real `renderChunk` renders 192 frames from it.
- **Real server on ep29** (scratch folder of symlinks, `--no-prep --no-propose`):
  - second start: `this episode is already open at http://127.0.0.1:4990/ (process 1332092)`, exit 1
  - SIGTERM: lock gone, exit 143
  - planted dead-pid lock: `took over this episode from the server at … (process 999999), which is gone`
  - SIGINT: lock gone

## Contract

- `Media.frames` in `src/core/types.ts` does not say which clock; a generated video's is now the timeline's.
- I did not check whether `docs/design/api.md` mentions the new 403 and 422 on `/api/decisions`, the 400 on voice start, or the 503 while starting.

## Not done

- **Left unfixed:** finding 6 (proposal apply reports 500 after committing) and the three design findings.
- **Finding 7, remainder:** two accepts can no longer share a temporary file, but both can still pass the base-hash check, and the later one replaces the earlier.
- **Old fallback folders are not migrated:** a read-only episode with state under `yarpod/<name>` starts fresh.
- **Recycled pid:** a stale lock whose pid now belongs to another process blocks the start; the message names the file to delete.
- **Unconfined paths:** slot media arriving through an applied proposal or a hand-edited `decisions.json` is not checked.
- **Video without a stream duration** (webm, mkv) is refused with "its picture has no length"; it was refused before too, for lacking a frame count.
- **Two existing tests changed** because the behaviour did: the fallback folder name in `store.test.ts`, and `starting-point.test.ts` now posts real files in the stand-in library.
- **`serve()` has no automated test**; the manual ep29 run above is the only cover for its wiring.
- **Outside my paths:** `src/ingest/episode.ts:253` writes to a fixed `.partial` name before renaming; `src/render/cache.ts:121` also renames a temporary file and I did not inspect its naming.
- `fa28a38` is a checkpoint; squash before merge.

## Commits

```
c1f25f2 server: one server per episode
fa28a38 server: checkpoint, review fixes 2 to 6 and the lock module
```

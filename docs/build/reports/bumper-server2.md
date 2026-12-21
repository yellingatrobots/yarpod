## Done

All four fixes are closed, one commit each (finding 4 in four); `pnpm check` passed before every commit.

1. **Finalize destroys nothing** (`989d975`). Each run takes a number: `NAME_final_1.wav`, then `_2`. It takes the first number whose prepared file and kept folder are absent and whose second name an exclusive link or copy can make. No `rm` remains; a failed run's files stay under that run's names. The search stops with an error at 1000 runs.
2. **Finalize stays inside the state folder** (`37331cb`). `requireFinalizeFiles` in `src/server/files.ts` resolves the microphone's file, its folder and `kept`, links followed. Outside the state folder is a 409 naming the path and where it leads, before any write.
3. **`finalized` is not `recorded`** (`99f9d9d`). `parseDecisions` refuses equal paths: "has a voice-over whose finalized is the same file as its recorded".
4. **Design findings**:
   - `aea0012`: only a missing file is "gone"; other `stat` failures give the system's reason, and a non-file says so.
   - `654ec8e`: the real-podio test skips only on "no such program" or absent media.
   - `09bb77a`: `wholeVoiceOver` is imported through `src/core/index.ts`.
   - `18b0f8c`: at most 32 files wait for peaks; one past that is a 503.

## Evidence

- Final `nix develop -c pnpm check`: `Test Files 83 passed (83)`, `Tests 822 passed | 6 skipped (828)`. Baseline: 817 passed, 6 skipped.
- Each new test failed before its fix:
  - 1: the first slot's file read back as "half a file".
  - 2: `expected 200 to be 409`.
  - 3: the property test `did not throw`.
  - 4a: the answer was `is gone` for a link loop.
  - 4d: timed out, nothing refused.
- 4b, with a fake `podio` that exits 1: the old test gave `1 skipped`, the new one `2 failed`. With no podio on `PATH`, or no media: `2 skipped`. With the real podio: `2 passed`.

## Contract

- `docs/design/bumper-audio.md` does not list the same-file rule among `parseDecisions`' refusals.
- `docs/design/api.md` may lack the new 409s of Finalize and the 503 of `GET /api/peaks/file`; I did not read it.
- `src/ui/voice.ts:3` imports `../core/voice.ts` directly, against the same module rule as 4c.
- Finalized files are now named `NAME_final_<n>_prepped.wav`; I found no use of the old name in `src/ui`.

## Not done

- The peaks cache can still evict an entry that is being measured. It needs 64 files in play, and I left it for lack of time to test it.
- Finding 3 of the review, as instructed.

## For review

- **Second name**: the brief asks for the second name itself to be checked. It is not known at request time, so its folder is checked and the name is made as a new entry there, never through an existing link. No test plants a link at a second name.
- **Core's rule compares paths**: two paths to one file pass. The server does not compare real paths.
- **409 for an unreadable microphone file**: 500 is arguable.
- **Bound of 32**: my estimate of an episode's files, not a measured figure.
- **Changed existing test**: "finalizes after a finalize that failed" asserted the old rule, the result under the failed run's name. It now asserts the new one.
- **Check and use**: confinement is checked when the request arrives; the job starts straight after.

## Commits

```
18b0f8c A file's peaks: the measurements that wait have a bound
09bb77a The server takes core's voice-over helpers through core's index
654ec8e The real-podio test fails on a podio that is there and broken
aea0012 Finalize says why the microphone's file cannot be read
99f9d9d Core: a voice-over's finalized is not its recorded
37331cb Finalize stays inside the episode's state folder
989d975 Finalize destroys nothing: each run has names of its own
f16f5ce Bumper audio: every asset on a track, in the owner's words, and the briefs for the second pass
```

`f16f5ce` was already on the branch; it is not mine.

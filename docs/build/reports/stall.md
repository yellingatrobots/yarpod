## Done

- **Cause found, and it is not the README's lead.** `screenshare1.mp4` carries no colour range or space until its keyframe at 883.167 s, then `tv, bt470bg`. ffmpeg 9.0.2 rebuilds the filter graph at that change (debug log: `Reconfiguring filter graph because video parameters changed`). `concat` then starts over on a first shot whose inputs have closed, so every thread sleeps.
- **Why only this unit:** it is the only one whose share read crosses that frame. Taking the hosts under other paths, or a second later, stalls the same; moving the share's seek to 883.5, 884 or 890 does not.
- **Fix:** `-reinit_filter 0` on every picture input, 7 lines in `src/render/plan.ts`. The option is listed in the installed `ffmpeg -h full`.
- **The lead is not shipped.** I built the split first (`c96fe21`), then took it out (`d5d5d7f`). It made chunk 408 finish, but the rebuild still happened and frames 29–34 differed from run to run (6 results in 12 runs).
- **A second defect the stall hid:** on `first-pass`, the share alone (output 19613–19632) gave 3 different results in 12 runs. With the fix it gives one in 12 of 12, as does chunk 408.

## Evidence

- **Reproduction:** `renderChunk` on ep30 chunk 408 with the `first-pass` renderer failed at 90,016 ms. The new media test fails the same way there (90,080 ms) and passes on the fix.
- **`pnpm check`** on `d5d5d7f`: `Test Files 62 passed (62)`, `Tests 612 passed | 6 skipped (618)`; typecheck, oxlint and prettier clean.
- **ep30 preview:** picture 482 of 482 rendered, 23,110 frames, slowest 1,689 ms (408 took 434 ms). Sound 482 of 482, slowest 11,161 ms with two finals running alongside.
- **ep30 final:** 23,110 frames and 46,220,000 samples, both as the timeline says (269 s).
- **ep29 final:** 79,924 frames and 159,848,000 samples, as expected (635 s).
- **Pictures unchanged (`-f framemd5`, old rendered before any edit):**

| Set | Compared | Identical |
|---|---|---|
| ep30 picture (35 with a cut or slot, plus spread; not 408) | 70 | 70 |
| ep29 picture (all 36 with a cut or slot, plus 30 spread) | 65 | 65 |
| ep30 sound | 11 | 11 |
| ep29 sound | 10 | 10 |

- **Chunk 408's frames:** 0–28 equal the old two-up shot rendered alone; 36–47 equal the old share rendered alone from 19620; 30–47 equal the old renderer's most common result.
- **Tests without media:** every picture input carries the option and sound inputs do not; a property test checks every pad is read exactly once. Both fail on `first-pass`; the pad check also failed on a deliberately broken graph.

## Contract

- No `CACHE_VERSION` exists in `src/render`; the cache key is the command. Every picture command gains the option, so every cached picture chunk renders once more. Sound keys are unchanged.
- `docs/research/ep30-stall/README.md` is outside my paths and now wrong about the lead.
- `first-pass` moved during the run; my base is `d617152`.

## Not done

- Output frame 19613 (source 21195) has no old reference that was the same on every run.
- If a share changed size mid-stream, `crop` would now get frames it was not set up for. Neither share was checked for that.
- The ep30 preview chunks were not timed or re-rendered through a running server.
- `c96fe21`'s message says the cause is unknown; `d5d5d7f` corrects it. Squash them.
- A killed run left `/tmp/yarpod-stall-YErlL4/final/.final-JlKFZN`.

## Commits

```
d5d5d7f render: keep ffmpeg from rebuilding the graph mid-unit; drop the shared reads
c96fe21 render: read a file once for the shots of a unit that read it close together
```

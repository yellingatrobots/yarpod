# A render that never ended: episode 30, where a screen share starts

Found 2026-12-17 at the end of the first build; fixed the same day. The
worker's full account is `docs/build/reports/stall.md`.

- **What failed.** On ep30 part 1 the picture changes from two-up to the
  screen-share overlay at output frame 19613 (source frame 21195, where
  `screenshare1` first shows something) with no cut there. ffmpeg stalled on
  every render unit that held that change: preview chunk 408 never arrived,
  and the final render stopped at its limit.
- **The cause.** `screenshare1.mp4` carries no colour range or colour space
  until its keyframe at 883.167 s, and `tv, bt470bg` from there on. ffmpeg
  9.0.2 builds the filter graph anew when an input's frames change such a
  property. The new graph starts every `trim` and `concat` over, and
  `concat` then waits on a first shot whose inputs have already closed.
- **Why only this unit.** It is the only one whose read of the share crosses
  that frame. Moving the share's seek half a second later did not stall;
  moving the hosts' did.
- **The fix.** `-reinit_filter 0` on every picture input
  (`src/render/plan.ts`), so the graph is built once. Every preview chunk of
  ep30 then rendered (482 of 482), the finals of ep29 and ep30 came out with
  the frames and samples their timelines say, and the decoded frames of 135
  chunks that rendered before are the same as before.
- **A second defect it hid.** Before the fix, the share shot alone gave three
  different results in twelve runs, because frames were lost at the rebuild.
  With the fix it gives one.
- **The lead that was wrong.** Reading each host file once and `split`ting it
  made chunk 408 finish, but the rebuild still happened and six frames
  differed from run to run. It was built, measured and taken out.
- **What it leaves.** With the graph built once, an input whose frames
  changed size mid-stream would reach `crop` at a size it was not set up
  for. No recording so far does that, and nothing checks for it.

`chunk-408-args.txt` is the command as the server ran it before the fix, one
argument per line.

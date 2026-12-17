# Brief: refuse a recording whose picture changes shape part way through

Mode: changelord (this replaces the mode line above).

You own: `src/ingest/**`, `test/ingest/**`, `src/server/probe.ts` and
`test/server/probe.test.ts`.

Why. The renderer now tells ffmpeg not to build the filter graph anew when
an input's frames change a property mid-stream (`-reinit_filter 0` in
`src/render/plan.ts`; `docs/research/ep30-stall/README.md`). That fixed a
stall. Its cost, found by a review (`docs/research/29-review-stall.md`): a
file whose frames change size or pixel format part way through now renders
wrong, with no error. The owner decided that such a file is refused when
the episode is read.

## What to build

1. **A check on one video file**: its picture has one width, one height and
   one pixel format from its first frame to its last. Colour tags (range,
   space, transfer, primaries) may change: that is the case of ep30's
   `screenshare1.mp4`, which must pass.
   - For H.264 and HEVC a change of size or format starts at a keyframe, so
     read the keyframes only (`ffprobe -skip_frame nokey`: an hour-long take
     took 4.9 s here, 886 keyframes). For any other codec read every frame.
     Check the option names against the installed `ffprobe -h full`. Run it
     with a deadline, as an argument array.
   - The refusal names the file, the time of the first change and what
     changed, from what to what, and says that yarpod needs one size and
     pixel format throughout: re-encode the file and start again.
2. **`loadEpisode` applies it** to every file the renderer reads a picture
   from: each take as it will be rendered (the prepared `.mov` where there
   is one), each screen share, the opening and the closing. An episode that
   fails is not cached. A cached episode is not checked again while its key
   holds.
3. **The server applies it** when it measures a video for a slot
   (`src/server/probe.ts`).

## Check

Tests first, each seen failing:

- on files made with ffmpeg in a scratch folder: a steady file passes; a
  change of size part way through is refused, with the time and the two
  sizes in the message; a change of pixel format likewise; a change of
  colour tags alone passes. (`ffmpeg -f concat` with the copied streams of
  two encodes is one way to make them; the review made such files.)
- on the real recordings, skipping with a message when they are absent: the
  takes and shares under `~/.cache/yarpod/research/rawtest/ep30` and the
  prepared takes under `~/.cache/yarpod/research/ep29-prep` pass. Those
  folders are open in running servers: read the files, do not load the
  folders, or copy one as `docs/build/reports/last.md` describes.
- `loadEpisode` on a scratch episode with one share that changes size
  throws the refusal and writes no cache.

In your report: the time the check adds to a cold `loadEpisode` of ep29 and
of ep30. `nix develop -c pnpm check` passes. A lint holds every function to
a cyclomatic complexity of 20. No model calls.

Budget: 25 minutes.

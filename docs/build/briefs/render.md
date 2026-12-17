# Brief: render (a timeline to ffmpeg)

You own: `src/render/**` and `test/render/**`.

Build everything `docs/design/modules.md` lists under render. The reference
is the measured spike at
`/home/jshlyd/tech/yarpod/prototypes/chunked-preview/serve.mjs` and its
report `docs/research/14-chunked-preview-spike.md`: port what it proved, and
generalise it from its one hardcoded timeline to any `Timeline`.

## Shape

- `src/render/layout.ts`: the filter graph for each `Layout` at 1280x720.
  - two-up: each camera's centred half-width slice, Josh left, Ian right, no
    gutter (for a 1280x720 camera: `crop=640:720:320:0`). Scale a camera of
    another size to 720 high first.
  - single: that host's camera, full frame.
  - share, preset `overlay`: the share scaled to cover the whole frame and
    centre-cropped, never letterboxed; over it, in the stated corner, the
    two-up pair at 320x180 (each host 160x180), 24 px from both edges, with
    a 2 px dark keyline. A part with only one host's camera shows that one
    tile.
  - share, presets `rail` and `shelf`: the rectangles in
    `/home/jshlyd/tech/yarpod/docs/design/screen-share-layouts/filters.md`
    (layouts A and B). Preset `loupe` renders as `overlay` for now; say so in
    a comment and in your report.
- `src/render/plan.ts`, pure: from an episode, a timeline and a
  `ChunkRequest`, the `ffmpeg` argument array that renders exactly that
  range, and a cache key that depends on everything the chunk shows (the
  shots and sounds that intersect the range, clipped to it and expressed
  relative to it; each file's path, size and modification time; the quality)
  and on nothing else. A change elsewhere in the timeline must leave the key
  unchanged even if it moves the chunk's position.
  - video: fragmented MP4, H.264, 24 fps, first frame a keyframe, timestamps
    from 0; preview `libx264 -preset veryfast -crf 23`, final
    `-preset medium -crf 18`; exactly as many frames as the range.
  - audio: fragmented MP4 with FLAC, 48 kHz stereo, exactly 2000 samples per
    frame of the range (the spike used 4000-sample blocks); every `Sound`
    intersecting the range mixed by summing at its `gainDb`. Mono sources go
    to both channels.
- `src/render/run.ts`: run `ffmpeg` with a deadline, write to a temporary
  name and rename, cache by key under the given directory.
- `src/render/final.ts`: `renderFinal` as final-quality chunks of about ten
  seconds rendered a few at a time, then joined without re-encoding the
  picture, with the sound as one continuous 24-bit PCM stream, into a
  `.mov`. The result has exactly `timeline.frames` frames and
  `timeline.frames * 2000` samples per channel.
- `src/render/still.ts`: `renderStill`.

`hosts` sources take picture and sound from `Take.media` of that part
(`episode.parts[].takes[host].media.path`).

## Tests

- Pure tests of `plan.ts`: the arguments for each kind of shot and sound;
  the key is stable under an unrelated change and changes under a related
  one (property tests where they fit).
- On real media, skipped with a message when it is absent: build an
  `Episode` literal by hand for `~/.cache/yarpod/research/ep29-prep/`
  (takes = the two `_prepped.mov`, which are 1280x720 at 24 fps with PCM
  sound) and a hand-written `Timeline` that has a two-up shot, a single, a
  jump in source, the opening clip with its sound running on, an inserted
  clip with music, and black. Check with `ffprobe` that each video chunk has
  exactly its frames and each audio chunk exactly its samples; that two
  adjacent audio chunks joined equal the same range rendered in one go
  (compare decoded samples around the join); that a two-up frame matches the
  two source frames at the right crop (compare decoded pixels of each half
  with the source); that the cache returns the same file the second time
  with a render time of 0.
- A share shot on `/home/jshlyd/sbox/yellingatrobots/ep30/pt1/`
  (`josh.mp4`, `foz.mp4` is Ian, `screenshare2.mp4` from 740 s): render one
  chunk per preset, look at a frame of each with the read tool, and confirm
  the share covers the frame with no bars in `overlay`.
- `renderFinal` on a 30-second timeline: frame and sample counts as stated.

Report the render time of a two-second preview chunk of each kind.

Budget: 45 minutes.

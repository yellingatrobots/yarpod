# 0002: One ffmpeg engine; the preview is the render, in chunks

## Context

The owner edits while watching the show as currently decided, in a browser.
What he sees has to be what the final render will be, and a change has to
show within about a second.

## Decision

yarpod compiles the derived timeline into `ffmpeg` commands. The preview is
that same render, cut into two-second chunks, rendered on demand, cached by
what each chunk shows, and played through Media Source Extensions with the
picture (H.264) and the sound (FLAC, exactly 2000 samples per frame) in
separate buffers. The final render is the same compiler at delivery quality,
followed by `podio master`.

Measured on this machine (`docs/research/08`, `14`, `16`): a chunk renders in
0.3 to 0.6 s from a cold start anywhere in an hour; a changed decision
re-rendered one chunk of 45 and played again in under a second; an hour
renders in about seven and a half minutes with exact frame and sample
counts.

## Alternatives rejected

- **Compositing in the browser** from the camera files. Instant, but the look
  then exists twice, and the two stop matching.
- **MLT**, the engine under Kdenlive. One look, but 3.7 to 5 times real time
  against ffmpeg's 11 to 20, and 1.5 s or more for a cold chunk.
- **AAC for preview sound.** Independently encoded chunks ran 235 ms late after 88 s while the browser's own buffer report looked continuous.

## Consequences

- There is one implementation of every layout, in `blood/src/render`.
- An edit that shifts the show re-renders every chunk after it, because
  chunks are cut on a fixed grid of the output.
- The cache grows with every edit and needs a bound.
- Sound must be placed by timestamps, not by counting decoded samples:
  compressed sources carry a start offset (`docs/research/20`).

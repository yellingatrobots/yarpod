# Brief: render, fixes from an independent review

You own: `src/render/**` and `test/render/**`.

An independent reviewer read the renderer and reported defects, each with a
reproduction: `docs/research/20-review-render.md`. Read it, reproduce each
finding below as a failing test first, then fix the cause.

1. **Sound is placed by the source's timestamps, not by counting what
   arrives** (finding 1). A chunk's sound must start at the exact sample the
   timeline asks for whatever the container and codec: PCM in `.mov`, AAC in
   `.mp4` whose first packet has a negative timestamp (the raw takes:
   `/home/jshlyd/sbox/yellingatrobots/ep30/pt1/josh.mp4`), audio-only AAC in
   `.m4a`, Opus in WebM (a voice-over recorded in a browser will be one of
   those two), AIFF (the music). Test each: the same range rendered as one
   chunk and as several chunks decodes to the same samples, and a known
   marker in the source lands on the expected sample.
2. **Rail and shelf keep the share's shape** (finding 2): fit the share
   inside its rectangle whatever its size, as overlay already covers the
   frame whatever its size. Shares in the real material are 1920x970,
   1372x1078, 1918x1058, 1840x1078 and 1470x1078.
3. **A sound that runs past the end of its file is an error** (finding 3),
   as a short picture already is: the render fails with a message naming the
   file and the range, and nothing is cached.
4. **The key depends on what shows, not on how it is split** (design 2): two
   adjacent shots that continue one another (same source, same layout, the
   second starting where the first ends) are merged before the key and the
   arguments are computed.
5. **The cache is bounded** (design 1): `renderChunk` and `renderStill` take
   the same cache directory; after a write, when the directory holds more
   than a limit (20 GB by default, passed in), the least recently used files
   are removed until it is under. Scratch folders from a killed process are
   removed when they are older than a day.

Leave the other findings; say in your report which you left.

Budget: 35 minutes.

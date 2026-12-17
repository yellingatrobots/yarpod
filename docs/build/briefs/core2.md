# Brief: core, fixes from an independent review

You own: `src/core/derive.ts`, `src/core/parse.ts`, `src/core/clock.ts`,
`src/core/defaults.ts`, `src/core/index.ts`, and `test/core/**` except
`time.test.ts`.

An independent reviewer read core and reported defects, each with an input
that shows it: `docs/research/19-review-core.md`. Read it, reproduce each
finding as a failing test first, then fix the cause. Decisions for the ones
that need one:

1. **Covers of cuts that are close together** (finding 1). The frames
   between two cuts are shared, never painted twice: the earlier cut's
   after-leg takes up to half of the gap (rounded down), the later cut's
   before-leg the rest, each no longer than it asked for. Every covered cut
   keeps a leg on each side whenever at least one frame is available there.
   Remove the exemption for overlapping legs from the property test and
   state the property so it holds for cuts any distance apart.
2. **A segment with no video is only a marker** (finding 2). It does not end
   a shot, a sound or a cover leg. Only a segment whose slot has a video
   interrupts playback.
3. **Media must have what is asked of it** (findings 3 and 4), checked in
   `parseDecisions` and `parseEpisode`: a slot's video has a picture; a
   voice-over has sound; the opening has picture and sound and is at least
   `OPENING_PICTURE_FRAMES` long (its sound is clipped to its own length
   when shorter than `OPENING_SOUND_FRAMES`); the stock closing has picture
   and sound (clipped to its length, black after); the transition music
   reaches `MUSIC_TAIL_START + MUSIC_TAIL_FRAMES`, and a slot's
   `musicHeadFrames` keeps `MUSIC_HEAD_START + musicHeadFrames` inside it; a
   take has picture and sound; a share has a picture, and its active ranges
   and any picture decision naming it lie inside its length.
   Note: the library's opening and closing are 23.976 fps files whose
   `frames` is their own picture count (528 and 295); the renderer conforms
   them to 24 fps, so compare lengths as given.
4. **A part is as long as its shortest take** (finding 5): `parseEpisode`
   requires exactly that, and `offset` values that lay the parts end to end
   with `Episode.frames` their sum. Fix the test generator that made takes
   three frames longer.
5. **Bounds** (findings 7 and 8): every frame count is at most 24 hours of
   frames; paths are absolute; an episode has at most 16 parts and a
   decision list at most 2000 decisions. Say so in each error.
6. **Sound levels** (finding 6) stay at 0 dB: the music file's own level is
   what was measured 10 dB under the voice. No change.
7. The reviewer's design notes on `derive`'s assertion boundary and on the
   cost of many overrides: make `derive` assert the same validity
   `parseDecisions` guarantees by calling one shared checker, and make the
   override pass linear in the number of spans plus overrides.

Property tests for 1, 2 and 4 before the fixes; one example test per new
parse rule. `derive`'s output for the real episode must not change except
where a finding says it should: before you start, save the timeline that
`derive` gives for `~/.cache/yarpod/research/ep29-prep/` with the decisions
in its `yarpod/decisions.json` (load the episode with ingest's
`loadEpisode`), and afterwards explain every difference in your report.

Budget: 35 minutes.

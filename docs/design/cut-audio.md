# A cut's audio, set for each host

Asked for by the owner on 2026-12-21, as he went to bed. Nothing could be
asked back: what is under "Read as" and "Assumed" is the orchestrating
session's and waits for his review.

## What was asked, in his words

> the cuts need work. i need to be able to have the cuts of the audio be
> aligned differently for each host. i.e bring ians audio in while only
> just plays. and that needs to be visually represented.

## Read as

A cut takes a stretch out of the picture and out of both microphones at the
same two frames. He wants each host's audio to leave and to come back at
frames of its own. His example: after the join only Josh is heard, and
Ian's audio is brought in a little later. Or the other way: a host's last
word rings on over the new picture. And he wants to see, on each host's
track, where that host's audio stops and starts.

## The contract (`src/core/types.ts`)

```ts
/**
 * Where one host's audio is cut, in frames from the cut's own Stop and Start:
 * the start and the end of its range. Negative is earlier, positive is later,
 * 0 is the cut's own frame. On the screen `in` is his Stop and `out` his Start.
 */
export interface CutAudio {
  /** His audio from before the cut stops this many frames after the cut's Stop. */
  readonly in: number;
  /** His audio from after the cut starts this many frames after the cut's Start. */
  readonly out: number;
}

export type CutDecision = DecisionBase & {
  readonly kind: "cut";
  readonly range: Range;
  readonly cover: Cover | null;
  readonly certainty: "certain" | "judgment";
  /** Each host's audio at this cut. Both 0 for both hosts: the audio is cut where the picture is. */
  readonly audio: Readonly<Record<HostId, CutAudio>>;
};
```

With `s` and `e` the cut's Stop and Start on the source clock and `J` the
output frame of its join, a host's audio from before the cut plays up to
source `s + in`, which is output `J + in`; his audio from after the cut
starts at source `e + out`, which is output `J + out`. Both sides stay in
sync with the picture: nothing is slid.

- `in < 0`: he stops early and is silent up to the join.
- `in > 0`: he runs on past the join, with the audio the cut removed, over
  the new picture.
- `out > 0`: he comes in late and is silent from the join until then.
- `out < 0`: he comes in early, before the join, with the audio just before
  the cut's Start.
- `in <= out` always: a host's audio is one track and cannot play two
  moments at once. Where `in < out` he is silent for the difference.

Rules that go with it:

- `parseDecisions` refuses a cut whose `audio` has a value that is not a
  whole number, an `in` greater than its `out`, an `in` greater than the
  cut's length, or an `out` less than minus the cut's length (the audio a
  host runs on or comes in early with is the cut's own). A stored cut with
  no `audio` is read as 0 for both hosts.
- `derive` shortens what does not fit, as it does a cover's legs: a host's
  audio never runs on or comes in early across another cut or an edge of the
  show, and never stops earlier or comes in later than the stretch it is in
  is long. Cuts that touch are one join: the first one's `in` and the last
  one's `out`.
- At a join where a bumper plays, what a host runs on with is heard over the
  head of the video, and what he comes in early with under its tail (the
  owner, 2026-12-27). Until then neither was heard there. The two together
  are never longer than the video: they share it as cover legs share a
  stretch. This holds for a cut that ends at a segment and for a segment's
  own audio.
- With every value 0 the timeline is, sound for sound, what it was before
  this work.

## A segment's audio (2026-12-27)

A segment has the same `audio`, and a `stop` (`SegmentDecision` in
`src/core/types.ts`): `in` is from its `stop`, `out` from `at`, where the
show starts again.

- `parseDecisions` refuses a `stop` after `at` or before the show starts, an
  `in` greater than the frames the segment removes, and an `out` less than
  minus those frames. An `in` may be greater than its `out`: over a video
  the two are heard at different frames. A stored segment with no `stop` and
  no `audio` is read as `stop` equal to `at` and 0 for both hosts.
- Without a video the segment is a plain cut, and `derive` shortens its audio
  as it does a cut's: nothing runs on for longer than the host comes in late.
- A segment that removes nothing and has no video is no join: its audio is
  not heard. Where a cut ends at a segment that removes nothing, the cut is
  the join and the segment's audio is not heard either.
- `segmentLimits` in `src/core/segment-cut.ts` gives how far the Stop, the
  Start and each value of the audio can go.
- A cut that ends at a segment keeps a cut's rule that `in` is never after
  `out`. There a host can run on over the bumper only as long as he also
  comes in late after it, and come in early under it only as long as he
  also stops early before it. A segment's own audio has no such tie.

## The interface

- Josh's and Ian's audio tracks draw what is heard: each track follows its
  own host's sounds on the timeline, not the picture's cuts. A host who is
  silent near a join shows a gap; one who runs on or comes in early shows
  that audio there.
- At a cut or bumper where a host's audio differs from the picture, his
  track marks where his audio stops and starts.
- A cut or bumper has the same six controls in its own inspector. Stop and
  Start are positions in the recording. Move both moves the whole segment.
  A segment without a video has these controls only if it removes frames.
  Otherwise it has just At. Watch and Review show how much it removes on
  the segment itself, not as another cut.
- The inspector shows where each host's audio stops and starts,
  with steppers: "Josh audio · Stop", "Josh audio · Start", and Ian's. The
  keys `1` to `6` pick one of six things: the cut's Stop and Start, Josh's
  audio Stop and Start, Ian's audio Stop and Start. `7`, `8` and `9` pick
  the voice-over's In, Out and Position. `T` switches within the picked
  pair or cycles through the three voice-over values. Only one row lights
  up. `Alt+←/→` moves it a frame, with `Shift` five. `E` sets it at the
  playhead. A move stops where more would not be heard. It starts no
  playback. A running loop goes on from the top.
- Where a cut ends at a bumper's Stop, adjust the audio Stop on that cut.
  If the bumper removes nothing, adjust the audio Start there too.
- On a bumper, Uncut (`U`) plays the show without the segment. Cut only
  (`C`) plays just the frames it removes and is unavailable if it removes
  none. Around (`A`) and Preview play the transition. `R` loops the
  current pass.
- A button, "Put audio back at the cut", sets both hosts' audio to 0 on
  the cut or bumper and says what the four values were. No key does it.

## Assumed, for the owner to review

1. The words on the screen are "Josh audio" and "Ian audio", with Stop and
   Start. They were In and Out until the owner changed them on 2026-12-22:
   at a cut's In the show went out, and at its Out it came in.
2. A host's audio can be made longer over the join only with what the cut
   removed, not slid in from elsewhere.
3. The proposer makes cuts with the audio at 0. Learn does not look at it.
4. A bleep's mark on the timeline stays where the picture's cut puts it,
   also when that host's audio was moved a few frames there.

## Built, reviewed, and what is left

Built on 2026-12-21 and 22 while the owner slept, core by one family and
the interface by the other, each reviewed by the other
(`docs/research/43` to `45`). The last fixes answer reviews 44 and 45 and
were not reviewed again. `nix develop -c pnpm check`: 965 passed, 6
skipped.

Also changed, because the reviews found it: a segment's setup is told what
each host is heard saying, not what the picture's cuts leave; an episode
measured shorter pulls a shortened cut's audio inside the bounds.

Left as they are:

- Nobody has listened to a cut tuned this way. A worker saw the sound
  around the join rendered, fetched and played in Firefox, and saw Ian's
  track empty for the 12 frames he was asked to come in late.
- A bleeped word that a host's audio brings back is in the setup's
  transcript as a word, as every bleeped word on air is.
- `/api/turns`, which the script pane reads, still holds a word that
  reaches past its part inside the part.
- The keys `1` to `6` are the builder's choice. The owner has not ruled on
  them.
- The contract still names the two values `in` and `out`.

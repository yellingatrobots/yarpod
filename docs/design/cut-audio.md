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
  audio never runs on or comes in early across another cut, a bumper or an
  edge of the show, and never stops earlier or comes in later than the
  stretch it is in is long. Cuts that touch are one join: the first one's
  `in` and the last one's `out`.
- With every value 0 the timeline is, sound for sound, what it was before
  this work.

## The interface

- Josh's and Ian's audio tracks draw what is heard: each track follows its
  own host's sounds on the timeline, not the picture's cuts. A host who is
  silent near a join shows a gap; one who runs on or comes in early shows
  that audio there.
- At a cut whose audio differs from the cut, each host's track marks where
  his audio stops and where it starts.
- The cut's inspector has, for each host, where his audio stops and starts,
  with steppers: "Josh audio · Stop", "Josh audio · Start", and Ian's. The
  keys `1` to `6` pick one of six things: the cut's Stop and Start, Josh's
  audio Stop and Start, Ian's audio Stop and Start. `T` switches within the
  pair. The keys that move a cut's edge move the picked one (`Alt+←/→` a
  frame, with `Shift` five; `E` puts it at the playhead). A move of a host's
  audio changes the value and plays nothing; a loop that is running goes on
  from the top. A move is held where more of it would not be heard.
- A button, "Put audio back at the cut", sets a cut's audio to 0 for both
  hosts and says what the four values were. No key does it.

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

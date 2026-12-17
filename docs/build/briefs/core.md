# Brief: core (derive, parse, clocks)

You own: `src/core/derive.ts`, `src/core/parse.ts`, `src/core/clock.ts`,
`src/core/defaults.ts`, `src/core/index.ts`, and `test/core/**` except
`time.test.ts`.

Build everything `docs/design/modules.md` lists under core. Every picture and
sound the owner sees comes out of `derive`, and it also runs in the browser,
so it is pure: no `node:` import.

## What the rules leave open, decided here

The rules are in `docs/design/decisions.md`, "The show's rules, as derive
applies them". In addition:

1. **A valid decision set** (`parseDecisions` enforces it, `derive` asserts
   it): ids non-empty and unique; exactly one `show`; at most one `coldOpen`
   and one `closing`; every range non-empty and inside the episode; `show`
   and `coldOpen` do not overlap; every cut lies wholly inside `show` or
   wholly inside `coldOpen`; cuts do not overlap each other (touching is
   fine); a segment's `at` is inside `show`, not inside a cut, and no two
   segments share one; picture ranges do not overlap each other; a share
   layout names a share that exists in the part its range lies in, and that
   range lies in one part; cover legs are whole frames, zero or more; a
   slot's `musicHeadFrames` is at least `MUSIC_HEAD_FRAMES_MIN`.
2. **What plays**: `coldOpen` minus its cuts, the opening, `show` minus its
   cuts with each segment's slot video inserted at its `at` when it has one,
   the closing. Without a `coldOpen` the output starts with the opening.
3. **The layout of a played source frame**, first that applies: a picture
   decision covering it; a cover leg (the played frames immediately before a
   cut show `cover.before.host` alone, those immediately after it
   `cover.after.host`); a share that is active at that frame within an active
   range of at least `SHARE_FRAMES_MIN`, as
   `{ kind: "share", share, preset: "overlay", corner: "bottomRight" }`, the
   most recently started when several are active; otherwise two-up. A cover
   leg is shortened so that it never reaches past the edge of the stretch
   being played, another cut, a segment that inserts a video, or a part
   boundary.
4. **Shots** are maximal: a new one starts when the layout changes, the
   source jumps (a cut, a part boundary) or the kind of source changes. A
   `hosts` shot lies in one part. `decision` is the id of the picture
   decision, of the cut for a cover leg, of the segment for its video, of
   the closing for the closing picture, else null.
5. **Sounds**, all at `gainDb` 0:
   - hosts: for each maximal run of consecutive played source frames inside
     one part, one sound per host over the run's output range. A layout
     change does not split a sound.
   - the opening's sound from its frame 0, for `OPENING_SOUND_FRAMES` from
     the opening's first output frame.
   - at a segment's inserted video: nothing from the video itself; the
     music's head (`MUSIC_HEAD_START`, for the slot's `musicHeadFrames`)
     from the video's first output frame, then its ending
     (`MUSIC_TAIL_START`, `MUSIC_TAIL_FRAMES`) straight after; the
     voice-over, when the slot has one, from its frame 0, starting
     `VOICE_OVER_OFFSET_FRAMES` after the video's first frame.
   - the closing's sound from its frame 0 for `CLOSING_FRAMES`; a closing
     slot's voice-over by the same offset rule.
   Every sound is clipped to the end of the timeline; none is empty.
6. **The closing picture** lasts `CLOSING_FRAMES` from the frame after the
   last played frame of the show: the closing slot's video from its frame 0
   for as long as it lasts, then black; with no slot video, the stock
   closing's picture.
7. **Markers**: `coldOpen` at 0; `show` at the output frame of its first
   played frame; a segment where its video starts, or where the conversation
   carries on when it has none; a cut at the join (the output frame of the
   first played frame after it); a picture decision at its first played
   frame, omitted when none of it plays; `closing` at the closing's first
   frame. An episode without a closing decision has no closing marker.

`defaultCover`: the host who speaks more words in the `COVER_LEG_FRAMES_DEFAULT`
frames before the cut goes before it, the other after it, each leg
`COVER_LEG_FRAMES_DEFAULT` long; Josh first when neither speaks.

## Tests

Property tests first (`@fast-check/vitest`), over generated small episodes
(one or two parts of 600 to 6000 frames, with and without shares and words)
and generated valid decision sets:

- shots tile `[0, frames)` exactly, none empty;
- every `hosts` shot lies in one part, inside `show` or `coldOpen` and
  outside every cut;
- `frames` equals the played cold open, plus 417, plus the played show, plus
  the inserted videos, plus 295;
- under every `hosts` shot each host has exactly one sound covering each
  output frame, mapped to the same source frame as the picture; under clips
  and black there is no host sound;
- every source frame of `show` minus cuts appears exactly once, in order;
- removing a cut lengthens the timeline by exactly its length; giving a slot
  a video lengthens it by exactly the video's length;
- `derive` gives the same timeline for any order of the same decisions;
- `sourceToOut` and `outToSource` undo each other on played frames, and
  `sourceToOut` is null inside a cut;
- the frames either side of a covered cut have the stated single layouts
  unless a picture decision covers them;
- `parseDecisions` accepts every generated set and what it returns derives
  without an assertion failing; one example test per rule in item 1 shows a
  `DecisionError`.

Then examples with the show's numbers: a 328-frame cold open puts the
opening at 328 and the show at 745, with the opening's sound over
`[328, 857)`; a two-part episode with a cut across the part boundary.

Budget: 40 minutes.

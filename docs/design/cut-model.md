# The cut: what is confusing, and what is not modelled

Status: **open**. This is the record of a session with the owner on
2026-12-22. It states a problem. It settles nothing except what is under
"Settled in that session". Read it before any work on cuts, on the clocks
of the inspector, or on `CutDecision`.

## What the owner said, in his words

> Let's work on the application design of a "cut" It's pretty confusing.

> 1. The emptyslot/bumpers are set based on source clock. they can be
>    anchored on source clock, but in the view they should show the main
>    timeline clock (I don't remember what you called that).
> 2. All timeline/cut/bumper values showing where a decision is placed need
>    to be editable and change the location of the decision.
> 3. shifting a frame around a cut automatically plays through so as i'm
>    ajusting it's constantly playing. shifting the ins/outs of audio on a
>    cut should just change the value.
> 4. for the cut language we can use stop and start i guess.

> We need to do much more data modeling with this and determine if we even
> want to use this approach.

## The first thing to ask him

He did not say what "this approach" is. It can be any of these, and each
gives different work:

- a cut as one range, with each host's audio as offsets from that range;
- positions stored on the source clock and shown on it;
- the words Stop and Start;
- tuning by steppers and keys with a replay after a move (decision 14);
- decisions on a derived timeline at all (ADR 0001).

Do not model anything before he answers this.

## Settled in that session

Built and shipped on 2026-12-22, read from items 3 and 4. He has not seen
either on the screen, and nobody has run them in a browser.

- On the screen a cut's edges are **Stop** (the show stops) and **Start**
  (the show starts again). Each host's audio has a Stop and a Start of its
  own. He said "i guess": the words are provisional.
- A move of a host's audio saves the value and plays nothing. A loop that
  is running goes on from the top. Since 2026-12-23 a move of the cut's own
  Stop or Start plays nothing either, and every position can be typed.

## A cut today

Facts, from `src/core/types.ts`, `src/core/parse.ts`, `src/core/derive.ts`
and `docs/design/cut-audio.md`.

- `range`: half-open, on the source clock. `range.start` is the first frame
  removed. `range.end` is the first frame that plays again.
- `audio[host].in` and `.out`: signed frame counts from `range.start` and
  from `range.end`. The host's audio from before the cut plays up to source
  `start + in`; his audio from after it starts at source `end + out`.
  `in <= out`, `in <= length`, `out >= -length`.
- The same thing in absolute frames: a host loses the source stretch
  `[start + in, end + out)` and is silent for `out - in` frames.
- `cover`: two legs, each a host and a count of frames.
- `certainty`: `certain` or `judgment`.
- Rules: cuts do not overlap; a cut is wholly inside the show or the cold
  open; no segment starts inside a cut, but one can start at `range.end`.
- Cuts that touch are one join. It plays the first cut's `in` and the last
  cut's `out`; the inside pair is stored and not heard.
- On the output clock a cut is one frame, its join (`Marker.out`).

## What is confusing

1. **In and Out meant the opposite of an editor's.** In an editor they mark
   what plays. On a cut they marked what is removed, so the show went out at
   In and came in at Out. Every other decision (show, cold open, picture
   override, voice-over) uses them for what plays. The screen now says Stop
   and Start; the contract does not (see 6).
2. **Start has two readings.** "The cut's Start" can be read as where the
   cut starts, which is its Stop. In the code `range.start` has the label
   "Stop" and `range.end` the label "Start". "Stops" and "Resumes" were
   offered and not answered.
3. **Two clocks on one screen.** The clock under the monitor is the output
   clock. The inspector shows a decision's position on the source clock.
   The list of decisions shows the output clock. A segment's "At" and the
   clock therefore show different times for the same moment.
4. **The output clock cannot show some positions.**
   - A cut's Stop and Start are the same output frame.
   - The show's In and the cold open's In are always the same output frame,
     whatever source frame they hold.
   - A segment and a picture override have no such limit.
5. **One row of steppers, three kinds of number.** A cut's Stop is a source
   timecode. A host's audio Stop is a signed count of frames from it. A
   cover leg is a count of frames.
6. **The names in the contract are the old words.** `CutAudio.in` is the
   host's Stop and `.out` his Start. The pick keys are `josh-in`,
   `josh-out`. `derive.ts` reads `runsOn.audio[host].in` and
   `comesIn.audio[host].out`. `out` also names the output clock
   (`Shot.out`, `Sound.out`, `Marker.out`).
7. **A host's audio has three values.** The one asked for (the draft), the
   one stored, and the one heard. `derive` shortens what does not fit, and
   the inspector shows the heard value (`heardTiming`, `audioLimits`,
   `inRoom`, `fitAudio` in `src/ui/cut-audio.ts` and `src/ui/trim.ts`). A
   stored value can be larger than what the screen shows.
8. **A host's audio follows the cut.** The offsets are from the cut's
   edges, so a move of the cut's Stop moves both hosts' Stops. A shorter cut
   pulls the audio in ("Audio pulled in to fit the shorter cut").
9. **Half-open.** The frame that the Start names is kept. Many editors show
   an Out that is the last frame included.

## Every position on the screen

| Value                        | Stored as                           | Shown as                      | Changed by               | On the output clock           |
| ---------------------------- | ----------------------------------- | ----------------------------- | ------------------------ | ----------------------------- |
| Show, cold open: In, Out     | source frames                       | source timecode               | steppers, playhead       | In is always the same frame   |
| Picture override: In, Out    | source frames                       | source timecode               | steppers, playhead       | can be shown                  |
| Segment (slot, bumper): At   | source frame                        | source timecode               | steppers, playhead       | can be shown                  |
| Cut: Stop, Start             | source frames                       | source timecode               | steppers, keys, playhead | both are the join             |
| Cut, each host: Stop, Start  | signed frames from the cut's        | signed frames, as heard       | steppers, keys, playhead | join plus the value           |
| Cut: cover legs              | frame counts                        | number                        | typed                    | not a position                |
| Voice-over: In, Out          | frames into its recording           | timecode of the recording     | steppers, keys, playhead | not a position in the show    |
| Voice-over: Position         | frames after the slot's first frame | timecode                      | steppers, keys, playhead | slot plus the value           |
| Sting                        | frames into the bumper              | number                        | typed, `H`               | slot plus the value           |
| Closing                      | nothing: it follows the show        |                               |                          |                               |
| Clock under the monitor      |                                     | output timecode of what plays |                          | in Uncut: the restored show's |
| List of decisions, flags     |                                     | output time of the marker     |                          |                               |
| Pass bar, marks, script pane |                                     | source timecode               |                          |                               |

No position can be typed. A click on a value moves the playhead to it.

## Not built, and why

- **Item 1** (slots show the output clock) and **item 2** (every position
  can be edited) wait for three answers:
  1. Which clock does a cut show? (a) Stop is the join and Start is Stop
     plus the removed length, which is what the clock reads in Uncut;
     (b) a cut stays on the source clock, with a label. Proposed: (a), with
     show and cold open left on the source clock with a label.
  2. Does "editable" mean a typed timecode in the clock the value is shown
     in, with the steppers kept? The click that seeks then needs a button.
  3. Does a move of the cut's own Stop or Start also stop replaying? That
     changes decision 14 again.
- **The contract rename** (`in`, `out` to `stop`, `start`) changes stored
  `decisions.json`. It needs a reader for the old names and his yes.
- **A voice-over's moves** and the sting's replayed the transition until
  2026-12-27. Now no edit starts to play (decision 14).

## Modelling not done

Questions a model of the cut must answer. None is answered.

- Is a cut one thing, or three: a removal from the picture and one from
  each host's audio?
- Is a host's audio stored as an offset from the cut or as a source frame
  of its own? Should it follow the cut when the cut moves?
- Is there one stored value, or does the store keep what was asked for and
  the screen show what is heard?
- Which clock is the owner's? If it is the output clock, what does every
  value in the table show, and what does a typed value do when the edit
  itself changes the output clock?
- What is a join of touching cuts: two decisions or one?
- Does a cover belong to the cut or to the join?
- What are the units on the screen: timecode, frames, seconds?
- What does a step do when it crosses another cut or a bumper?

## Models to assess

Listed by the session, not assessed, not the owner's.

- **A. As now.** One range, each host's audio as offsets from it.
- **B. A range for each track.** Picture, Josh and Ian each have a Stop
  and a Start in source frames. Nothing follows anything. The rules that
  `parse` holds as inequalities become rules between three ranges.
- **C. The join is the thing.** A decision is a place in the show with
  what is removed there. It fits the output clock and touching cuts. It is
  far from ADR 0001's stored form.
- **D. What plays, not what is removed.** The show is a list of kept
  stretches, and In and Out get their editor's meaning back. It reverses
  ADR 0001.

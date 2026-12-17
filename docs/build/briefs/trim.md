# Brief: zoom on the timeline, and tuning a cut by ear

Mode: changelord (this replaces the mode line above).

You own: `src/ui/**` and `test/ui/**`. The server is done and frozen for
you; say under "Contract" what it lacks.

This is interaction design first and code second. Design it, then build it.

## What the owner asked for, in his words

> 1. I need to be able to zoom on the timelines view.
> 2. I need better control of the cuts. This means viewing: (a) what it
>    looks like uncut, (b) viewing just the cut portion, (c) viewing around
>    the cut and then manually adjusting the in and out of the cut.
>
> 2 is because the autopass is making cuts which are good in principle but
> the audio is a bit off and it needs fine tuning.

Asked whether today's ergonomics for fine tuning are good: "not great".
Asked whether he wants to drag the in and out on a waveform: "steppers are
fine. I don't drag for precision but when an in/out is placed I need to play
around it easily to see how it plays." And: "I also want play around. Like
some seconds before, some seconds after and then be able to adjust quickly
using keys." He edited in Premiere for years; where Premiere has a key for
something, use it. He approved these: `=` zoom in, `-` zoom out, `\` fit the
whole show, Ctrl+wheel to zoom at the pointer.

## What exists

A cut's inspector has In and Out steppers (-1 s, one frame back, one frame
on, +1 s, set to the playhead), Preview, and Loop edit (`R`), which plays
around the join in the finished show. The keys are in `src/ui/keys.ts`; the
handler ignores any key pressed with Ctrl, Alt or Meta.

New from the server (`docs/design/api.md`):

- `GET /api/without/:decisionId` and its chunk routes: the show without one
  decision. In that timeline the frames a cut removes are there to play.
- `GET /api/peaks/fine?start=S&end=E`: eight loudness values per source
  frame, where today's `GET /api/peaks` has one per six frames.

## What to build

1. **Zoom on the timeline**, from the whole show down to a few seconds
   across its width, with the approved keys and Ctrl+wheel. The playhead
   stays in view while playing. Everything on the timeline scales with it:
   the decisions, the ruler, the bleeps, the sound. Zoomed in, the sound is
   drawn from the fine peaks.
2. **Three ways to play a cut, in the main monitor**, each one key and one
   button:
   - **uncut**: the recording through the cut as if it were not made;
   - **cut only**: just what the cut removes;
   - **around the join**: the finished show across the join.
   Each plays from some seconds before to some seconds after (2 s each by
   default, his to change, remembered). The monitor and the timeline say
   which of the three is playing, and show where the cut's in and out fall.
3. **Adjusting by keys while it plays around.** One edge of the cut is the
   active one, in or out, and one key switches it. Keys move the active edge
   one frame and five frames either way, and one key sets it to the
   playhead. After every adjustment the same view plays around again by
   itself, so he hears the result without another key. Holding a key does
   not flood the server: the moves are gathered and saved once.
4. **Words at the edges.** Beside the In and Out, the last few words kept
   before the cut, the first and last words it removes, and the first words
   kept after it, from `/api/turns`, following the edges as they move.
5. The steppers stay. The review board offers the same as the watch room.
   The help dialog lists every key.

A move the server refuses (an in past the out, a cut into another cut) puts
the edge back and says why.

## Check

`nix develop -c pnpm check` passes; a lint holds every function to a
cyclomatic complexity of 20, and `src/ui/app.ts`, `slots.ts`,
`inspector.ts` and `voice.ts` have higher figures of their own that may not
rise. Tests first for the logic, each seen failing: the frame-to-pixel
arithmetic of the zoom (zooming about a point keeps that point still; the
ends clamp), the range each of the three views plays for a cut, the
gathering of held-key moves, the key map.

In a browser, against a real server on your own scratch copy of episode 29
(`docs/build/reports/art.md` says how; `~/.cache/yarpod/research/ui2/ep29`
is open in another server and has five cuts, `cut-10058` among them): play
each of the three views of a cut and see the clock cover the right range;
move the in two frames and see the decision change once and the view play
again; zoom in, out and to fit. Screenshots looked at, in Chromium, and one
in Firefox (the owner's browser): `firefox --headless --screenshot`. No
model calls, nothing paid. Stop your server when done.

Your report has one more section, `## Design`: the keys you chose, as a
table, and the flow of tuning one cut in the fewest keystrokes.

Budget: 40 minutes. If time runs short, finish in the order given and say
what is missing.

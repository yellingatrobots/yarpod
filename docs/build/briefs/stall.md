# Brief: the render that never ends

Mode: changelord (this replaces the mode line above).

You own: `src/render/**`, `test/render/**`.

Read `docs/research/ep30-stall/README.md` first: what fails, the command,
what was ruled out, and a lead that works by hand.

The defect: on episode 30 the picture changes from two-up to the
screen-share overlay at output frame 19613 with no cut there. ffmpeg stalls
on every render unit that holds that change: preview chunk 408 never
arrives, and the final render stops at its deadline. It is the top defect of
the project: "done" means episodes 29 and 30 both render.

## What to do

1. **Reproduce it as a failing check** through this module's own functions,
   not a hand-built command, on the real media. Make your own scratch copy
   of each episode (links to the media and the prepared takes, a copy of
   `yarpod/decisions.json`; `docs/build/reports/last.md` says how the last
   worker did it): `~/.cache/yarpod/research/rawtest/ep30` and
   `~/.cache/yarpod/research/ui2/ep29` are open in running servers, which
   you leave alone.
2. **Look for the cause**, for ten minutes at most: why this unit and not
   the five other changes of layout in ep30, nor the many units of ep29
   where a cover leg follows a two-up read from the same two files. Say what
   you found, or that you did not find it.
3. **Fix it.** The lead: read each source file once per render unit and
   `split` it in the graph for the shots that need it, instead of opening it
   once per shot. If you find a smaller or better-founded fix, take it and
   say why.
4. **Show it**, with the numbers in your report:
   - the reproduction passes;
   - every preview chunk of ep30 renders, picture and sound, each inside its
     deadline;
   - the final render of ep30 completes, with the frame and sample counts
     the timeline says;
   - the pictures did not change: for every chunk of ep29 that holds a cut
     or a slot, 30 more spread over the show, and 40 chunks of ep30 that
     rendered before, the decoded frames from the renderer as it is on
     `first-pass` and from yours are the same (`-f framemd5`), or you state
     exactly what differs and why. Render the old ones before you change
     anything. The same for the sound of 10 chunks of each episode.
5. **A test without media** on the command that is built: what your fix
   guarantees (a file read by two shots of one unit is opened once, say),
   and that every pad of the graph is connected.

Change `CACHE_VERSION` if a chunk's bytes can differ from before.

A lint holds every function to a cyclomatic complexity of 20
(`.oxlintrc.json`).

Budget: 40 minutes. If the cause stays unknown and the lead does not hold
on every chunk, stop and report what you ruled out; do not ship a guess.

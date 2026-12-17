# Brief: the interface, second part (starting point, slots, generation, master)

You own: `src/ui/**` and `test/ui/**`.

The interface, the real server and every module behind it are joined on your
branch. Start the real server with
`nix develop -c node src/server/main.ts ~/.cache/yarpod/research/ui2/ep29 --no-open --no-propose --port <free port>`
(your own copy of episode 29's folder: an hour long, with a proposed edit already applied; another server is running on the original folder, so use only this copy and a port other than 4940) and work
against it. Delete the stand-in server under `test/ui/` and anything that
only it used; the real one replaces it.

Wire the parts of the screen that were waiting for server routes, using
`docs/design/api.md` from "The starting point" to the end:

- **Starting point** (in the header): run it again with a note; while it
  runs, say so without blocking the screen; list the proposals; pick one and
  see what would change against the current decisions (decisions added,
  removed and moved, and the change in running time); apply it.
- **A segment's slot** (in the segment inspector, and the closing's):
  1. the setup: the topic and bullets from `/api/setup/:segmentId`, there
     to read while writing;
  2. the still prompt box, with Enhance and Undo. Enhance replaces the text
     with the server's answer and Undo restores what was there before;
  3. Generate: three candidates arrive when the job is done, shown side by
     side; a refusal shows the model's words in that candidate's place;
     picking one makes it the slot's still;
  4. the motion prompt box, with Enhance (which sends the picked still's
     path) and Undo; a model picker fed by `/api/models` in which every
     model shows its gate as a coloured chip with the note behind it and its
     price for the chosen length; 8 or 12 seconds (8 for a bumper, 12 for
     the closing by default); Generate video;
  5. when the video is done it is in the slot: the timeline changes and the
     player picks it up.
  None of this blocks playback. The owner starts a generation and keeps
  watching.
- **Jobs**: a small tray that shows what is running and what finished or
  failed, fed by `/api/events` and, on load, `/api/jobs`.
- **The ledger**: credits reserved against the ceiling, as a meter, in
  dollars.
- **Bake-off**: from the motion prompt box, a way to tick several models and
  run the same still and prompt through all of them, with the results side
  by side and playing together, and one to pick.
- **Render**: a button that renders the final and masters it, with progress,
  ending in the two file paths.
- **Bleeps**: podio's bleeps are in the episode; show each as a small marker
  on the waveform and in the script, so the owner can hear whether each one
  lands (he is trying a new bleeping method).

Generation calls cost money or quota. Do not press Generate, Enhance, the
bake-off or the starting point against the real server yourself, except: one
Enhance of a short prompt, and one `GET /api/setup` for one segment, to see
real answers in the screen. Everything else you check by driving the page
with canned responses (intercept the requests in the browser through the
DevTools protocol, or point the page at a stand-in for those routes only).

## Check your work

`pnpm check` passes. In headless Chromium and headless Firefox, with the
real server on episode 29: screenshots of the watch room and the review
board with a segment's slot open, of the model picker with its gate chips,
of a proposal being compared, and of the job tray; look at each with the
read tool and fix what is broken. Confirm that playback still advances and
that a cut still round-trips.

Budget: 50 minutes.

## Two things seen in the joined application

- The first screenshot of the joined application shows the picture
  pillarboxed inside the player's box. Make the player's box 16:9 so the
  picture fills it.
- The server answers `POST /api/render` with `{ job }` and reports the
  result as `{ mov, mastered?, path, revision }`.

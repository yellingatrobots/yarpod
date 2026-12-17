# Brief: the interface (watch room, review board, script pane)

You own: `src/ui/**` and `test/ui/**`.

The owner looked at three prototypes of the editing screen and chose two of
them to keep, as two views of the same state: **A, the watch room** (the
player is the surface, decisions arrive as the playhead approaches) and
**C, the review board** (a strip of decisions, one inspected at a time, the
join looping). B's script, where words are selected to make a cut, becomes a
pane that either view can open. The prototypes, with screenshots, are in
`/home/jshlyd/tech/yarpod/prototypes/watchdown/`; their report is
`docs/research/15-watchdown-prototype.md`. Read `watch.js`, `views.js`,
`player.js`, `decisions.js`, `drawers.js` and `watch.css` there and keep what
worked: the look, the layout, the keys.

Now build the real thing: the same screens, driven by the server's interface
in `docs/design/api.md` and the types in `src/core/types.ts`, with a real
player. Plain TypeScript modules and CSS, no framework, no bundler. The
server serves `src/ui/*.ts` with types stripped, and `src/core/*.ts` under
`/core/`, so import core as `../core/time.ts` etc. only for types and for
pure helpers that exist in your worktree (`time.ts`, `rules.ts`).

## What the owner asked for, in his words

> It is probably better for me if the decisions can be made in the context
> of the show itself. i.e. encode all of the rules (put a decision point
> between two segments and allow me to shift the timing) and as I'm watching
> it down, I get to that decision and can prompt/kickoff the image/video
> generation to run while I continue ahead. I also need to be able to watch.
> Mark a cut and have the system cover it as specified (maybe with the
> ability to adjust).

## Shape

- `index.html`, `app.ts`: load `GET /api/state`, keep it in one store, send
  every change as ops to `POST /api/decisions` with the current revision,
  replace the state with the answer, show an error from the server as it is.
  Listen to `GET /api/events`.
- `player.ts`: plays the timeline through Media Source Extensions from
  `/api/chunk/video/:n` and `/api/chunk/audio/:n`, video and audio in
  separate source buffers, the way
  `/home/jshlyd/tech/yarpod/prototypes/chunked-preview/index.html` does (it
  was measured gap-free in Chromium with H.264 and FLAC). It fetches ahead
  of the playhead, seeks anywhere, and after a change to the decisions it
  drops and refetches what changed and keeps its place: find the same moment
  of the recording in the new timeline through the markers and shots, and
  when that moment is gone, the nearest one after it. The clock shows time
  in the finished show. It must work in Firefox as well; if Firefox cannot
  play FLAC in MP4 through Media Source, detect that and say so on screen.
- `watch.ts`: the watch room. The player, the caption of what is being said
  (from `/api/turns`), the two hosts' waveforms (`/api/peaks`) with decision
  markers on them, "up next" for the approaching decision (it announces
  itself and opens on `N`, never by itself), the decision list with an
  inspector per kind.
- `review.ts`: the review board. The strip of decisions with a still each
  (`/api/frame`), the selected one's inspector, the player looping around
  its join (`R`), previous and next.
- `script.ts`: the script pane: turns with words; the word being spoken is
  lit; dragging across words and pressing `X` makes a cut over them; cuts
  are struck through; segments sit between the lines.
- Inspectors: `show` and `coldOpen` (nudge start and end by a frame, a
  second, or to the playhead); `segment` (title, position, and the slot:
  still prompt and motion prompt boxes, each with Enhance and Undo buttons,
  a Generate button, voice-over, music head length; the buttons that need
  server routes that do not exist yet are present and say "not connected
  yet" when pressed); `cut` (start, end, certain or judgment, cover on or
  off, which host first, each leg's length; a restore button that removes
  the cut); `picture` (range and layout; for a share: preset and corner);
  `closing` (the slot).
- Keys, as in the prototype: space, `J` `K` `L`, `,` `.` for a frame, `I`
  `O` to mark, `X` to cut the marked range with the default cover (the host
  who is speaking before it goes first, 100 frames each leg), `P` for a
  picture override over the marked range, `N` to open the approaching
  decision, `[` `]` previous and next decision, `R` to loop, `?` for the
  list, and a key to switch between the two views.

A new cut made by the owner has `origin: "user"`, `certainty: "certain"`.
Positions sent to the server are on the source clock; convert from the
player's output frame with the timeline's shots.

## A stand-in server for your own use

The real server is being written at the same time. Under `test/ui/`, write a
small stand-in that serves your files with types stripped
(`stripTypeScriptTypes` from `node:module`) and answers the routes of
`docs/design/api.md` from memory: a hand-made episode over the six minutes of
ep29 that the prototype prepared (its `media/` folder holds the two camera
files and the transcripts), a small `derive` of your own that is good enough
for that (two-up, single shots, cuts; no opening or bumpers needed), and
chunks rendered with `ffmpeg` the way the spike's `serve.mjs` does. It is
scaffolding: it is deleted when the real server lands, so keep it small.

## Check your work

- `pnpm check` passes. Pure helpers (output frame to source frame, which
  chunks changed between two timelines, the default cover's hosts) have
  tests.
- With the stand-in running, load both views in headless Chromium and in
  headless Firefox (`/run/current-system/sw/bin/chromium --headless=new`,
  `firefox --headless --screenshot`, each with a fresh profile directory),
  save screenshots under `test/ui/screenshots/`, look at them with the read
  tool, and fix what is broken. Drive Chromium through the DevTools protocol
  as the spike's `watch.mjs` does to confirm that playback advances, that a
  cut made with `I`, `O`, `X` reaches the stand-in as a `put` and that
  playback then skips it.

Budget: 60 minutes.

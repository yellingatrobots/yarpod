# yarpod: what was decided

The outcome of the design interview of 2026-12-16. "Owner" is Josh. The items
under "Assumed during the build" were best guesses made while he slept; he
reviewed every one on 2026-12-17 and they stand as written here. Evidence is
in `docs/research/NN-*.md`.

## What it is

A purpose-built editor for the _Yelling at Robots_ podcast. It replaces hand
editing in Kdenlive. `yarpod <episode folder>` starts a local server, ingests
the recording, proposes a full edit, and opens the editor in a browser. The
owner then watches the show down and changes what he disagrees with.

## Settled with the owner

1. **Decisions, not a timeline.** An episode is a short list of decisions
   (show, cold open, segments, cuts, picture overrides, closing, and the
   prompts for its art). The
   timeline is derived by rule. A finished episode has about 20 picture
   changes in 39 minutes [04].
2. **Edited in the context of the show.** The owner watches the edit as
   decided, sees each decision coming, moves it, marks cuts that are covered
   automatically, and starts generations that run while he keeps watching.
3. **Own format, own engine.** No Kdenlive in the loop. yarpod compiles the
   timeline to `ffmpeg` graphs. The preview is that same render in cached
   two-second chunks (H.264 video and FLAC audio in separate Media Source
   buffers) [14, 16]. The final is the same graph at delivery quality, then
   `podio master`. What yarpod cannot express becomes a new kind of decision.
4. **TypeScript end to end**, Node 24, a local server and a browser
   interface. Python stays inside podio. yarpod runs it as a command today;
   it is to become a component that yarpod composes, which is not designed
   or built yet (ADR 0005). podio serves this show first and may be changed
   freely.
5. **The proposer decides and reports.** It works in two looks. The first
   reads the whole episode and picks the passages; the second reads only what
   is said around each cut, with the time of every sentence, and sets the two
   edges (`src/assist/edges.ts`). At ingest, models make a starting
   point and apply it, each decision with a reason. Certain cuts (setup
   chatter, after the wrap, what a host says to cut, interruptions) apply
   quietly; judgment cuts apply and are flagged for a one-key restore. The
   owner can run it again with a note. No fixed target length. Segments are
   inferred from the show; Linear may feed it later.
6. **Learn.** Runs and corrections are logged. Learn drafts an edit to the
   proposer's instructions, shows the diff, replays it on earlier episodes,
   and changes nothing without the owner's yes.
7. **Models: the best for the job, either family.** Claude through
   `claude -p` or `pi`; OpenAI through `codex exec` or `pi`; Jev for cheap
   yes/no and scoring. `claude -p --json-schema` and
   `codex exec --output-schema` give checked JSON [11].
8. **Generation.**
   - The owner writes every prompt. yarpod shows the segment's setup (topic
     and a few bullets of what was said). Every prompt box has Enhance and
     Undo. Enhance reads the prompt as a brief, does what it says and puts the
     finished prompt in its place: "it should read my prompt and then do what
     it says but make it explicit" (the owner, 2026-12-28). What he leaves open
     is decided, and shots he asks for are written one by one, each in a place
     of its own. It first added a paragraph under his words, which came out as
     one scene. Nothing static and no timestamps (the owner, 2026-12-24).
     Enhance again is another take of his words.
   - Stills: always Codex first, with satire framing; three alternates to
     choose from, or the number the owner sets, 1 to 6 (the owner,
     2026-12-23). Each alternate is one agent. The page shows every agent
     from the moment the set is asked for, and each picture when its agent
     ends. Other routes only when Codex refuses.
   - A character that a prompt names is drawn from his picture in the
     library's `CHARACTER_REF` (the owner, 2026-12-24): the plush one for the
     cover, the real one for the thumbnail and every slot. The page says
     under the prompt whose pictures will be used.
   - The alternates of a set are to differ, much, and in the parts the owner
     turns on (2026-12-24): film, moment, camera, colours, people, robots
     (`src/core/variety.ts`). Each is off, random, or one he picks. With all
     off a still is his prompt as written. The image model has no seed and no
     temperature. Nothing is banned: that is his to say in the prompt.
   - The first still that is made for a place is his prompt as written, and
     the others of that set and of every later one follow the setting (the
     owner, 2026-12-28: "one generated the first time with no "randomness"
     and the addtional ones to conform to the setting"). A line under Generate
     says which it will be. After the first set it has One as written beside
     it, for a prompt that he changed. Assumed: it holds for the stills of
     bumpers and the closing as for the cover and the thumbnail, which have
     the same setting.
   - A video can start from any still that was made for the episode, not only
     from those of its own slot (the owner, 2026-12-28): the cover's, the
     thumbnail's, another slot's, or one of a segment that is gone. A pick
     makes no copy: the still stays with the place it was made for.
   - Video: Comfy Cloud, quality first. Every model picker shows each
     model's gate. A bake-off view runs one still through any models the
     owner ticks.
   - Satire of public figures is a core use. yarpod works around provider
     gates. It never claims a consent or verification that does not exist.
   - Voice-over is recorded in the app and placed by the measured rule; all
     of it adjustable. A per-episode credit ceiling ($30) with a meter.
     Every price is in credits and in dollars, with what is left in the Comfy
     account and what will be after it (the owner, 2026-12-28). When Comfy does
     not say, or there is too little, the page says so and stops nothing.
9. **Two views of one state**: the watch room (player first) and the review
   board (one decision at a time, looping the join), with the script as a
   pane in either [15].
10. **Screen share**: the share fills the frame, cropped, until the owner
    places it himself ("Placing a screen share", below);
    the hosts sit over it in a corner the owner picks and can move. The other
    measured layouts (rail, shelf, loupe) are presets [09]. Hard cuts; a
    share under 4 seconds does not change the picture.
11. **First pass covers ep29 and ep30**: the typical episode, and the one
    with two parts and a lot of screen sharing.
12. Linux on this machine now; nothing that blocks macOS later. 1280x720 at
    24 fps everywhere, kept there for cost.
13. **Lineage.** An episode can be traced to what made it: every prompt,
    re-prompt, proposal, change and filed file is in its event log (ADR
    0004).
14. **Tuning a cut by ear.** The proposer's cuts are good in principle and a
    little off in the sound. A cut plays three ways in the main monitor:
    uncut, the cut portion alone, and around the join, from some seconds
    before to some seconds after. Its edges are its Stop, where the show
    stops, and its Start, where it starts again. The active edge moves from
    the keyboard while it plays around. A move changes the value and never
    starts to play (the owner, 2026-12-22 for a host's audio, 2026-12-23 for
    the Stop and the Start, 2026-12-27 for every edit: a voice-over's In,
    Out and position and the sting too); a loop that runs goes on from the
    top. Only a key or button for playing starts to play. No
    dragging: steppers, keys, and a position typed in its box: `12:18:04`,
    `121804`, or `+10` frames. A segment happens exactly at a cut (the owner,
    2026-12-23): one that a cut covers, or that is within half a second of
    its Stop or Start, goes to the cut's Start, with no frame between them,
    and stays there when the cut is trimmed.
    A segment is a cut of its own too (the owner, 2026-12-27: "the same
    controls as a cut, except the middle portion is the video/vo"). It has a
    Stop, where the show stops before the bumper, and its Start is where the
    segment is. The frames between them are removed, and each host's audio
    has a Stop and a Start of its own there. A segment that removes frames is
    at a cut already: it does not go to another cut that is only near. One
    that a cut covers goes to that cut's Start and removes nothing more: the
    cut does. A cut that starts in what a segment removes starts at that
    segment's Stop, so that no frame comes back. A segment that is moved
    takes what it removes along, shortened where a cut or another segment is
    in the way.
    The bumper's inspector has the cut's six controls. `1` and `2` pick Stop
    and Start. `3` and `4` pick Josh's audio, `5` and `6` Ian's. `7`, `8` and
    `9` pick the voice-over's In, Out and Position. `T` switches within the
    pair or cycles through the voice-over. `Alt+←/→` moves the highlighted
    value by a frame, or five with `Shift`. `E` sets it at the playhead.
    Move both moves the whole segment. Preview plays the transition.
    Cuts that overlap become one cut (the owner, 2026-12-24). Under a cover
    the picture can change some frames after the sound, or before it: the
    host's picture runs on into what the cut removed.
    The timeline zooms. Keys follow
    Premiere where it has one.
15. **The event log is the episode** (2026-12-23, ADR 0006). The episode is
    event-sourced: every action is a command that appends events, the
    state is rebuilt by replaying the log, and all that is shown is a
    projection of it. A refresh of the page changes nothing. Every still
    and its prompt stays. A start goes on with all work that has not ended.
    `docs/design/event-log.md` says what is in the log and what is not.

### A host in two files (2026-12-26)

- In episode 31 Riverside started a new file for Josh when his microphone
  changed. The owner's rule: the first file is lined up with the start of the
  other host's, the second with its end, and there is a gap in the middle.
- The two are joined once, before podio, so every other part of yarpod sees
  one take (`src/ingest/join.ts`). While a host is away the other one is
  shown alone, except in a share, whose layout keeps his tile, black.
- Which file came first is judged from the sound (`src/ingest/order.ts`). Too
  close to call is an error that asks for `--first`; so are three files, two
  files of both hosts, and files longer than the other host's.
- The place of the second file rests on both recordings stopping at once. In
  episode 31 the words around the join agree with it to a fraction of a
  second; it was not measured to the frame.

### Altering a still (2026-12-27)

- The owner: "I need a way to alter an existing image. i.e. use that as a seed
  and provide a text prompt." Every still has Alter: he says what to change,
  and the image model is given the still to edit and told to keep the rest.
- What comes of it is a set of its own in the same gallery. The still it is
  from stays, and any of them can be altered again.
- A cover or a thumbnail has the text that its prompt asks for. Until then the
  scaffold said "none" whatever the prompt said.
- Each has the show's title besides, unless its box in the Art panel is off
  (the owner: "a checkbox in the art panel that is checked by default"). The
  prompt stays as he wrote it. Alter adds no title by itself.

- The large view shows a picture whole (the owner, 2026-12-28: "the follow up
  dialog obscures the image"). Its bar is under the picture. The box for what
  to change is hidden until Alter, there or under the thumbnail, or `A`.

### Save (2026-12-27)

- The owner: "save all assets in to the base episode directory during assembly
  (including the generated final master) and then have an idempotent operation
  to 'save' the episode. This would copy the final assets to all the correct
  locations (including the mastered episode)."
- While an episode is assembled the library is only read. What is made for it
  is in its own folder, laid out as the library is. Save copies what the
  finished episode uses. `docs/design/save.md` has the places and the rules.

### Where the details are (2026-12-27)

- The details of the selected decision are on the right in the watch room and
  on the review board. On the board the script opens on the left.

### Mutes (2026-12-27)

- Shift and a drag over a host's sound mutes him there, or `Q` (Josh) and `W`
  (Ian) in the marked range. It is saved at once; what is selected and what
  plays stay. Those that meet become one. Shift and a click unmutes, and a
  click selects it, to set its In and Out.
- This is the one edit that is made on a track. Tracks are otherwise for
  seeing (`docs/design/bumper-audio.md`, 12).
- They are seen on the host's track and are not in the list of decisions, but
  for the one that is selected: there can be many.
- They are the owner's, as the art's prompts are: no proposer makes one, and
  a proposal that is applied or undone leaves them as they are.

### Placing a screen share (2026-12-28)

- The owner: "for screen sharing, i need to be able to postion the shared video
  in the frame (it is cropping it because the video size is not 1280x720 I also
  need to be able to zoom. Also how do i manually alter the setup for a stretch
  where there is a screenshare?"
- `P` with nothing marked, or Adjust share on the monitor, makes a picture
  decision for the share in the clip at the playhead, or selects the one there
  is. A clip goes from one cut, bumper or segment to the next, also a segment
  without a video (the owner, 2026-12-28: "it needs to be scoped to the clip as
  a cut clip in the timeline"; until then it was all of the share).
- A decision can still show in more clips than one: over marks that he set, or
  when an edit is made in its clip later. Then all of them change together, the
  inspector says so, and `P` gives the clip at the playhead its own.
- The edge between two clips is in the middle of what the edit removes, and
  goes with the edit when that is moved or trimmed (`src/core/clips.ts`). So no
  frame that comes back at a cut has the look of the clip on the other side.
- With a range marked, the decision is for that
  range and starts from the share as it is there. So a detail is zoomed in on
  by marking it. Picture decisions that are in the way give up those frames.
- While that decision is selected and the playhead is in it, a drag on the
  monitor moves the share and the wheel zooms it at the pointer. This is
  placing a picture, not moving a time: "no dragging" (14) is about times. The
  inspector has the same as sliders, with Fill the frame and Whole share.
- A share is never smaller than whole. Where its shape leaves an edge, the
  edge is the dark matte of the other presets.
- What moves under the pointer is a still of the share over the video, with
  the hosts left free. The renderer and the page place it with one function
  (`src/core/share.ts`). One drag is one step of Undo.

Assumed while the owner slept, for him to confirm:

- A picture decision made this way leaves the covers of the cuts in it on (a
  box in its inspector). Without that, to move a share would have uncovered
  every cut in it. Picture decisions from before this still take them off.
- Another preset starts with the share as that preset has it.
- The zoom stands still: it does not move in over time.

### The opening of a coding episode (2026-12-28)

- The owner: "I also need to be able to change the opening credits to a coding
  episode [...] we need to overlay text credits that name the episode at the
  end of the sequence [...] supposed to look lke the text from weyland corp".
- The Opening row in the decisions has the choice: the show's credits, or the
  coding credits (`hackers_opening_sequence.mp4` in the library) with the name
  of the episode. The first has no name in it, and keeps the one that was
  typed for the other.
- The model is episode 9, which has these credits: "Today's Episode:" and the
  name in Orbitron, in the cyan of the Weyland-Yutani hologram that was on the
  sign. Episode 12 has them too, in another font and without the glow.
- Measured: the picture plays 647 frames in episode 9 (664 in episode 12). The
  name is on the sign from frame 466, where the camera reaches it, and fades
  with the picture to frame 636. The sound dies away by frame 787, so its last
  140 frames are under the show, as the other opening's are.
- A long name goes on two lines and then smaller. 80 characters is the most.

### Show notes (2026-12-28)

- The owner: "I want to be able to generate a timeline from the published
  episode and a summary of what was discussed [...] and then publish it along
  with the episode."
- The Notes panel has a summary and chapters. **Write notes** has a model draft
  both from what is heard in the finished show: not what is cut, and not what a
  host is muted for. The owner edits them; they are the notes decision, and Undo
  takes a draft back.
- Every segment starts a chapter, at its own time. The model names them and adds
  the other changes of subject. A chapter is kept where its words are in the
  recording, so its time follows every edit. One that an edit leaves less than
  10 s is not published: YouTube reads no list that has one.
- When words are cut or brought back after they were written the panel says so.
- Save files them as `show_notes.md`. Nothing is uploaded: they are pasted into
  Riverside with **Copy**.
- The transcript mishears the show's own names ("Patio" for podio, "Caitlin
  Live" for Kdenlive). The instructions list those that were seen.

## Assumed during the build, reviewed with the owner on 2026-12-17

1. A nix flake devshell pins the toolchain; `pnpm check` is the one check.
2. The checks are type check, lint, format and tests. The lint holds a
   function's cyclomatic complexity to 20. `pnpm coverage` reports coverage
   and nothing is enforced on it. The other gates of the engineering-mode
   skill (CRAP, mutation) are not built: the owner wants no gate.
3. No interface framework and no bundler: plain TypeScript modules, types
   stripped by the server. The prototype was built this way in half an hour.
4. Episode state lives in `<episode folder>/yarpod/`: an append-only
   `events.jsonl`, which is the state (ADR 0006), `decisions.json`, which is
   a projection of it that nobody edits, and caches. Nothing of an episode
   is stored in this repository.
5. Josh is on the left; a per-episode swap comes later.
6. The cold open is always the performed introduction through "action" and
   the clap.
7. The clock shows time in the finished show; an approaching decision
   announces itself and waits for `N`. The keys are an editing program's:
   space and `J` `K` `L` play, `I` `O` mark, the arrows step a frame and move
   between decisions.
8. Layout A (the speaker column) is not the default after all: the owner
   asked for the overlay. The overlay's default corner is bottom right.
9. Bleeps come from podio's manifest and are shown in the watch-down so the
   new stem bleeping can be checked by ear.
10. The cover is 1000x1000, as the published ones are, and under 2 MB, as the
    thumbnail is: Riverside takes no larger file (the owner, 2026-12-27; until
    then it was kept at the size the image model made it, about 1254 square).
    One that was made smaller is not scaled up.
11. A project `AGENTS.md` and `GLOSSARY.md` were written without a yes.
12. A take is as long as it has both picture and sound for; a part is as
    long as its shortest take.
13. One server per episode: a second start on the same folder stops and
    names the first.
14. A slot's video is made by the cheapest model that makes its length, until
    the owner picks another (the owner, 2026-12-28; until then it was the first
    in the list, Kling 4.5 Preview). The picker's list still starts with Kling
    4.5 Preview, then Veo 3.1: an order judged from stills of the bake-off.
15. A generated video's length is its duration on the 24 fps clock, whatever
    its own frame rate.
16. yarpod prepares takes in `<part>/yarpod/prep/` under the names podio
    expects, and never renames or writes beside the downloaded files.
17. The podcast cover and the video thumbnail are asked for from an "Art"
    panel at any time and filed as `podcast_cover.png` (1000x1000) and
    `video_thumbnail.jpg` (1280x720). The one before it goes
    to `archive/` (2026-12-27; until then the new one got a number). Their prompts are kept in an art decision, which places nothing in
    the show.
18. A time a model gives up to 5 s past an edge of the recording is clamped
    to it; farther off, its item is dropped.
19. Stored decisions and proposals that reach past the end of an episode
    measured again are trimmed to it, and the trim is logged.

## Architecture

```
episode folder ──ingest──▶ Episode ─┐
                                    ├─ derive ─▶ Timeline ─▶ render ─▶ chunks ─▶ browser
owner, proposer ─────────▶ Decisions┘                              └─▶ final .mov ─▶ podio master
```

- `src/core`: the contract (`types.ts`), the show's rules (`rules.ts`) and
  `derive`. Pure; runs in Node and in the browser.
- `src/ingest`: a folder to an `Episode`: naming, parts, probing, podio's
  outputs on the right clock, claps, screen-share activity, speech activity.
- `src/render`: a `Timeline` and a range to an `ffmpeg` command; the chunk
  cache; the final render.
- `src/server`: HTTP, the episode's state and event log, jobs, and Save.
- `src/ui`: the watch room, the review board, the script pane, the player.
- `src/assist`: the model runners, the proposer, Enhance, segment setups.
- `src/generate`: stills through Codex, video through Comfy, the catalogue
  with gates, the bake-off.

## The show's rules, as derive applies them

Output order: cold open, opening, the show with its cuts removed and its
bumpers inserted, closing.

- **Opening** [01, 04]: its picture plays 417 frames; the show starts on the
  next frame; its sound plays 529 frames, the last 112 under the show. The
  coding credits play 647 and 787, with the episode's name on their sign.
- **Segment** [13]: where a segment's slot has a video, the conversation
  stops, the video plays in full, and the conversation resumes at the
  segment. It stops at the segment's Stop: on the frame it resumes at, unless
  the segment removes the frames between the two, as a cut without a cover
  does. The hosts are silent under the video, but for a host whose audio
  runs on over its head or comes in early under its tail
  (`docs/design/cut-audio.md`). A segment without a video still removes what
  is between its Stop and itself; one that removes nothing is only a mark.
  No cut removes a frame that a segment removes, and no other segment is in
  those frames or where they start. Music: the head of the music
  file from frame 7 for `musicHeadFrames`, then its ending (128 frames from
  frame 5322), starting with the picture, so it runs on under the hosts.
  The voice-over starts 8 frames in unless the owner slid it, and plays from its In to its Out (`docs/design/bumper-audio.md`). Both play at their own level: the music file as it is was measured 10 dB under the voice.
- **Cut** [04]: the range is removed from picture and sound. Each host's sound can stop and start at frames of its own, in sync on both sides (`docs/design/cut-audio.md`). With a cover,
  the last frames before it show one host alone and the first frames after
  it the other. A cover leg never crosses another cut, a bumper or the edge
  of the show; it is shortened to fit. The frames between two cuts that are close are shared between their legs, never shown twice. Cuts that touch are one join: the first one's host before it, the last one's after it, and never the same host on both sides. What a segment removes counts as a cut here: a cut that ends at a segment's Stop is one join with it. Where a cut ends at a segment that removes nothing, the cut is the join, and the audio that is heard there is the cut's.
- **Picture**: two-up by default; a share's layout while a share has been
  active for at least 96 frames; a picture override wins over both, and over
  a cover unless it leaves the covers on.
- **Mute** (the owner, 2026-12-27: "a way to quickly silence breaths noises
  farts, etc on each hosts track. won't change the timing"): one host is not
  heard in the range, on the source clock, with 5 ms fades outside it. The
  picture, the other host and every timing stay. A host's sound stays one
  sound, with `silent` stretches in it, so a cut's audio finds the same edges.
- **Closing** [13]: starts on the frame after the show ends: the slot's
  video, or the stock closing picture when the slot is empty, for 295
  frames, black after a shorter video ends; the stock closing sound.
- **Host sound**: both microphones, summed, wherever the hosts are on.

## Build order

1. Contract, scaffold, checks. (done)
2. In parallel: `derive` with property tests; the renderer on real media;
   ingest of ep29 from podio's finished outputs; the server; the interface
   ported from the prototype.
3. Join them: ep29 opens in the browser and plays as decided.
4. The proposer on ep29's real transcript. A full render and master.
5. Slots: stills through Codex, video through Comfy, the bake-off.
6. ep30: two parts, the screen-share overlay.

## Learned on the first night

- The proposer reads ep29 correctly with either family: the cold open, the
  show start at 2:59, the real wrap at 59:23 (not the two joke wraps), five
  segments, five cuts including the one a host asks for aloud. Codex takes
  about 20 s, Claude about 90 s.
- Video bake-off, one still of a recognisable public figure, 8 s
  (`explore/bakeoff/out/`): Kling 4.5 Preview, Veo 3.1, FLUX 3 Max, Wan
  3.0 Prime, Grok Imagine 1.5, HappyHorse 1.1 and PixVerse V7 accepted it;
  Seedance 2.5 refused. A model's documented gate and what it does are not
  the same thing: Veo is documented as blocking real people and accepted.
- podio's stem bleeping works mechanically; two spans of 94 are misplaced by
  the aligner (`docs/research/18`).
- A screen share that fills the frame loses about 7% at each side when the
  share is wider than 16:9.
- A recording can change a property of its frames part way through: ep30's
  screen share gains a colour range and space where its content starts.
  ffmpeg then builds the filter graph anew unless told not to, loses frames,
  and stalls on a unit of two shots (`docs/research/ep30-stall/`). The renderer
  tells it not to, and a recording whose picture changes size or pixel format
  part way through is refused when the episode is read.

## Still open

- The design of a cut: its words, its clocks, what can be edited and its
  data model. The owner finds it confusing and may drop the approach
  (`docs/design/cut-model.md`, 2026-12-22).
- Aligning by claps. The owner means to clap twice after the first cutout,
  three times after the next, and so on (2026-12-26). Counted, that gives the
  order of any number of files. It does not place them: Ian hears Josh in
  earbuds, and none of the 8 claps measured in episodes 29 to 31 was found in
  his sound. Something has to reach both microphones.
- Raw tracks of an already published episode (e28 best) would let yarpod
  recover the real cuts by aligning the final with the raw, which gives the
  proposer something to be measured against.
- The order of the model picker, once the owner has watched the bake-off
  (`explore/bakeoff/`).
- podio as a component (ADR 0005): its interface is not designed.
- Lineage (ADR 0004): not in the log is what each model of a bake-off cost
  in the end. What was reserved for it is.
- `src/assist/main.ts` (the `learn` and `setup` commands) reads the state in
  the episode folder only. An episode that cannot be written to keeps its
  state elsewhere, and the commands do not find it.

## Queued by the owner

Asked for on 2026-12-20 and built by 2026-12-21: eight tracks on the
timeline, a voice-over with an In, an Out and a position, Finalize, a key for
the music's sting, and the microphone in a settings file. Its record, with
what the reviews left, is `docs/design/bumper-audio.md`.

Asked for on 2026-12-17. Designed with the owner on 2026-12-19, in
`docs/design/config-and-log.md`, which is the record to follow where it and
the two items below differ. Not built.

1. **A config folder**, `$XDG_CONFIG_HOME/yarpod/` (default
   `~/.config/yarpod/`).
   - It holds every prompt that drives the starting point, so that the owner
     can make the proposer more aggressive or milder by editing a file.
     Today the prompts are in the sources (`src/assist/instructions/`: the
     proposer's, the setup's, the two for Enhance, Learn's), where an
     installed copy cannot change them.
   - The app can put a prompt back to its default, and saves that in the
     config folder.
   - Proposed with it: Learn's Accept writes there too, and so works from an
     installed copy.
2. **One log of what the app and its models do**: every decision, every
   alteration, and a trace of every turn with a model. It is written locally
   first, under `$XDG_STATE_HOME/yarpod/` (default `~/.local/state/yarpod/`),
   and is then also to reach a log server. The owner's candidate is Postgres
   on hub. Open: the server and the shape of what it stores; how lines reach
   it when hub is out of reach; how this log and each episode's own
   `events.jsonl` (ADR 0004) relate.

## Known faults

Found by the reviews in `docs/research/` (26 to 34) and not fixed:

- Undo stops at a step when the segments that have to stay have no free frame
  in the show that comes back. The edits themselves are in the log.
- Redo of a segment's move can leave it where it is, when Undo had to put it
  beside another segment that stands where it was.
- A key escaped twice survives redaction, and the event log's redaction is
  off when the key file cannot be read.
- A video that is copied to the episode's folder when the server stops can be
  there twice, or in part under its final name: the next start files it again
  under the next number. Save takes only the one that is used.
- A write to the event log that fails, whose removal fails too, is still in
  the log if the server stops before its next write. It is reported.
- A cover leg with a picture override can show one host on both sides of a
  cut.
- Cut tuning, left from `docs/research/34-review-trim-fixes.md`: a held move
  is given up when a job's change arrives at the same moment; a correction
  made while a refused save is still out is lost with it; a loop can stop
  when two changes arrive one after the other; scrubbing across the edge of
  a pass refits the timeline under the pointer.
- The check that refuses a recording whose picture changes size reads
  keyframes only. A file cut with a stream copy can hide such a change from
  it, and a clip whose visible part holds no keyframe is refused although it
  is steady (`docs/research/31-review-steady.md`).

# Brief 15: what the watch-down editor looks like

## The question

yarpod is a custom editor for one show, the *Yelling at Robots* video
podcast: two hosts, Josh and Ian, recorded remotely, about an hour raw and 25
to 40 minutes finished. It replaces hand editing in Kdenlive.

**What should the editing screen look like, and how does working in it
feel?** Answer with a clickable throwaway prototype: three structurally
different takes on the same screen, built on real footage and a real
transcript, that the owner flips between in a browser.

Follow the prototype rules in
`/home/jshlyd/.agents/skills/mp-prototype/SKILL.md` and its `UI.md` (read
both). There is no application yet, so this is their "new page" case.

## Who uses it

Josh, one of the hosts. An engineering manager who edited in Premiere for
years and lives in the keyboard (Neovim). He edits about one episode a week,
alone, on a desktop monitor. He wants the mechanical work gone and the
creative moments to happen in flow.

## What he asked for, in his words

> I LOVE decisions as a framework to get 90% of the way, but I will need a
> means to make changes. It is probably better for me if the decisions can be
> made in the context of the show itself. i.e. encode all of the rules (put a
> decision point between two segments and allow me to shift the timing) and
> as I'm watching it down, I get to that decision and can prompt/kickoff the
> image/video generation to run while I continue ahead. I also need to be
> able to watch. Mark a cut and have the system cover it as specified (maybe
> with the ability to adjust). This should be somewhat interactive with as
> much automation as possible up front but the creative elements will happen
> during the watchdown. Generating the thumbnails should also be global
> decisions I can trigger at any time.

> I see starting up the app and pointing it to a browser or the downloaded
> dir and it gets cracking (calling out to AI as needed). I just need to be
> able to fire that directory off with context in order to make that
> generation do something different. We will iterate until we get to a SOLID
> starting point. We should also have a button to learn. i.e. keep a log of
> how we got to the right starting point and then alter any system
> instructions to the decision maker.

## How the show is built (measured from finished episodes)

- 95% of the picture is the "two-up": each host's 1280x720 camera
  centre-cropped to 640x720, side by side, Josh left, no gutter.
- A finished episode: cold open (11 to 14 s), opening credits (fixed, 17.4 s),
  then conversation in segments. Between segments, a generated "bumper"
  video of about 8 s with music and a recorded voice-over. A generated
  closing video of about 12 s.
- A cut for content is hidden like this: a few seconds before the cut the
  picture goes to one host alone, after the cut to the other host alone, then
  back to the two-up. Each leg lasts 3.7 to 5.3 s in the reference episode.
  Either host can go first.
- A typical episode has about 5 segments, a handful of cuts, and 20 changes
  of picture in 39 minutes. It is a small number of decisions.

## The decisions the screen must hold

An episode is a list of decisions; the timeline is derived from them.

- **Show start and end**: where the show begins and ends in the raw
  recording.
- **Cold open**: a short stretch that plays before the opening credits.
- **Segment start**: a position and a title. It owns a **bumper slot**.
- **Cut**: a stretch of the recording removed, with its cover: which host is
  shown before, which after, how long each, or no cover.
- **Picture override**: for a stretch, force the two-up, Josh alone, or Ian
  alone.
- **Closing slot**.
- **Global, at any time**: podcast cover (square), video thumbnail (16:9 with
  the title), episode title.

A **slot** (bumper or closing) moves through states the screen must make
visible without blocking playback: empty; premise suggested (drafted from
what the hosts say in that segment); stills generating; candidates to choose
from; one chosen; video generating; ready; failed. A bumper slot also has a
voice-over that Josh records with his microphone, and a music bed.

The **starting point** is a full set of decisions proposed by models at
ingest, each with a one-line reason. Josh can run it again with a note
("less aggressive cuts", "the second segment starts at the Nix rant") and
gets a new version to compare with what he has. **Learn** collects what he
changed and the notes he had to give, and proposes edits to the proposer's
standing instructions, which he approves or not.

## Real material to build on

Use real content; do not invent filler. Read-only sources:

- `/home/jshlyd/sbox/yellingatrobots/ep29/{josh,ian}.{mp4,wav}`: raw episode
  29, 1280x720 at 24 fps, one clock for all four files.
- `/home/jshlyd/sbox/yellingatrobots/ASSETS/episode28/GFX/*.png` and
  `ASSETS/episode28/BUMPERS/*.mp4`: real seed stills and the videos made from
  them. Use them as what a generation "returns".
- `/home/jshlyd/sbox/yellingatrobots/ASSETS/episode28/{podcast_cover.png,video_thumbnail.jpg}`
- `/home/jshlyd/sbox/yellingatrobots/opening_sequence.mp4`

Prepare, into `media/` inside your output directory (keep it under 200 MB):

- A browser-playable copy of minutes 10 to 16 of each camera (H.264 and AAC
  in MP4, a keyframe every second), and of the stills and videos you use.
- A real word-timed transcript of those six minutes for each host:
  cut the same stretch of each `.wav`, then
  `podio debug detect EXCERPT.wav --out DIR/NAME_manifest.json` writes
  `DIR/NAME_transcript.json` with `words[]` of `text`, `start`, `end`,
  `confidence`. It may download a speech model on first use; that is the
  only network access allowed. Merge the two into speaker turns.
- A starting point for those six minutes that you write by hand after
  reading the transcript: one segment start, two cuts with honest reasons,
  and a premise for the bumper drawn from what is actually said.

## What every variant must let him do

Stub whatever needs a server; the feel is what is being judged.

1. Watch: play, pause, scrub, with the keyboard (space, J K L, frame step).
   The picture is the edit as decided: build the two-up and the single shots
   from the two camera videos in the page, and make playback skip a cut and
   show its cover.
2. See every decision in the context of the show and of what is being said,
   and see the next one coming while watching.
3. Move a decision in time and see the result at once.
4. Mark a cut while watching, from the playhead or from the words, and have
   it covered automatically. Then adjust the cover or turn it off.
5. At a segment start: read the suggested premise, edit it, start a
   generation, and keep watching while it runs. Be told when candidates are
   ready, choose one, and later see the finished video play in its place.
6. Trigger cover, thumbnail and title at any moment.
7. Run the starting point again with a note, and compare the new version
   with the current decisions.
8. Press Learn and see what would be learned.
9. See the full decision list as data, live, after every action.

## Variants

Three, and they must disagree about structure: what the main surface is,
where decisions live, what the primary action is. To show what "structurally
different" means, and not as the three to build: one could make the player
the surface with decisions arriving as the playhead approaches; another
could make the two-speaker script the surface with decisions as blocks
between the lines; another could be a run sheet of segments with the player
as an inspector. Find the three you believe in.

Switch between them with a floating bar at the bottom and with a `?variant=`
parameter, as `UI.md` describes. No shared layout between variants.

## Constraints

- Static pages with plain JavaScript and CSS. No build step, nothing to
  install, nothing fetched from the network at run time.
- A small `serve.mjs` for Node 24 that serves the directory and supports HTTP
  range requests, so video seeking works. One command starts everything:
  `node prototypes/watchdown/serve.mjs`.
- Desktop only, 1600x1000 and up. A dark theme is fine.
- Every file says `PROTOTYPE` in its first line.

## Check your work

Load each variant in headless Chromium
(`/run/current-system/sw/bin/chromium --headless=new --window-size=1600,1000
--screenshot=...`), save the screenshots under `screenshots/`, look at each
with the read tool, and fix what is broken or cramped. Confirm the pages load
without console errors.

Output directory: `/home/jshlyd/tech/yarpod/prototypes/watchdown/`

Budget: about 45 minutes. Other jobs share this machine's CPU.

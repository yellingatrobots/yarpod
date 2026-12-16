# Brief 14: a spike of the chunked preview

## The question

yarpod is a custom editor for the *Yelling at Robots* video podcast. Its
editing model is a list of decisions (cuts, layout changes, inserted clips)
from which a timeline is derived. The owner edits while watching the show
"as currently decided" in a browser.

The plan under test: the browser never composites anything. A local server
renders the derived timeline in short chunks with `ffmpeg`, on demand and
cached, and the browser plays them through Media Source Extensions. The same
engine makes the final render, so the preview cannot disagree with it.

Chunk render time is already known (report 08 in
`/home/jshlyd/tech/yarpod/docs/research/`): about 0.35 s for a 2 s chunk.
What is not known, and what this spike must answer:

1. Can independently rendered chunks play with no audible or visible gap at
   the boundaries?
2. After one decision changes, how long until the affected stretch plays
   again, and how few chunks have to be re-rendered?
3. How long from a seek into a stretch that is not cached to the first frame?

This is throwaway code that answers those three questions. No tests, no
error handling beyond what makes it run, no abstraction. Say `PROTOTYPE` in
the first line of every file.

## What to build

In `/home/jshlyd/tech/yarpod/prototypes/chunked-preview/`, with Node 24 and
no packages to install and nothing fetched from the network:

- `serve.mjs`: an HTTP server on `127.0.0.1`.
- A hardcoded timeline of 90 s of output at 1280x720, 24 fps, made from
  `/home/jshlyd/sbox/yellingatrobots/ep29/josh.mp4` and `ian.mp4` (both
  1280x720, 24 fps, one clock, each with its own mono audio):
  - two-up (each camera centre-cropped to 640x720, Josh left, Ian right)
    from source 600 s to 630 s;
  - Josh alone, full frame, source 630 s to 634 s;
  - a cut: source 634 s to 664 s is skipped;
  - Ian alone, full frame, source 664 s to 668 s;
  - two-up, source 668 s to 700 s;
  - an inserted clip, 8 s:
    `/home/jshlyd/sbox/yellingatrobots/ASSETS/episode28/BUMPERS/crab_fired_compute.mp4`
    with the hosts silent and
    `/home/jshlyd/sbox/yellingatrobots/bumper.wav` as its sound;
  - two-up from source 700 s to the end of the 90 s.
  The hosts' audio is the sum of both microphones throughout, except under
  the inserted clip.
- Chunks of 2 s of output (48 frames). `GET /chunk/<n>` renders chunk `n`
  with one `ffmpeg` process and caches it under a key derived from the part
  of the timeline that chunk covers, so an unchanged chunk is never rendered
  twice and a changed one always is.
- A page at `/` that plays the timeline through Media Source Extensions,
  fetching chunks ahead of the playhead, with seeking. It shows, live: the
  buffered ranges for audio and video, dropped frames, every `waiting` or
  `stalled` event with its time, and the render time of each chunk.
- A button that moves the cut 12 frames later, after which only the chunks
  whose content changed are fetched again, and the page says which.

## Finding out whether it is gapless

Try fragmented MP4 with H.264 and AAC first, using `timestampOffset` and
`appendWindowStart` / `appendWindowEnd` to trim each chunk to its window. If
the audio is not continuous, try Opus or FLAC before giving up, and report
what each attempt did.

Judge it with measurements, not by ear:

- In headless Chromium (`/run/current-system/sw/bin/chromium --headless=new`),
  play all 90 s and confirm from the page's own log that `currentTime` ran to
  the end with one continuous buffered range for each of audio and video and
  no `waiting` event.
- Offline: render the same 90 s in a single `ffmpeg` pass as a reference.
  Stitch your chunks the way the page trims them, and compare the audio with
  the reference around every chunk boundary (for example the RMS of the
  difference in a 20 ms window). Compare one video frame either side of
  three boundaries with the reference.

## Rules

- Write only inside the directory named above. No git commands.
- The source files are read-only.
- Other jobs share this machine's CPU, so give each timing with a note on
  whether the machine was busy.

## Report

Your final message, in Markdown: the answer to each of the three questions
with its numbers; which container and codecs worked and which did not; what
you would do differently in the real thing; and the one command that starts
the spike, with its URL.

Budget: about 40 minutes.

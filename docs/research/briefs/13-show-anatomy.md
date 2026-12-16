# Brief 13: how the show starts, ends, and moves between segments

## Context

yarpod is a custom editor for the *Yelling at Robots* video podcast: two
hosts, Josh and Ian. On ingest it must propose where the show starts and ends
inside an hour of raw recording, where each segment begins, and how each
transition is built. To automate that, the regularities have to be known
exactly.

What is already measured (reports 01, 04 and 05 in
`/home/jshlyd/tech/yarpod/docs/research/`; read their summaries first):

- A finished episode runs: cold open (11 to 14 s), opening credits (always
  417 frames of picture; its audio runs 112 frames longer, under the next
  shot), conversation in segments, a generated "bumper" video of about 8 s
  between segments, and a closing of about 12 s.
- Episode 28's cold open is Josh alone with a physical clapperboard, and a
  clapperboard is seen again near the end of that episode.
- Each bumper carries music common to all of them plus something that
  measures like speech; the music's end is not locked to the picture.
- The owner records a voice-over for each transition with a USB microphone.

Everything is 24 fps. Times in your report: `MM:SS:FF` and seconds.

## Material (read-only)

- Finished: `/home/jshlyd/sbox/yellingatrobots/FINAL_CUTS/yelling_at_robots_s01_e{26,27,28}.mp4`
- Raw: `/home/jshlyd/sbox/yellingatrobots/ep29/{josh,ian}.{mp4,wav}`, and
  `ep30/pt1/{josh.mp4,josh.wav,foz.mp4,ian.wav}` (`foz` is Ian)
- Music and stock audio: `/home/jshlyd/sbox/yellingatrobots/MX/`,
  `bumper.wav`, `opening_sequence.mp4`, `closing_credits.mp4`
- `ffmpeg`, `ffprobe`, `python3` on PATH. To transcribe an excerpt:
  `podio debug detect EXCERPT.wav --out SCRATCH/NAME_manifest.json`, which
  writes `SCRATCH/NAME_transcript.json` with word times. Cut excerpts first;
  do not transcribe whole files. It may download a speech model on first
  use; that is the only network access allowed.

Quote at most 25 words from any one stretch of speech.

## Questions

1. **The clapperboard.** In the raw recordings of ep29 and ep30/pt1, find
   every clap: sharp broadband transients in `josh.wav`, each confirmed by
   looking at frames of `josh.mp4` around it. List the times. Transcribe 20 s
   either side of each. What does a clap mark?
2. **The cold open.** Transcribe the cold open and the 30 s after the opening
   credits in e26, e27 and e28. What is a cold open here: a teaser lifted
   from later in the show, the first words of the recording, a scripted
   introduction? Then transcribe the first 3 minutes and the last 2 minutes
   of both hosts in raw ep29 and say where, by the same pattern, its show
   would start and end, and which words or events mark those points.
3. **A transition, taken apart.** For each of the five bumpers in e28 and the
   two in e27, take the audio from 4 s before the bumper's picture starts to
   8 s after it ends. Relative to the picture start: when the music starts
   and stops, how loud it is against the speech, each spoken word with its
   time, whether the hosts' conversation is audible under the bumper, and how
   long anything runs on under the conversation that follows. Say what the
   voice-over is doing: naming the next segment, a joke, something else.
4. **Around a transition.** In e28, what the hosts say in the 20 s before
   each bumper and the 20 s after. Is there a spoken cue that a segment is
   ending or starting that could be found in a raw transcript?
5. **The end.** In e26, e27 and e28: the last 30 s of conversation before the
   closing. How the show signs off, and whether the cut to the closing lands
   on a phrase.
6. **Which music.** Match the music in e28's bumpers, opening and closing
   against the files in `MX/`, `bumper.wav` and the two stock videos, for
   example by cross-correlation. Name the file and the stretch of it used in
   each place.
7. **A rule, if there is one (assessment).** From 3 and 6: state the simplest
   placement rule for a transition's music and voice-over that reproduces
   what you measured, with its tolerances, and say which parts varied by
   hand.

Scratch directory: `/tmp/yarpod-scouts/13-show-anatomy`

Budget: about 30 minutes. Other jobs share this machine's CPU.

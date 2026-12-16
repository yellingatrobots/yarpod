# Brief 12: run podio on episode 29 and measure what comes out

## Context

yarpod is a custom editor for the *Yelling at Robots* video podcast: two
hosts, Josh and Ian, recorded remotely, each on his own camera file and WAV.
`podio` (source at `/home/jshlyd/tech/podio`, installed on PATH, version
0.8.0) prepares each host's audio, bleeps profanity, and writes a `.mov` per
host. With `--keep-temp DIR` it also keeps a word-timed transcript per host.

yarpod will cut the show from those transcripts, so it needs to know how long
the preparation takes, how accurate the word times are, and how good the
recognition is. Report 03 in `/home/jshlyd/tech/yarpod/docs/research/`
describes podio from its source; read it first. Nobody has run podio on a
full episode for this project yet.

This task processes media, which is allowed here. It may download podio's
speech models on first use; that is the only network access allowed.

## Setup

```bash
W=~/.cache/yarpod/research/ep29-prep
mkdir -p "$W" && cd "$W"
for f in josh.mp4 josh.wav ian.mp4 ian.wav; do
  ln -s /home/jshlyd/sbox/yellingatrobots/ep29/$f .
done
```

Write only under `$W`. Never write into
`/home/jshlyd/sbox/yellingatrobots/`. If `$W` already holds finished outputs
from an earlier run, measure them instead of running again, and say so.

Other jobs share this machine's CPU while you run, so report CPU time beside
wall time and say that the wall times were taken under load.

## Questions

1. **The run.** `podio prep josh.mp4 ian.mp4 --keep-temp kept` with default
   options. Exact command, exit status, wall time, user and system CPU time,
   peak memory, and anything it downloaded. List every file it produced with
   size.
2. **The outputs.** For each `_prepped.mov`: codecs, duration, frame count,
   and whether the picture is identical in frame count to the source. For
   each transcript: word count, first and last word time, and how it is laid
   out on disk. For each censor manifest: number of spans.
3. **The clock.** Report 03 says transcript times are on the cleaned-audio
   clock and that Josh's audio is delayed by 4 video frames in his `.mov`.
   Measure it: compare the kept cleaned WAV with the audio inside each
   `_prepped.mov` and give the offset in milliseconds for each host. State
   the exact rule that converts a transcript time to a time in the `.mov`.
4. **Word timing accuracy.** For each host, take 20 words spread across the
   hour. For each, compare the transcript's start and end with where the
   sound energy rises and falls near it in the cleaned WAV (for example a
   10 ms RMS envelope). Report the distribution of the differences in
   milliseconds, and what your method cannot see.
5. **Recognition quality.** Cut minutes 20 to 30 of each host's cleaned WAV.
   Run `podio debug detect` on each excerpt with `--model base.en` and again
   with `--model large-v3`, writing into `$W`. Report wall and CPU time per
   model, the word counts, the rate at which the two models disagree, and 15
   disagreements side by side with your judgement of which reads right in
   context. You cannot listen, so say how sure you are.
6. **Bleed.** Each host has his own microphone. Does one host's speech show
   up in the other's transcript? Count words that appear in both transcripts
   within 200 ms of each other, and show five examples.
7. **Turns.** For minutes 20 to 25, merge the two transcripts into speaker
   turns by time and write the result to `$W/sample_turns.md`. Show the first
   60 lines in your report. Describe the rule you used to decide where a turn
   ends, and where it produced something a reader would call wrong.
8. **Talk time and silence.** For the whole episode: the share of time each
   host is speaking, the share where both are, and the ten longest stretches
   where neither speaks, with their times.
9. **What yarpod should ask of podio (assessment).** From what you measured:
   which model to run by default, and what podio should write by default
   that today needs `--keep-temp`.

Budget: about 40 minutes; most of it is the speech recognition.

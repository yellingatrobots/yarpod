# Brief 18: what podio produced for episode 29

## Context

yarpod is a custom editor for the *Yelling at Robots* video podcast: two
hosts, Josh and Ian, each on his own camera file and WAV. `podio` (source at
`/home/jshlyd/tech/podio`, on PATH, version 0.8.0) prepares each host's
audio, bleeps profanity, and writes a `.mov` per host, plus a word-timed
transcript and a censor manifest per host.

yarpod will cut the show from those transcripts. Report 03 in
`/home/jshlyd/tech/yarpod/docs/research/` describes podio from its source;
read it first.

An earlier run of `podio prep` on the whole of episode 29 finished. Its
outputs are in:

```
W=~/.cache/yarpod/research/ep29-prep
$W/josh_prepped.mov  $W/ian_prepped.mov
$W/kept/josh/  josh_transcript.json josh_manifest.json josh_cleaned.wav
               josh_censored.wav josh_chain.wav audio_analysis.toml
$W/kept/ian/   the same for ian
$W/prep.stderr   podio's progress, then the output of /usr/bin/time -v
$W/run_start.txt, $W/prep.end, $W/prep.exit
$W/josh.mp4 josh.wav ian.mp4 ian.wav   links to the raw recording
```

**Do not run `podio prep` again.** Measure what is there. `podio debug
detect` on short excerpts is allowed. Write only under `$W`. The machine is
idle now; the earlier run was made while it was heavily loaded, so say that
beside its timings.

The owner adds: "I am also trying a new stem word bleeping implementation
for the first time and not sure it works well." A stem is the offensive part
inside a longer word; podio bleeps only that part when its alignment allows,
and otherwise the whole word. He needs to know whether it works.

## Questions

1. **The run.** From `prep.stderr` and the marker files: wall time, user and
   system CPU time, peak memory, exit status. Every output with its size.
2. **The outputs.** For each `_prepped.mov`: codecs, duration, frame count,
   and whether the picture has the same frame count as the source. For each
   transcript: word count, first and last word time, layout on disk. For each
   manifest: number of spans.
3. **The clock.** Report 03 says transcript times are on the cleaned-audio
   clock and that Josh's audio is delayed by 4 video frames in his `.mov`.
   Measure it: compare each kept cleaned WAV with the audio inside the
   matching `.mov`, and give the offset in milliseconds for each host. State
   the exact rule that turns a transcript time into a time in the `.mov`.
4. **Word timing accuracy.** For each host, take 20 words spread across the
   hour. Compare each word's start and end with where the sound energy rises
   and falls near it in the cleaned WAV (a 10 ms RMS envelope, for example).
   Report the distribution of the differences in milliseconds, and what your
   method cannot see.
5. **Stem bleeping.** For every span in both manifests: the term, the source
   word, start, end, duration, and whether each edge is inside a word. Then
   judge it with measurements:
   - how many spans are whole words, how many are stems, how many fell back
     to the whole word;
   - for each stem span, whether the bleep covers the offensive part and
     leaves the rest: compare the span with the word's own start and end, and
     with the energy envelope of the *cleaned* (unbleeped) audio inside the
     word. Flag spans shorter than 80 ms, longer than 800 ms, starting before
     their word or ending after it;
   - confirm in the *censored* WAV that a 1 kHz tone sits exactly on each
     span and nowhere else (a narrow-band energy measure at 1 kHz will do);
   - words in the transcripts that the wordlist should have caught and no
     span covers, and spans on words that look harmless;
   - show the ten most doubtful spans with their numbers.
   The wordlist is `src/podio/data/wordlist.toml` in the podio source.
6. **Recognition quality.** Cut minutes 20 to 30 of each host's cleaned WAV.
   Run `podio debug detect` on each excerpt with `--model base.en` and again
   with `--model large-v3`. Report wall and CPU time per model on the idle
   machine, the word counts, the rate at which the two disagree, and 15
   disagreements side by side with your judgement of which reads right in
   context. You cannot listen, so say how sure you are.
7. **Bleed.** Does one host's speech appear in the other's transcript? Count
   words that appear in both transcripts within 200 ms of each other, and
   show five examples.
8. **Turns.** For minutes 20 to 25, merge the two transcripts into speaker
   turns by time and write the result to `$W/sample_turns.md`. Show the first
   60 lines. Describe the rule you used to end a turn and where it produced
   something a reader would call wrong.
9. **Talk time and silence.** For the whole episode: the share of time each
   host is speaking, the share where both are, and the ten longest stretches
   where neither speaks, with their times.
10. **What to change in podio (assessment).** From what you measured: which
    model to run by default, what podio should write by default that today
    needs `--keep-temp`, and whether the stem bleeping is fit to publish
    with.

Budget: about 35 minutes.

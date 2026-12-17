## Summary

- **Run:** `podio prep` took 59:22 wall on a heavily loaded machine, used 14,010 s user CPU and 2.06 GiB peak memory, and exited 0. Detection took about 54–58 of the 59 minutes.
- **Clock:** Josh's `.mov` audio is the censored WAV delayed by exactly 8,000 samples (166.667 ms, 4 frames at 24 fps); Ian's has zero offset. Both are bit-exact, and the picture packets are identical to the source.
- **Stem bleeping mechanics work:** 94 spans, of which 62 are stems, 32 are words that are the stem itself, and 0 fell back to the whole word. The 1 kHz tone sits exactly on every span and nowhere else.
- **Two spans probably leave the word audible:** josh #37 is a 20 ms bleep placed about 550 ms before the sound, and ian #7 has 89 % of the word's energy after the tone. Both are word-placement errors by the aligner, not stem logic.
- **Word timing is tight:** speech energy starts a median 40–57 ms before a word's `start` and ends a median 59–64 ms after its `end`. Each host has 44–54 words longer than 1 s.
- **Model choice does not change timing:** base.en and large-v3 give identical word times and identical profanity spans. large-v3 costs about 4.4× the wall time and 2.4× the memory, fixes names and idioms, and drops disfluencies.
- **No bleed:** 19 same-word coincidences within 200 ms, against 17–33 when one transcript is shifted by seconds.
- **Untranscribed sound:** about 70 s per host is louder than −30 dBFS and more than 300 ms from any transcript word.
- **Not fit to publish unreviewed (assessment):** I could not listen, so every "audible" judgement is inferred from energy and re-alignment.

`W` is `~/.cache/yarpod/research/ep29-prep`. My scratch files are in `$W/pi18/` (scripts `q2.py`–`q9b.py`, logs, probes); the only file written outside it is `$W/sample_turns.md`. An earlier scout's `$W/q5/` was read but not changed.

## 1. The run

| Fact | Value | Evidence |
|---|---|---|
| Command | `podio prep josh.mp4 ian.mp4 --keep-temp kept` | `prep.stderr` "Command being timed" |
| Wall time | 59:22.46 (markers 13:57:13 → 14:56:36) | `prep.stderr`, `run_start.txt`, `prep.end` |
| User / system CPU | 14,009.57 s / 315.42 s (402 %) | `prep.stderr` |
| Peak memory | 2,163,968 kB (2.06 GiB) | `prep.stderr` |
| Exit status | 0 | `prep.stderr`, `prep.exit` |

- **Load during the run:** the machine was heavily loaded, so the timings are not a baseline. `prep.stderr` records 11.2 M involuntary context switches, and four `podio debug detect` processes in `$W/q5/` ran from 14:24 to 15:02.
- **Stage split (from file times):** cleaned WAVs were written by 13:57:58 (Josh) and 13:59:00 (Ian), transcripts at 14:53:42 (Ian) and 14:55:56 (Josh), and the `.mov` files 11 s after each transcript. The last heartbeats in `prep.stderr` are "transcribing (3015s)" and "aligning (450s)".
- **Idle comparison:** see section 6; detection of 10 minutes of audio with base.en took 1:51–2:12 idle.

Outputs (`ls -l`), 6,053,638,657 bytes in total for the two `.mov` files plus `kept/`:

| File | Bytes |
|---|---|
| `josh_prepped.mov` | 1,437,991,589 |
| `ian_prepped.mov` | 1,176,683,005 |
| `kept/josh/josh_chain.wav` (float32) | 687,552,092 |
| `kept/josh/josh_cleaned.wav` (s24) | 515,664,102 |
| `kept/josh/josh_censored.wav` (s24) | 515,664,102 |
| `kept/josh/josh_transcript.json` | 686,418 |
| `kept/josh/josh_manifest.json` | 11,635 |
| `kept/josh/audio_analysis.toml` | 518 |
| `kept/ian/ian_chain.wav` | 687,528,092 |
| `kept/ian/ian_cleaned.wav` | 515,646,102 |
| `kept/ian/ian_censored.wav` | 515,646,102 |
| `kept/ian/ian_transcript.json` | 556,135 |
| `kept/ian/ian_manifest.json` | 8,249 |
| `kept/ian/audio_analysis.toml` | 516 |
| `prep.stderr` / `prep.stdout` | 19,103 / 216 |

## 2. The outputs

**The `.mov` files** (`ffprobe -count_packets`):

| | `josh_prepped.mov` | `ian_prepped.mov` |
|---|---|---|
| Video | h264 Main, 1280×720, yuv420p, 24 fps | same |
| Video duration / frames | 3581.000 s / 85,944 | 3580.875 s / 85,941 |
| Source frames | 85,944 | 85,941 |
| Video packet MD5 vs source | identical (`0d1c64d7…`) | identical (`ca90e710…`) |
| Audio | pcm_s24le, 48 kHz, mono | same |
| Audio duration / samples | 3580.924 s / 171,884,352 | 3580.875 s / 171,882,000 |
| Comment tag | `podio 0.8.0: 55 span(s) bleeped` | `podio 0.8.0: 39 span(s) bleeped` |

- The picture has the same frame count as the source for both hosts, and the packet data is byte-identical (`ffmpeg -map 0:v:0 -c copy -f md5 -`).
- Josh's audio stops 76 ms before his picture does (3,648 samples short).
- All streams have `start_time=0.000000`.

**Transcripts** (`pi18/q2.py`):

| | Josh | Ian |
|---|---|---|
| Words | 6,036 | 4,894 |
| First word | "Nope." 0.031–0.291 | "JIT." 1.367–15.530 |
| Last word | "Okay." 3574.597–3574.818 | "going" 3564.954–3565.094 |
| Word duration: median / p95 / max | 161 / 541 / 13,566 ms | 160 / 460 / 14,163 ms |
| Words > 1 s / > 2 s | 54 / 15 | 44 / 20 |
| Confidence: median / count < 0.3 | 0.831 / 178 | 0.830 / 235 |
| Gaps between words > 2 s / > 10 s | 195 / 38 | 197 / 66 |

- **Layout:** one pretty-printed JSON object with keys `version` (1), `audio_path` (`kept/<host>/<host>_cleaned.wav`), `generated_at`, `text` and `words[]`.
- **Each word:** `text`, `start`, `end`, `confidence`, one key per line. Times are seconds with at most 3 decimals.
- **`text`:** equals the words joined by single spaces (checked).
- **Absent:** no segments, speakers or character times.
- **Order:** starts are monotonic and no word overlaps the previous one.

**Manifests:** Josh has 55 spans and Ian 39. Keys are `version`, `audio_path`, `generated_at`, `spans[]`. Some span times carry float noise (for example `422.37199999999996`): 27 numbers in Josh's file and 14 in Ian's have more than 3 decimals.

## 3. The clock

Measured in `pi18/q3.py` against the `.mov` audio extracted with `-c copy`:

| | Josh | Ian |
|---|---|---|
| Cross-correlation lag, cleaned → `.mov`, at 7 points from 30 s to 3500 s | 8,000 samples = **166.667 ms**, every point | **0 samples**, every point |
| Censored WAV vs `.mov` audio at that shift | 0 of 171,876,352 samples differ | 0 of 171,882,000 differ |
| Cleaned WAV vs `.mov` audio at that shift | 508,498 samples differ (the bleeps) | 350,226 differ |
| First non-zero `.mov` audio sample | 8,000 | 0 |
| Cleaned-audio tail missing from `.mov` | 242.7 ms (11,648 samples) | 0 |

There is no drift across the hour. Josh's last word ends at 3574.818, so nothing transcribed falls in the missing tail.

**Rule:** `t_mov = t_transcript + audio_delay_frames / fps`, with `audio_delay_frames` from `kept/<host>/audio_analysis.toml` (Josh 4, Ian 0) and fps 24.

- Josh: `t_mov = t + 0.166667 s`, exactly 4 frames.
- Ian: `t_mov = t`.
- The same shift applies to manifest span times.
- The result is on the `.mov` timeline shared by picture and audio, since both streams start at 0.

## 4. Word timing accuracy

**Method** (`pi18/q4.py`): 10 ms RMS envelope at 5 ms hop on the cleaned WAV. An edge is a crossing of −40 dBFS that holds for 20 ms. The difference is edge time minus transcript time, so a negative start means energy rises before the transcript says the word starts. Noise floors (10th percentile) are −63.5 dBFS for Josh and −68.0 for Ian; median word peaks are about −12.

**A) 20 words per host**, the first word after each of 20 evenly spaced times, edge searched within ±300 ms:

| | Edges found | Median | p10 … p90 | Min … max | Within ±20 / ±40 / ±80 ms |
|---|---|---|---|---|---|
| Josh starts | 13/20 | −60 | −106 … −6 | −177 … +22 | 15 / 38 / 69 % |
| Josh ends | 12/20 | +60 | +16 … +202 | +2 … +252 | 16 / 33 / 66 % |
| Ian starts | 18/20 | −23 | −177 … +42 | −274 … +252 | 27 / 50 / 61 % |
| Ian ends | 15/20 | +57 | −278 … +209 | −298 … +285 | 13 / 13 / 33 % |

Words with no edge found sit mid-phrase, where energy does not cross the threshold at the boundary.

**B) Larger sample**, every word with a gap of at least 300 ms before it (starts) or after it (ends), searched within ±500 ms:

| | n found / n | Median | p10 … p90 | Within ±20 / ±40 / ±80 ms |
|---|---|---|---|---|
| Josh starts | 868 / 906 | −57 | −249 … +5 | 22 / 35 / 58 % |
| Josh ends | 846 / 906 | +64 | −8 … +211 | 17 / 32 / 57 % |
| Ian starts | 723 / 753 | −40 | −158 … +12 | 28 / 47 / 71 % |
| Ian ends | 724 / 753 | +59 | −18 … +195 | 17 / 33 / 59 % |

- **Threshold sensitivity:** medians move by about 15 ms for starts and 30–50 ms for ends between −45 and −35 dBFS (Josh starts −64 → −51, ends +95 → +42).
- **Reading:** transcript words are tighter than the sound. A cut placed exactly on `start` or `end` clips a median 40–60 ms of energy, and more than 150–250 ms in the worst tenth.
- **Stretched words:** some words absorb a silence or other sound, for example Josh "no." at 3120.7 (13.57 s), Josh "but..." at 1329.65 (13.07 s) and Ian "JIT." at 1.37 (14.16 s).
- **Re-cut stability:** re-aligning 10 s cuts with the same model moved 23 of 26 profanity spans by 45 ms or less; three changed materially (section 5).

**What this method cannot see:**
- Boundaries between words inside continuous speech.
- Whether an edge is speech, breath, laughter or a click.
- Whether the recognised word is the right word.
- Quiet onsets such as /f/, /h/ and /s/, which sit below the threshold.
- Anything perceptual.

## 5. Stem bleeping

**All 94 spans** (`pi18/q5_spans.md` holds the same table with word starts and ends). Times are on the cleaned clock. "In" shows whether the start/end edge is inside a word. "Lead" and "tail" are the milliseconds of the word left before and after the tone.

| # | Term | Source word | Start | End | Dur ms | In s/e | Kind | Lead | Tail |
|---|---|---|---|---|---|---|---|---|---|
| J1 | fuck | Fuck! | 15.767 | 15.987 | 220 | n/n | whole | 30 | 50 |
| J2 | fuck | fucking | 155.357 | 155.507 | 150 | n/Y | stem | 30 | 100 |
| J3 | shit | shit. | 156.937 | 157.117 | 180 | n/n | whole | 30 | 910 |
| J4 | fuck | fucking | 213.606 | 213.856 | 250 | n/Y | stem | 30 | 80 |
| J5 | fuck | fucking | 394.397 | 394.587 | 190 | n/Y | stem | 30 | 80 |
| J6 | shit | shit | 422.372 | 422.572 | 200 | n/n | whole | 30 | 30 |
| J7 | shit | shit. | 472.651 | 472.831 | 180 | n/n | whole | 30 | 50 |
| J8 | shit | shit. | 474.211 | 474.351 | 140 | n/n | whole | 30 | 50 |
| J9 | shit | shitty. | 476.572 | 476.702 | 130 | n/Y | stem | 30 | 120 |
| J10 | shit | shit. | 477.873 | 477.953 | 80 | n/n | whole | 30 | 50 |
| J11 | shit | shit | 479.593 | 479.693 | 100 | n/n | whole | 30 | 30 |
| J12 | fuck | fucking | 551.651 | 551.881 | 230 | n/Y | stem | 30 | 100 |
| J13 | shit | shit | 711.023 | 711.103 | 80 | n/n | whole | 30 | 30 |
| J14 | fuck | fucking | 711.303 | 711.494 | 191 | n/Y | stem | 30 | 60 |
| J15 | fuck | fucking | 723.656 | 723.906 | 250 | n/Y | stem | 30 | 100 |
| J16 | fuck | Fuck | 879.475 | 879.735 | 260 | n/n | whole | 30 | 30 |
| J17 | fuck | fuck | 883.256 | 883.516 | 260 | n/n | whole | 30 | 30 |
| J18 | shit | shit | 885.057 | 885.297 | 240 | n/n | whole | 30 | 30 |
| J19 | fuck | fuckers | 893.380 | 893.570 | 190 | n/Y | stem | 30 | 100 |
| J20 | fuck | fucking | 911.771 | 912.081 | 310 | n/Y | stem | 30 | 180 |
| J21 | fuck | fuck | 973.668 | 973.848 | 180 | n/n | whole | 30 | 30 |
| J22 | fuck | fuck | 1008.422 | 1008.562 | 140 | n/n | whole | 30 | 30 |
| J23 | shit | shitty, | 1018.485 | 1018.656 | 171 | n/Y | stem | 30 | 120 |
| J24 | shit | shitty | 1019.547 | 1019.697 | 150 | n/Y | stem | 30 | 80 |
| J25 | shit | shittiness, | 1019.847 | 1019.978 | 131 | n/Y | stem | 30 | 320 |
| J26 | shit | shit | 1177.175 | 1177.395 | 220 | n/n | whole | 30 | 30 |
| J27 | fuck | fucked. | 1180.236 | 1180.466 | 230 | n/Y | stem | 30 | 120 |
| J28 | fuck | fuck | 1198.129 | 1198.289 | 160 | n/n | whole | 30 | 30 |
| J29 | fuck | fuck. | 1199.870 | 1200.150 | 280 | n/n | whole | 30 | 50 |
| J30 | fuck | fucking | 1556.182 | 1556.392 | 210 | n/Y | stem | 30 | 80 |
| J31 | fuck | fucked | 1584.348 | 1584.498 | 150 | n/Y | stem | 30 | 80 |
| J32 | fuck | fuck | 1588.889 | 1589.029 | 140 | n/n | whole | 30 | 30 |
| J33 | shit | shitty | 1597.411 | 1597.521 | 110 | n/Y | stem | 30 | 100 |
| J34 | fuck | fucking | 1629.669 | 1629.879 | 210 | n/Y | stem | 30 | 600 |
| J35 | shit | shit. | 1644.259 | 1644.379 | 120 | n/n | whole | 30 | 50 |
| J36 | fuck | fucking | 1900.544 | 1900.754 | 210 | n/Y | stem | 30 | 120 |
| J37 | fuck | Fuck, | 2128.053 | 2128.073 | **20** | n/n | whole | 30 | 50 |
| J38 | fuck | fucking | 2133.957 | 2134.267 | 310 | n/Y | stem | 30 | 180 |
| J39 | fuck | fucking | 2261.715 | 2261.925 | 210 | n/Y | stem | 30 | 80 |
| J40 | shit | shit | 2336.107 | 2336.308 | 201 | n/n | whole | 30 | 30 |
| J41 | fuck | fucking | 2412.201 | 2412.451 | 250 | n/Y | stem | 30 | 80 |
| J42 | fuck | fucking | 2447.498 | 2447.688 | 190 | n/Y | stem | 30 | 100 |
| J43 | fuck | fucking | 2475.571 | 2475.761 | 190 | n/Y | stem | 30 | 80 |
| J44 | fuck | fuck | 2670.651 | 2670.912 | 261 | n/n | whole | 30 | 30 |
| J45 | shit | shit | 2673.113 | 2673.353 | 240 | n/n | whole | 30 | 30 |
| J46 | fuck | fucking | 2674.154 | 2674.404 | 250 | n/Y | stem | 30 | 80 |
| J47 | shit | dipshits. | 2750.797 | 2751.077 | 280 | Y/Y | stem | 300 | 60 |
| J48 | fuck | fuck | 3198.151 | 3198.411 | 260 | n/n | whole | 30 | 30 |
| J49 | shit | shit, | 3310.871 | 3311.052 | 181 | n/n | whole | 30 | 50 |
| J50 | shit | shit, | 3334.009 | 3334.109 | 100 | n/n | whole | 30 | 50 |
| J51 | fuck | fucking | 3349.399 | 3349.589 | 190 | n/Y | stem | 30 | 60 |
| J52 | fuck | fucking | 3465.230 | 3465.480 | 250 | n/Y | stem | 30 | 81 |
| J53 | fuck | fucking | 3497.660 | 3497.830 | 170 | n/Y | stem | 30 | 60 |
| J54 | shit | shit's | 3517.980 | 3518.110 | 130 | n/Y | stem | 30 | 40 |
| J55 | fuck | fucking | 3521.280 | 3521.550 | 270 | n/Y | stem | 30 | 160 |
| I1 | fuck | fucking | 103.929 | 104.079 | 150 | n/Y | stem | 30 | 80 |
| I2 | fuck | fucking | 208.655 | 208.826 | 171 | n/Y | stem | 30 | 80 |
| I3 | shit | shit. | 210.798 | 210.978 | 180 | n/n | whole | 30 | 50 |
| I4 | fuck | fuck | 226.631 | 226.771 | 140 | n/n | whole | 30 | 30 |
| I5 | fuck | fucking | 359.301 | 359.531 | 230 | n/Y | stem | 30 | 80 |
| I6 | shit | shit's | 709.607 | 709.737 | 130 | n/Y | stem | 30 | 60 |
| I7 | fuck | fucking | 751.895 | 752.065 | 170 | n/Y | stem | 30 | 160 |
| I8 | fuck | fucking | 759.441 | 759.651 | 210 | n/Y | stem | 30 | 120 |
| I9 | fuck | fucked | 784.205 | 784.335 | 130 | n/Y | stem | 30 | 40 |
| I10 | fuck | fucked | 808.371 | 808.481 | 110 | n/Y | stem | 30 | 61 |
| I11 | fuck | fucking | 819.983 | 820.153 | 170 | n/Y | stem | 30 | 80 |
| I12 | fuck | fucked | 959.281 | 959.391 | 110 | n/Y | stem | 30 | 60 |
| I13 | shit | shitty | 978.713 | 978.864 | 151 | n/Y | stem | 30 | 160 |
| I14 | shit | bullshit | 985.563 | 985.694 | 131 | Y/n | stem | 200 | 30 |
| I15 | fuck | fucking | 1234.641 | 1234.931 | 290 | n/Y | stem | 30 | 140 |
| I16 | fuck | fucking | 1321.477 | 1321.687 | 210 | n/Y | stem | 30 | 100 |
| I17 | fuck | fucking | 1429.374 | 1429.544 | 170 | n/Y | stem | 30 | 80 |
| I18 | fuck | fucking | 1547.238 | 1547.388 | 150 | n/Y | stem | 30 | 80 |
| I19 | shit | shitty | 1595.755 | 1595.866 | 111 | n/Y | stem | 30 | 80 |
| I20 | shit | shit. | 1642.230 | 1642.470 | 240 | n/n | whole | 30 | 50 |
| I21 | fuck | fucking | 1710.254 | 1710.424 | 170 | n/Y | stem | 30 | 80 |
| I22 | fuck | fucking | 1867.580 | 1867.730 | 150 | n/Y | stem | 30 | 80 |
| I23 | fuck | fucking | 1931.949 | 1932.159 | 210 | n/Y | stem | 30 | 100 |
| I24 | fuck | fucking, | 2058.437 | 2058.687 | 250 | n/Y | stem | 30 | 120 |
| I25 | fuck | fucking | 2059.998 | 2060.188 | 190 | n/Y | stem | 30 | 100 |
| I26 | shit | Shit. | 2077.585 | 2077.905 | 320 | n/n | whole | 30 | 50 |
| I27 | fuck | fucking | 2266.420 | 2266.650 | 230 | n/Y | stem | 30 | 140 |
| I28 | fuck | fucking | 2517.007 | 2517.277 | 270 | n/Y | stem | 30 | 100 |
| I29 | shit | shit. | 2526.577 | 2526.777 | 200 | n/n | whole | 30 | 50 |
| I30 | fuck | fucking | 2686.156 | 2686.387 | 231 | n/Y | stem | 30 | 120 |
| I31 | fuck | fucking | 2710.976 | 2711.087 | 111 | n/Y | stem | 30 | 100 |
| I32 | fuck | fucking | 2734.553 | 2734.724 | 171 | n/Y | stem | 30 | 80 |
| I33 | fuck | fucking | 2738.297 | 2738.468 | 171 | n/Y | stem | 30 | 60 |
| I34 | fuck | Fuck. | 2761.795 | 2762.095 | 300 | n/n | whole | 30 | 50 |
| I35 | fuck | fuck | 2780.593 | 2780.693 | 100 | n/n | whole | 30 | 30 |
| I36 | fuck | unfucking | 3213.313 | 3213.513 | 200 | Y/Y | stem | 140 | 60 |
| I37 | fuck | fucking | 3283.094 | 3283.344 | 250 | n/Y | stem | 30 | 100 |
| I38 | fuck | fucking | 3509.692 | 3509.882 | 190 | n/Y | stem | 30 | 120 |
| I39 | fuck | fucking | 3544.883 | 3545.113 | 230 | n/Y | stem | 30 | 140 |

A lead of 30 ms is the default inset. A tail of 50 ms on a punctuated whole word is the inset plus a 20 ms punctuation character.

**Counts:**
- **Whole words:** 32, every one a word that is the stem itself (Josh 25, Ian 7).
- **Stems:** 62 (Josh 30, Ian 32), in the forms fucking 44, shitty 6, fucked 5, shit's 2, and one each of fuckers, shittiness, dipshits, bullshit, unfucking.
- **Fallbacks to whole word:** 0. Every word longer than its stem has at least one inside-word edge.
- **Terms:** no span is a `terms` hit. No merged spans.
- **Manifest limitation:** the manifest does not record a fallback. I inferred it as "word longer than the stem and both flags false".

**Flags:**
- Shorter than 80 ms: 1 span (J37, 20 ms). Exactly 80 ms: J10 and J13.
- Longer than 800 ms: none; the maximum is 320 ms.
- Starting before its word or ending after it: none.

**Do stem spans cover the offensive part and leave the rest?** (`pi18/q5b.py`, `q5e.py`; cleaned audio.)

| Form | n | Span ms (median) | Left audible after tone ms (median, range) | Span ÷ word duration (median) | Share by letters | Word energy under tone (median, range) |
|---|---|---|---|---|---|---|
| fucking | 44 | 210 | 100 (60–600) | 0.61 | 0.57 | 0.74 (0.11–0.92) |
| fucked | 5 | 130 | 61 (40–120) | 0.58 | 0.67 | 0.76 (0.73–0.99) |
| shitty | 6 | 140 | 110 (80–160) | 0.48 | 0.67 | 0.66 (0.57–0.75) |
| shit's | 2 | 130 | 50 (40–60) | 0.62 | 0.67 | 0.86 |

- **Loudest voiced frame:** the word's loudest frame in the 150–1500 Hz band lies inside the tone for 55 of 62 stem spans and 29 of 32 whole words.
- **Remainder level:** what is left after a "fucking" tone peaks a median 4 dB below the bleeped part, so a voiced remainder is audible. The method cannot tell "-ing" from "-king".
- **Prefixes kept:** "dip" (300 ms), "bull" (200 ms) and "un" (140 ms) are left before the tone.
- **Stability across cuts:** the 13 spans in minutes 20–30 are within 2 ms of the full run in both the base.en and large-v3 excerpt runs, with one end differing by 18 ms. Edges come from the aligner, not the recognition model.
- **Start leak:** by design the tone starts 30 ms into the word. Section 4 adds a median 40–57 ms of energy before `start`. So roughly 70–90 ms of onset is audible before a typical tone (inferred, not measured per span).

**Tone check in the censored WAV** (`pi18/q5.py`):
- **Inside spans:** the 1 kHz narrow-band share of energy is 1.00000 for all 94 span interiors, at −19.00 dBFS RMS.
- **Changed samples:** censored and cleaned differ only inside spans. Josh has 508,498 differing samples inside spans and 0 outside; Ian has 350,226 and 0. For all 94 spans the first changed sample is span start +1 and the last is span end −2.
- **Outside spans:** 0 frames of 10 ms have a 1 kHz share above 0.9 and a level above −40 dBFS, in either host.

**Misses and harmless hits:**
- **Wordlist matches without a span:** none. All 55 (Josh) and 39 (Ian) transcript words that hold a stem or term are covered.
- **Harmless spans:** none. Every source word contains "fuck" or "shit".
- **Outside the wordlist, left unbleeped (owner's call):** Josh "bitches" 449.1, "douchebag" 2029.4, "cock" 2504.2, "anal" 1042.1, "jerkonomics" 1032.8; Ian "pisses" 218.9, "hell" 2076.1 and 3103.5. Also "Jesus" ×4, "Christ" ×2 and "God" ×7.
- **Split compound:** "holy shit" occurs once; only "shit" is bleeped.
- **Not checkable:** profanity the recogniser misheard, or inside the untranscribed loud stretches of section 9.

**Ten most doubtful spans.** "Energy share" is the fraction of the word interval's energy under the tone. "Probe" is `podio debug detect --model base.en` on a 10 s cut around the span (`pi18/probe/`, 26 spans probed).

| Rank | Span | Numbers | Why |
|---|---|---|---|
| 1 | J37 "Fuck," 2128.053–2128.073 | 20 ms; conf 0.20; share 0.18 | Two different cuts place the word at 2128.60–2128.79, about 550 ms later. A 220 ms burst at −10 to −15 dBFS sits at 2128.58–2128.83 after 430 ms at −35, and is unchanged in the censored WAV. The tone sits on the tail of "something." **Probably unbleeped.** |
| 2 | I7 "fucking" 751.895–752.065 | 170 ms; conf 0.59; share 0.11 | The tone covers −31 to −59 dBFS; a 220 ms block at −17 to −21 dBFS starts at 752.04 and runs to 752.26. Two probes put the stem end at 752.09 both times. **Probably leaves the loud part audible.** |
| 3 | I8 "fucking" 759.441–759.651 | 210 ms; conf 0.59; share 0.39; peak −23.7 dBFS | The probe does not hear the word at all ("then … Donny"). Either a quiet word or a tone on nothing. |
| 4 | I31 "fucking" 2710.976–2711.087 | 111 ms; conf 0.31; share 0.39; peak −28.8 dBFS | Lowest-confidence stem, very quiet, after a 2.2 s gap. The probe agrees within 26 ms. |
| 5 | J3 "shit." 156.937–157.117 | 180 ms; share 0.03 of a 1,120 ms word | The word interval swallows a 520 ms block at −12 dBFS (157.63–158.15) that neither run transcribes. The probe puts the word at 156.93–157.15, so the tone is probably right and the block is something else. |
| 6 | J34 "fucking" 1629.669–1629.879 | 210 ms of an 840 ms word; share 0.38 | large-v3 hears "fucking you got scared", so the 600 ms tail is other words. The stem span is likely right; a whole-word fallback would have covered them. |
| 7 | J22 "fuck" 1008.422–1008.562 | 140 ms; share 0.71 | The loudest voiced frame is 28 ms after word start, before the tone begins: −10.6 dBFS before the tone against −9.8 inside. |
| 8 | J13 "shit" 711.023–711.103 | 80 ms of a 140 ms word; share 0.65 | After the tone the peak is −9.6 dBFS against −9.1 inside. The inset removes 43 % of the word. |
| 9 | J10 "shit." 477.873–477.953 | 80 ms of a 160 ms word; conf 0.65 | The probe gives 101 ms, with the end 30 ms later. |
| 10 | I23 "fucking" 1931.949–1932.159 | 210 ms; share 0.49; peak −20.2 dBFS | The loudest voiced frame is outside the tone; quiet delivery. The probe agrees within 4 ms. |

- J28 "fuck" (1198.129–1198.289, conf 0.43) is also unstable: the probe ends it 92 ms later.
- The other 23 probed spans moved by 45 ms or less.
- The two probable failures, J37 and I7, are whole-word placement errors in the aligner. Nothing measured shows the stem split itself going wrong.

## 6. Recognition quality

Minutes 20–30 of each cleaned WAV (`pi18/<host>_m20-30.wav`, 600.064 s), run in sequence with `/run/current-system/sw/bin/time -v podio debug detect … --model M` (`pi18/run_all.sh`):

| Host | Model | Wall | User + sys CPU | Peak RSS | Words | Spans | Load average at start |
|---|---|---|---|---|---|---|---|
| Josh | base.en | 1:51.40 | 650.3 + 23.2 s | 1.81 GiB | 642 | 6 | 0.88 |
| Ian | base.en | 2:11.89 | 765.7 + 25.1 s | 1.78 GiB | 1,185 | 7 | 7.82 |
| Josh | large-v3 | 8:15.22 | 2,930.1 + 49.9 s | 4.34 GiB | 629 | 6 | 8.46 |
| Ian | large-v3 | 9:37.73 | 3,129.7 + 67.0 s | 4.26 GiB | 1,169 | 7 | 11.44 |

- **Not perfectly idle:** my single-threaded analysis scripts ran alongside all four runs. The probes at `nice 19` overlapped the last minute of Josh's large-v3 run and most of Ian's. Ian's large-v3 time is inflated by an unknown amount; Josh's two rows are the cleaner figures. The start-of-run load averages after the first row mostly reflect the previous run.
- **Loaded comparison:** the same four commands under the earlier load took 17:10, 20:43, 35:01 and 38:24 (`q5/*.stderr`).
- **Repeatable:** base.en transcripts are identical between `q5/` and `pi18/` for both hosts, and Josh's large-v3 transcript is identical in text and times.
- **Sensitive to the cut:** base.en on the excerpt differs from base.en on the full hour in 19 of 650 words (Josh) and 18 of 1,185 (Ian).

**Disagreement between models** (`pi18/q6.py`, word-level alignment of normalised text):

| Host | Equal | Replaced | Only base.en | Only large-v3 | Rate (of large-v3 words) |
|---|---|---|---|---|---|
| Josh | 573 | 54 | 27 | 9 | 14.3 % |
| Ian | 1,132 | 33 | 22 | 14 | 5.9 % |

- **Timing:** for words both models agree on, 98 % of starts are identical to within 1 ms. The rest are artefacts of matching repeated words.
- **Profanity:** spans are identical between the models, 6 of 6 and 7 of 7.
- **Josh's higher rate:** his ten minutes are mostly back-channel ("Yeah", "Yep", "Mm-hmm"), where the models disagree most.

**Fifteen disagreements**, with my judgement from context only:

| # | Host, time | base.en | large-v3 | Reads right | Sure? |
|---|---|---|---|---|---|
| 1 | Josh 22:48 | "Cathy Wood for Cathy Wood" | "Cathie Wood. Poor Cathie Wood" | large-v3 | High: "poor Cathy Wood" follows |
| 2 | Josh 23:26 | "the AI circle to economics" | "the AI circle jerkinomics" | large-v3 | High |
| 3 | Josh 24:10 | "Dead cap outs." | "Dead cat bounce." | large-v3 | High: finance idiom |
| 4 | Josh 25:15 | "when entropics actually gonna" | "when anthropic's actually going to" | large-v3 | High |
| 5 | Josh 26:35 | "a diverse event portfolio" | "a diversified portfolio" | large-v3 | High |
| 6 | Josh 26:47 | "Why the dip sell the" | "Buy the dip sell the" | large-v3 | High |
| 7 | Josh 27:14 (×5) | "Steve, Yogi." | "Steve Yegge." | large-v3 | High: real name |
| 8 | Josh 27:10 | "were fucking scared" | "were fucking you got scared" | large-v3 | Medium: there is sound in the 600 ms after the stem |
| 9 | Josh 27:21 | "how on us, what is it better?" | "how on earth, what is a better?" | large-v3 | Medium |
| 10 | Ian 21:46 | "all text docs, we're just like," | "all tech stocks," | large-v3 | High |
| 11 | Ian 25:39 | "Steve Isman 2." | "Steve Eisman too." | large-v3 | High |
| 12 | Ian 21:33 | "It wouldn't normalize to everything would have been fine" | "It would have normalized. everything would have been fine" | large-v3 | Medium |
| 13 | Josh 21:07 | "it's so that's not that's that is that's not a healthy" | (nothing) "that's not a healthy" | base.en, as a verbatim record | Medium: false starts during cross-talk |
| 14 | Ian 29:13 | "He he worked at a he worked at Google" | "He worked at Google" | base.en, as a verbatim record | Medium |
| 15 | Josh 23:49 | "Oh" | "dot, dot, dot? Mm-hmm. Ooh." | Unclear | Low |

large-v3 is right on names, idioms and finance terms; base.en keeps more stammers and repeats. The full list of 90 differing regions is in `pi18/q6_q5.out`.

## 7. Bleed

Measured in `pi18/q7.py`:

- **Same word within 200 ms in both transcripts:** 19 pairs.
- **Chance baseline:** shifting Ian's transcript by +3, +7, +13, −5, −11, +30, −30 and +60 s gives 33, 24, 19, 17, 32, 22, 19 and 25 pairs. The real count is at or below chance.
- **Runs:** there are no runs of three or more consecutive matching words.
- **Levels in matched pairs:** the two tracks differ by a median 0.5 dB (p10 −5.9, p90 +5.2). No pair has one side more than 20 dB quieter, so these are two people saying the same common word.
- **Track level while only the other host has words:** Josh's track has a median of −61.3 dBFS and Ian's −62.5, which is at the noise floor.
- **Possible isolated artefacts:** 2 of 5,981 Josh words and 2 of 4,848 Ian words are below −30 dBFS while the other track is more than 15 dB louder (for example Ian "I" at 1632.7, conf 0.001).

Five of the 19 coincidences:

| Time | Josh | Ian (offset) | Peak dBFS Josh / Ian |
|---|---|---|---|
| 42:44.317 | "lesson." | "lesson," (−58 ms) | −15.3 / −25.7 |
| 04:52.303 | "points." | "points" (−37 ms) | −23.0 / −15.9 |
| 02:52.190 | "desk" | "desk." (+139 ms) | −15.5 / −9.2 |
| 05:11.459 | "what?" | "what," (+187 ms) | −13.4 / −7.5 |
| 54:29.012 | "better" | "Better" (−183 ms) | −9.1 / −11.6 |

No evidence of one host's speech in the other's transcript.

## 8. Turns

Written to `$W/sample_turns.md` (137 turns from 855 words, 1200–1500 s; `pi18/q8.py`).

**Rule:** sort both hosts' words by start time. A turn is a run of one host's words. It ends when the next word in that order belongs to the other host, or when the same host pauses for more than 2.0 s.

First 60 lines:

```
# Episode 29, minutes 20-25: speaker turns merged from podio transcripts

Times are on the cleaned-audio clock (mm:ss.ss). Rule: words of both hosts sorted by start time; a turn is a run of one
host's words; it ends when the next word in that order is the other host's, or when the same host pauses more than 2.0 s.

- **Ian** 20:00.48-20:02.12 (1.6 s, 5 w): Josh Josh has lost electricity
- **Josh** 20:03.92-20:19.74 (15.8 s, 39 w): The agents have hit the Dutch power grid. Yes, so what we're talking about is obviously the collapse of the American stock market and the coming collapse of all the financial systems, pinning up, holding up the world economy.
- **Ian** 20:20.74-20:22.94 (2.2 s, 11 w): Yeah, I mean, I don't think, okay, so first of all,
- **Josh** 20:23.86-20:24.04 (0.2 s, 1 w): Yeah.
- **Ian** 20:24.88-20:29.92 (5.0 s, 17 w): the spy and the Nasdaq are just in a technical correction at this point. I think it's
- **Josh** 20:29.90-20:30.06 (0.2 s, 1 w): Mm.
- **Ian** 20:29.96-20:30.33 (0.4 s, 2 w): not a,
- **Josh** 20:30.60-20:30.86 (0.3 s, 1 w): Okay.
- **Ian** 20:30.95-20:36.89 (5.9 s, 19 w): this isn't, it feels bad because for those of us who are holding mostly fucking tech stocks. I think
- **Josh** 20:36.97-20:37.15 (0.2 s, 1 w): Yep.
- **Ian** 20:36.97-20:39.11 (2.1 s, 3 w): the thing to,
- **Josh** 20:38.35-20:41.27 (2.9 s, 9 w): Which is everyone, by the way, which is everyone.
- **Ian** 20:40.53-20:41.67 (1.1 s, 5 w): is most people, yeah, yeah,
- **Josh** 20:41.47-20:41.95 (0.5 s, 2 w): The spy
- **Ian** 20:41.69-20:42.37 (0.7 s, 2 w): yeah, everyone's,
- **Josh** 20:42.03-20:47.98 (5.9 s, 5 w): is 50% tech, right? Yep.
- **Ian** 20:43.76-20:53.76 (10.0 s, 26 w): Yes, it is very overweighted, especially with Nvidia. And that's one of the things that I don't think all the situation did was to confirm was
- **Ian** 20:56.42-21:00.69 (4.3 s, 14 w): there's a big key man risk and it's not even just for Nvidia. Apparently,
- **Josh** 21:01.44-21:01.96 (0.5 s, 2 w): mmm yum
- **Ian** 21:02.03-21:07.63 (5.6 s, 21 w): we can't keep the stonks going up if we don't have this guy, which is also insane. If you think about
- **Josh** 21:07.43-21:07.79 (0.4 s, 2 w): it's so
- **Ian** 21:07.65-21:08.13 (0.5 s, 3 w): it, I heard
- **Josh** 21:08.51-21:08.71 (0.2 s, 1 w): that's
- **Ian** 21:08.77-21:08.93 (0.2 s, 1 w): this
- **Josh** 21:08.77-21:08.99 (0.2 s, 1 w): not
- **Ian** 21:08.97-21:09.43 (0.5 s, 1 w): was
- **Josh** 21:09.03-21:09.27 (0.2 s, 1 w): that's
- **Ian** 21:09.45-21:09.53 (0.1 s, 1 w): on,
- **Josh** 21:09.47-21:09.79 (0.3 s, 2 w): that is
- **Ian** 21:10.11-21:10.43 (0.3 s, 1 w): yeah,
- **Josh** 21:10.37-21:11.25 (0.9 s, 4 w): that's not a healthy
- **Ian** 21:10.89-21:11.39 (0.5 s, 2 w): well, this
- **Josh** 21:11.45-21:11.61 (0.2 s, 1 w): that's
- **Ian** 21:11.47-21:11.53 (0.1 s, 1 w): is,
- **Josh** 21:11.63-21:14.22 (2.6 s, 6 w): not a healthy value creation cycle
- **Ian** 21:14.11-21:32.51 (18.4 s, 57 w): Well, I don't remember, I think it was Steve Eisman was on, he was on NBC yesterday talking about this and it's like, that's not, like, you remember when Steve Jobs got fired the first time and then died? Apple stock is up like 300% since then. It's not, we could have done this without Jensen, right?
- **Josh** 21:32.82-21:33.08 (0.3 s, 1 w): Yep.
- **Ian** 21:33.35-21:33.65 (0.3 s, 2 w): It wouldn't
- **Josh** 21:33.62-21:33.90 (0.3 s, 1 w): Yep.
- **Ian** 21:33.67-21:45.14 (11.5 s, 34 w): normalize to everything would have been fine. And now by doing this and reinstating him, I think it's just, this gives, like I said, it gives the stock market a reason to unwind. Because
- **Josh** 21:43.45-21:44.31 (0.9 s, 2 w): Hmm. Yep.
- **Ian** 21:45.28-22:06.76 (21.5 s, 60 w): if you look at all text docs, or just like, just look at the NASDAQ, since when was it? It was this year? I'm looking, I'm looking, I'm looking, what was it? It was in, yeah, in like April of this year, things just went absolutely fucking vertical. Like it is not, in no way was this a healthy market.
- **Josh** 22:08.00-22:09.60 (1.6 s, 5 w): No, no, no, no. Yeah,
- **Ian** 22:09.52-22:09.62 (0.1 s, 1 w): And
- **Josh** 22:09.64-22:22.71 (13.1 s, 1 w): but...
- **Ian** 22:09.68-22:16.89 (7.2 s, 26 w): everyone was just, it was musical chairs, and everyone was just like, the music's gonna stop, when's it gonna stop? And so I don't think that,
- **Ian** 22:20.34-22:21.64 (1.3 s, 8 w): I mean, semis are down quite a bit.
- **Josh** 22:24.12-22:24.80 (0.7 s, 1 w): Semiconductors.
- **Ian** 22:24.76-22:36.07 (11.3 s, 21 w): and semiconductor ETFs and all the whole basket of stocks. And we are well below the Leopold low of the summer
- **Josh** 22:37.06-22:37.34 (0.3 s, 1 w): Okay.
- **Ian** 22:37.11-22:37.85 (0.7 s, 2 w): when Leopold
- **Josh** 22:37.56-22:38.42 (0.9 s, 3 w): What's a Leopoldo?
- **Ian** 22:38.07-22:41.14 (3.1 s, 9 w): blew up. That's when, I think it was July
- **Josh** 22:40.68-22:41.38 (0.7 s, 3 w): Oh, that guy.
- **Ian** 22:41.16-22:41.74 (0.6 s, 2 w): this year,
- **Josh** 22:41.58-22:41.96 (0.4 s, 2 w): Oh, yeah.
```

**Where the rule goes wrong:**
- **Back-channels split sentences.** 86 of 137 turns have two words or fewer, and each of them cuts the other host's speech in two (for example "I think it's / Mm. / not a," at 20:29).
- **Overlap becomes word salad.** From 21:07 to 21:14 both talk at once and the output alternates single words ("that's / this / not / was / that's / on,").
- **Turns overlap in time.** 76 turns start before the previous one ends, so turn boundaries are not usable as cut points.
- **Stretched words distort turns.** Josh's "but..." is one word lasting 13.1 s (22:09.64–22:22.71) and reads as a 13-second turn.
- **The pause rule splits one speaker.** Ian's sentence breaks at 20:53.76 and 20:56.42 with nobody else speaking.
- **No sentence awareness.** Turns end mid-clause ("Because", "I think") and the next one starts lowercase.

## 9. Talk time and silence

Whole episode, 3580.87 s (`pi18/q9.py`). Two definitions, because they disagree:

| Definition | Josh | Ian | Both | Neither |
|---|---|---|---|---|
| Energy: 10 ms RMS above −40 dBFS, gaps under 300 ms closed, bursts under 100 ms dropped | 59.2 % (2,120 s) | 42.6 % (1,524 s) | 13.7 % (490 s) | 11.9 % (427 s) |
| Same at −35 dBFS | 56.1 % | 40.1 % | 11.1 % | 14.9 % |
| Same at −45 dBFS | 62.5 % | 46.2 % | 17.3 % | 8.6 % |
| Transcript words as timed, gaps under 300 ms closed | 47.5 % (1,702 s) | 36.0 % (1,289 s) | 8.9 % (319 s) | 25.4 % (909 s) |
| Transcript words capped at 1.0 s each | 45.6 % | 32.9 % | 5.7 % | 27.2 % |

- The energy figures count laughter, breath and noise as speaking.
- The transcript figures miss untranscribed sound and are inflated by stretched words.

**Ten longest stretches where neither speaks**, energy definition at −40 dBFS (73 stretches of 1 s or more, 10 of 2 s or more):

| Start – end (mm:ss) | Length | Seconds |
|---|---|---|
| 22:16.95 – 22:20.31 | 3.36 s | 1336.95–1340.32 |
| 00:46.30 – 00:49.07 | 2.77 s | 46.30–49.07 |
| 04:34.30 – 04:36.84 | 2.54 s | 274.30–276.84 |
| 59:22.30 – 59:24.83 | 2.53 s | 3562.30–3564.83 |
| 43:26.26 – 43:28.76 | 2.50 s | 2606.26–2608.76 |
| 23:36.70 – 23:39.17 | 2.47 s | 1416.70–1419.17 |
| 20:54.01 – 20:56.31 | 2.30 s | 1254.02–1256.32 |
| 36:46.03 – 36:48.23 | 2.20 s | 2206.03–2208.24 |
| 51:11.19 – 51:13.36 | 2.18 s | 3071.19–3073.37 |
| 50:17.18 – 50:19.18 | 2.00 s | 3017.18–3019.18 |

- The first stretch contains a click in Ian's track that peaks at −19.9 dBFS for under 100 ms.
- It lies inside Josh's 13 s "but..." word, so the transcript claims Josh is speaking there.

**Transcript silences are not silent.** By the transcript definition there are 51 stretches of 2 s or more, and several contain loud sound:

| Stretch | Length | Peak dBFS Josh / Ian |
|---|---|---|
| 12:51.5 – 12:57.0 | 5.5 s | −11.0 / −7.3 |
| 18:47.5 – 18:52.6 | 5.1 s | −8.5 / −8.7 |
| 59:34.8 – 59:40.9 | 6.1 s | −47.2 / −8.2 |

- **Totals** (`pi18/q9b.py`): sound above −30 dBFS and more than 300 ms from any transcript word of that host is 70 s for Josh (12 stretches of 1 s or more) and 71 s for Ian (19 stretches).
- **One stretch probed** (Josh 567.46–569.69): a short-cut run finds the word "reach" where the full run has nothing.
- **Another** (Ian 2759.5–2761.5): the probe yields no words.
- **Unknown:** what the rest contains.

## 10. What to change in podio (assessment)

**Default model.** Keep base.en for bleeping.
- It found the same profanity spans as large-v3 in the excerpt, with identical times.
- large-v3 costs 4.4× the wall time (8:15 against 1:51 per 10 minutes on Josh) and 4.3 GiB against 1.8 GiB.
- Extrapolated linearly and unverified, one host's hour takes about 11–13 minutes with base.en and 50–58 with large-v3, run alone on this machine.
- For transcripts yarpod will show or search, large-v3 reads clearly better on names and terms (11 of my 15 samples).
- It does not improve timing, and it drops stammers that an editor may want to see.
- Offer it as a per-run choice for the transcript, not as the default.

**Write by default** (today these need `--keep-temp`):
- **Transcript and manifest per host.** Together they are 1.26 MB for this episode. yarpod cannot work without the transcript, and the bleeps cannot be reviewed without the manifest.
- **`audio_analysis.toml`,** or better the delay written into the transcript. The `+4 frames` rule in section 3 is not recoverable from the transcript alone.
- **The cleaned WAV** (516 MB per host), if re-bleeping after a manifest edit should not require a re-run.
- **Not needed:** the censored WAV, which is bit-identical to the `.mov` audio, and the float chain WAV (688 MB).

**Also worth adding, from what was measured:**
- Character times in the transcript, since the stem spans already depend on them.
- A field in the manifest marking a fallback.
- Rounded span times.
- A warning for words longer than about 1.5 s.
- A warning for loud stretches with no words.

**Is stem bleeping fit to publish with?** Not unreviewed.

- **The stem feature does what it is designed to do.** It had 62 stems and no fallbacks, the tone is exact, and the edges are stable across re-cuts. It spared about 600 ms of other words in J34, which a whole-word bleep would have covered.
- **It inherits the aligner's word placement, and nothing guards against a bad one.** J37 and I7, 2 of 94 spans, probably leave the word audible, and I8 may be a tone on nothing.
- **The inset is large on short words.** Three whole-word tones are 80 ms or less on words of 100–160 ms.
- **Three cheap guards would catch the top of the doubtful list:**
  - a minimum tone length;
  - a review list for spans below about 0.6 confidence;
  - a check for spans whose tone covers little of the word's energy.
- **Before this episode ships:** listen to J37, I7, I8, I31 and J3 at the times in section 5 (add 0.167 s for Josh in the `.mov`), and to the remainder after a few "fucking" tones. My measurements cannot tell whether "-ing" or "-king" is what remains.

## Not verified

- **Anything audible.** I cannot listen. "Probably unbleeped" for J37 and I7 rests on energy envelopes and re-alignment of short cuts.
- **What remains after a stem tone,** "-ing" or "-king", and whether the 30 ms inset plus early energy onset makes the start of the word recognisable.
- **Misheard or untranscribed profanity.** Only transcript text was searched. About 70 s per host of loud sound has no words; two stretches were probed.
- **Idle timing of a full `podio prep`.** Not run, by instruction. Section 6 timings are for 10-minute excerpts with light concurrent load from my own scripts, and the hour figures in section 10 are linear extrapolations.
- **Peak memory of the full run on an idle machine.** Not measured.
- **Lip sync.** Whether Josh's 4-frame delay actually aligns audio with picture was not checked; only the audio offset was measured.
- **Picture timestamps.** Video packet data and frame counts match the source; per-frame timestamps were not compared.
- **Recognition accuracy in absolute terms.** There is no reference transcript; section 6 compares two models and my reading of context.
- **Stability of the 68 spans not probed.** Only the 26 most doubtful were re-aligned.

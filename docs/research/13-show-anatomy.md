## Summary

- **Five confirmed raw claps:** four in ep29, one in ep30/pt1. Two of ep29’s four are false endings. Neither a clap nor “that’s a wrap” alone identifies the end. [§1]
- **The cold open is a performed introduction**, usually an episode-number joke followed by “action” and the board. No evidence of a teaser copied from later conversation. [§2]
- **Proposed ep29 source edits:** cold open 00:01:21–00:15:13 (1.875–15.542 s); main conversation from 02:58:18 (178.750 s); closing after 59:22:12 (3562.500 s). [§2, assessment]
- **All seven bumpers use `POOR BUT HONEST s.AIF`.** Start on picture frame zero, source frame 7; splice to source frame 5322; play its final 128 frames. Only the splice position varies. [§§3,6]
- Voice-over is a topical joke, not necessarily a segment name. Music measures **8.8–12.6 dB below active voice-over**; its tail lasts **2.000–5.125 s beyond picture**. [§3]
- e28 has detectable spoken transition cues and a recurring meditation-bowl sound, but neither supplies every boundary consistently. [§4]
- All three finished episodes say “that’s a wrap.” The closing picture follows the phrase by approximately 0.48–4.49 s; closing music sometimes starts earlier than closing picture. [§5]

**Evidence conventions.** `S` = `/tmp/yarpod-scouts/13-show-anatomy/`; `D` = `/home/jshlyd/sbox/yellingatrobots/`; `R` = `/home/jshlyd/tech/yarpod/docs/research/`. Scratch evidence filenames below are relative to `S`. Timecodes are `MM:SS:FF`, 24 fps, zero-based, end-exclusive. Speech timecodes are rounded to the nearest frame; measured seconds retain subframe precision.

Transcription used Podio’s installed WhisperX `base.en` backend with two CPU threads, word alignment, and independent isolated-excerpt checks. Only excerpts were transcribed. Full timed results remain in scratch; quotations below are limited to 25 words per stretch. [`asr.py:1–10`, `base.py:14–36`, `words.py:1–22`, `isolated.py:1–15`]

## 1. The clapperboard

### Confirmed claps

| Recording | Audio impact | Seconds | Picture evidence, frame numbers | What surrounds it |
|---|---|---:|---|---|
| ep29 | 00:14:16 | 14.660 | 351 open → 355 closed | Episode introduction, “action,” then an expletive and recording setup |
| ep29 | 09:03:15 | 543.634 | 13047 open → 13050 closed | Mock sign-off after an engineering discussion; conversation immediately resumes |
| ep29 | 36:13:14 | 2173.576 | 52165 open → 52169 closed | Doorbell, agents-at-the-door joke, mock wrap; explicit edit instruction |
| ep29 | 59:21:01 | 3561.025 | 85464 open → 85469 closed | Actual sign-off; recording-duration and scheduling discussion follows |
| ep30/pt1 | 00:58:20 | 58.839 | 1412 open → 1416 closed | Dog-related banter, “action,” then the first substantive introduction |

Evidence: `impacts.txt:1–5`, `clocks.txt:1–5`, `slates.jpg` and `close.jpg` rows 1–5. The inaudible-versus-visible distinction matters: the clearly closed board appears several frames after the WAV transient in these samples. Do not silently substitute the visible closure frame for the audio timestamp.

### Speech, 20 seconds either side

The complete two-host word-level records are in [`slates-times.tsv`]( /tmp/yarpod-scouts/13-show-anatomy/slates-times.tsv). The first and last ep29 windows are truncated at the actual file boundaries. [`slates.json:1–50`]

| Clap | Before | After | Evidence |
|---|---|---|---|
| 14.660 | Josh announces episode 29, says time is running out and somebody is coming for him. | “Action.” Then a failed-take reaction. Ian apologizes for the noisy heater and turns it off; Josh discusses tolerating the noise. | `slates-summary.txt:1–16`; `slates-times.tsv:2–102` |
| 543.634 | Josh discusses continuing to be an engineer, then: “Okay, that's it. That's our show. And that's a wrap.” | Jokes about only having time for titles and bullet points. Ian asks about Josh’s little instrument; they discuss the meditation bowl. | `slates-summary.txt:17–35`; `slates-times.tsv:103–216` |
| 2173.576 | Ian discusses writing about building software as teams. Josh hears the doorbell: “The agents are here. There's no time. That's a wrap.” | Josh: “I'm gonna cut there, by the way.” Ian continues the interrupted discussion about AI and reducing low-quality output. | `slates-summary.txt:36–51`; `slates-times.tsv:217–347` |
| 3561.025 | Josh credits Ian’s production work and jokes that his own contribution is talking: “And I do this.” | “That's a wrap.” Ian reacts positively; Josh remarks on the hour-long recording; Ian discusses New York and next week’s scheduling. | `slates-summary.txt:52–70`; `slates-times.tsv:348–463` |
| 58.839 | Josh and Ian joke about responsibility for a dog named Mr. Pickles. Josh switches back to the show and calls action. | At 01:04:08 / 64.328 s, Josh announces important news unrelated to AI, about something Ian taught him. | `slates-summary.txt:71–87`; `slates-times.tsv:464–567`; `ctc.txt:9` |

### Detection and interpretation

Scanned both complete Josh WAVs in 5 ms windows, measuring peaks and spectral energy in four bands spanning approximately 200 Hz–19 kHz. Ranked by broadband energy and contrast with surrounding sound. A second, less restrictive spectral/decay test returned 40 ep29 and seven ep30 candidates.

The five confirmed impacts have broadband scores of −11.7 to −13.0 dB; the next rejected candidate is −22.2 dB. All 42 weaker candidates were inspected on camera; none showed a board. [`scan.py:1–25`, `rank29.txt:1–6`, `rank30.txt:1–3`, `weak.py:1–6`, `weak.txt:1–2`, `weak29-0.jpg`, `weak29-18.jpg`, `weak30-0.jpg`]

**Conclusion:** the slate marks a performance or editorial beat. It can start the programme, punctuate a joke, flag an interruption for editing, or finish the recording. It is not a segment-boundary protocol.

## 2. The cold open

### Finished episodes

| Episode | Cold open | Opening picture | First 30 s after opening |
|---|---|---|---|
| 26 | 00:00:00–00:11:08 / 0–11.333 s | 00:11:08–00:28:17 / 11.333–28.708 s | 00:28:17–00:58:17 / 28.708–58.708 s |
| 27 | 00:00:00–00:13:16 / 0–13.667 s | 00:13:16–00:31:01 / 13.667–31.042 s | 00:31:01–01:01:01 / 31.042–61.042 s |
| 28 | 00:00:00–00:13:11 / 0–13.458 s | 00:13:11–00:30:20 / 13.458–30.833 s | 00:30:20–01:00:20 / 30.833–60.833 s |

Picture evidence: `R/04-final-cut-style.md:51–52,117–126`; `start.jpg`, `exact.jpg`. Transcript evidence: `anchors.txt:1–3`, `ctc.txt:1–3`, `iso.txt:8–10,14–16`, `cuts-summary.txt:1–12,20–28,43–52`.

**e26.** Opening greeting, show name, Halloween costume joke: “Hey, hey, hey folks. It's Yelling at Robots. Spooky edition. Action.” The board closes before the last word. After credits, they discuss replacing Apple Reminders with Linear, disclaim sponsorship, and mention *The Standup* podcast.

**e27.** Greeting and show name, then an arithmetic introduction: “Episode two thousand and six minus one thousand nine hundred and eighty. Action.” Immediately after credits they question the arithmetic, discuss a mathematics degree and joke about studying mental arithmetic. The post-credit conversation directly refers back to the introduction.

**e28.** “Prepare to yell.” Show name and another number joke, recognized as “episode two thousand twenty-six … nineteen ninety-nine reverse … action.” Exact number-joke wording **UNVERIFIED**. After credits Josh says time is short because the agents are coming, introduces a lightning round, then jokes about AI meeting human needs while destroying livelihoods.

The cold opens are performed, show-specific introductions, not generic highlight clips. Whether written beforehand or improvised is **UNVERIFIED**. All three show the board; e26 and e27 are two-up, e28 Josh alone. [`start.jpg`, `motion.jpg`, `cl26.jpg`, `anchors.txt:1–3`]

**Reuse test:** three-second speech-band waveform searches against the remainder of each episode found maximum absolute correlations of 0.365, 0.218 and 0.244 respectively. The same search recovered the known credit audio at 0.997, 0.966 and 1.000. No equivalent later copy of a cold-open stretch was found. [`checkrepeat.py:1–10`, `reuse.txt:1–34`]

### Raw ep29: first three and last two minutes

Complete timed transcripts: [`cuts-times.tsv`](/tmp/yarpod-scouts/13-show-anatomy/cuts-times.tsv), Josh lines 1236–1795; Ian lines 1796–2187. Supplemental checks: `slates-times.tsv:2–102,348–463`, `check-summary.txt:1–63`.

| Raw time | What happens |
|---|---|
| 00:00:00–00:15:13 / 0–15.542 s | “Nope. Nope. No time.” Greeting, show name, episode 29, agents-at-the-door premise, board and action. |
| 00:15:18–00:44:12 / 15.744–44.500 s | Failed-take reaction, heater noise, recording discussion. |
| 00:44:23–02:18:00 / 44.961–138 s | Josh asks how well Ian knows the theme song. They discuss humming, Ian’s band imitating instruments, and a cappella. |
| 02:19:03–02:58:05 / 139.14–178.208 s | Joke about forming an a cappella band, then Josh points out camera movement and asks Ian not to bump the desk. |
| 02:58:20 onward / 178.833 s | Fresh greeting, happy Wednesday, Thanksgiving-week introduction. The following exchange compares American and Canadian Thanksgiving. |
| 57:41:00–58:44:10 / 3461–3524.435 s | Internet infrastructure, agents and responsibility, Neuralink, Elon Musk. |
| 58:44:10–59:21:01 / 3524.435–3561.025 s | Josh asks for final thoughts. Ian says “stay purple.” Josh assigns him a closing thought for next time and acknowledges his production work. |
| 59:21:01–59:22:07 / 3561.025–3562.305 s | Board, then “That's a wrap.” |
| 59:24:19 onward / 3564.800 s | Reaction, recording duration and next week’s availability. |

Evidence: `cuts-summary.txt:136–end`, `check-summary.txt:1–63`, `slates-summary.txt:52–70`, `quiet.txt:1–10`, `rawedges.jpg`.

### Proposed ep29 edits — assessment

| Edit | Source time | Reason |
|---|---|---|
| Cold-open in | **00:01:21 / 1.875 s** | Immediately before the first “hey” at 1.933 s. Preserves the recognizable greeting. |
| Cold-open out | **00:15:13 / 15.542 s** | Board and action complete; both microphones below −50 dBFS at this frame, before the next expletive. Result: 13.667 s. |
| Main conversation in | **02:58:18 / 178.750 s** | Quiet gap after the camera discussion; fresh greeting follows at 178.833 s, then a direct address to the audience. |
| Conversation out | **59:22:12 / 3562.500 s** | Retains the complete final wrap, ending around 3562.305 s. Both microphones approximately −70 dBFS. Excludes scheduling. |

Evidence: `slates-times.tsv:6–15,49–53,379–386`; `check-times.tsv:108–126,259–261`; `quiet.txt:1–10`; `rule.txt:16–19`.

Review two alternatives rather than discarding them automatically:

- **00:00:18 / 0.750 s:** retains the second “Nope. No time.” as part of the introductory joke; produces a longer cold open. [`stockparts.txt:63–64`, `ctc.txt:7`]
- **00:44:12 / 44.500 s:** retains the theme-song discussion as opening banter, analogous to e27 continuing its arithmetic joke after credits. The later camera discussion still needs an edit. [`check-summary.txt:1–25`, `quiet.txt:5–8`]

The strongest final-end evidence is the conjunction of last-thoughts discussion, final slate, wrap phrase and subsequent off-show conversation — not the first occurrence of any one signal.

## 3. A transition, taken apart

### Picture, music and overlap

All offsets except the picture-in column are **relative to bumper picture start**. Music starts at **00:00:00 / 0.000 s in all seven**. “Splice” is the change from the opening excerpt of the music file to its ending excerpt.

| ID | Absolute picture in | Picture duration | Music splice | Music out | Music beyond picture |
|---|---|---|---|---|---|
| 27.1 | 02:02:23 / 122.958 | 00:08:19 / 8.792 | 00:07:13 / 7.542 | 00:12:21 / 12.875 | 00:04:02 / 4.083 |
| 27.2 | 23:44:20 / 1424.833 | 00:09:13 / 9.542 | 00:06:05 / 6.208 | 00:11:13 / 11.542 | 00:02:00 / 2.000 |
| 28.1 | 09:25:06 / 565.250 | 00:08:00 / 8.000 | 00:06:22 / 6.917 | 00:12:06 / 12.250 | 00:04:06 / 4.250 |
| 28.2 | 15:24:04 / 924.167 | 00:08:01 / 8.042 | 00:07:20 / 7.833 | 00:13:04 / 13.167 | 00:05:03 / 5.125 |
| 28.3 | 19:39:16 / 1179.667 | 00:08:01 / 8.042 | 00:06:23 / 6.958 | 00:12:07 / 12.292 | 00:04:06 / 4.250 |
| 28.4 | 23:54:06 / 1434.250 | 00:08:01 / 8.042 | 00:06:05 / 6.208 | 00:11:13 / 11.542 | 00:03:12 / 3.500 |
| 28.5 | 35:27:06 / 2127.250 | 00:08:01 / 8.042 | 00:06:05 / 6.208 | 00:11:13 / 11.542 | 00:03:12 / 3.500 |

Evidence: `metrics.txt:1–48`; `verify.txt:1–7`; `R/04-final-cut-style.md:54–62,121`.

### Voice-over and mix

Estimated voice-over activity uses the finished mono centre minus the sample-aligned music, with two adjacent frames above −38 dBFS required. Levels are RMS dBFS over the same active frames, **not LUFS or mixer settings**. Residual includes codec error and any overlapping sound.

| ID | VO activity, relative | Music / VO dBFS | Music below VO | First recognized following host word | Music remaining after that word |
|---|---|---:|---:|---|---|
| 27.1 | 00:00:06–00:07:15 / 0.250–7.625 | −31.7 / −22.9 | 8.8 dB | 00:08:22 / 8.917 | 00:03:23 / 3.958 |
| 27.2 | 00:00:07–00:08:09 / 0.292–8.375 | −31.9 / −22.3 | 9.6 dB | 00:10:00 / 9.997 | 00:01:13 / 1.545 |
| 28.1 | 00:00:08–00:05:23 / 0.333–5.958 | −32.0 / −21.8 | 10.2 dB | 00:08:04 / 8.169 | 00:04:02 / 4.081 |
| 28.2 | 00:00:11–00:07:15 / 0.458–7.625 | −32.1 / −22.4 | 9.7 dB | 00:08:08 / 8.328 | 00:04:20 / 4.839 |
| 28.3 | 00:00:05–00:06:12 / 0.208–6.500 | −32.1 / −19.5 | 12.6 dB | 00:08:06 / 8.241 | 00:04:01 / 4.051 |
| 28.4 | 00:00:08–00:05:22 / 0.333–5.917 | −31.8 / −22.7 | 9.1 dB | 00:08:16 / 8.670 | 00:02:21 / 2.872 |
| 28.5 | 00:00:08–00:05:16 / 0.333–5.667 | −32.0 / −19.5 | 12.5 dB | 00:08:14 / 8.596 | 00:02:23 / 2.946 |

Evidence: `metrics.py:1–19`, `metrics.txt:1–48`, `gates.txt:1–7`, `index.txt:1–7`, `verify.txt:1–7`.

**Conversation under picture:** no independently intelligible host conversation detected under any bumper. The outgoing dialogue stops before the picture change; voice-over occupies the bumper; returning host words start after picture returns. The e28.4 meditation-bowl resonance disappears during the bumper and returns with the hosts. [`edges.txt:1–35`, `rings.txt:7–11`, `dry-summary.txt:1–end`]

**Run-on:** no identifiable voice-over continues into returning conversation. Music does, although much of the measured tail is quiet. Over active returning dialogue, music averages 15.6–33.8 dB below the speech. Its first second under e28.2 is notably stronger, only 7.6 dB below dialogue. [`metrics.txt:3–4,15–16,21–22,27–28,33–34,39–40,45–46`]

### Word-level timing

**Full result:** [`/tmp/yarpod-scouts/13-show-anatomy/word-clock.tsv`](/tmp/yarpod-scouts/13-show-anatomy/word-clock.tsv). Each row contains the word/event, relative start and end in timecode **and** seconds, absolute source start and end, alignment score and transcription origin. It covers the requested −4 s through picture-out +8 s windows, including the surrounding conversation.

| ID | Word-clock lines | Contents |
|---|---:|---|
| 27.1 | 2–49 | 48 word/event records |
| 27.2 | 50–104 | 55 |
| 28.1 | 105–154 | 50 |
| 28.2 | 155–201 | 47 |
| 28.3 | 202–238 | 37 |
| 28.4 | 239–269 | 31 |
| 28.5 | 270–309 | 40 |

The table includes both measured censor tones. Verification checked source/relative time consistency, VO placement inside picture and host words outside it. [`index.py:1–32`, `verify.txt:1–7`, `timing.txt:5–11`]

The voice-over portions follow, with `word@relative-seconds` for compactness. Exact frame equivalents and word ends are in the table.

**27.1 — pizza/team-size joke; post-apocalyptic pizza imagery.**

`Back@0.28 in@0.58 late@0.70 twenty@0.96 seven@1.34 they@2.04 thought@2.22 they@2.46 still@2.69 had@2.98 to@3.17 give@3.31 a@3.57 team@3.67 two@4.07 slices@4.41 dip@6.38 [bleep]@6.89`

The 1 kHz censor tone occupies 00:06:21–00:07:10 / 6.890–7.400 s. The obscured ending is not recoverable from the transcript. [`word-clock.tsv:2–49`, `timing.txt:5`, `interstitial.jpg` row 1]

**27.2 — fake job offer, setting up the Binance/North Korea story.**

`Good@0.32 news@0.62 Binance@1.06 DevOps@1.67 engineer@2.21 You@3.07 got@3.27 the@3.55 job@3.71 Bad@5.01 news@5.39 It's@6.26 in@6.56 North@6.75 Korea@7.19`

[`word-clock.tsv:50–104`, `interstitial.jpg` row 2]

**28.1 — billionaire punchline, setting up Jensen and the AI bubble.**

`You@0.37 can't@0.57 keep@0.85 a@1.15 good@1.25 man@1.51 down@1.88 [It?]@4.02 doesn't@4.10 hurt@4.40 to@4.63 be@4.73 a@4.91 billionaire@4.99 either@5.70`

The optional “it” is uncertain; the phonetic decode omits it. [`word-clock.tsv:105–154`, `align.txt:5–6`, `interstitial.jpg` row 3]

**28.2 — invites Zuckerberg into the circular-investment joke.**

`Put@0.46 on@0.80 your@0.92 fleece@1.19 vest@1.51 and@1.91 join@2.11 the@2.43 circle@2.63 Zuck@3.34 There's@4.32 plenty@4.63 of@4.99 room@5.07 Bring@6.18 your@6.46 cash@6.73`

[`word-clock.tsv:155–201`, `iso.txt:4`, `interstitial.jpg` row 4]

**28.3 — server failure/Microsoft joke.**

`Take@0.23 comfort@0.51 knowing@0.95 we@1.30 can@1.46 still@1.70 sh[bleep]t@2.14 the@2.52 bed@2.71 Old@3.69 school@3.91 style@4.35 Thanks@5.54 Microsoft@5.83`

The 1 kHz tone occupies 00:02:06–00:02:10 / 2.230–2.420 s. [`word-clock.tsv:202–238`, `timing.txt:9`, `interstitial.jpg` row 5]

**28.4 — betrayal joke followed by an explicit next-topic announcement.**

`Et?@0.43 tu?@0.59 Sam@0.96 Et?@1.92 tu?@2.16 Up@3.87 next@4.05 Linux@4.61 gets@4.98 shanked@5.34`

“Et tu” is the inferred reading of the phonetically recognized “A two,” supported by the toga and stabbing imagery. **UNVERIFIED spelling/intent.** [`word-clock.tsv:239–269`, `anchors.txt:5`, `interstitial.jpg` row 6]

**28.5 — cash-burn joke and Anthropic IPO announcement.**

`Keep@0.36 shoveling@0.64 that@1.10 cash@1.39 in@1.83 the@1.95 burn@2.09 hole@2.51 Anthropic@2.96 They@3.94 goin'@4.14 public@4.51`

[`word-clock.tsv:270–309`, `anchors.txt:6`, `interstitial.jpg` row 7]

**Function:** all seven are short topical performances. Only 28.4 literally says “up next.” The others establish the topic through a joke, image, company name or punchline. A segment-title field alone would not represent these voice-overs.

## 4. Around a transition

Each row summarizes the requested 20 seconds before picture-in and 20 seconds after picture-out. The complete timed mixed-audio transcripts are in `cuts-times.tsv:616–1235`. Relative cue times below use the bumper start as zero.

| e28 | Before | After | Evidence |
|---|---|---|---|
| 1 | Josh demonstrates his father’s meditation bowl, sets a timer, proposes four minutes per item. At −00:01:04 / −1.176 s: “Ian, what's up first?” | Ian introduces Jensen attempting to pop the AI bubble, then starts explaining the news chronology. | `cuts-summary.txt:75–85`; `cuts-times.tsv:616–758` |
| 2 | They work out how to advance an item in the browser, discussing the down arrow and J. At −00:01:05 / −1.219 s: “Anyway,” followed by the circular-economics title. | The title is repeated, then introduced with “So, up next.” They ask whether circular investment is about to collapse. | `cuts-summary.txt:86–97`; `cuts-times.tsv:759–884` |
| 3 | Discuss an image of Jensen on stage, ask viewers to click a link and like/subscribe. At −00:01:23 / −1.970 s: prior topic name followed by “closed.” | “Up next, my friends,” a joke about the arrow key, then “Microsoft 364,” repeated before discussing a quiet email day. | `cuts-summary.txt:98–108`; `cuts-times.tsv:885–1010` |
| 4 | Microsoft branding and internet mockery. At −00:02:06 / −2.251 s: “Okay, we're marking that one done.” | Linux hacking pun, then a direct question to Ian about what happened with Linux; frontier-lab discussion begins. | `cuts-summary.txt:109–123`; `cuts-times.tsv:1011–1116` |
| 5 | Discuss leaving cloud services without changing operating system. Josh catches himself slowing the speed-run format. At −00:03:05 / −3.188 s: “Moving on.” | “Okay, last up. Anthropic IPO.” They acknowledge running over time and discuss expected timing of the IPO. | `cuts-summary.txt:124–135`; `cuts-times.tsv:1117–1235` |

The circular-economics title has several contradictory ASR spellings. Its exact wordplay is **UNVERIFIED**. [`dry-summary.txt:13–24`, `sides.txt:7–10`]

### A second cue: the meditation bowl

A narrow spectral component around 2.59 kHz coincides with Josh displaying or striking a small bowl in three sampled transitions.

| Bumper | Ring relative to picture start | Visual check |
|---|---|---|
| 28.1 | −00:18:05 to −00:16:10 / −18.2 to −16.4 s | Bowl and striker visible; explicitly discussed |
| 28.2 | Not detected at the test threshold | No bowl in sampled frames |
| 28.3 | −00:02:10 to −00:01:14 / −2.4 to −1.6 s | Bowl and striker visible |
| 28.4 | −00:00:14 to 00:00:00 / −0.6 to 0 s; resumes at +8.1 s | Matching resonance; instrument not visible in sampled frame |
| 28.5 | −00:01:05 to 00:00:00 / −1.2 to 0 s | Bowl and striker visible |

Evidence: `ring.py:1–18`, `rings.txt:1–16`, `bowl.jpg`, `rings.jpg`, `tone.txt:7–21`. The same narrow-band test found no qualifying sustained events in either raw ep29 WAV. This specific frequency is not demonstrated to generalize to ep29.

**Transcript cue finding:** there is useful language, but not a single phrase. The five boundaries include a handoff question, anticipatory topic naming, explicit closure, task completion and “moving on.” On the incoming side, topic naming and “up next”/“last up” recur. The title can occur on **both** sides of the intended insertion point.

## 5. The end

| Episode | Last 30 s before closing picture | Sign-off | Closing audio starts | Closing picture starts |
|---|---|---|---|---|
| 26 | 22:14:14–22:44:14 / 1334.583–1364.583 s | 22:36:11 / 1356.472 s: “All right, folks. That's our show and that's a wrap.” | 22:44:00 / 1364.000 s | 22:44:14 / 1364.583 s |
| 27 | 33:33:20–34:03:20 / 2013.833–2043.833 s | Repeated “Stay purple,” encouragement to remain hopeful and curious, “Namaste,” then 34:01:11 / 2041.453 s: “That's a wrap.” | 34:03:10 / 2043.417 s | 34:03:20 / 2043.833 s |
| 28 | 38:27:09–38:57:09 / 2307.375–2337.375 s | 38:55:08 / 2335.341 s: “All right. Thanks, folks. That's a wrap.” | 38:57:09 / 2337.375 s | 38:57:09 / 2337.375 s |

Evidence: `cuts-summary.txt:13–19,29–42,53–60`; `cuts-times.tsv:90–181,264–307,399–514`; `anchors.txt:4`; `stock.txt:1–5,17`; `exact.jpg`, `credits.jpg`. The e26 picture boundary was independently recovered by `cd /tmp/yarpod-scouts/04-final-cut-style; python3 counts.py 26`, output `C 32750 22:44:14 22:56:07 281`.

- **e26:** conversation about Halloween decorations resembling cotton balls. The last “wrap” ends approximately 22:40:02 / 1360.094 s. Board closes around 22:41:05 / 1361.208 s; Josh laughs in character before picture changes. The closing soundtrack leads picture by **14 frames / 0.583 s**.
- **e27:** motivational sign-off, then board. “Wrap” ends approximately 34:02:04 / 2042.154 s. Closing soundtrack leads picture by **10 frames / 0.417 s**.
- **e28:** discussion of a hypothetical podcast IPO/acquisition, whether the show is a business and being pre-revenue. Josh raises the board earlier, conversation continues, then the final wrap and board. Isolated alignment puts “wrap” ending near 38:56:22 / 2336.897 s. Soundtrack and picture start together.

Evidence: `ctc.txt:4–6`, `anchors.txt:4`, `cl26.jpg`, `motion.jpg`, `end.jpg`, `timing.txt:12–17`, `stock.txt:2,4,17`.

**The cut does not land on the phrase itself.** Picture follows the estimated final word by 4.489 s (e26), 1.679 s (e27), and 0.478 s (e28). The board, reactions and remaining performance determine the intervening material.

## 6. Which music

### Bumpers

**Source:** `D/MX/31 70S COP SHOW/POOR BUT HONEST s.AIF`.

All seven begin with source frame **7**, 00:00:07 / 0.292 s. All seven then splice directly to source frame **5322**, 03:41:18 / 221.750 s, continuing through source frame 5449 inclusive. The physical file ends at approximately 03:47:02 / 227.067 s; the final project frame is partial.

| Bumper | First source excerpt, end-exclusive | First excerpt length | Second source excerpt |
|---|---|---:|---|
| 27.1 | 00:00:07–00:07:20 / 0.292–7.833 s | 181f | 5322–5449 |
| 27.2 | 00:00:07–00:06:12 / 0.292–6.500 s | 149f | 5322–5449 |
| 28.1 | 00:00:07–00:07:05 / 0.292–7.208 s | 166f | 5322–5449 |
| 28.2 | 00:00:07–00:08:03 / 0.292–8.125 s | 188f | 5322–5449 |
| 28.3 | 00:00:07–00:07:06 / 0.292–7.250 s | 167f | 5322–5449 |
| 28.4 | 00:00:07–00:06:12 / 0.292–6.500 s | 149f | 5322–5449 |
| 28.5 | 00:00:07–00:06:12 / 0.292–6.500 s | 149f | 5322–5449 |

Evidence: `sources.txt:1–20`, `matched.txt:1–56`, `metrics.txt:1–48`, `verify.txt:1–7`. The template independently specifies exactly the 149f + 128f version. [`R/01-kdenlive-template.md:119–125`]

**Matching method:** searched all 16 cop-show tracks, the separate stinger, `bumper.wav`, and both stock videos using mono and stereo-difference waveform correlation. Then reconstructed the winning candidate at 48 kHz, measuring each frame’s gain and correlation. [`music.py:1–31`, `fit.py:1–25`, `residual.py:1–20`]

- Initial music’s stereo-difference correlations over complete first excerpts: **0.916–0.974**.
- Ending excerpt correlations: **0.922–0.947**; correlation at the first splice frame alone: **0.918–0.959**.
- Median projected centre-channel gains: approximately **0.99–1.00** on the first excerpt and **0.98–0.99** on the tail, consistent with near-unity source gain.
- `POOL PARTY.aif` has a genuinely similar ending, but loses to `POOR BUT HONEST s.AIF` on every full-tail comparison. [`compare.txt:1–8`]
- Neither `bumper.wav` nor `91 91 Musical Scene Change Or Stinger.aif` supplies a consistent waveform match to the remaining voice-over audio. Highest one-second residual correlations were 0.337 and 0.128 respectively. [`residual.txt:1–21`]

### e28 opening

**Direct stock match:** `D/opening_sequence.mp4`, from source zero. Eight-second correlation **0.9991**, zero-sample offset; median frame correlation across the first 16 s **0.9991**. [`stock.txt:5–16`]

| Component | Source stretch |
|---|---|
| Picture | 00:00:00–00:17:09 / 0–17.375 s, 417 frames |
| Audio, template | 00:00:00–00:22:01 / nominal 529 project frames; physical source 22.022 s |
| Substantial measured audio | Through approximately 00:19:15 / 19.625 s at −50 dBFS frame RMS |
| Detectable stock correlation under hosts | Through approximately 00:19:13 / 19.542 s using signed frame correlation >0.25 and the −50 dBFS source threshold |

Thus the **112-frame audio extension** is a clip-duration convention, not 4.667 s of equally audible music. The frame-RMS measurement gives approximately 2.250 s of source above −50 dBFS after picture returns. The earlier template report used a different silence detector. [`stock.txt:6–15`, `R/01-kdenlive-template.md:3–5,127–145`]

### e28 closing

**Direct stock match:** `D/closing_credits.mp4`, from source zero through the closing. Eight-second correlation **0.9995**, zero-sample offset; median frame correlation across the first 11 s **0.9998**. Picture duration 00:12:07 / 12.292 s; physical stock audio 12.304 s. [`stock.txt:17–26`, `sources.txt:20`, `R/04-final-cut-style.md:64`]

### Instrumental inside the stock mixes

Both stock videos themselves contain matching stretches of `D/MX/31 70S COP SHOW/GO ON AND GO D AND B.aif`.

| Stock | Approximate MX source stretches | Measured splice in stock |
|---|---|---|
| Opening | 00:00:00–00:16:01 / 0–16.05 s, then approximately 01:38:01 / 98.05 s onward into the fade | 00:16:02 / 16.083 s |
| Closing | 00:00:00–00:08:00 / 0–8.0 s, then approximately 01:38:01 / 98.05 s onward into the fade | 00:08:01 / 8.042 s |

The clean late passages correlate at 0.99999 with the instrumental. Earlier passages include additional centre-channel material; stereo-difference correlations generally exceed 0.8. The direct stock-video audio, not the underlying instrumental alone, reproduces the finished credits. [`stockparts.txt:1–62`, `mxO.txt:59–80`, `mxC.txt:29–48`]

## 7. Placement rule — assessment

### Exact structural rule supported by all seven

Let `P` be the first bumper picture frame, `L` its picture length and `H` the selected first music excerpt length, all in 24 fps frames.

| Element | Placement |
|---|---|
| Bumper picture | `[P, P + L)` |
| Music head | Source `[7, 7 + H)` at `P` |
| Music ending | Source `[5322, 5450)` at `P + H` |
| Music out | `P + H + 128` |
| Voice-over | Inside the bumper picture, independently positioned |
| Following conversation | Picture resumes at `P + L`; music is allowed to continue |

No measured offset from picture-in for music start, no measured variation in either source-in, and no variation in the 128-frame ending excerpt. `H` is the adjustable parameter. [`metrics.txt:1–48`, `verify.txt:1–7`]

### Practical defaults and tolerances

- **Music:** default to the template’s `H = 149` frames, 00:06:05 / 6.208 s. Observed values: **149, 166, 167, 181, 188**. Keep the ending intact; extend or shorten the first excerpt, not the tail.
- **Voice-over entry:** start close to 00:00:08 / 0.333 s. Observed active-signal range **5–11 frames**, 0.208–0.458 s.
- **Voice-over exit:** measured **10–57 frames**, 0.417–2.375 s, before picture-out. No fixed ending margin.
- **Level:** retain the near-unity music source gain for this particular asset; target approximately **10 dB** active-speech advantage. Observed range 8.8–12.6 dB.
- **Tail:** allow it to run beneath the hosts. Observed range **48–123 frames**, 2.000–5.125 s after the bumper picture ends. Do not force music-out to equal picture-out.

Evidence: `metrics.txt:1–48`, `gates.txt:1–7`, `rule.txt:1–7`.

### Can the splice be inferred from voice-over length?

For e28, the music change occurs **5–23 frames after** the end of substantial VO activity: 23, 5, 11, 7 and 13 frames respectively. A simple provisional rule,

`H = max(149, VO_end_relative_frame + 11)`

produces errors of +12, −6, 0, −4 and 0 frames in e28. Worst error: **00:00:12 / 0.500 s**.

It fails to describe e27. Its errors there are −13 and −63 frames; in 27.2 the musical ending begins **00:02:04 / 2.167 s before** substantial voice-over activity finishes. [`rule.txt:1–7`]

**Assessment:** use the structural rule for rendering, and the VO-length heuristic only as an adjustable proposal for e28-style material. Preserve independent controls for picture length, VO in/out, VO level and music splice. The observable edits vary in those dimensions; whether each was deliberately adjusted by hand is **UNVERIFIED**.

For ingest, propose boundaries from combined evidence:

1. Opening greeting/title + action + early slate.
2. First credible audience-facing restart after recording setup.
3. Topic closure/handoff + incoming topic introduction, with bowl sounds as corroboration.
4. Final-thoughts language + last wrap/slate + transition to off-show conversation.

Treat earlier wraps as review markers, not automatic truncation points. The two false ep29 endings are direct counterexamples to a first-match rule. [`slates-summary.txt:17–51`, `check-summary.txt:13–39`, `cuts-summary.txt:75–135`]

## Not verified

- **Human listening:** not performed. Speech findings use independent ASR passes, phonetic decoding, forced alignment, waveform measurement and frame inspection. Exact puns, overlapping words and censored speech remain uncertain.
- **ASR frame accuracy:** not established. In particular, batch alignment skipped the e27 cold open and stretched some words through silence. The separate `anchors.txt:1–6` alignments and measured activity in `timing.txt:1–17` supersede those errors.
- **Exhaustive absence of quieter slates:** every candidate passing the stated second detector was inspected, but a completely different or inaudible slate could escape that detector.
- **Original editorial intent:** no finished ep29, raw e26–28 takes, isolated finished-episode dialogue stems or actual episode edit decisions were supplied. Proposed ep29 boundaries, scripted-versus-improvised provenance and manual adjustment decisions are assessments, not recovered edits.
- **Exact silent clip endpoints:** digital silence under another track cannot establish the original timeline clip boundary. Credit clip lengths come from the template; audible and correlated stretches were measured separately.
- **Generality:** three finished episodes and two raw recording sets establish the observed conventions, not a guarantee for future episodes.

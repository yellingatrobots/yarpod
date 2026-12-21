# Brief: bumper audio, the interface, second pass. Every asset on a track, and the review's findings

The current directory is a git worktree on the branch `bumper-audio-ui`,
which holds the joined work: core, the server and the first pass of the
interface. Another worker changes `src/server` at the same time in its own
worktree. You own `src/ui/**` and `test/ui/**`. `src/core/**`,
`src/server/**` and `docs/design/**` are frozen: say what is wrong with
them under "Contract" in your report.

Read first: `AGENTS.md`; `docs/design/bumper-audio.md`, above all "Settled
with the owner" items 9 to 13 and "The interface";
`docs/research/40-review-bumper-ui.md` (the other family's review of the
first pass); `docs/build/reports/bumper-ui.md` (what the first pass built);
`src/ui/lanes.ts`, `watch.ts`, `waves.ts`, `index.html`.

Mode: cookageddon (see the me-engineering-mode skill). The rules of
`docs/build/briefs/bumper-ui.md` under "Rules" bind here too.

## What the owner said, in his words

> every video asset should be visible on a track in the editor.
> there should also be corresponding tracks for audio. josh, ian music and
> vo (credits audio will go on music) these tracks should be toggleable
> visible and hidden (the decision points should still appear) most of the
> work is around decisions

He did not know the word "lane" and asked where it came from. His word is
"track". He edits in Firefox, from the keyboard; his habits are Premiere's.

## Build

1. **Eight tracks**, on the output clock, sharing the ruler's zoom, its
   playhead and its scrub:
   - Picture: **Josh**, **Ian**, **Screen share**, **Credits & bumpers**.
     A `hosts` shot puts a block on each host's track whose camera is in
     the picture: both for a two-up and for a share, one for a single. A
     share shot also puts a block on Screen share. A block says what the
     layout is where there is room (two-up, single, the share's preset).
     The `clip` shots are on Credits & bumpers, as now.
   - Sound: **Josh** and **Ian** (the two waveforms there are today, each
     now a track of its own), **Music** (the roles `opening`, `music`,
     `closing`) and **Voice-over**.
2. **Every track can be shown and hidden**, the hosts' too; the choice is
   kept in the browser; all show at first. The decision points (the flags)
   and the ruler show whatever is hidden, also when every track is hidden.
3. **The tracks are for seeing.** Nothing is edited on them. A click on a
   block selects the decision behind it when there is one, and puts the
   playhead where the click was, not at the start of the slot (review
   finding 3).
4. **One word.** "Track" on the screen, in the help, in messages, and in
   the code you touch: the file, the functions, the ids and the classes
   that say "lane" say "track". `src/ui/timeline.ts` already has a type
   named `Track` for the two kinds of chunk: keep the two meanings apart by
   name.
5. **The review's findings**, each reproduced as a failing test first where
   it is logic:
   - 1: the microphone's number is found from its name when Record is
     pressed, from a fresh list, not from the list the page loaded with.
     When the remembered name is gone the owner is told, and the default is
     used.
   - 2: a move that a bound stops says so, as cut trimming does. `E` on Out
     at or before In changes nothing and says why.
   - 4: after the event stream comes back the jobs are read again, so
     "Finalizing…" cannot stay for a job that has ended.
   - Design 1: the stand-in for a refused save does what the real one
     does. Tests for that path, for "busy", and for the key routing.
   - Design 2: the replay of a transition has rolls of its own, short by
     default, not the cut's.
   - Design 3: a peaks request that failed is asked again the next time
     its sound is drawn, and its error is said once.
   - Design 4: the render's refusal stays on the screen until the owner
     closes it.
   - Design 5: a draft cannot hold a slot with no voice-over.

## Check

`nix develop -c pnpm check` passes on your final commit; the complexity
figures may not rise. Tests first for the logic, each seen failing against
a deliberately broken version. The tracks as data: a property that every
frame of the timeline's picture is on the tracks its layout names and on no
other.

In a browser, against a real server on a scratch copy of episode 29 with a
short video and a voice-over in one segment's slot, made as the first pass
made them. This worktree's server has the real routes now: press Finalize
and see the real podio finish it (about 8 s), see the render refuse before
it and not after, see the sound tracks draw from the real
`GET /api/peaks/file`. Hide and show each of the eight tracks. Screenshots
looked at, in Chromium and in Firefox, in place of the four the first pass
saved. No paid or generative model call; nothing recorded from a
microphone. Stop your server when done.

Time: 45 minutes. Finish in the order given; say what is missing.

Your final message is the report, under 600 words: `## Done`, `## Evidence`,
`## Design` (the tracks in a few lines), `## Contract`, `## Not done`,
`## For review`, `## Commits` (`git log --oneline eeadc03..HEAD`).

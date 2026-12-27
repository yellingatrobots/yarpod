# Bumper audio: more tracks, a voice-over that is trimmed and slid, and Finalize

Asked for by the owner on 2026-12-20. Three questions were settled with him
the same day. The items under "Assumed" are the orchestrating session's and
wait for his review, one at a time. Facts about podio were measured that day
on a 14 s slice of ep29's Josh track (`podio --version` as installed).

## What was asked

1. More tracks to see, or to toggle visible and invisible:
   a video track for the opening credits and the bumpers; an audio track for
   the opening and closing sound, which also holds the music under a bumper;
   an audio track for the bumper audio Josh records.
2. A recorded voice-over gets an In and an Out, is slid on the timeline to
   make a good transition, and can be thrown away and recorded again. No
   sound of the timeline plays while it records.
3. Once it is placed, a button "Finalize" sends the source through podio
   (bleeps, compression), and podio's output takes its place on the timeline.

His note: podio records from a device number, and the right microphone has
to be known.

## Settled with the owner

1. A track's toggle shows or hides its track on the screen. Preview and
   render do not change.
2. While a voice-over records, nothing plays, as before. The recording lands
   8 frames into its bumper. In, Out and the position come after.
3. In, Out and the position are set with keys and steppers, as in cut tuning.
   No dragging, for now.

Reviewed with him on 2026-12-20 and 21, from what was first assumed:

4. A voice-over cannot start before the first frame of its bumper. It can
   run on past its end, over the hosts, as before.
5. Finalize works on the whole recording, not on In to Out. In, Out and the
   position stay free after it, and nothing has to be finalized twice.
6. Stop does nothing to the sound (the owner, 2026-12-27; until then it
   cleaned and levelled). The recording is in the slot as the microphone gave
   it, at the microphone's loudness, until Finalize, which cleans, levels and
   bleeps. A recording is never lost to podio's work on it.
7. Render & master refuses while a voice-over that plays is not finalized.
   It does not finalize by itself, and it does not render the sound as it
   is. He chose it for being the simplest of the three.
8. Every recording lands 8 frames in, a retake too. His timing differs from
   take to take, so where the last one sat says nothing about the next.

Settled with him on 2026-12-21, in place of what the interface first built:

9. Every video asset shows on a track: Josh's camera, Ian's camera, the
   screen share, and the credits and bumpers.
10. The sound has the tracks that go with them: Josh, Ian, Music (the
    credits' sound is on it) and the voice-over.
11. Every track can be shown and hidden. The decision points show whatever
    is hidden.
12. The tracks are for seeing. The work is done on decisions.
13. The word is "track", his word. "Lane" was the builder's and is gone
    from the screen.

14. The microphone he picked is remembered in a settings file on disk,
    `settings.json` in the config folder, by its name: every browser gets
    it. The app writes that file; it is JSON so that nothing new is needed
    to read it.

15. Where a finalized voice-over was bleeped is not marked on the timeline.
    The panel says how many words were bleeped; podio's list is kept beside
    the file.
16. The closing's voice-over has the same tools as a bumper's.
17. The music under a bumper is two parts: the first part, then the sting (its
    ending). He moves the playhead and presses one key, `H`, and the sting
    lands there; the first part runs on to it. The sting does not follow the
    voice-over by itself. It is the slot's `musicHeadFrames`, which is how
    many frames into the bumper the sting lands. Its position is a row with
    the other timings (the owner, 2026-12-27), between the hosts' audio and
    the voice-over: steps, a typed time into the bumper, and a button, "Place
    at timeline", which puts the selected bumper's sting at the playhead. `H`
    does that for the bumper the playhead is in.

18. A step of one frame with the arrows plays that frame's sound, as
    Premiere does, so that a sting or an edge can be placed by ear.

19. The words are his: the second part of the music is the **sting**, not
    the "hit"; where a voice-over sits in its bumper is its **position**,
    since "slide" as a thing means nothing to him. `GLOSSARY.md` has Track,
    Voice-over, Sting and Finalize.

20. Trim to speech is a button, and never runs by itself (2026-12-27: "it
    should be an opt in", after a day of it running at every Stop). A
    recording lands whole. When he presses it, podio finds where the speech starts and ends, with
    `podio speech`, and yarpod sets In and Out from that. The file is not
    changed, and In and Out stay his to move. The position stays, so the
    speech starts where the take would have started. Nothing plays.

## Measured

- `podio prep X.wav --rig josh --no-bleep` (clean, level): 0.9 s for 14 s.
- `podio prep X.wav --rig josh` (clean, level, transcribe, bleep): 8.2 s for
  14 s, one word bleeped.
- Raw, levelled and bleeped files have the same length to the sample
  (672000). So an In, an Out and an offset hold for all three.
- `podio prep` writes `NAME_prepped.wav` beside `NAME.wav` in both cases.
  Two preps of one file need two names.
- `podio speech` on the three takes of ep29, prepared (2026-12-27): 0.3 s
  for each. The bounds: 0.69 to 7.57 s of 10.47 s, 2.81 to 6.85 s of 8.98 s,
  0.88 to 7.63 s of 10.99 s. The file as the microphone gave it has the same
  bounds to within 0.08 s, and the finalized file has the same.

## The contract (`src/core/types.ts`)

```ts
/**
 * A voice-over recorded for a slot. The recording plays from its In to its
 * Out, at an offset into the slot. podio's work on it changes its sound and
 * never its length, so In, Out and the offset hold for both files.
 */
export interface VoiceOver {
  /** The recording as the microphone gave it. It plays until the voice-over is finalized. */
  readonly recorded: Media;
  /** The recording as podio finished it, bleeps and all. It then plays in place of `recorded`. */
  readonly finalized: Media | null;
  /** The part that plays, in frames from the start of the recording: its In and Out. */
  readonly range: Range;
  /** Where that part starts, in frames after the first frame of the slot. */
  readonly offset: Frame;
}

export interface Slot {
  readonly video: Media | null;
  /** Null while nothing has been recorded. */
  readonly voiceOver: VoiceOver | null;
  // musicHeadFrames, stillPrompt, motionPrompt: as they are
}

/** What a sound is in the show. The interface gives each its track. */
export type SoundRole = "host" | "opening" | "closing" | "music" | "sting" | "voiceOver";

export interface Sound {
  readonly out: Range;
  readonly source: SoundSource;
  readonly gainDb: number;
  readonly role: SoundRole;
  /** The decision behind it, when there is one: a slot's music and voice-over, the closing's sound. */
  readonly decision: string | null;
}
```

Rules that go with it:

- `parseDecisions` refuses a voice-over whose recording has no frame or no
  sound; whose `finalized` has no sound or another length than `recorded`;
  whose `range` is empty or reaches past the recording. `offset` is a frame:
  0 or more.
- A stored voice-over of the old shape (a bare `Media`) is read as that
  recording, whole, at `VOICE_OVER_OFFSET_FRAMES`, not finalized.
- `derive` plays `finalized ?? recorded` from `range.start` for the length
  of `range`, starting `offset` frames after the first frame of the slot. As
  before, a voice-over is heard only where its slot plays: a segment with a
  video, or the closing. As before, what reaches past the end of the show is
  cut off there.
- Every sound says what it is: the hosts `host`, the opening's sound
  `opening`, the stock closing sound `closing` (its `decision` the closing
  decision when there is one), the music's first part `music`, its sting
  `sting` and the voice-over `voiceOver` (their `decision` the slot's).

## The server (`docs/design/api.md` has the routes)

- **Stop** puts `{ recorded, finalized: null, range: whole, offset }` in the slot,
  with `offset` at `VOICE_OVER_OFFSET_FRAMES` every time.
- **Trim to speech.** `POST .../voice-over/trim` asks `podio speech` for the
  speech of the recording and sets its In and Out around it: whole frames,
  the In rounded down and the Out up. The change in the log has `trimmed`,
  podio's two times, and the owner can undo it. When podio finds no speech,
  fails, or has no `speech` command, the request fails and changes nothing.
  yarpod has no detector of its own.
- **Finalize** is a job. It runs the full `podio prep` (rig `josh`, with
  bleep) on the recording as the microphone gave it, under a second name in
  the recording's folder, keeps podio's manifest there, measures the result
  and puts it in `finalized` in a new revision. When the slot's voice-over
  is no longer the recording the job started from, the job fails and changes
  nothing.
- **Render & master** refuses, naming the decisions, while a voice-over that
  plays in the show is not finalized.
- **Peaks of a file** on the timeline, for the tracks that show sound.

## The interface

- Eight tracks on the output clock. Picture: **Josh**, **Ian**, **Screen
  share**, **Credits & bumpers**. Sound: **Josh**, **Ian**, **Music** (the
  opening's and closing's sound and the music under each bumper) and
  **Voice-over**. A host's picture track has a block wherever his camera is
  in the picture: both in a two-up and under a share, one in a single shot.
  Each track has a toggle; the choice stays in the browser. The decision
  points show whatever is hidden. A block names what it is, and a click on
  it selects its decision. The tracks are for seeing: nothing is edited on
  them.
- With a slot's voice-over selected: `T` picks In, Out or the position;
  `Alt+←/→` moves the picked one a frame, with `Shift` five; `E` puts it at
  the playhead; steppers do the same. A move plays nothing (the owner,
  2026-12-27); a loop that runs goes on from the top. In and Out are shown
  on the voice-over's block.
- **Trim to speech**, a button under In, Out and the position. A take that
  podio could not trim says why under the button, in the words of the
  server: for a podio that is too old, how to update it.
- **Finalize** on a voice-over that is not finalized; its state is shown.
  **Record again** and **Remove** as before.
- The microphone that was last picked is picked again, found by its name,
  from the settings file. A recording is asked for by that name, never by
  podio's number: on 2026-12-27 the numbers shifted between two listings and
  takes came from a capture card. When the picked microphone is not
  connected nothing is recorded, and the page says so. The log has the
  microphone of each recording.

## Built, reviewed, and what is left

Built on 2026-12-20 and 21, in three passes,
each part by one family and reviewed by the other
(`docs/research/39` to `42`). The last pass answers reviews 41 and 42 and
was not reviewed again. Left as they are:

- Finalize does not look at the hidden file podio writes while it works, or
  at a `kept` folder shared through a link. Both need a link planted inside
  the episode's own state folder (review 41, findings 1 and 3).
- A `finalized` that is a hard link to its `recorded` passes as finalized.
  Only a hand-made request or a hand-edited `decisions.json` gets there.
- A finalize that runs when the server closes is not stopped (review 39,
  finding 3; the same older fault as every job, in `decisions.md`).
- The file-peaks cache can drop a file while it is being measured, when
  more than 64 files are in play. It is then measured again.
- Nobody has heard the sound of a one-frame step: a worker measured it in
  Firefox. Episode 29 has no screen share, so that track was checked with
  made-up data only. No voice-over was recorded from a microphone by a
  worker: Stop is covered by tests with a stand-in for podio's recorder.

## Not in this work

Dragging on a track; mute and solo; a track for the hosts' picture; bleep
marks on a voice-over; ducking the hosts under a voice-over that runs on.

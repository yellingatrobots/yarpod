# Brief: one key puts the music's hit at the playhead, and a step plays its frame's sound

The current directory is a git worktree on the branch `bumper-audio-ui`,
which holds the joined work. You own `src/ui/**` and `test/ui/**`.
Everything else is frozen: say what is wrong with it under "Contract".

Read first: `AGENTS.md`; item 17 under "Settled with the owner" in
`docs/design/bumper-audio.md`; "Segment" under "The show's rules" in
`docs/design/decisions.md`; `src/core/rules.ts` (the `MUSIC_*` figures);
how `src/ui/voice-trim.ts` and `app.ts` put a voice-over's In at the
playhead with `E`.

Mode: changelord (see the me-engineering-mode skill).

## What the owner said, in his words

> I'd like to just move the hit (the second part of the bumper music) and
> be able to quickly have the first part extend to that point. the music is
> very formulaic.
> it will be superior for me to move the playhead and then have a key to
> move the tail.

## Build

1. **`H` puts the hit at the playhead.** The bumper is the one the playhead
   is in; when it is in none, the selected segment's, when that has a
   video. With `s` the bumper's first output frame and `p` the playhead,
   the slot's `musicHeadFrames` becomes `p - s`. Nothing else changes: the
   first part of the music already runs to the hit. Saved through
   `POST /api/decisions` as the voice-over's moves are, and the transition
   plays again afterwards.
2. **The limits are core's**: not under `MUSIC_HEAD_FRAMES_MIN`, and the
   first part cannot run past the music file. A press outside them changes
   nothing and says why, in his words ("the hit", "the first part"), with
   the limit as a time. A press with no bumper to act on says that.
3. **The Music track shows it.** The block of the hit is named "Hit"; the
   block before it is the first part. The inspector's "Music head · frames"
   field is named for what it is: where the hit lands.
4. The help dialog lists `H`.
5. **A step plays its frame's sound** (item 18 of the record). Today `←`,
   `→`, `,` and `.` pause, show the new frame and play nothing
   (`seek` in `src/ui/player.ts`). After this, each step also plays the
   sound of the frame it lands on, once, about a frame long, from the same
   preview sound the player plays, mute respected. A held key steps and
   sounds without piling up: a new step ends the sound of the last. Jumps
   that are not one-frame steps (a click, a flag, `[` and `]`) stay silent.
   The owner's words: "add the scrub, yes."

## Check

Each new test seen failing first: where the hit lands for a playhead inside
the bumper, at its first frame, past its last; each limit; no bumper. A
property: after any accepted press the hit is at the playhead and the
slot's other fields are as they were. `nix develop -c pnpm check` passes on
your final commit; the complexity figures may not rise. In Firefox against
a real server on a scratch copy of episode 29 with a video in one segment's
slot: step the playhead, press `H`, see the decision change once and the
Music track's blocks move; step with the arrows and hear each frame, in
Firefox, the owner's browser. Say plainly in the report whether you heard
it or only saw the calls made. No paid or generative model call. Stop your
server when done.

Time: 35 minutes. Finish in the order given; say what is missing. Report under 300 words: `## Done`, `## Evidence`,
`## Contract`, `## Not done`, `## For review`, `## Commits`.

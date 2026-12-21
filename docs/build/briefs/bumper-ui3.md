# Brief: bumper audio, the interface, last pass

The current directory is a git worktree on the branch `bumper-audio-ui`,
which holds the joined work. Another worker changes `src/server` at the
same time. You own `src/ui/**`, `test/ui/**`, and for item 5 only:
`src/core/types.ts`, `src/core/derive.ts`, `test/core/**`, and the line in
`src/server/main.ts` that item 4 names. Everything else is frozen.

Read first: `AGENTS.md`; `docs/research/42-review-bumper-ui2.md`;
`docs/design/bumper-audio.md` items 9 to 18; `src/ui/hit.ts`,
`voice-trim.ts`, `voice.ts`, `tracks.ts`.

Mode: changelord: each fix reproduced as a failing test first. The rules of
`docs/build/briefs/bumper-ui.md` bind here too.

## Fix

1. **`E` on In at or after Out** changes nothing and says why, as `E` on
   Out at or before In does (finding 2.1).
2. **`H` has a reach** (finding 2.2). It acts on the bumper the playhead is
   in. With the playhead in no bumper it acts on the selected segment only
   while the playhead is where that bumper's music now plays, the hit's
   ending included. Anywhere else it changes nothing and says, in the
   owner's words, to move the playhead into the bumper.
3. **Default microphone can be chosen again** (finding 2.3). Choosing
   "Default microphone" clears the remembered name in the settings, also
   when the remembered device is not connected. The picker never shows
   Default while a name is kept that Record would use.
4. **`HOME` empty** is as `HOME` unset (finding 2.4, `src/server/main.ts`).
5. **The hit says it is the hit** (design 2). `SoundRole` in
   `src/core/types.ts` gains `"hit"`: the music's ending under a bumper.
   `derive` gives it; the first part stays `"music"`. The interface reads
   the role and no longer recognises the hit by where in the file it
   starts. Core's tests state the new role. The Music track shows both.
   `src/server` compiles unchanged: check that it does.
6. **Keys reach everything** (design 1). Esc closes the render's refusal
   and the Tracks menu; a render that starts clears an old refusal. The
   open Tracks menu does not cover the transport or the clock.
7. **Tests** for moving the hit, its replay, and the refusal box (design
   3). The four screenshots are made again from this state, in Chromium and
   Firefox, and looked at: they must show "First part" and "Hit".

`nix develop -c pnpm check` passes on your final commit; the complexity
figures may not rise. In Firefox against a real server on a scratch copy of
episode 29 with a video and a voice-over in one segment's slot: items 1, 2,
3 and 6 with real key presses. No paid or generative model call; nothing
recorded. Stop your server when done.

Time: 35 minutes. Finish in the order given; say what is missing.

Report under 350 words: `## Done`, `## Evidence`, `## Not done`,
`## For review`, `## Commits`.

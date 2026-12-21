# Brief: the owner's words. "Sting", not "hit"; "position", not "slide"

The current directory is a git worktree on the branch `sting`, from `main`.
You own `src/**`, `test/**`. `docs/**` and `GLOSSARY.md` are written: say
what is wrong with them under "Contract" in your report.

Read first: `AGENTS.md`; `GLOSSARY.md` (its last four rows are new);
item 19 under "Settled with the owner" in `docs/design/bumper-audio.md`.

Mode: changelord (see the me-engineering-mode skill). This is a change of
names, not of behaviour: no test's meaning changes.

## What the owner said

> slide doesn't really mean anything. Hit should be Sting.

## Build

1. **Sting.** The second part of the music under a bumper is the sting
   everywhere: on the screen ("First part", "Sting"), in the inspector, in
   every message and in the help; in the code: the role `"hit"` of
   `SoundRole` becomes `"sting"`, `src/ui/hit.ts` and its test take the new
   name, and so do the functions, ids and classes that say "hit". Where
   "hit" means something else (a cache hit in `src/render`), leave it.
2. **The key stays `H`.** `S` opens the script. The help says what `H`
   does in the new word.
3. **Position.** The third thing `T` picks on a voice-over is "Position",
   not "Slide": on the stepper, in the hint row, in messages, in the help
   ("Move In, Out or the position one frame…"), and in the code's names.
   The verb is fine where it reads as plain English.
4. **Screenshots.** `test/ui/screenshots/{chromium,firefox}-{tracks,voice-over}.png`
   are made again, on a scratch copy of episode 29 with a video and a
   voice-over in one segment's slot, and looked at: they show "Sting" and
   "Position".

`nix develop -c pnpm check` passes on your final commit. `grep -rniw hit
src test` and `grep -rni slide src test` list only what item 1 and 3 allow;
put both outputs in the report. No paid or generative model call; nothing
recorded. Stop your server when done.

Time: 25 minutes. Report under 250 words: `## Done`, `## Evidence`,
`## Contract`, `## Not done`, `## Commits`.

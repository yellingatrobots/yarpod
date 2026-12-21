# Brief: bumper audio, the server. Finalize, the render's refusal, and a file's peaks

You build one of two parts of a feature of yarpod, the editor for the
_Yelling at Robots_ podcast, while another worker builds the interface in
its own worktree. The current directory is a git worktree on the branch
`bumper-audio-server`. The two are joined afterwards by someone who was not
watching you, so stay inside your files and keep to the contract.

Read first, in this order: `AGENTS.md`; `docs/design/bumper-audio.md` (the
record of this feature); in `docs/design/api.md` the sections "Voice-over",
"Work that takes time", the `peaks` routes and the event log;
`src/core/types.ts` (`VoiceOver`, `Sound`) and `src/core/voice.ts`;
`src/server/voice.ts`; the "Voice-over" and "The final render" parts of
`src/server/app.ts`; `test/server/voice-over.test.ts`.

Mode: cookageddon (see the me-engineering-mode skill). You choose step size
and order. What binds regardless is under "Rules" below.

You own: `src/server/**`, `src/ingest/peaks.ts`, `src/ingest/index.ts`,
`test/server/**`, `test/ingest/**`. `src/core/**`, `src/ui/**` and
`docs/design/**` are frozen: if one is wrong or lacks something, say so
under "Contract" in your report and work around it inside your own files.

## Build

1. **Stop keeps the slide.** The voice-over Stop puts has the `offset` of
   the voice-over the slot held just before, when it held one; otherwise
   `VOICE_OVER_OFFSET_FRAMES`. Its `range` is the whole recording and
   `finalized` is null.
2. **Finalize**, as `docs/design/api.md` gives it:
   `POST /api/slots/:decisionId/voice-over/finalize`, a job of kind
   `finalize`.
   - The file the microphone gave is `NAME.wav` beside the slot's
     `recorded`, which is `NAME_prepped.wav` (`preppedPathOf` in
     `src/server/voice.ts` is that rule one way; you need it the other way).
     A `recorded` that is not named so, or whose `NAME.wav` is gone, is a 409 that says which.
   - `podio prep` writes `X_prepped.wav` beside `X.wav` with and without
     bleeping, so the second prep needs a second name. Give the recording
     one in its own folder (a link, or a copy where a link cannot be made),
     and prep that: `podio prep <second name> --rig josh --keep-temp <dir>`.
     Measured: 8 s for 14 s of speech; the result has the recording's
     length to the sample. A deadline, as every program has here.
   - `--keep-temp DIR` leaves `DIR/<name>/<name>_manifest.json`, the words
     podio bleeped. `bleepsOfManifest` in `src/ingest/podio.ts` reads that
     shape. The job's `bleeps` is how many spans it holds. Keep the manifest
     where it is; it is not shown yet.
   - A finalize that ran before and failed may have left files under that
     second name. The next one must not trip over them or mistake them for
     its result.
   - The result is measured as a recording is, and put in the voice-over's
     `finalized` in a new revision, logged as every change is, only when the
     slot's voice-over still has the `recorded` the job started from. Its
     `range` and `offset` are taken as they are then, not as they were when
     the job started. Otherwise the job fails, says why, and changes nothing.
   - One finalize job for a slot at a time. Recording, and a finalize for
     another slot, may go on beside it.
   - A line `voice-over-finalized` in the event log, as `api.md` gives it,
     through the one type in `src/server/lineage.ts`.
3. **Render & master refuses** with 409 while a voice-over that plays is not
   finalized. The ones that play are the timeline's sounds of role
   `voiceOver`. The message names each such decision as the owner knows it
   (a segment by its title).
4. **A file's peaks**: `GET /api/peaks/file?path=P`, as `api.md` gives it.
   The measuring belongs in `src/ingest/peaks.ts`, beside the hosts', and
   reaches the server through `src/ingest/index.ts` and the dependencies
   `createApp` is given. Any sound file ffmpeg reads: a WAV, the music's
   AIFF, the sound of the opening's and closing's MP4. One value per frame,
   from the file's first frame to its last. Only a file that a sound of the
   current timeline plays, whose role is not `host`; one measurement of a
   file at a time is enough; a measured file is kept until it changes on
   disk.

## Tests

- The stand-in podio of `test/server/voice-over.test.ts` grows what it
  needs: a `prep` with bleeping that writes the second file and a manifest.
  The arguments yarpod hands podio are asserted, as an array.
- Finalize: the voice-over it leaves; the event line; `range` and `offset`
  changed while it ran are kept; a recording replaced or removed while it
  ran fails the job and changes nothing; each 404 and 409; a second
  finalize after a failed one.
- Stop after Record again keeps the offset.
- The render: refused with the names; goes ahead once they are finalized;
  goes ahead when the only voice-over that is not finalized does not play
  (a segment with no video).
- Peaks: a known signal gives known values (silence, then a tone); a path
  that no sound of the timeline plays is a 404; a file is measured once for
  two requests.
- One test on the real podio, on a few seconds cut from the library's or an
  episode's sound into a `mktemp -d` folder: the finished file has the
  recording's length. It skips with a message when podio or the media is
  absent. It records nothing.

See every new test fail for the right reason, against a deliberately broken
version, and say in the report how you broke it.

## Rules

- `nix develop -c pnpm check` passes on your final commit. Never weaken a
  check to get there: no skipped or deleted test, no loosened assertion, no
  lint disable, no type escape. A lint holds every function to a cyclomatic
  complexity of 20; `src/server/app.ts` has a higher figure of its own that
  may not rise.
- Commit on the current branch, staging files by name. Do not push, switch
  branches or touch another worktree. Commit messages say what changed and
  why; no attribution lines.
- Other programs are run with argument arrays and a deadline. No new
  dependency.
- No paid or generative model call. podio's own transcription on this
  machine is not one. No recording from a microphone. No server left
  running.
- The media folders are read-only. Scratch goes under a `mktemp -d`.
- Time: 40 minutes. A smaller thing that works and is tested beats a larger
  thing that does not. When time runs short, finish in the order given,
  make the checks pass, commit, and report what is missing.

Your final message is the report, in Markdown, under 500 words: `## Done`,
`## Evidence` (the last lines of `pnpm check`; the real-podio test's
numbers; how each new test was seen to fail), `## Contract` (anything in the
frozen files that is wrong or missing, and how you worked around it),
`## Not done`, `## For review`, `## Commits`
(`git log --oneline bumper-audio..HEAD`).

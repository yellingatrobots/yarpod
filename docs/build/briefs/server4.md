# Brief: server, fourth part (voice-over and Learn)

You own: `src/server/**` and `test/server/**`, and one added parameter in
`src/assist/proposer.ts` (see below).

Add the routes under "Voice-over" and "Learn" in `docs/design/api.md`,
exactly as written, on top of what the server does.

## Voice-over

The owner records a short line for each transition with a USB microphone.
Today he runs `podio bumper` by hand. Read `podio bumper --help`,
`podio devices --help` and `podio prep --help`, and
`docs/research/03-podio.md` section 4:

- `podio devices` lists microphones.
- `podio bumper OUT.wav [--device NUMBER_OR_NAME] [--force]` records until
  it reads `q` on its input. Start it as a child process with a pipe, and
  stop it by writing `q` and a newline. A recording is at most five minutes:
  stop it yourself at that point.
- `podio prep OUT.wav --rig josh --no-bleep` writes `OUT_prepped.wav`.

The prepared file goes to `<state>/generated/voice-over/`, is measured into
a `Media` (sound only, `frames` its length rounded down), and is set as the
slot's `voiceOver` through the same path as any other change to the
decisions, so it is logged and the revision rises.

## Learn

`src/assist/index.ts` exports `correctionsOf`, `draftLesson`, `replay`,
`readState`, `notesOf` (read `src/assist/learn.ts` and
`src/assist/main.ts`'s `learn` command for how they fit together). The job
does what that command does without `--accept`; a draft is kept in
`<state>/lessons/<n>.md` and named by that number; accepting writes
`src/assist/instructions/proposer.md` and appends a line to the event log.

Two small things Learn's author asked for, which make this sound:

- `propose` in `src/assist/proposer.ts` gains an optional `instructions`
  string that replaces the file's text for that run, and `replay` passes it
  instead of rebuilding the prompt. Keep the test that compares the two
  until `replay` no longer builds a prompt of its own, then delete it.
- The event that applies a proposal records the proposal's number, and
  Learn's reading of the state uses it when present.

Model and microphone calls are not authorized in tests: use stand-ins for
`podio` (a program on PATH that writes a short WAV and exits on `q`) and for
the assist functions. Once by hand, run `podio devices` and put its output
in your report; record nothing.

## Tests

Through real HTTP with stand-ins: a recording starts, stops, is prepared and
lands in the slot as a new revision; a second start while one runs is 409;
the five-minute limit stops a recording that is left running (use a short
limit in the test); removing a voice-over; Learn's job result has the
stated shape; accepting writes exactly the named draft and nothing else;
accepting a draft that does not exist is 404.

Budget: 35 minutes.

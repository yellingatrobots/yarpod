# Brief: assist, fixes from an independent review

You own: `src/assist/**` and `test/assist/**`.

The review is `docs/research/25-review-assist.md`. Fix these findings, each
reproduced as a failing test first; leave the others and say which.

1. **An overshoot is clamped, not dropped** (finding 5): a time a model gives
   a little past the end of the recording, or before its start, is moved to
   the edge; a show or cold open is dropped only when nothing of it is left.
   What was clamped is said in the log. This matters most: starting points
   are applied without review.
2. **Accept writes only what was shown** (finding 1): `learn` writes the
   draft to a file and prints its path; `learn --accept <that file>` installs
   exactly that file, and refuses when `proposer.md` has changed since the
   draft was made. No call to a model happens on accept.
3. **Learn reads which proposal was applied from the event log** (finding
   2): the server now writes the proposal's number on the event that applies
   one (see `src/server/` for its shape); the guess by ids is used only when
   no such event exists, and the output says it is a guess.
4. **A replay compares like with like** (finding 3): "before" is a fresh run
   with the current instructions and no note, "after" a fresh run with the
   draft and no note, same runner.
5. **Text from a model is plain text** (finding 6): control characters are
   removed and each string has a length limit before it is stored or
   printed.
6. **A prompt is not passed as an argument when the program can read it
   another way** (finding 4): check `claude --help`, `codex exec --help` and
   `pi --help` for standard input or a file, use it where one exists, and say
   in your report which programs still take the prompt as an argument.

Model calls are authorized: at most 6, for one live check of the proposer on
episode 29 after the change.

Budget: 30 minutes.

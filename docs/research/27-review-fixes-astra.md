Tests run: `nix develop -c pnpm vitest run test/assist test/ui` gave 17 files, 116 passed, 6 skipped (the live model tests). `pnpm check` was not run.

## 1. Earlier findings

- **1, accept writes an unreviewed draft:** closed. `learn --accept <file>` installs the saved bytes, checks the draft and base hashes, and calls no model.
- **2, applied proposal guessed:** partly closed. The CLI reads the event and labels a guess; on screen a guess is never labelled, because the Learn result has no field for it (`src/ui/api.ts:8`).
- **3, replay not like for like:** closed. Both sides are fresh runs with no note and the same runner; `src/server/learn.ts:245` still passes `proposed`, now ignored.
- **4, prompt on argv:** closed. All three programs take the prompt on stdin. `--system-prompt-file` has no entry of its own in `claude --help` and no live test ran, so that flag is unverified.
- **5, overshoot drops the show:** closed. I ran 30,000 random drafts with fractional overshoots through `repair` and `parseDecisions` with no failure.
- **6, model strings unfiltered:** partly closed. ESC, C0/C1 and bidi controls are removed and lengths are bounded; invisible format characters are not (finding 1 below).
- **Design 2:** closed. **Design 1 and 3:** not answered; `stateWithApplied` remains and `modules.md` still documents only `propose`.

## 2. New findings

1. **`src/assist/text.ts:8`: invisible characters pass `plainText`.** Verified: a string carrying Unicode tag characters (U+E0020–E007E), U+200B, U+2060, U+FEFF and U+00AD comes back unchanged. If the Learn model emits such characters, an added instruction line shows nothing extra in the diff. Accept then installs it into `proposer.md`, which steers auto-applied starting points. Removing `\p{Cf}` as well would close it.

2. **`src/ui/jobs.ts:35,41` with `src/ui/voice.ts:134`: job ids repeat after a server restart.** The server numbers jobs from `<kind>-1` each run (`src/server/jobs.ts:59`) and the page keeps finished jobs across the reconnect. Verified on `jobBook`: subscribing to a known finished id calls `finish` at once, and the new `running` event is refused. Record a take, restart the server, press Record without reloading: the server records, the page returns to "Record" with no Stop, and the microphone stays live until the 5-minute limit. For Learn, the previous run's lesson is shown and the new result is discarded.

3. **`src/ui/voice.ts:124`, `src/ui/learn.ts:33`: recorder and lesson state live only in page memory.** This follows from the code; I did not run it. Reload while recording: no Stop anywhere, and Record returns 409 until the limit. Reload during Learn: the result appears only as "Draft N" in Jobs, with no diff and no Accept. The CLI cannot accept it either: it reads `N.md.json` (`src/assist/drafts.ts:31`), while the server writes `N.json` (`src/server/learn.ts:92`).

4. **`src/assist/decisions.ts:57,160`: the clamp has no bound.** Verified on a 100 s recording: segments at 1200 and 90000 become one segment on the last frame, and a cold open 0–6000 becomes `[0, 240)`. Wrong-unit answers were dropped before; now they are auto-applied with only a `clamped` log line. The brief said "a little past".

5. **`src/assist/drafts.ts:40-41`: the lock file has no recovery.** From the code: a process killed between `open` and `rename` leaves `proposer.md.accept`, and every later accept fails with a bare `EEXIST`.

6. **`src/assist/main.ts:130`: the CLI saves the draft only after the replays.** From the code: a replay failure discards a draft already paid for.

## 3. Verdict

**Accept with changes.** The six assist fixes hold on the CLI; fix findings 1 and 2 before on-screen Learn and recording are relied on.

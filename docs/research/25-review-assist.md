## 1. Summary

The batch adds three child-process runners (`claude -p`, `codex exec`, `pi`) with deadlines and a schema checker. On top sit the proposer (model draft → `repair` → decisions), segment setups, Enhance, and Learn (corrections → lesson diff → replay scoring → `--accept`).

The named tests pass (19/19). I also ran 20,000 random drafts through `repair` and then core's `parseDecisions`: no assertion crash and no rejection.

## 2. Correctness and security

1. **`src/assist/main.ts:105,132-133`: `learn --accept` writes a draft nobody reviewed.** Every invocation calls `draftLesson` afresh, so the diff seen without `--accept` is a different model sample from the one written. This breaks decision 6 ("changes nothing without the owner's yes"). The write also has no base check: `current` is read before model calls of up to 5 minutes each, so a concurrent edit to `proposer.md` is overwritten.

2. **`src/assist/learn.ts:100,135-147`: `appliedProposal` guesses by id coverage and ignores the `proposal-applied` event the server logs.** Reproduced: proposal 1 `{show, cut-960}` is applied; proposal 2 has the same ids but a different cut end and is never applied. The function returns 2, and `differences` reports "moved the end of the certain cut… 10.17 s earlier", a correction the owner never made. The lesson is then drafted from phantom corrections. Ids are `cut-<snapped start>`, so a re-run with a note can produce an identical id set.

3. **`src/assist/main.ts:121`, `learn.ts:708`: the replay "before" is not like for like.** The stored proposal is reused whenever the runner matches. It was made with the owner's note, under whatever `proposer.md` stood then; "after" runs with no note under the new draft. After one accepted lesson, every later `--replay` on an older episode credits or blames the new draft for the earlier lesson's effect. `log.prompt.system` is on file and never compared.

4. **`src/assist/runners.ts:105,120,144`, `routes.ts:66-79`: the whole prompt goes on argv.**
   - The full transcript, including off-air talk, is readable by any local user in `/proc/<pid>/cmdline` for up to 5 minutes (`/proc` here has no `hidepid`). `main.ts` meanwhile saves the same text with mode 0600.
   - One argument is capped at 32 pages. Episode 29 (60 minutes) is 74 KB, so a 4 KiB-page host fails with `E2BIG` at roughly 1 h 45 min; this host has 16 KiB pages and is fine.
   - `codex exec --help` says it reads the prompt from stdin; I did not check `claude` or `pi`.

5. **`src/assist/decisions.ts:57,205-209`: a small overshoot on the show end discards the show and the cold open.** Reproduced: on a 100 s recording, `show.end = 100.05` gives show = `[0, 2400)` and drops the cold open. A model rounding the end up to the next whole second triggers this, and the server applies starting points automatically. Clamping to the recording would keep both boundaries.

6. **`src/assist/decisions.ts:42`, `learn.ts:547`, `main.ts:42-46`: model strings have no length bound or character filter.** I did not run this one; it follows from the code: `line()` collapses only `\s`, so ESC survives. The lesson diff and the proposal table print straight to the terminal, so an added line carrying cursor-up and erase-line can hide itself from the only review Learn has. Host speech reaches the Learn prompt through quoted corrections.

## 3. Design

1. **Assist's Learn interface forces inference.** `src/server/learn.ts:152` fabricates an `EpisodeState` (`stateWithApplied`) to steer `appliedProposal`. Taking the applied proposal number as an input removes finding 2 and the forgery.

2. **Duplicated paths that can diverge.**
   - `proposerPrompt` (`learn.ts:653`) copies `userPrompt` (`proposer.ts:19`), although `propose` now accepts `instructions` (`proposer.ts:45`). Its comment is stale and cites `test/assist/learn.replay.test.ts`, which does not exist. `proposeWith` also skips `parseDecisions`.
   - `codexWithStill` (`routes.ts:55`) is a second Codex runner without `execute`'s deadline validation or error tails.
   - No route uses the `pi` runner.

3. **The contract document is out of date.** `docs/design/modules.md` documents only `propose(episode, {note, runner})`; `index.ts` exports nine more functions, and `propose` takes two undocumented options. `setup.ts:4` imports ingest statically while `main.ts` loads it dynamically.

## 4. Verdict

**Accept with changes.** The runners and `repair` hold up under test, but Learn's review gate (1), its evidence (2, 3) and the argv exposure (4) need fixing before Learn is trusted to edit `proposer.md`.

## Done

- `src/assist/learn.ts` has `correctionsOf`, `draftLesson` and `replay` as specified, plus `readState`, `notesOf`, `scoreOf` and `diffOf`.
- `correctionsOf` reports removed, added, moved and retitled cuts, segments, show and cold open, each with the words spoken there.
- `draftLesson` computes the diff itself and refuses a timecode, an episode number, or an edit without a reason. It checks only the lines the model added.
- `main.ts learn <folder> [--replay <folder>]... [--accept] [--runner]` writes `proposer.md` only with `--accept`.
- `routes.learn` and `instructions/learn.md` are added.

## Evidence

`nix develop -c pnpm check` on `ae6ed15`: `Test Files 40 passed (40)`, `Tests 347 passed | 6 skipped (353)`; typecheck, lint and format clean.

Live run on a scratch copy of ep29's state with four hand-made corrections and the note; 6 of 8 model calls used. One Claude draft:

```diff
@@ -30,7 +30,9 @@
-and before the new discussion. Use a short, specific title.
+and before the new discussion. If a host eases into the topic with a personal
+aside and then resets with a word like “anyways”, put the break at that
+reset, not at the first mention. Use a short, specific title.
@@ -45,5 +47,7 @@
 Be sparing. A finished episode has only a handful of these, sometimes none.
+Opening banter is not exempt: a side question that wanders away from the show
+for most of a minute and never comes back is a tangent.
```

It declined to act on the removed doorbell cut and the cold-open nudge, calling them one-offs.

Replay of a Codex-drafted lesson on ep29, Codex both sides:

| | Before | After |
| --- | --- | --- |
| Cuts | 4 matched, 1 missing, 1 extra | 4 matched, 1 missing, 3 extra |
| Segments | 4 matched, 1 missing, 1 extra | 1 matched, 4 missing, 4 extra |

The lesson made ep29's starting point worse on this single run. Run-to-run variance is not measured, so this is not yet a verdict on the lesson.

## Contract

- **`propose()` takes no instructions** and `proposer.ts` is not mine. `replay` rebuilds the proposer's prompt; a test fails if the two differ. Fix: add `instructions?: string` to `propose`.
- **`proposals/1.json` has no `note` field.** I read `note` when present, otherwise the "Owner's note:" line in the logged prompt.
- **No event says "proposal n applied".** I infer it from a change that puts every decision of a proposal and throw when none does. Fix: record the proposal number on the event.
- **`api.md` has no Learn endpoints**, so there is no button.

## Not done

- **No HTTP route or interface.**
- **`--accept` drafts again and writes that draft**, not the one shown by an earlier run. The show-then-accept flow needs the draft stored.
- **Replay on an earlier episode is not run.** Only ep29 has state, so the replay above is on the episode the lesson came from.
- **Replay is one sample per side.**
- **`--replay` is only tested with a stand-in**; the live replay went through the test, not the CLI.
- **Mixed-runner replay runs the standing instructions again.** The proposal on file is the "before" only when the same runner made it; ep29's is by Codex.
- **Refusal is narrow.** It catches `d:dd` timecodes and "ep/episode N"; "36 minutes in" or a guest's name passes.
- **Cover, certainty, picture and closing changes are not reported** as corrections.
- **State is read from `<episode>/yarpod` only**, not the XDG fallback.
- **Scratch folder left behind:** `/tmp/yarpod-learn-13BK4O`.

## Commits

```
ae6ed15 Learn: replay lists only changes the score would count, and compares like with like
005ded5 Learn: corrections into a drafted edit of the proposer's instructions
```

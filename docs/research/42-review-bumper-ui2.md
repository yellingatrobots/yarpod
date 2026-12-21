**Evidence.** Named tests: 18 files, 149 passed. Not run: `pnpm check`, any browser. Everything below is from reading the code.

## 1. Earlier findings

- **C1 stale microphone number:** closed. Record resolves the name from a fresh list and says when it is gone (but see 2.3).
- **C2 silent clamps, `E`:** partly closed. Clamps are announced and `E` on Out is guarded; `E` on In is not (2.1).
- **C3 click seeks to slot start:** closed (`watch.ts:139`).
- **C4 Finalize status sticks:** closed. Jobs are refetched on reconnect. A server restart mid-job still leaves "Finalizing…" until reload.
- **D1 refusal stand-in:** closed. It resolves `undefined`; busy and `trimTarget` are tested.
- **D2 replay roll:** closed. Own keys, 2 s default, controls on the slot.
- **D3 peaks cache:** closed. Retried on the next draw, one notice.
- **D4 render 409:** closed, no test (3.1).
- **D5 `voiceOver!`:** closed (`Recorded` type).

## 2. New correctness

Fact: I found no lost, doubled or wrong-revision save. `H` and voice-over moves both pass `commit`'s `saving` flag with `state.revision`. A voice-over move that meets a save in flight retries, bounded, on the current decision. An `H` that meets one is dropped with "Still saving".

1. **`voice-trim.ts:33,105` — `E` on In at or after Out.** In becomes Out−1 and saves 180 ms later, with a notice only. A finished replay parks the playhead past Out (`player.ts:219`), and In is the default pick. Cost: a one-frame take, and the old In found again by ear. Likelihood: moderate.
2. **`hit.ts:12,21-25` — `H` outside any bumper moves the selected segment's hit.** Any distance up to 5,443 frames (3 min 46 s) is accepted. Scenario: segment selected, playhead two minutes on, stray `H`. The first part then plays under the hosts for two minutes, saved, with a toast and no old value. As briefed; no undo. Likelihood: low.
3. **`voice.ts:99-109,364` — remembered microphone absent.** The picker shows "Default microphone" but keeps the name. Choosing Default fires no change, so the name cannot be cleared. When the device returns, Record uses it. Cost: a take from a microphone the screen did not show. Likelihood: low.
4. **`main.ts:131` — `env.HOME ?? homedir()`.** With `HOME=""` the folder is `.config/yarpod` under the working directory. Likelihood: very low.

Step sound: no path found that piles up or plays when muted. Each step stops the last, and mute is checked before and after decode.

## 3. Design and convention

1. **Keyboard reach (`jobs.ts:182-195`, `watch.ts:83-85`).** The render refusal closes only by its button; Esc does not close it, and a later successful render leaves it showing. The Tracks menu closes only on a pointer press outside it. Opinion: the open menu covers the transport and clock (`chromium-tracks.png`).
2. **`tracks.ts:40-44`, `hit.ts:16-18,34` — the hit is recognised by `source.start === MUSIC_TAIL_START`.** `musicPart` asserts in the draw path, so a change in `derive` blanks every track. Opinion: `Sound` needs a part field; the report's "Contract" section does not raise it.
3. **Evidence gaps.**
   - Screenshots predate the hit work: they show "Music / Music" where the code draws "First part / Hit" (last committed in `9925f72`).
   - Nobody heard the step sound; the worker measured it with an analyser.
   - `moveHit`, `replayHit` and the refusal box have no test. Rule: "which check fails if this line is wrong?"

## 4. Verdict

**Accept with changes:** the save path and settings file are sound; guard `E` on In as Out is guarded (2.1), and have the owner hear a step in Firefox before relying on it.

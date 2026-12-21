**Checks:** `nix develop -c pnpm vitest run test/ui` passes (18 files, 171 tests). `src/ui` and `test/ui` are unchanged from 8cc5bf1 to HEAD. I looked at both screenshots. I found no save that is lost, doubled, or sent against the wrong revision, and no audio move that breaks core's bounds.

## Correctness

1. **A pick made with Alt down does nothing, and the next move lands on another edge** (`src/ui/keys.ts:81-86`, `src/ui/app.ts:74-75`, `src/ui/trim.ts:279`).
   - Scenario: Alt is still down from the last trim, he taps `6`, then `→`. `alt+6` has no action, so the pick stays where it was. On a newly selected cut that is the cut's In.
   - The same happens after `]` to the next cut: the pick falls back to In.
   - Cost: the picture's In moves and saves instead of Ian's Out. Only the In timecode and the highlight show it.
   - Likelihood: moderate, because every move is an Alt chord.
   - From memory, not checked: Firefox on Linux switches tabs on Alt+digit, and nothing prevents it here.

2. **`0` wipes both hosts' audio with no confirmation, message or undo** (`src/ui/keys.ts:40`, `src/ui/trim.ts:196`).
   - It saves after 180 ms. The only sign is a replay he did not ask for.
   - `0` is next to `-` (zoom out, needed to see the marks) and above `O` (mark out). In both screenshots the `O` and `0` key labels look the same.
   - Cost: four tuned values for that cut. Likelihood: moderate over a session.

3. **A picture overshoot inside one burst shortens the audio for good** (`src/ui/trim.ts:205`).
   - Scenario: 30-frame cut, Ian Out −28. He clicks In `+1s`, then `−1s`. The audio is fitted to the 6-frame draft and not restored.
   - Cost: −6 is saved, with a message that shows for 5.5 s. Likelihood: low; it needs an offset near the cut's length.

4. **Out can go later and In earlier without limit, and without a message** (`src/ui/trim.ts:137-139`).
   - Only one side of each value is bounded. `derive` shortens the rest, so the inspector can show +500 while less is heard, and steps back do nothing until the number is in range again.
   - Likewise, Out on the first of two touching cuts, or In on the last, is saved and never heard.
   - Likelihood: low for steps, higher with `E` far from the join.

5. **`E` or a click on the value throws "Missing join" for a cut that is "Not in show"** (`src/ui/view.ts:169`, reached from `src/ui/trim.ts:299,305`).
   - This applies to an audio edge only. The error is uncaught and nothing shows on screen. Rare.

## Design

1. **The mark labels cover the audio they mark** (`src/ui/watch.css:700-716`). In the Firefox screenshot the "Out" label sits on the first ~28 px of Ian's returning audio, and "In" on the last frames before the stop. That is 3 to 7 frames at the zooms where labels show, which are the frames he tunes. Opinion: put the labels in the gap.

2. **"Reset audio" is a new word on the screen** (`src/ui/inspector.ts:50`). The report says no new word was added. The help text already says "Put … back".

3. **The wiring from pick to move to save has no committed test** (`trimming()`, the `save` in `src/ui/app.ts`). `test/ui/cut-audio.test.ts` drives only `gather`, `inspector` and `description`. The Firefox evidence is a script in `/tmp` and cannot be run again.

## Verdict

Accept with changes: fix 1 and 2 before he uses it.

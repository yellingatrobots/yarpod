**Evidence.** `nix develop -c pnpm vitest run test/ui`: 13 files, 101 passed. I read the joined `src/server/app.ts` for finalize, `peaks/file` and the render 409. Not run: `pnpm check`, any browser.

## 1. Summary

- **Save serializer** (`trim.ts`): `gather` split into a generic `bursts` plus the cut part. Structural; `trim.test.ts` is unchanged and green.
- **Voice-over timing** (`voice-trim.ts`, key routing in `app.ts`): In/Out/Slide by keys, steppers and `E`, with replay. Behavioral.
- **Transition pass** (`listening.ts`, `audition` in `view.ts`). Behavioral.
- **Finalize, microphone by name, Play take In→Out through Web Audio** (`voice.ts`, `jobs.ts`, `api.ts`). Behavioral; the `draw` split is structural.
- **Lanes** (`lanes.ts`, `watch.ts`, HTML/CSS). Behavioral, including a ruler that now zooms to a selected slot.

## 2. Correctness

Fact: I found no lost, doubled, wrong-revision or wrong-recording save. Traced: a move during an in-flight save, finalize landing mid-hold, Record again mid-draft, busy, and 409. Payloads and errors match `api.md` and the joined server. Keys match the help.

1. **`voice.ts:297,353` — stale microphone number.** `/api/devices` is fetched once per page load and the name is resolved to a number once. Plug or unplug a device afterwards: the picker still shows the remembered name and Record sends the old number. A missing name falls back to Default with no notice. Likelihood: moderate (mic plugged in after opening the editor). Cost: a take from the wrong microphone, found at Play take.
2. **`voice-trim.ts:27-36,107` — silent clamps, `E` included.** With Out picked and the playhead at or before In, `E` makes Out = In+1; it saves 180 ms later, there is no undo, and a one-frame take replays. `Alt+←` on In of a fresh take does nothing and says nothing. The brief orders clamping; cut trimming says "Outside the recording". Likelihood: moderate (the picked part persists per recording). Cost: a position lost and found again by ear.
3. **`lanes.ts:105`, `app.ts:437-440` — clicking a block seeks to the slot's first frame.** A click on the voice-over waveform does not put the playhead at the click. `E` with In picked then moves In by up to −offset: it un-trims and slides to the slot start, saved. Scrubbing over a block needs a drag of more than 3 px (`watch.ts:171`). Likelihood: low for keyboard use, high with a mouse.
4. **`voice.ts:47`, `jobs.ts:193`, `api.ts` `onopen` — Finalize status can stick.** A reconnect refetches state, not jobs. A finalize that fails while the event stream is down leaves "Finalizing…" with no button until reload. Likelihood: low (suspend during a long job). Cost: a reload.

## 3. Design and convention

1. **`test/ui/voice-trim.test.ts:131` — the refusal stand-in throws.** The shipped `save` (`app.ts:196`) resolves `undefined` after `commit` notifies. That path (`trim.ts:57`), voice "busy", and key routing (`app.ts:590-594`) have no test. Rule: no stand-in that differs from the thing; "which check fails if this line is wrong?".
2. **`listening.ts:114` — replay uses the cut play-around roll.** The roll is persisted at 0.25–30 s and its inputs exist only on a cut (`listening.ts:68`). With 10 s set, every nudge replays 10 s + bumper + 10 s, and the slot offers no way to change it. Rule: one meaning per term.
3. **`lanes.ts:135,158` — a failed peaks request is cached as `undefined`.** One transient error leaves that sound as bare blocks until reload. `wave` can also throw inside an unawaited promise (`lanes.ts:90`). Rule: fail loudly, handle operating errors.
4. **`jobs.ts:188`, `app.ts:28` — the render 409 is a 5.5 s toast.** The server's sentence names decisions and vanishes; this batch adds nothing and no test. Opinion: too short to read.
5. **`voice-trim.ts:63,145` — `voiceOver!`.** `Draft.base: Slotted` admits a slot with no voice-over. Rule: illegal states unrepresentable.

## 4. Health

- Fact: `moveVoice`, `lanes`, `levels`, `finalizer` and `deviceId` are pure and tested, with properties on bounds and lanes.
- Opinion: `bursts` gives cuts and voice-overs one serializer under existing tests, which makes this easier to change.
- Opinion: `voice.ts` now holds recorder, devices, take playback and finalize, and `app.ts` gains untested dispatch, which makes those harder.
- Fact: the worker's browser pass used stand-ins for Finalize, the 409 and file peaks; no integrated pass is on record.

## 5. Verdict

**Accept with changes**: the save logic is sound; fix findings 1 and 2, then run `pnpm check` and one real-server pass of Finalize, the render 409 and file peaks before the owner relies on it.

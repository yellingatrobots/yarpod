## Done

The contract of `docs/design/bumper-audio.md` is in core, and the other modules compile with their behaviour kept.

- `types.ts`: `VoiceOver`, `Slot.voiceOver`, `SoundRole`, `Sound.role`, `Sound.decision`.
- `parse.ts`: the new shape and its rules, and the old shape (a bare `Media`) read as whole, at offset 8, not finalized.
- `derive.ts`: a voice-over plays `finalized ?? recorded` from `range.start`, for the length of `range`, at slot start plus `offset`. Every sound gets its role and decision.
- New `src/core/voice.ts`: `wholeVoiceOver` and `voiceOverFile`, used by parse, derive, the server and the UI.
- `server/app.ts`: Stop puts a whole, unfinalized voice-over; the media confinement check covers `recorded` and `finalized`.
- `ui/voice.ts`: uses the file that plays.
- `assist`, `render`, `ingest`: no change was needed.

## Evidence

`nix develop -c pnpm check` on the committed tree:

```
Test Files  77 passed (77)
     Tests  783 passed | 6 skipped (789)
```

The baseline was 774 passed and 6 skipped.

Each new test was seen to fail against a one-line break, then the file was restored:

| Break | Test that failed |
| --- | --- |
| Plays `recorded` when finalized | voice-over property; "plays the finalized file" |
| Reads from 0; offset fixed at 8; length of the whole file | voice-over property; "moves a voice-over" |
| Voice-over `decision: null` | voice-over property |
| Music billed `opening`; closing without its decision; host billed `music` | "every sound says what it is" |
| Each of six parse rules removed or loosened; `offset` read as any number; missing `finalized` read as null | "refuses a voice-over that breaks one rule" |
| Old shape lands at 0; old shape not read | "reads a voice-over stored as a bare file" |
| Parse adds 1 to `offset` | "what it returns parses to itself" |
| `finalized` or `recorded` not confined | `state.test.ts` "must be a file inside" |

Expectations that changed:

- `parse.test.ts`: `has a voice-over without sound` is now `has a voice-over whose recorded has no sound`.
- `parse.test.ts`: `slot.voiceOver.path` is now `slot.voiceOver.recorded.path`.
- `derive.test.ts`: four examples of expected sounds now carry `role` and `decision`.
- `voice-over.test.ts`: the slot holds `{ recorded, finalized: null, range: 0..12, offset: 8 }`, and the job result is `recorded`.

## Files changed

- `src/core/{types,parse,derive,index,voice}.ts`
- `src/server/app.ts`, `src/ui/voice.ts`
- `test/core/{scenario,derive.test,parse.test}.ts`
- `test/server/{state,voice-over}.test.ts`, `test/ui/{voice-learn,timeline}.test.ts`
- `test/render/{fixtures,plan.test,audio.test}.ts`, `test/ingest/peaks-heard.test.ts`

## Not verified

- Nothing was run in a browser.
- No test reads a real `decisions.json` of the old shape; the property test covers generated ones only.
- The inspector's take row still shows and plays the whole file, not In to Out.

## For review

1. **Comment differs from the record.** `SoundRole` says "The screen gives each its lane", not "The interface…". `test/server/main.test.ts` refuses the word `interface` in served core code, comments included.
2. **Where the rules are and how they read.** They are in `slotProblem`, beside the video rules, and read `segment "t" has a voice-over whose range is empty`. The field is named in words, not as a path. Shape errors keep the path (`slot.voiceOver.offset is not…`).
3. **Stop's offset.** The brief says `VOICE_OVER_OFFSET_FRAMES`; the record says Stop keeps the previous voice-over's offset. I followed the brief, so the record's behaviour is left for the next worker.
4. **Old-shape detection** is "has `path`, has no `recorded`".
5. `docs/design/decisions.md` still says the voice-over starts 8 frames in; that is now only the default.
6. `test/server/helpers.ts` uses a stand-in parser, so the server tests do not run core's voice-over rules.

## Commits

```
d9d2635 Core: a voice-over has an In, an Out and an offset, and every sound says what it is
9f24154 Design: bumper audio. More tracks, a voice-over with In, Out and a slide, and Finalize
```

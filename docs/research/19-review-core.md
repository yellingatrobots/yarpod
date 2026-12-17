## 1. Summary

The batch adds decision and episode parsers, timeline derivation, source/output clock conversion, editorial defaults and property tests. `derive` walks playback events, applies layout priorities and emits shots, sounds and markers. The batch also corrects empty-range overlap detection.

`nix develop -c pnpm vitest run test/core`: **69 passed, 4 files**. The counterexamples below were verified against the real functions with Node.

## 2. Correctness and security findings — verified facts

1. **High — `src/core/derive.ts:340–345` — A cover can disappear entirely.** Give cuts `[200,220)` and `[320,340)` identical 100-frame Josh-before/Ian-after covers. The second cut paints Josh over the first cut’s entire Ian leg. Frame 219 and frame 220 both show Josh. The first jump cut remains visible despite 100 intervening frames available to divide between the covers.

2. **High — `src/core/derive.ts:193–200,283–297` — Empty segments change the picture.** A covered cut `[500,600)` gets 100 frames on each side. Add video-less segments at 490 and 610: both legs shrink to 10 frames, and host sounds double from four to eight. A marker with no bumper should not interrupt continuous playback or shorten a cover.

3. **High — `src/core/parse.ts:93–105,335–345` — Media need not contain the requested stream.** An audio-only segment video and a silent video as voice-over both pass parsing. `derive` emits a picture from the former and sound from the latter. The resulting timeline cannot be played as specified.

4. **High — `src/core/parse.ts:201–207,335–365` — Media bounds are unchecked.** A 10-frame opening produces a 417-frame shot. A 5,450-frame music head against a 5,450-frame file requests `[7,5457)`. A picture override can select frames `[500,600)` of a 200-frame share. Accepted timelines reference nonexistent material.

5. **High — `src/core/parse.ts:177–180` — Part lengths can silently discard recording.** Two 6,000-frame takes with a declared part length of one frame pass `parseEpisode`. The default edit plays one host frame. `types.ts:63` specifies the shortest take’s length, not an arbitrary smaller value.

6. **Medium — `src/core/derive.ts:121–125,157–160` — The mix does not enforce the specified level difference.** Equal-level music and voice-over receive identical 0 dB gains. The 10 dB speech advantage in `decisions.md:124` is absent unless the inputs already supply it. The build brief explicitly requests unity gain, contradicting the named contract.

7. **Medium — `src/core/parse.ts:340`, `src/core/derive.ts:141,162` — Accepted frame arithmetic can lose precision.** A one-frame show with a segment at zero and a video of `Number.MAX_SAFE_INTEGER` frames passes parsing. `derive` throws an empty-shot assertion because adding the host frame no longer advances the clock.

8. **Medium — `src/core/parse.ts:95–96,217` — Absolute paths are not enforced.** `dir: "relative-dir"` and media paths `"op"` and `"clip"` pass parsing. Both violate `types.ts:17,83`; resolving them depends on the consumer’s working directory.

## 3. Design findings

- `test/core/derive.test.ts:228–235` exempts overlapping cover legs from the property that would catch finding 1. The test protects the implementation’s precedence rather than the editorial invariant.
- `test/core/scenario.ts:56` makes both takes three frames longer than every generated part. The valid-input generator systematically contradicts the shortest-take contract.
- `src/core/derive.ts:244–267,347–349` rebuilds the span list for every override. Ten thousand disjoint, alternating one-frame overrides require roughly 100 million span visits. Untrusted decision counts have no bound.
- `src/core/derive.ts:415–416` checks only part of the parser’s guarantees. Direct `derive` accepts a slot video with an empty path that `parseDecisions` rejects. Callers cannot rely on the documented assertion boundary.

## 4. Health impact — opinion

The playback/layout separation makes the rules independently understandable. The validation gaps and implementation-shaped test exceptions undermine that benefit: a green suite currently permits visibly incorrect edits and timelines that cannot be played.

## 5. Verdict

**Rework.** Valid decisions can expose covered cuts, and accepted JSON can produce impossible timelines or assertion failures.

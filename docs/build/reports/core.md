## Done

Everything `docs/design/modules.md` lists under core exists in `src/core/{derive,parse,clock,defaults,index}.ts`, pure, with no `node:` import. The module's own 62 tests pass, but **`nix develop -c pnpm check` does not pass on the final commit**, for two reasons outside my paths (see Contract).

Choices made where the brief left room:
- A shot also ends where the decision behind it changes, not only the layout.
- A cover leg is looked for only inside the show or cold open its cut is in.
- There is no leg after a cut that a bumper follows.
- Where two legs meet, the later cut's leg is on top.
- A cut's marker is the bumper's first frame when a bumper plays at the join.
- `sourceToOut` returns null for any frame that does not play; `outToSource` asserts its frame is inside the show.

## Evidence

- `nix develop -c pnpm check`, final commit:
  ```
  $ prettier --check .
  [warn] docs/build/briefs/_common.md
  [warn] docs/build/briefs/core.md
  [warn] Code style issues found in 2 files.
  [ELIFECYCLE] Command failed with exit code 1.
  ```
  The same failure occurred before my first edit.
- Steps run apart:
  - `pnpm typecheck`: clean.
  - `pnpm lint`: clean.
  - `prettier --check src test`: "All matched files use Prettier code style!"
  - `pnpm test`: 69 tests in 4 files, all passing except the `time.test.ts` flake under Contract (it failed in 2 of the 12 full-suite runs made after the last test change).
- My three test files run 25 times: 0 failures.
- Four deliberate defects in `derive.ts` each fail a test. Two went undetected at first (a leg leaking into the other container, a picture painted under a cover); I strengthened those properties and added examples.
- 300 generated scenarios: 155 with two parts, 225 with a cold open. The other counts (695 cuts, 587 covered, 182 bumpers, 90 share shots, 137 black closings) were taken before I made cuts and picture decisions sparser and were not re-measured.
- No run on real media; the brief did not ask for one.

## Contract

- **Format check, red at baseline**: the two brief files above fail `prettier --check .`. Not fixed.
- **`test/core/time.test.ts` is flaky**: "two ranges overlap exactly when they share a frame" fails on `[{0,6},{5,5}]`. `overlaps` in the frozen `time.ts` is true for an empty range inside another, while `intersect` is null. Core only calls `overlaps` on ranges already checked non-empty.
- **Validity rules added beyond the brief**:
  - A slot's video or voice-over must have at least one frame.
  - `parseEpisode` requires a part to be no longer than either take. Ingest must satisfy this at the join.
- **Gain**: `rules.ts` has `MUSIC_UNDER_VOICE_DB`, but the brief says all sounds are at 0 dB, so the ducking is left to the renderer.
- **Sound length**: sounds are not clipped to their file's length (for example a 529-frame opening sound from a shorter file).

## Not done

- Generators cover what the brief asked; the brief's "with and without shares and words" is covered by chance, not forced.
- No property test for markers, the opening sound or the bumper's music and voice-over; examples cover them.
- `defaultCover` has examples only.

## Commits

```
938d74c core: derive, the parsers, the clocks and the defaults
```

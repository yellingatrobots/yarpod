## Done

- **Covers (finding 1):** the frames between two cuts are divided, never painted twice. Each leg gets what it asks for when both fit; otherwise the earlier leg gets half (rounded down), or more when the later leg asks for less than its half.
- **Markers (finding 2):** a segment without a video is only a marker; it no longer ends a shot, a host sound or a cover leg.
- **Media rules (findings 3, 4):** `parseEpisode` and `parseDecisions` enforce every rule in decision 3. `derive` stops the opening, closing and music-ending sounds where the file ends, and plays black after a short stock closing.
- **Part length (finding 5):** a part must be exactly as long as its shortest take; the test generator is fixed.
- **Bounds (findings 7, 8):** 24 hours of frames, absolute paths, 16 parts, 2000 decisions, each named in its error.
- **Shared checker and cost:** `derive` asserts the same `decisionsProblem` that `parseDecisions` reports, which now holds the slot media rules. Covers and picture decisions are laid over in one pass; shots and picture markers use binary search.
- **Sound levels (finding 6):** unchanged, as decided.

## Evidence

- New tests on the old code: 34 failed, including the properties for decisions 1, 2 and 4 and every new parse example.
- `nix develop -c pnpm check` on the committed tree: `Test Files 39 passed (39)`, `Tests 377 passed | 5 skipped (382)`, exit 0. Baseline was 341 passed, 5 skipped.
- Real ep29, before and after: 79732 frames and all 12 markers are identical. Differences:
  - Shots 22 → 19 and host sounds 16 → 10: the video-less segments at 39258, 49171 and 68738 no longer split playback (finding 2).
  - Opening sound `[327,856)` → `[327,855)`: the file has 528 frames (finding 4).
  - Covers are unchanged; no two cuts are close.
- Core's `parseEpisode` accepts the real ep29 episode.

## Contract

- **`rules.ts` and the real music disagree.** `MUSIC_TAIL_START + MUSIC_TAIL_FRAMES` is 5450, but the show's music is 227.0667 s, which is 5449.6 frames and measured as 5449. The rule as written refuses ep29. I require 5449 and `derive` clips the ending to the measured length (127 frames on the real file).
- **`types.ts` comments are now out of date:** the opening and closing sounds stop where the file does.
- **`decisions.md` does not state the gap-sharing rule.**
- **ingest's `parseCachedEpisode` is a second episode parser** without the new rules; `loadEpisode` does not go through core's.

## Not done

- **Gap rule, your call:** the brief's literal wording caps the earlier leg at half the gap even when the later leg asks for little or nothing. I let it take what the later one leaves, so cuts whose legs do not collide stay as they were.
- **A one-frame gap** wanted by both cuts goes to the later cut; the earlier one keeps no after-leg there.
- **The scenario-wide cover property** passed on the old code even with the exemption removed, because the generator rarely puts cuts close together. The dedicated gap property is the one that failed.
- **`derive` does not assert the whole episode.** It asserts only what it reads: opening length, a closing frame, the music reaching its ending. A full assertion would fail other modules' stand-in episodes.
- **Still not linear:** shares are painted one at a time, and the "segment inside a cut" check is segments × cuts, at most 1M under the 2000 bound. Counts of shares, active ranges, words and claps are unbounded.
- **Absolute means starts with `/`** (POSIX only).
- **Suite time rose from 28 s to 43 s;** cause not isolated.

## Commits

```
7799f59 core: fixes from the independent review
```

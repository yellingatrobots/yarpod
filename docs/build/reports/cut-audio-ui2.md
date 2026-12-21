## Done

All seven findings addressed on `cut-audio`. The picked stepper persists across cuts and stays visible. Alt+digits are captured. `0` does nothing. **Put audio back at the cut** reports all four previous values.

Held moves preserve audio through overshoots. Audio moves stop at audible limits and explain why. Unavailable cuts reject edits without throwing. Track labels sit above the waveform. The committed stage test covers pick, held move, release, one save and replay.

## Evidence

- `nix develop -c pnpm check` — passed on `ba5cc0a`: 91 files, 960 tests passed, 6 skipped. Types, lint and formatting passed.
- `nix develop -c pnpm vitest run test/ui` — 194 passed.
- `nix develop -c oxlint --config /tmp/tmp.fM6XT3l5y2/complexity.json --format json src/ui test/ui` — no existing function increased. `trim.ts` maximum 16 → 15; new audio module maximum 15.
- `node /tmp/tmp.fM6XT3l5y2/check.ts firefox` — trusted Alt+digits canceled; selection persisted; Ian +12 saved once; `0` preserved edits; button reported prior values; limits −5,762 and +5,462 verified; playback and rollback passed.
- Same script with `chromium` and `firefox narrow 1280 720` — passed. Both screenshots inspected. Labels clear of waveforms.
- `git diff --check 2ac520e..HEAD` — clean. Worktree clean. Server stopped; port 4960 free.

## Files changed

Only `src/ui/**` and `test/ui/**`, including both `screenshots/*-cut-audio.png` captures.

## Not done

No requested item omitted. No paid or generative calls.

## Not verified

No subjective listening assessment.

## For review

At 1280×720 the monitor’s playback caption clips horizontally; the inspector and audio labels remain visible. Caption layout was outside scope.

## Commits

Base `2ac520e` → `6ed289b`, `58133d9`, `ccacade`, `e616781`, `32cf2d6`, `80ee092`, `17923b6`, `fa12519`, `577ab53`, `ba5cc0a`. No push.

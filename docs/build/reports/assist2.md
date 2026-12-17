## Done

Implemented `setupFor`, `enhance`, their runtime Markdown instructions, public exports and both CLI commands. Setups use only complete words within the segment after cuts. Enhance preserves the owner's text verbatim and appends model-written directions. Codex accepts a starting image; Claude uses text alone.

## Evidence

- `nix develop -c pnpm check` passed on the final commit:
  ```text
  Test Files  31 passed (31)
       Tests  224 passed | 5 skipped (229)
    Duration  29.12s
  ```
- `nix develop -c pnpm vitest run test/assist/{setup,enhance}.test.ts`: 16 passed, including generated edits and executable stand-ins.
- `YARPOD_LIVE_ASSIST=1 nix develop -c pnpm vitest run test/assist/{setup,enhance}.live.test.ts --reporter=verbose`: 3 passed in 21.89s. Five episode 29 setups, five bullets each, 3.40–4.60s per call.
- `node --input-type=module --eval …` with a synthetic 640×360 still: Codex correctly identified the red square and directed it leftward, 6.21s.
- `git diff --check first-pass..HEAD`: clean. **8/12 model calls used.**

### Live outputs

**Setup — Jensen Huang reinstated as NVIDIA CEO**

- Ian: reinstatement 'tracks'; tech bros petitioned, Trump called the board
- Ian: government intervening in a private company's decisions is 'fucked up'
- Ian cites unconfirmed rumor of Jensen feeding China false intel; both doubt '3D chess'
- Josh: it's just 'stonks go up'; jokes Trump's cronies bought shares first
- Ian, citing Scott Galloway: affair reports show no consequences; Josh: 'good earner' gets a pass

Other topics: AI stock selloff and bubble talk; Steve Yegge: mad genius or just mad; No-slop AI manifesto vs. the bitter lesson; Keeping human understanding as agents write the code.

All five complete setups: `/tmp/tmp.ILnfwd4FAt/live.txt`.

**Still — appended to the unchanged original (6.40s)**

Native 16:9 photorealistic film still, medium-wide from a low three-quarter angle. Catch Jensen just above the seat, giant fingertips pinching his jacket at the shoulders. Frame the hand entering diagonally from the upper left. Keep his face, dangling feet and chair sharp against a softer boardroom. Daylight glints on creased leather.

**Video — appended to the unchanged original (7.27s)**

0–2s: The hand lowers him steadily until his weight settles into the chair. 2–4s: He tugs his jacket straight with both hands. 4–6s: The board members applaud in short, uneven bursts. 6–8s: He raises one thumb toward the camera and holds. Keep the camera steady throughout.

## Contract

No frozen changes. Native image attachment required a bounded Codex route because `ModelRequest` lacks image input.

## Files changed

12 files under `src/assist/` and `test/assist/`, exclusively within scope.

## Not done

No requested module functionality missing.

## Not verified

Downstream image/video generation and UI integration.

## For review

Boundary policy: omit words split by an edit rather than expose off-air speech.

## Commits

```text
b104d96 Summarize on-air segment turns and enhance owner-written prompts
```

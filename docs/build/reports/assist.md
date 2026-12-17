## Done

Committed the assist module on `fp/assist`. Claude, Codex and pi runners enforce deadlines and validate structured answers. The proposer builds timed turns, identifies common silences, snaps boundaries, repairs conflicting decisions and logs rejected items. The CLI saves numbered proposals with read-only-folder fallback.

## Evidence

- `claude --help`, `codex exec --help`, `pi --help`: flags verified.
- `nix develop -c pnpm vitest run test/assist`: 30 passed, 2 opt-in tests skipped.
- Pure tests with `--repeats=2500`: all 13 passed.
- `nix develop -c prettier --check src/assist test/assist`: passed.
- `nix develop -c pnpm check`: typecheck and lint passed; pre-existing formatting failure:
  ```text
  [warn] docs/build/briefs/_common.md
  [warn] docs/build/briefs/core.md
  [warn] Code style issues found in 2 files.
  [ELIFECYCLE] Command failed with exit code 1.
  ```
- `YARPOD_LIVE_ASSIST=1 nix develop -c pnpm vitest run test/assist/live.test.ts --reporter=verbose --silent=false`: **both passed**, four model calls total across development. Episode 29: 10,930 words, 1,031 turns, four claps, 46 silences. Neither joke wrap became the ending. No decisions dropped.

### Claude Fable 5.2 — 93.557 s

| Kind | Source timecode | Title/reason |
|---|---|---|
| Cold open | 00:02:02–00:15:17 | Greeting through action |
| Show | 02:59:00–59:23:10 | Greeting through final wrap |
| Segment | 11:40:19 | Jensen’s Back on Top |
| Segment | 18:34:22 | Stocks and the AI Bubble |
| Segment | 27:29:19 | Steve Yegge: Mad Genius? |
| Segment | 34:08:14 | No AI Slop Manifesto |
| Segment | 46:34:07 | Keeping Humans in the Loop |
| Certain | 06:59:02–07:14:14 | Notification |
| Certain | 11:00:19–11:36:12 | Production directions |
| Judgment | 18:35:04–18:39:20 | Topic-card housekeeping |
| Certain | 36:03:13–36:21:13 | Doorbell and explicit cut |
| Certain | 55:28:05–56:17:16 | Frozen video |

### Codex GPT-6.3 Astra — 19.068 s

| Kind | Source timecode | Title/reason |
|---|---|---|
| Cold open | 00:02:02–00:15:17 | Greeting through action |
| Show | 02:59:00–59:23:06 | Greeting through final wrap |
| Segment | 11:36:12 | Jensen Huang’s return |
| Segment | 18:39:20 | Stocks and AI bubble |
| Segment | 27:15:18 | Yegge and agent welfare |
| Segment | 34:08:19 | No AI Slop Manifesto |
| Segment | 47:52:18 | Understanding agent-written code |
| Certain | 06:59:02–07:14:14 | Notification |
| Certain | 11:00:19–11:36:12 | Production directions |
| Certain | 18:35:04–18:39:20 | Topic-card housekeeping |
| Certain | 36:03:13–36:21:13 | Doorbell and explicit cut |
| Certain | 55:28:05–56:17:16 | Frozen video |

## Files changed

18 files under `src/assist/` and `test/assist/` only.

## Contract

Core and ingest absent locally. Used local decision checks, defaults and injectable `parseDecisions`; CLI imports both modules at runtime.

## Not done

Full gate blocked locally. `pnpm test` also exposed frozen `overlaps` accepting an empty range. Both blockers are addressed on `first-pass` by `70857cb`.

## Not verified

Joined CLI, live pi, and human listening.

## For review

Recheck after joining `first-pass`; compare the differing final segment boundaries.

## Commits

```text
d92e50a Propose an episode edit from the hosts’ timed conversation
```

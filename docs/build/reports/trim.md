## Done

Implemented timeline zoom and cut tuning in both the watch room and review board. The main monitor plays all three cut views, with remembered pre-roll and post-roll. The inspector shows the active edge and neighboring words, preserves the steppers, and replays accepted adjustments automatically.

Held keys and rapid taps produce one save. Rejected edits restore the accepted edges and display the server’s reason.

## Design

| Key | Action |
|---|---|
| `=` / `-` / `\` | Zoom in / out / fit |
| Ctrl+wheel | Zoom at pointer |
| `U` | Play uncut |
| `C` | Play removed material only |
| `A` or Shift+K | Play around the join |
| `R` | Toggle looping |
| `T` | Switch In / Out |
| Alt+← / → | Trim one frame |
| Alt+Shift+← / → | Trim five frames |
| `E` | Set active edge to playhead |
| Esc | Return to finished show |

**Shortest tuning flow:** Select cut → `A` → Alt+→ → hear the revised join automatically → `T` → Alt+←. Use `U` or `C` to check what was removed.

Auditions automatically frame the relevant range until manually zoomed. Defaults are two seconds before and after; cut-only excludes both handles.

## Evidence

`nix develop -c pnpm check` — final commit, exit 0. Typecheck, lint and formatting clean.

```text
Test Files  73 passed (73)
     Tests  717 passed | 6 skipped (723)
  Duration  42.13s
```

Chromium against scratch episode 29, `cut-10058`, observed inclusive clock ranges:

| View | First | Last |
|---|---|---|
| Uncut | 04:29:02 | 04:48:13 |
| Cut only | 04:31:02 | 04:46:13 |
| Around join | 04:29:02 | 04:33:01 |

- Two In taps: 10058 → 10060, one POST, revision 24 → 25, automatic replay.
- Held ten-frame Out adjustment: one POST.
- Both inverted and overlapping cuts returned 422 and rolled back.
- Ctrl+wheel anchor moved 0.016 px; maximum zoom showed three seconds. Playback followed across three viewport changes.
- Chromium and Firefox screenshots inspected under `/tmp/tmp.cdZgp8N50N/`. Scratch server stopped, lock released.

## Contract

No frozen-file changes required. `cut-tuning` advanced independently; its updated fine-peaks limits accommodate the UI’s serialized 720-frame requests.

## Files changed

Only `src/ui/**` and `test/ui/**`. New modules: `zoom.ts`, `waves.ts`, `listening.ts`, `trim.ts`.

## Not done

No requested feature omitted.

## Not verified

Firefox playback interactions and subjective audio quality. Firefox layout was verified by screenshot.

## For review

Keyboard ergonomics and automatic audition framing.

## Commits

```text
edae593 Align zoomed ticks with seekable frames and scale audible bleep widths
e45b090 Honor the end of a pass after stopping a loop or leaving a trim
8a3d019 Show the kept and removed words beside each cut stepper
41ecd51 Trim the active cut edge from the keyboard and replay after acceptance
e0bcfdf Audition a cut restored, alone or across the finished join
36dcc39 Zoom both timelines about the playhead or pointer
```

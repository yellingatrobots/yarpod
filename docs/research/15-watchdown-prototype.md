## Options

Three clickable prototypes in `prototypes/watchdown/`, sharing the same episode, playhead and in-memory edits.

| Variant | Optimises for | Cost |
|---|---|---|
| **A — Watch room** | Continuous viewing. Large program monitor, spoken-word captions, two waveforms and an expandable decision rail. | Less surrounding transcript context. |
| **B — Script edit** | Editing by meaning. Select words to cut, read decisions between speaker turns and inspect the resulting picture alongside them. | Smaller monitor; reactions and visual timing get less attention. |
| **C — Review board** | Reviewing proposed edits individually. Filmstrip of decisions, before-and-after shots and looping playback while adjusting timing. | Encourages jumping between decisions rather than watching the whole conversation. |

Screenshots: [A](prototypes/watchdown/screenshots/PROTOTYPE-A.png) · [B](prototypes/watchdown/screenshots/PROTOTYPE-B.png) · [C](prototypes/watchdown/screenshots/PROTOTYPE-C.png)

## Recommendation

**A as the primary editor, with B’s word selection and C’s looping inspector.**

The show has relatively few picture changes. Most of the work is watching, listening and deciding whether something needs attention. A keeps that activity central without sacrificing keyboard control or access to creative decisions.

B is useful when finding material to remove. C is useful when judging whether a covered cut feels natural. Neither needs to be the default workspace.

## How to look at it

```bash
node prototypes/watchdown/serve.mjs
```

- [A — Watch room](http://127.0.0.1:4929/?variant=A)
- [B — Script edit](http://127.0.0.1:4929/?variant=B)
- [C — Review board](http://127.0.0.1:4929/?variant=C)

Switch with **← / →** or the floating bottom bar. Switching preserves edits; reloading resets them.

| Keys | Action |
|---|---|
| `Space` · `J K L` | Playback and shuttle |
| `,` `.` | Step frames |
| `I` `O` `X` | Mark and cut with automatic cover |
| `P` | Picture override |
| `N` | Inspect the upcoming decision without interrupting playback |
| `[` `]` | Previous / next decision |
| `R` | Loop the selected edit |
| `D` | Live decision data |
| `?` | All shortcuts |

**Suggested first pass:** start in A, generate the NVIDIA bumper while watching, switch to B and cut some words, then switch to C and loop the resulting join. Try *Starting point → less aggressive cuts*, then *Learn*.

**Verified:** all three layouts loaded without console errors in headless Chromium. Screenshots inspected at 1600×1000. Playback, covered cuts, frame stepping, generation transitions, version comparison and Learn exercised. Voice-over recording checked with Chromium’s simulated microphone.

The prototype uses six minutes of real episode 29 footage, 1,036 transcribed words across 77 speaker turns and 156.5 MB of media. Generation returns real episode 28 assets; proposer and learning behaviour are local simulations. No runtime network access or installation required.

## Open questions

- Should an approaching decision automatically open its inspector, or should `N` remain the explicit invitation?
- Should the primary clock show source time, as it does now, or elapsed time in the finished edit?

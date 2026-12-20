# Research notes

Facts gathered for the design of yarpod, each with its evidence. A report
answers the brief of the same number in `briefs/`. Reports 07 and 08 are
measurements by the orchestrating session and have no brief.

| Report | Subject | Produced by |
| --- | --- | --- |
| `01-kdenlive-template.md` | Anatomy of `yar_template.kdenlive`; headless render of the template | scout, `openai/gpt-6.3-astra` (high) |
| `02-yar-comfy-skills.md` | The yelling-at-robots and comfy-cloud skills; assets of episodes 25-28 | scout, Astra (high) |
| `03-podio.md` | podio's commands, transcript, audio chain, conventions | scout, Astra (high) |
| `04-final-cut-style.md` | Layouts and cut patterns measured from e26-e28 | scout, Astra (high) |
| `05-raw-inputs-machine.md` | Raw files of ep29 and ep30; this machine's encode speed | scout, Astra (high) |
| `06-kdenlive-mlt-interop.md` | Kdenlive format policy, command-line rendering, adapters, Riverside API | scout with network, Astra (high) |
| `07-twoup-headless-render.md` | Headless render of a generated two-up project, timed | orchestrating session |
| `08-preview-chunk-latency.md` | How fast one preview chunk renders from a cold start | orchestrating session |
| `09-screen-share-layouts.md` | Four screen-share layouts rendered from ep30; artifacts in `docs/design/screen-share-layouts/` | designer, Astra (xhigh) |
| `10-generation-models.md` | Comfy Cloud API, image and video models, prices, real-people policies, disclosure rules | researcher, Astra (high) |
| `11-decision-models.md` | Reaching models from an application; Jev; cheap tiers; subscription billing | researcher, `anthropic/claude-sonnet-5-5` (high) |
| `13-show-anatomy.md` | Claps, cold open, transitions, sign-off, music, measured from e26-e28 and raw ep29/ep30 | scout, Astra (high) |
| `14-chunked-preview-spike.md` | Gapless chunked preview in a browser; code in `prototypes/chunked-preview/` | worker, Astra (xhigh); FLAC run repeated by the orchestrating session |
| `15-watchdown-prototype.md` | Three variants of the editing screen; code in `prototypes/watchdown/` | designer, Astra (xhigh) |
| `16-engine-landscape.md` | Engines for preview and render, prior art, a 40-minute render test | researcher, Astra (high) |
| `17-bakeoff-harness.md` | The video-model bake-off tool: catalogue, plan, run under a credit cap; code in `prototypes/bakeoff/` | worker, `anthropic/claude-fable-5-2` (high) |
| `18-podio-ep29-outputs.md` | podio's outputs for ep29 measured: clocks, word timing, bleeps, recognition models, bleed, turns | scout, Fable 5.2 (high) |
| `19-review-core.md` | Review of `src/core` | reviewer, Astra (xhigh) |
| `20-review-render.md` | Review of `src/render` | reviewer, Fable 5.2 (high) |
| `21-review-core-fixes.md` | Second review of `src/core`, after the fixes | reviewer, Astra (xhigh) |
| `22-review-server.md` | Review of `src/server` | reviewer, Astra (xhigh) |
| `23-review-ingest.md` | Review of `src/ingest` | reviewer, Astra (xhigh) |
| `24-review-generate.md` | Review of `src/generate` | reviewer, Astra (xhigh) |
| `25-review-assist.md` | Review of `src/assist` | reviewer, Fable 5.2 (high) |

Brief 12 (a podio run on ep29) timed out with no report; report 18 answers
it from the outputs of the run. Reports 19 to 25 are reviews of the first
build: each module was reviewed by a model of the other family than the one
that wrote it, and what was done about each finding is in the build reports
in `docs/build/reports/`.

The prototypes that reports 09, 14, 15 and 17 name, under `prototypes/` and
`docs/design/screen-share-layouts/`, are on the branch `prototypes`, not on
`main`. A copy of the bake-off, with the videos that it made, is in
`explore/bakeoff/`. Git ignores that folder.

Produced on 2026-12-16 and 17. Agent reports are unedited model output. Claims
marked `UNVERIFIED` in them are unverified. Before relying on a claim for a
decision, check that a second report or a command in this folder backs it.

Brief 10 says the design "will not disguise a subject to get past a filter".
The owner has since decided the opposite: satire of public figures is a core
use and generation works around provider gates. The report's facts stand;
that sentence does not describe the project.

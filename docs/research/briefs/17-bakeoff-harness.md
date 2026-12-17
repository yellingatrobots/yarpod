# Brief 17: a bake-off tool for image-to-video models

## Why

yarpod is a custom editor for the *Yelling at Robots* video podcast, a comedy
show about technology. Every episode needs short generated videos made from a
still image: an 8 second "bumper" between segments and a 12 second closing.
They run on Comfy Cloud. The owner has a Pro plan and wants the best model,
not the cheapest: "check comfy for the latest and greatest video models. I
want quality here." And: "bakeoff i should be able to toggle any models i
want. I might want to bake by hand." And, for the editor that follows: "For
any model picker give an indicator of gating."

Satire of public figures is a core use of this show. Models differ in whether
they accept a still that shows a recognisable person, so what each model does
with such a still is one of the things the bake-off finds out.

Build a throwaway tool that runs one still and one motion prompt through any
set of models the owner ticks, under a hard credit cap, and shows the results
side by side. This is a prototype: no tests, no abstraction beyond what makes
it run, `PROTOTYPE` in the first line of every file. But the money guard and
the request building must be correct.

## What already exists (read first)

- `/home/jshlyd/tech/yarpod/docs/research/10-generation-models.md`: the Comfy
  Cloud API as documented today, every image-to-video model with durations,
  resolutions and prices in credits, what each provider says about real
  people (section 4), and how to build and validate workflows (section 5).
  211 credits are one US dollar.
- `/home/jshlyd/etc/ai/skills/comfy-cloud/scripts/comfy_cloud.py` and
  `resources/video_fanout.json`: the current runner and its workflow. It is
  the working reference for uploading an image, submitting a graph, polling
  and downloading. It finds the API key in `COMFY_CLOUD_API_KEY`, or in
  `$XDG_CONFIG_HOME/sops-nix/secrets/comfy.env`, which it parses as dotenv
  text. Do the same. Never print the key, never write it to a file, never put
  it in a URL or a log line.
- Seed stills: `/home/jshlyd/sbox/yellingatrobots/ASSETS/episodeNN/GFX/`.
  The videos made from them: `ASSETS/episodeNN/BUMPERS/`. Each of those
  videos carries the workflow that made it, including the motion prompt, in
  its `format.tags.prompt` metadata (`ffprobe -show_format`).

## Phase limits: no paid call

This task is the build. **Submit no generation.** Allowed against Comfy
Cloud: authenticated read-only requests (the node catalogue, account or
credit endpoints if any exist, job listings). Not allowed: uploading an
image, submitting a workflow, or anything else that could spend a credit. The
first paid run will be started by someone else, with the `run` command you
build.

Network access is also allowed for reading Comfy's public documentation and
node source.

## What to build

In `/home/jshlyd/tech/yarpod/prototypes/bakeoff/`, Node 24, no packages to
install:

1. **A catalogue**, `catalogue.json`, one entry per model. Go for quality
   and recency first. Cover at least, in this order of priority: Seedance
   2.5, Kling 4.5 Preview, Kling 4.0, Veo 3.1 Generate, FLUX 3 Max, Wan 3.0
   Prime, HappyHorse 1.1, Grok Imagine Video 1.5, Gemini Omni Flash 1.2,
   Vidu Q4 Preview, PixVerse V7, LTX-2.5 Pro, MAGI-2, MiniMax H3 (the
   partner API and the open-weight graph in the existing workflow), and
   Seedance 2.0 as the baseline the show uses today. Then check Comfy's live
   node catalogue for image-to-video models that report 10 does not list,
   and add any that look newer or better; name them in your report. Each
   entry holds:
   - a stable id, a display name, the provider;
   - the API-format graph for "this still is the first frame": load the
     uploaded image, the model's node, save the video. Take node class names
     and input names from the live catalogue, not from memory;
   - which durations and resolutions it accepts. The target is 16:9 at 720p.
     A model that only does 1080p is welcome: mark that its output is scaled
     down afterwards. Audio generation off where it can be switched off;
   - the estimated credits for 8 s and for 12 s, with the formula or the
     price-table line it comes from;
   - **the gate**: one of `none`, `anti-deception` (terms forbid deceiving or
     impersonating, nothing checks the picture), `needs-permission` (terms
     require consent or rights), `blocks-real-people` (documented automatic
     refusal), `bans-parody`, `unknown`; with the sentence and URL from
     report 10 that justifies it.
2. **`bakeoff.mjs`**, a command-line tool:
   - `catalogue`: prints the models with gate and price, and marks each as
     verified or not against the live node catalogue (the node class exists,
     every required input is supplied, every enumerated value is one the node
     accepts).
   - `plan --seed FILE --prompt TEXT --duration 8|12 --models a,b,c`: prints
     exactly what would be submitted and the estimated credits per model and
     in total. Spends nothing.
   - `run`, the same arguments plus `--cap-credits N`, which is required.
     It refuses to start when the plan's estimate exceeds the cap. It keeps a
     ledger file of the estimate of every job it has submitted, and refuses a
     job that would take the ledger's total over the cap. It runs at most
     five jobs at once. For each model it records: accepted or refused, the
     refusal text verbatim, seconds taken, and for an output its real
     duration, dimensions, frame rate and whether it has audio (`ffprobe`).
     Outputs and a `result.json` go to `out/<run-id>/`. A refusal or failure
     of one model never stops the others. Every wait has a deadline.
3. **`serve.mjs`** and a single page: the model list as checkboxes, each with
   its gate shown as a coloured chip and its price; a running total against
   the cap; a seed picker over the library's `GFX` folders with a preview; a
   prompt box; a duration switch; a Run button that calls the same code as
   the command line; and a results grid that plays every output side by side
   in sync, shows each refusal in place of a video, and lets one result be
   marked as the pick. Earlier runs stay viewable. It binds to `127.0.0.1`.
   It must work in Firefox.

## Verify without spending

- `node bakeoff.mjs catalogue` shows every entry verified against the live
  catalogue, or says exactly why one is not.
- `node bakeoff.mjs plan` for all models at 8 s, with the seed
  `ASSETS/episode28/GFX/jensen_pops_the_bubble.png` and the motion prompt
  recovered from the matching video's metadata, prints a complete plan.
- The cap: show that `run` with `--cap-credits 1` refuses before any network
  request that could spend, and that a ledger already at the cap refuses the
  next job. Show the output.
- Load the page in headless Firefox and in headless Chromium, look at a
  screenshot of each with the read tool, and fix what is broken.

## Rules

- Write only inside the directory named above. No git commands.
- The library is read-only.

## Report

Your final message, in Markdown: the catalogue as a table (model, verified,
gate, 8 s and 12 s credits and dollars); models you found live that report 10
lacks; anything in report 10 that the live catalogue contradicts; the exact
`plan` and `run` commands for a first pass; what you could not verify; and
the command and URL that start the page.

Budget: about 50 minutes.

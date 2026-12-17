## Done

Built the bake-off prototype in `prototypes/bakeoff/`: a 19-model catalogue, `bakeoff.mjs` (`catalogue`, `plan`, `run`), `serve.mjs` and one page. No generation was submitted and no image was uploaded. Every graph and price was taken from the live `/api/object_info` (3,973 nodes) and each node's live `price_badge`, not from memory.

The run path has only ever run against a fake Comfy client; the first real run is the first real upload, submit, poll and download. The task took well over the 50-minute budget.

### Catalogue

All 19 entries verify against the live node catalogue. 211 credits = $1.

| Model | Verified | Gate | 8 s | 12 s | Output |
|---|---|---|---|---|---|
| Seedance 2.5 | yes | blocks-real-people | 560.80 cr ($2.66) | 839.74 cr ($3.98) | 720p, silent |
| Kling 4.5 Preview | yes | anti-deception | 593.81 cr ($2.81) | 890.71 cr ($4.22) | 1080p, scaled down; audio always on |
| Kling 4.0 | yes | anti-deception | 378.98 cr ($1.80) | 568.46 cr ($2.69) | 720p; audio always on |
| Veo 3.1 Generate | yes | blocks-real-people | 337.60 cr ($1.60) | not accepted | 720p, silent |
| FLUX 3 Max | yes | needs-permission | 410.36 cr ($1.94) | 615.53 cr ($2.92) | 720p, silent |
| Wan 3.0 Prime | yes | needs-permission | 337.94 cr ($1.60) | 506.91 cr ($2.40) | 720p, silent |
| HappyHorse 1.1 | yes | needs-permission | 337.94 cr ($1.60) | 506.91 cr ($2.40) | 720p; no audio switch |
| Grok Imagine Video 1.5 | yes | unknown | 340.96 cr ($1.62) | 509.93 cr ($2.42) | 720p; audio always on |
| Gemini Omni Flash 1.2 | yes | anti-deception | 167.79 cr ($0.80) | 251.69 cr ($1.19) | 720p; audio always on |
| Vidu Q4 Preview | yes | bans-parody | 160.36 cr ($0.76) | 240.54 cr ($1.14) | 720p, silent |
| PixVerse V7 | yes | needs-permission | 171.66 cr ($0.81) | 257.48 cr ($1.22) | 720p, silent |
| LTX-2.5 Pro | yes | needs-permission | 289.67 cr ($1.37) | not accepted | 1280×720, silent |
| MAGI-2 | yes | anti-deception | 193.11 cr ($0.92) | 289.67 cr ($1.37) | 1080p, scaled down; silent |
| MiniMax H3 (partner API) | yes | needs-permission | 217.25 cr ($1.03) | 325.87 cr ($1.54) | 768p, scaled down; audio always on |
| MiniMax H3 (open weights) | yes | anti-deception | 159.60 cr ($0.76) | 239.40 cr ($1.13) | 1376×768, scaled down; silent |
| Seedance 2.0 (baseline) | yes | blocks-real-people | 364.98 cr ($1.73) | 547.46 cr ($2.59) | 720p, silent |
| FLUX 3.1 Video Quality | yes | needs-permission | 144.84 cr ($0.69) | 217.25 cr ($1.03) | 1280×704, scaled down; audio always on |
| HeyGen Video 1.0 | yes | unknown | 181.04 cr ($0.86) | 271.56 cr ($1.29) | 1080p, scaled down; audio always on |
| Creatify Boreal-H3 | yes | unknown | 60.35 cr ($0.29) | 84.49 cr ($0.40) | 1088p, scaled down; audio always on |

Three prices need a caveat:
- **Gemini Omni Flash 1.2:** the length is only requested in the prompt, so the cap counts the 15 s maximum (314.61 cr) for either duration.
- **MiniMax H3 open weights:** the figure is a GPU-time budget (600 s for 8 s, 900 s for 12 s at 0.266 cr/s), and the tool cancels the job when it reaches the budget. Five past runs of this graph took 201–403 s.
- **FLUX 3.1 Quality:** the figure is the half-price promotion that ends 2026-12-23. It then rises to 0.1287 $/s until 2027-01-06 and 0.1716 $/s after; the tool applies the phase by date.

### Models found live that report 10 lacks

- **HeyGen Video 1.0 Image to Video** — added, gate `unknown`.
- **Creatify Boreal-H3 Video** (a post-trained MiniMax H3 aimed at video ads) — added, gate `unknown`.
- Seedance 2.5 Draft with its Draft-to-Final node, and Kling 4.5 Draft to Final — not added, they are draft tiers.
- VEED Fabric H3 and HeyGen Avatar 6 — not added, they need a speech track or an avatar.

FLUX 3.1 Video Quality is in report 10 but not in the brief's list; I added it because it is newer than FLUX 3 Max.

### Report 10 against the live catalogue

No contradiction found; these are the differences:
- Live prices sit within 0.15 credits of report 10 (for example Seedance 2.5 at 560.80 against 560.88).
- Each node carries a live `price_badge` formula, which report 10 does not mention; the `catalogue` command checks every price constant against it.
- `Veo3FirstLastFrameNode` requires a last frame, so the Veo entry uses `Veo3VideoGenerationNode` with its `image` input.
- `SaveVideo` now nests the codec as `format.codec`. The existing skill workflow still sends the older top-level `codec`, which the node source accepts as a hidden input.
- Job history holds a real Seedance 2.0 refusal: `OutputVideoSensitiveContentDetected.PolicyViolation … may be related to copyright restrictions`. The refusal text is in the job detail's `execution_error.exception_message`, which the tool records verbatim.

### Commands for a first pass

`--cap-credits` is compared with the lifetime total in `out/ledger.jsonl`, not with one run. The 5650 below covers the smoke run plus the full run.

```sh
cd /home/jshlyd/tech/yarpod/prototypes/bakeoff
LIB=/home/jshlyd/sbox/yellingatrobots/ASSETS/episode28
PROMPT="$(ffprobe -v error -show_entries format_tags=prompt -of json "$LIB/BUMPERS/jensen_pops_the_bubble.mp4" | jq -r '.format.tags.prompt | fromjson | .["425"].inputs.value')"

node bakeoff.mjs catalogue
node bakeoff.mjs plan --seed "$LIB/GFX/jensen_pops_the_bubble.png" --prompt "$PROMPT" --duration 8 --models all

# one cheap real job first (60.35 cr), to prove upload, submit, poll and download
node bakeoff.mjs run --seed "$LIB/GFX/jensen_pops_the_bubble.png" --prompt "$PROMPT" --duration 8 --models creatify-boreal-h3 --cap-credits 100

# then every model at 8 s: 5555.86 cr ($26.33) counted against the cap
node bakeoff.mjs run --seed "$LIB/GFX/jensen_pops_the_bubble.png" --prompt "$PROMPT" --duration 8 --models all --cap-credits 5650
```

### The page

```sh
cd /home/jshlyd/tech/yarpod/prototypes/bakeoff && node serve.mjs
```

URL: http://127.0.0.1:4931/ (`BAKEOFF_PORT` and `BAKEOFF_LIBRARY` override the port and the library path).

## Evidence

- **`node bakeoff.mjs catalogue`**: 19 of 19 verified, exit 0.
- **Verifier can fail**: 12 deliberately broken entries were each reported with the right reason (wrong enum, wrong model option, missing required input, unknown input, unknown class, duration out of range, wrong link type, bad model file name, stale price constant, and others).
- **`node bakeoff.mjs plan … --duration 8 --models all`**: complete plan, exit 0, total 5555.86 cr counted against a cap (5409.04 expected). At 12 s the total is 7226.52 cr, with Veo and LTX Pro skipped.
- **Cap refusal with no network**: run with `fetch` replaced by a trap that exits on any call.
  - `--cap-credits 1`: `REFUSED: the plan's estimate is 439.33 credits, over --cap-credits 1. Nothing was uploaded or submitted.` Exit 2, trap not hit, no run folder, ledger unchanged.
  - Ledger at 400 with `--cap-credits 400` and a 60.35 cr plan: `REFUSED: the ledger already holds 400.00 credits of submitted jobs; with --cap-credits 400 no chosen job fits. Nothing was uploaded or submitted.` Exit 2.
  - No `--cap-credits`: refused, exit 2.
- **Offline simulation of a full run** (fake client, 8 models, ledger pre-filled with 300, cap 2700):
  - 3 outputs probed with `ffprobe`.
  - 1 refusal at generation, text kept verbatim.
  - 1 refusal at submission (HTTP 400), reservation released.
  - 1 deadline hit, cancel sent.
  - 1 model skipped for duration.
  - 1 model refused by the ledger and never submitted.
  - Ledger total 2029.48, as computed by hand.
- **Server**:
  - `POST /api/run` with cap 1 returns 400 with the same refusal.
  - A request from another origin, or with a non-JSON content type, returns 403.
  - Path traversal returns 404 and 400.
  - A range request returns 206.
  - It listens on `127.0.0.1:4931` only.
- **Browsers**: headless Firefox 162 and headless Chromium, scripted, never clicking Run. In both:
  - 19 models with chips, the total updates, and Run is disabled with "over the cap" at cap 100.
  - Three videos play in sync (spread 0.00–0.04 s) and scrub together.
  - A pick is saved and shown.
  - No page errors.
  - I read a screenshot of each.
  - Fixed from the screenshots: stretched legend chips, a duplicated "over the cap" line, and a picked video losing its position.

## Files changed

All new, in `prototypes/bakeoff/`:
- `catalogue.json`
- `bakeoff.mjs`
- `serve.mjs`
- `index.html`

Scratch files, the simulated run and the test ledgers are deleted. No git commands were run.

## Not verified

- **No real job has run.** Server-side validation and each provider's acceptance of these graphs are untested.
- **Actual billing.** Estimates are the live badge formulas; the credit balance is not read or checked before a run.
- **Cancel on deadline** was only simulated. A GPU-billed job that waits long in the queue is cancelled early, because its budget counts from submission.
- **The page's Run button** was never clicked. It calls the same `prepareRun` and `executeRun` as the command line.
- **Audio playback** in the browsers; only muted playback was checked.
- **The last legend alignment fix** was not re-screenshotted.
- **Stills that are not 16:9.** Several models follow the still's shape.

## For review

- **Cap semantics.** The ledger is cumulative across runs, and a job that failed or timed out keeps its estimate. A later run needs a higher cap or `--ledger FILE`.
- **"Refused" is broad.** It covers any failure the cloud or provider reports, including rate limits. The text is verbatim; the tool does not classify it.
- **Gates that took judgement.**
  - FLUX 3 Max and FLUX 3.1, and Wan and HappyHorse, are marked `needs-permission`.
  - LTX-2.5 Pro uses the open-weight licence quote, because report 10 could not confirm hosted terms.
  - MiniMax H3 open weights is `anti-deception`.
  - HeyGen and Creatify are `unknown`, because their terms were not read.
- **Settings I chose.**
  - Veo `person_generation: ALLOW`.
  - FLUX 3.1 `safety_tolerance: 4` (the node default, the most permissive).
  - Wan `prompt_extend: true`.
  - Creatify `prompt_enhancement: general`.
  - Gemini's prompt is prefixed with "A N-second clip."
  - 1080p for Kling 4.5, MAGI-2 and HeyGen, and 1088p for Creatify.
- **Open-weight H3 graph differs from the working one.** I left out its audio decode to get a silent file. The schema allows it, but it has not run.
- **"Scaled down" is only a mark.** The tool does not transcode; the results grid shows each file's real dimensions.
- **Read-only authenticated calls made:** `/api/object_info`, the `/api/jobs` listing, three job details, two job statuses, `/api/user`, and `/api/billing/usage/timeseries` (field names only).

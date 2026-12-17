## Summary

- **Comfy Cloud’s existing API is deprecated, not removed.** The replacement, v2, has a stability guarantee but no documented `partial_execution_targets`. The existing runner still matches v1. [v1](https://docs.comfy.org/development/cloud/overview.md) · [v2](https://docs.comfy.org/api-reference/v2/overview.md)
- **Comfy supports repository-maintained workflows and offline validation.** `comfy workflow validate --workflow workflow.json --input object_info.json` checks a graph without submitting it. [CLI source](https://github.com/Comfy-Org/comfy-cli/blob/main/comfy_cli/command/workflow.py#L3405-L3448)
- **PixVerse V6, LTX-2.5 Fast and Seedance 2.0 support both required durations at 1280×720.** Their estimated 8 s / 12 s costs differ substantially: 73.84 / 110.76, 217.28 / 325.92, and 364.95 / 547.43 credits respectively, without optional audio. [Pricing](https://docs.comfy.org/tutorials/partner-nodes/pricing.md)
- **The existing MiniMax H3 branch does not deliver the requested dimensions or closing duration:** its settings calculate 1376×768 and 12.25 s. FLUX 3.1 and Pruna P-Video-2 also use 1280×704 for nominal 720p. [Resolution selector](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_resolution.py) · [H3](https://docs.comfy.org/tutorials/video/minimax/minimax-h3.md)
- **No verified blanket permission for realistic public-figure satire was found.** Seedance requires real-person verification; Vidu expressly prohibits parody of public figures. Other providers distinguish unauthorized impersonation, deception and harmful depictions. See §4.
- **OpenAI documents Codex image generation as GPT Image 2**, consuming approximately 3–5 times the allowance of a comparable text turn. [Codex pricing](https://developers.openai.com/codex/pricing/)
- **YouTube requires disclosure; Apple requires prominent disclosure in both content and metadata. Spotify expressly recognizes some parody exceptions, but not a general exemption.** See §7.
- **The existing 1000×1000 podcast cover is below Apple’s 1400×1400 RSS minimum.** [Apple](https://podcasters.apple.com/support/5514-show-cover-template)

**Source date:** All external sources linked below were retrieved **2026-12-16 UTC**, the machine’s date (`date -u` → `wo 16 dec 2026 12:57:13 UTC` at start). All local findings are from read-only inspection during the same run. No credentials were accessed, authenticated requests made, workflows submitted or media generated.

## 1. Comfy Cloud API today

### Current API and stability

Comfy now distinguishes three different services:

| Service | Purpose | Stability |
|---|---|---|
| Cloud API v1 | Existing workflow integrations, account, model and node discovery, queue management | Deprecated; endpoints and behavior may change without notice |
| Comfy API v2 | Portable workflow execution, assets, job management | Versioned; additive changes within v2, breaking changes require v3 |
| Comfy Router | Direct calls to individual hosted models, without a workflow | Separate API and pricing |

Comfy explicitly says: “Changes within v2 are additive; breaking changes ship as v3.”

Sources: [Cloud API v1 overview](https://docs.comfy.org/development/cloud/overview.md), [v2 overview](https://docs.comfy.org/api-reference/v2/overview.md), [Partner Node pricing](https://docs.comfy.org/tutorials/partner-nodes/pricing.md).

### Existing runner versus current endpoints

Local source: `/home/jshlyd/etc/ai/skills/comfy-cloud/scripts/comfy_cloud.py`.

`grep -nE 'BASE_URL|partial_execution_targets|/api/|--poll-interval|--timeout' scripts/comfy_cloud.py` returned the following bindings:

| Operation | Existing runner, v1 | Current v2 |
|---|---|---|
| Base | `https://cloud.comfy.org` | Same |
| Authentication | `X-API-Key` | `Authorization: Bearer …` |
| Upload | `POST /api/upload/image`, line 163 | `POST /api/v2/assets` |
| Submit | `POST /api/prompt`, line 180 | `POST /api/v2/jobs` |
| Poll | `GET /api/job/{prompt_id}/status`, line 192 | `GET /api/v2/jobs/{id}` |
| Retrieve outputs | `GET /api/jobs/{prompt_id}`, line 249 | Included in job response |
| Download | `GET /api/view`, line 225 | Follow the output’s `url`, normally `/api/v2/assets/{id}/content` |
| Branch selection | `partial_execution_targets`, line 87 | Not present in published schema |
| Timeout / poll interval | 1,800 s / 2 s, lines 272–273 | Client-controlled; polling remains authoritative |

**No existing endpoint was found to have been removed from v1.** The significant change is that v1 is now deprecated.

Sources: [v1 endpoint examples](https://docs.comfy.org/development/cloud/api-reference.md), [v1 OpenAPI](https://docs.comfy.org/openapi-cloud.yaml), [v2 OpenAPI](https://docs.comfy.org/openapi-v2.yaml).

### Submission lifecycle

**v1 — existing implementation**

1. Upload multipart fields `image`, `type=input`, `overwrite=true`. Use the returned `name` as the `LoadImage` input.
2. Submit the API-format node graph under `prompt`, with `partial_execution_targets` and `extra_data.api_key_comfy_org` for Partner Nodes.
3. Save `prompt_id`; inspect `node_errors`.
4. Poll until terminal. The documentation identifies `success`, `error`, `non_retryable_error`, `lost`, `cancelled`; the OpenAPI schema also uses `completed` and `failed` in its job representations.
5. Read the selected output node’s files from `outputs`.
6. Request `/api/view?filename=…&subfolder=…&type=output`; download the signed redirect without forwarding the API key.

The runner already accepts both documented status vocabularies and strips authentication from the storage request. Its redirect-only behavior matches ordinary file downloads. The OpenAPI specification additionally permits a direct `200` response when a `channel` parameter is supplied; the runner does not request that mode.

Sources: [v1 reference](https://docs.comfy.org/development/cloud/api-reference.md), [v1 schema](https://docs.comfy.org/openapi-cloud.yaml); local `comfy_cloud.py:18–20, 148–258`.

**v2 — replacement**

1. Upload multipart `file`, `content_type`, `file_path` to `/api/v2/assets`.
2. Replace filename inputs with typed asset objects, e.g. `{"__type":"core/ASSET","info":{"id":"<asset-uuid>"}}`.
3. Submit the graph under `workflow`, not `prompt`. Partner credentials remain supported inside `extra_data`.
4. An optional `Idempotency-Key` protects against duplicate execution. It is **single-use**, not a replay cache. Reusing an accepted key returns `422 idempotency_key_reuse`; keys expire after 24 hours. An ambiguous timeout requires checking existing jobs rather than blindly submitting again.
5. `201` means recorded and queued. `422` covers workflow validation and asset errors; `402` insufficient credits; `429` queue full.
6. Poll `GET /api/v2/jobs/{id}`. States: `queued`, `running`, `canceling`; terminal `succeeded`, `canceled`, `failed`, `expired`. Outputs accumulate during execution and include `node_id`, `id`, `name`, `content_type`, `size_bytes`, `hash`, `url`.
7. The authenticated content endpoint redirects to a signed URL currently valid for approximately six hours. The documented 30-day job expiry is a placeholder, not a retention guarantee.

Sources: [v2 specification](https://docs.comfy.org/openapi-v2.yaml), [v2 output lifetime](https://docs.comfy.org/api-reference/v2/overview.md), [SDK design](https://docs.comfy.org/development/api-development/sdks-design.md).

### Partial execution

**Yes, on v1. Not documented on v2.**

The v1 `PromptRequest` schema still declares:

> “List of node names to execute”

for `partial_execution_targets: string[]`.

ComfyUI’s own server forwards the field to `execution.validate_prompt`. The implementation selects nodes marked `OUTPUT_NODE` whose IDs occur in the supplied list. Without the list, all output nodes are candidates. Validation still checks node classes throughout the submitted graph.

Sources: [v1 schema](https://docs.comfy.org/openapi-cloud.yaml), [ComfyUI server](https://github.com/Comfy-Org/ComfyUI/blob/master/server.py), [execution validation](https://github.com/Comfy-Org/ComfyUI/blob/master/execution.py).

The v2 job submission schema exposes `workflow`, `extra_data` and `metadata`, not this field. No equivalent output selection facility was found.

**Consequence:** submitting the existing fan-out graph unchanged to v2 has no documented single-branch guarantee. A graph containing only the selected save node and its dependencies removes that dependency on v1 behavior.

Local `/home/jshlyd/etc/ai/skills/comfy-cloud/resources/workflows.json`:

| Branch | Save node |
|---|---:|
| GPT Image 2 | 21 |
| Krea 2 | 23 |
| FLUX.2 Pro | 25 |
| Seedream 5 Pro | 27 |
| Ideogram V4 | 29 |
| Seedance 2 | 437 |
| MiniMax H3 | 439 |
| FLUX 3 | 442 |

### Limits and billing

Cloud API access requires a **paid Cloud subscription**. API and web workflows use the same credit balance.

| Plan | Parallel API workflows | Maximum runtime |
|---|---:|---:|
| Standard | 1 | 30 min |
| Creator | 3 | 30 min |
| Pro | 5 | 60 min |
| Team | 25 shared | 60 min |

Queue limit: **150 workflows**, per member per workspace on Team and Enterprise. Concurrent submission is supported through the API. No general requests-per-minute limit was found.

Sources: [Cloud usage and limits](https://docs.comfy.org/development/deploy/cloud-usage.md), [Cloud API requirements](https://docs.comfy.org/development/cloud/overview.md).

A separate **Partner Node concurrency limit** applies across the account:

| Lifetime paid spend | Simultaneous Partner Node calls |
|---|---:|
| $0 | 1 |
| Above $0, below $100 | 5 |
| $100+ | 10 |
| $500+ | 20 |
| $1,000+ | 40 |

Models costing at least $5 per request receive one-quarter of that limit, rounded down, minimum one. Excess calls return `429`. Comfy explicitly says there is no volume or requests-per-time cap under this particular limit.

Source: [Partner Node concurrency](https://docs.comfy.org/tutorials/partner-nodes/concurrency-limits.md).

**Billing units:**

- Standard Cloud GPU: **0.266 credits per active RTX PRO 6000 GPU-second** in the published price table. A 60-second GPU run therefore costs approximately 15.96 credits; 300 seconds costs 79.8 credits.
- Partner Nodes: separately priced per image, generation, second, token or megapixel, depending on model.
- The published conversion reference is **211 credits per USD**. Subscription pricing and purchased credit packages determine the actual acquisition cost.
- Custom Build deployments have separate GPU and storage rates and can bill for idle warm workers. Those rates do not describe the ordinary shared Cloud runner.
- Comfy Router prices explicitly differ from Partner Node prices.

Sources: [Partner Node and GPU pricing](https://docs.comfy.org/tutorials/partner-nodes/pricing.md), [concurrency and credit conversion](https://docs.comfy.org/tutorials/partner-nodes/concurrency-limits.md), [Cloud plans](https://www.comfy.org/cloud/pricing), [deployment billing](https://docs.comfy.org/development/deploy/cloud-usage.md).

One discrepancy: the separate Comfy Cloud-node implementation hardcodes `$0.001295 × 211 ≈ 0.273245` credits/GPU-second for its price badge. This is not identical to the published standard Cloud table. The authenticated billing ledger was not checked.

Source: [Cloud-node implementation, lines 56–88](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_comfy_cloud.py#L56-L88).

## 2. Image-to-video models reachable from Comfy Cloud

### Scope and reading the tables

Comfy says the standard build includes the models and supported nodes used by its templates; additional models can be imported. The following inventory covers documented general-purpose image-to-video generation, first/last-frame generation and related reference-to-video models. Dedicated lip-sync, avatar-only, motion-transfer, editing and upscaling services are not counted as interchangeable still-animation models.

**Availability evidence:** [Cloud environment](https://docs.comfy.org/get_started/cloud.md), [official template catalogue](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/index.json), [Partner Node video catalogue](https://docs.comfy.org/tutorials/partner-nodes/video/overview.md), [retired models](https://docs.comfy.org/tutorials/partner-nodes/deprecations.md).

**Pricing source for all subsequent credit tables:** [Comfy Partner Node pricing](https://docs.comfy.org/tutorials/partner-nodes/pricing.md). Calculations use one source image, no input video, one output, published rates, no retries and no additional workflow GPU time. Prices are estimates in **Comfy credits**, not USD, unless explicitly marked `$`.

- **F** = first frame; **L** = last frame; **R** = separate reference-image or identity controls. R may require a separate generation node.
- **Y** = audio generation supported; **opt** = selectable; **—** = duration/resolution combination unavailable; **?** = not found.
- Resolution names are provider presets. They do not necessarily mean exact output pixels.
- Frame rates are only reported where documented rather than inferred from the source image, examples or input-video requirements.

### Partner models supporting both 8 and 12 seconds

| Model | Durations; resolution | FPS; audio | Frame/reference control | 8 s / 12 s at 720p |
|---|---|---|---|---:|
| [Seedance 2.0](https://docs.comfy.org/tutorials/partner-nodes/bytedance/seedance-2-0.md) | 4–15 s; 480/720/1080/4K | 24; opt | F/L; R 9 images, 3 video and 3 audio, verified assets | **364.95 / 547.43** |
| Seedance 2.0 Fast | 4–15; 480/720 | 24; opt | F/L/R | 292.03 / 438.05 |
| Seedance 2.0 Mini | 4–15; 480/720 | 24; opt | F/L/R | 182.48 / 273.72 |
| [Seedance 2.5](https://docs.comfy.org/tutorials/partner-nodes/bytedance/seedance-2-5.md) | 4–30; 480/720/1080/4K | 24; opt | F/L; R 30 images, 10 video, 10 audio | 560.88 / 839.86 |
| Seedance 2.5 Flash | 4–30; 480/720 | 24; opt | F/L; R 10 images, 5 video, 5 audio | 366.85 / 549.33 |
| [FLUX 3 Video](https://docs.comfy.org/tutorials/partner-nodes/black-forest-labs/flux-3-video.md) | 5–20 or auto; 720/1080/1440/2160 | 24; opt in node | 1–10 keyframes, automatic or timestamp placement | **410.32 / 615.48** |
| [FLUX 3 Max](https://docs.comfy.org/tutorials/partner-nodes/black-forest-labs/flux-3-max.md) | 5–20; 720/1080 | 24; opt | 1–10 keyframes, frame-index control | 410.32 / 615.48 |
| [FLUX 3.1 Video Fast](https://docs.bfl.ml/flux_3_1/flux31_video_overview.md) | 5–20; 720/1080/1440/2160 | 24; Y | F; separate R up to 8 mixed inputs | **120.68 / 181.02** promotional |
| FLUX 3.1 Video Quality | Same | 24; Y | F; separate R | 144.84 / 217.26 promotional |
| [LTX-2.5 Fast](https://docs.comfy.org/tutorials/partner-nodes/lightricks/ltx-2-5.md) | 2,3,4,5,6,8,10,12,14,16,18,20; 720/1080/1440/4K | 24/25/48/50; opt | F/L | **217.28 / 325.92** |
| [PixVerse V6](https://docs.comfy.org/tutorials/partner-nodes/pixverse/pixverse-v6.md) | 1–15; 360/540/720/1080 | ?; opt | F/L; separate Fusion/reference workflows | **73.84 / 110.76** silent; 98.48 / 147.72 audio |
| PixVerse V6 Max | 1–15; 360/540/720/1080 | ?; opt | F; distinct first/last node uses base V6 | 118.00 / 177.00 silent; 160.96 / 241.44 audio |
| [PixVerse V7](https://docs.comfy.org/tutorials/partner-nodes/pixverse/pixverse-v7.md) | 3–60, long durations beta; 480/720/1080/2K | ?; opt | F; R up to 30 images | **$0.814 / $1.220** node badge |
| [Pruna P-Video-2](https://docs.comfy.org/tutorials/partner-nodes/pruna/p-video-2.md) | 1–20 or auto; 720/1080 | 24/48; Y | F/L; optional driving audio | **60.32 / 90.48**; draft 36.24 / 54.36 |
| [Kling 3.0](https://docs.comfy.org/tutorials/partner-nodes/kling/kling-3-0.md) `kling-v3` | 3–15; 720/1080/4K | ?; opt | F/L, elements, storyboard | 141.76 / 212.64 silent; 212.72 / 319.08 audio |
| Kling 3.0 Turbo | 3–15; 720/1080 | ?; Y | F/L | 189.04 / 283.56 |
| Kling 3.0 Omni `kling-v3-omni` | 3–15; 720/1080/4K | ?; opt | F/L/R, storyboard | 141.76 / 212.64 silent; 189.04 / 283.56 audio |
| [Kling 4.0](https://docs.comfy.org/tutorials/partner-nodes/kling/kling-4-0.md) | 3–30; 720/1080/1080 HDR/4K/4K HDR | ?; Y | F/L + 8 intermediate frames; R up to 10 images | 378.96 / 568.44 |
| Kling 4.0 Flash | 3–20; 720 | ?; Y | F; separate R | 226.88 / 340.32 |
| [Wan 2.7](https://docs.comfy.org/tutorials/partner-nodes/wan/wan2-7.md) `wan2.7-i2v` | 2–15; 720/1080 | ?; Y | F/L; separate R; driving audio | 168.80 / 253.20 |
| [Wan 3.0](https://docs.comfy.org/tutorials/partner-nodes/wan/wan3-0.md) `wan3.0-video` | 2–30 or auto; 480/720/1080 | ?; Y | F/L; R up to 10 images, 5 video, 5 audio | 241.36 / 362.04 |
| Wan 3.0 Prime | Same | ?; Y | F/L/R | 337.92 / 506.88 |
| [HappyWan](https://docs.comfy.org/tutorials/partner-nodes/wan/happywan.md) | 2–45 or auto; 480/720/1080 | ?; Y | F/L; R up to 50 images, 10 video, 10 audio | 241.36 / 362.04 |
| HappyWan Prime | Same | ?; Y | F/L/R | 337.92 / 506.88 |
| [HappyHorse 1.0](https://docs.comfy.org/tutorials/partner-nodes/happyhorse/happyhorse1-0.md) | 3–15; 720/1080 | ?; ? | F; separate R | 236.32 / 354.48 |
| [HappyHorse 1.1](https://docs.comfy.org/tutorials/partner-nodes/happyhorse/happyhorse1-1.md) | 3–15; 720/1080 | ?; Y | F; R up to 9 images, identity preservation | 337.92 / 506.88 |
| [Grok Imagine Video](https://docs.comfy.org/tutorials/partner-nodes/grok/grok-video.md) | 1–15; 480/720 | ?; Y | F; separate R | 118.58 / 177.66 |
| [Grok Imagine Video 1.5](https://docs.comfy.org/tutorials/partner-nodes/grok/grok-imagine-video-1-5.md) | 1–15; 480/720/1080 | ?; Y | F; reference workflow | 340.94 / 509.90 |
| Grok Imagine Video 1.5 Lite | Same | ?; Y | F | 75.42 / 111.62 |
| [Gemini Omni Flash 1.2](https://docs.comfy.org/tutorials/partner-nodes/google/gemini-omni-flash-1-2.md) | 3–15, prompted; 360/720/1080/4K | ?; Y | F/L; up to 14 images, 3 videos | 167.76 / 251.64 |
| [Vidu Q3 Turbo](https://docs.comfy.org/tutorials/partner-nodes/vidu/vidu-q3.md) | 1–16; 720/1080 | ?; opt | F/L | 101.28 / 151.92 |
| Vidu Q3 Pro | 1–16; 720/1080/2K | ?; opt | F/L; 2K on I2V only | 253.20 / 379.80 |
| [Vidu Q4 Preview](https://docs.comfy.org/tutorials/partner-nodes/vidu/vidu-q4-preview.md) | 3–16; 540/720/1080/2K/4K | ?; opt | F; separate R up to 15 images and 3 voice references | 160.40 / 240.60 |

Supporting implementation sources, including version-specific restrictions: [ByteDance nodes](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_bytedance.py), [ByteDance reference limits](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/apis/bytedance.py), [BFL](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_bfl.py), [LTX](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_ltxv.py#L230-L310), [PixVerse](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_pixverse.py), [Pruna](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_pruna.py), [Kling](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_kling.py), [Wan/HappyHorse](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_wan.py), [Grok](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_grok.py), [Gemini](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_gemini.py), [Vidu](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_vidu.py).

#### Important qualifications

- **LTX-2.5 Fast:** beyond 10 seconds, only 720p or 1080p and 24/25 fps. Its 720p landscape preset is explicitly `1280x720`. [Node source](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_ltxv.py#L257-L306)
- **FLUX 3.1:** 16:9 at 720p is **1280×704**, not 1280×720. The promotional amounts above are half the standard rate through 2026-12-23 00:00 UTC, then three-quarters until 2027-01-06. Standard Fast costs 241.36 / 362.04 credits; Quality costs 289.68 / 434.52. [BFL resolution table](https://docs.bfl.ml/flux_3_1/flux31_video_overview.md) · [Comfy pricing](https://docs.comfy.org/tutorials/partner-nodes/pricing.md)
- **Pruna P-Video-2:** its documented 16:9 720p dimensions are also **1280×704**. A supplied audio track can determine the duration instead of the duration field. [Node source](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_pruna.py#L90-L117)
- **PixVerse V6:** the node explicitly identifies 16:9 720p as **1280×720**. [Node source](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_pixverse.py#L615-L625)
- **Grok 1.5:** xAI’s own API now supports a pinned last frame, but the inspected Comfy `GrokVideoNode` exposes an `image` input rather than that field. Provider capability is not necessarily Comfy capability. [xAI](https://docs.x.ai/developers/model-capabilities/video/generation) · [Comfy node](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_grok.py)
- **Gemini Omni:** duration is described in the prompt rather than controlled by the usual integer duration input. Exact resulting runtime is not guaranteed by the inspected documentation. [Omni 1.2](https://docs.comfy.org/tutorials/partner-nodes/google/gemini-omni-flash-1-2.md)

#### Seedance identifiers and calculation

| Display name | Backend model identifier |
|---|---|
| Seedance 2.0 | `dreamina-seedance-2-0-260128` |
| Seedance 2.0 Fast | `dreamina-seedance-2-0-fast-260128` |
| Seedance 2.0 Mini | `dreamina-seedance-2-0-mini` |
| Seedance 2.5 | `dreamina-seedance-2-5-260628` |
| Seedance 2.5 Flash | `dreamina-seedance-2-5-flash-261115` |

[Comfy ByteDance model map](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_bytedance.py#L143-L159).

For Seedance 2.0, Comfy publishes an estimated token formula of `duration × width × height × fps ÷ 1024`. With a 1280×720 still and 24 fps:

- 8 s: 172,800 tokens.
- 12 s: 259,200 tokens.
- Standard 720p without reference video: 2.112 credits per 1,000 tokens.

Seedance 2.5 includes one extra frame in the estimate. Reference video changes both the rate and billed duration. The provider’s returned token usage is authoritative.

The 2.0 first/last node can resize an ordinary image to a selected supported ratio. Version 2.5 uses adaptive ratio for this operation, preserving the input’s proportions. [Pricing calculation](https://docs.comfy.org/tutorials/partner-nodes/pricing.md) · [Frame processing](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_bytedance.py#L2838-L2898).

### Models with duration or resolution restrictions

| Model | Supported operation | 8 s / 12 s at 720p |
|---|---|---:|
| [Veo 3.1 Lite](https://docs.comfy.org/tutorials/partner-nodes/veo/veo-3-1.md) | 4/6/8 s; 720/1080; 24 fps; F/L, optional audio | 50.64 silent or 84.40 audio / — |
| Veo 3.1 Fast | 4/6/8 s; adds 4K; F/L, optional audio | 135.04 or 168.80 / — |
| Veo 3.1 Generate | 4/6/8 s; 720/1080/4K; F/L, optional audio | 337.60 or 675.20 / — |
| [LTX-2.5 Pro](https://docs.comfy.org/tutorials/partner-nodes/lightricks/ltx-2-5.md) | 2,3,4,5,6,8,10; 720/1080; 24/25/50 fps; F/L, optional audio | 289.68 / — |
| [Gemini Omni Flash 1.1](https://docs.comfy.org/tutorials/partner-nodes/google/gemini-omni-flash.md) | 3–10 s prompted; 360/720/1080/4K; F/L/R, audio | 244.56 / — |
| [Kling Video O1](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_kling.py) | 3–10 with suitable end/reference inputs; ordinary single-image mode restricted to 5/10; no audio | 141.76 with qualifying inputs / — |
| Kling 2.5 Turbo, 2.6 | 5/10; 2.5 supports F/L; 2.6 optional audio | — / — |
| [Kling 4.5 Preview](https://docs.comfy.org/tutorials/partner-nodes/kling/kling-4-5-preview.md) | 3–45; 480 draft / 1080 final, F/L, native audio | No native 720p |
| [Vidu Q2 Pro Fast / Pro / Turbo](https://docs.comfy.org/tutorials/partner-nodes/vidu/vidu-q2.md) | F 1–10; F/L 2–8; 720/1080; separate R and multiframe | 23.21 / 89.68 / 73.85 respectively at 8 s; no 12 s |
| Vidu Q1 | 5 s; 1080 only; F/L and reference variants | — / — |
| [PixVerse v3.5](https://docs.comfy.org/tutorials/partner-nodes/pixverse/pixverse-video.md) | 5/8; 360/540/720, 1080 at 5 only; F/L via transition | 362.08 / — |
| [Runway Gen-4 Turbo](https://docs.comfy.org/tutorials/partner-nodes/runway/video-generation.md) | 5/10; includes 1280×720; F | — / — |
| [Luma Ray 3.2](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_luma.py) | I2V 5; keyframes 5/10; 360/540/720/1080; F/L | — / — |
| [Wan 2.5 Preview / 2.6](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_wan.py) | 2.5: 5/10, 480/720/1080; 2.6: 5/10/15, 720/1080; F, optional audio | — / — |
| [MiniMax H3 API](https://docs.comfy.org/tutorials/partner-nodes/minimax/minimax-h3.md) | 4–15 by schema; 768p/2K; native stereo audio; F/L/R | No native 720p; 768p costs 217.28 / 325.92 |
| MiniMax H3 Max / Max Turbo | 5–15; 480/768; F/L, Max also R | At 768p: Max 193.12 / 289.68; Turbo 96.56 / 144.84 |
| [MiniMax Hailuo 02](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_minimax.py) | 6/10; 768/1080; F | — / — |
| MiniMax I2V-01 / Director / Live | Legacy single-image variants; 90.73 credits/run; duration/FPS not found in inspected node | Not established |
| [Pika H3 Flex](https://docs.comfy.org/tutorials/partner-nodes/pika/pika-h3-flex.md) | 5–15; 480/768/1080/2K/4K; F/L/R, audio; frame-grid rounding | No native 720p; 768p 48.24 / 72.36 |
| Pruna P-Video-2 Pro Reference | 5–14; 480/768/1080/2K/4K; F/L and up to 9 images | No native 720p |
| [MAGI-2](https://docs.comfy.org/tutorials/partner-nodes/sandbase/magi-2.md) | 4–30; 1080 only; F/L/R and audio | No native 720p; 1080p 193.12 / 289.68 |

Additional sources: [Google Veo specification](https://cloud.google.com/vertex-ai/generative-ai/docs/models/veo/3-1-generate), [Veo node](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_veo2.py), [Runway dimensions](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/apis/runway.py), [Alibaba I2V](https://www.alibabacloud.com/help/en/model-studio/image-to-video-api-reference), [Pika node](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_pika.py), [price table](https://docs.comfy.org/tutorials/partner-nodes/pricing.md).

**Legacy Seedance 1.0:** `seedance-1-0-pro-250528` and `seedance-1-0-pro-fast-251015` remain listed in deprecated nodes. The schema accepts 3–12 seconds at 480/720/1080, without audio generation for these versions. The published 720p estimates scaled to 8 / 12 seconds are 86.09–94.53 / 129.13–141.79 credits for Pro and 35.45–38.82 / 53.17–58.24 for Fast. Actual endpoint acceptance was not verified. [Node source](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_bytedance.py) · [Pricing](https://docs.comfy.org/tutorials/partner-nodes/pricing.md).

**Do not count retired models:** Sora API, Veo 2 and 3.0, Seedance 1.5 Pro, older LTX-2 Partner Nodes, older Kling models, Luma’s legacy nodes, Moonvalley and Runway Gen-3 Turbo have retirement notices. [Comfy retirements](https://docs.comfy.org/tutorials/partner-nodes/deprecations.md) · [OpenAI Sora discontinuation](https://openai.com/policies/creating-images-and-videos-in-line-with-our-policies/).

### Open-weight workflows

These consume GPU time rather than carrying a fixed charge per second of generated footage. A fixed price for an 8- or 12-second clip cannot be calculated from the published GPU rate without the GPU runtime of the particular graph.

| Model | Documented capabilities | 8 s / 12 s implications |
|---|---|---|
| [MiniMax H3](https://docs.comfy.org/tutorials/video/minimax/minimax-h3.md) | FL2VA and Ref2VA; 24 fps, 32 kHz stereo; F/L, identity references, multiframe guides; default short side 768, dimensions in steps of 32 | Both within normal duration range; frame grid requires checking exact runtime |
| [FastVideo FastH3](https://docs.comfy.org/tutorials/video/minimax/minimax-h3-fastvideo.md) | Distilled H3 workflows; 8 steps, generated audio, F/L and references; same 17-frame grid | Same duration qualification |
| [Pika H3 Flex adapters](https://docs.comfy.org/tutorials/video/pika/pika-h3-flex.md) | Six-step generation; 1344×768 example; 24 fps; F/L or 9 image + 3 video + 3 audio references, maximum 12 files | Same H3 frame-grid qualification |
| [LTX-2.5](https://docs.comfy.org/tutorials/video/ltx/ltx-2-5.md) | 22B distilled; F/L; synchronized audio, native high-resolution HDR, up to 50 fps; separate [DFR](https://docs.comfy.org/tutorials/video/ltx/ltx-2-5-dfr.md) workflows | Template exposes duration × fps + 1; both configurable, exact output requires verification |
| [LTX-2.3](https://docs.comfy.org/tutorials/video/ltx/ltx-2-3.md) | I2V, F/L, image-plus-audio, reference ID-LoRA; native audio | Duration-based template; frame grid and final encoding control runtime |
| [LTX-2](https://docs.comfy.org/tutorials/video/ltx/ltx-2.md) | I2V and keyframe interpolation, spatial and temporal upscale, audio | Configurable frame count; no fixed 8/12-second guarantee found |
| [Wan 2.2 I2V-A14B](https://github.com/Wan-Video/Wan2.2) | 480/720; official default 16 fps; F, separate F/L workflow; no native audio path in the inspected template | 4n+1 frame count; longer generation configurable, no verified native-duration guarantee |
| Wan 2.2 TI2V-5B | 720p, 24 fps; F; separate speech-to-video model | 4n+1 frame count; same qualification |
| [Wan 2.1 I2V-14B](https://docs.comfy.org/tutorials/video/wan/wan-video.md) / [FLF2V](https://docs.comfy.org/tutorials/video/wan/wan-flf.md) / VACE | 480/720; 16 fps configuration; I2V, first/last and reference workflows | Configurable frame counts; exact 8/12 beyond default examples unverified |
| [HunyuanVideo 1.5](https://github.com/Tencent-Hunyuan/HunyuanVideo-1.5) | 480/720, 1080 upscale; 24 fps examples, 121-frame default; F | Comfy documents 5–10 s. 8 within that range; 12 not documented |
| [Kandinsky 5.0 I2V Lite](https://docs.comfy.org/tutorials/video/kandinsky/kandinsky-5.md) | 5 s I2V; template 768×512, 121 frames at 24 fps | Neither documented |
| [FastPAN2](https://docs.comfy.org/tutorials/video/pan2/fastpan2.md) | Up to 20 s, 24 fps, template 1248×704, image-conditioned simulation | Both configurable, not native 1280×720 |
| [Cosmos Predict2 Video2World](https://docs.comfy.org/tutorials/video/cosmos/cosmos-predict2-video2world.md) | 2B, 480p/16 fps example | Neither exact 720p combination verified |
| Capybara v0.1, Wan-Move 480p and Causal Forcing I2V | Additional official templates. Capybara example 24 fps; Wan-Move 16 fps; Causal Forcing template caps length at 81 frames/16 fps | Exact 8/12 720p support not established |

Additional primary sources: [MiniMax model card](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/README.md), [Wan frame count](https://github.com/Wan-Video/Wan2.2/blob/main/generate.py), [A14B defaults](https://github.com/Wan-Video/Wan2.2/blob/main/wan/configs/shared_config.py), [5B defaults](https://github.com/Wan-Video/Wan2.2/blob/main/wan/configs/wan_ti2v_5B.py), [Wan 2.1 defaults](https://github.com/Wan-Video/Wan2.1/blob/main/wan/configs/shared_config.py), [LTX latent definition](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_lt.py), [Comfy template files](https://github.com/Comfy-Org/workflow_templates/tree/main/templates).

The official template files inspected include `video_ltx2_3_i2v.json`, `video_ltx2_5_i2v.json`, `video_minimax_h3_i2v.json`, `video_kandinsky5_i2v.json`, `video_fastpan2.json`, `video_capybara_v0_1_image_to_video.json`, `video_causal_forcing_i2v.json` and `video_wan2_2_14B_i2v.json`.

### Findings specific to the three existing branches

Local source: `/home/jshlyd/etc/ai/skills/comfy-cloud/resources/video_fanout.json`.

| Branch | Actual graph |
|---|---|
| Seedance 2 | Node `436`, `ByteDance2FirstLastFrameNode`, **model `Seedance 2.0`**, 720p, 16:9, audio false, direct `first_frame`. Its display title mentions 2.5, but that is not the selected model. |
| MiniMax H3 | Open-weight `minimax_h3_fl2va_pruned_int8_convrot.safetensors`, 20 sampler steps, separate video/audio VAEs, `CreateVideo` at 24 fps. Not the MiniMax H3 Partner API. |
| FLUX 3 | `Flux3ImageToVideoNode`, 720p, automatic aspect ratio, audio true, one `keyframes.image_0` input. |

**H3 dimensions.** The local `ResolutionSelector` has 16:9, one megapixel, multiple 32. Comfy calculates from `1024²` pixels, then rounds each axis independently to the nearest multiple:

`round(axis × sqrt(1024²/144) / 32) × 32`

Local arithmetic check returned `[1376, 768]`. Source: [ResolutionSelector implementation](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_resolution.py#L78-L86).

**H3 runtime.** The local math expression rounds up to the `17k+5` frame grid.

| Requested | Actual calculated frames | At 24 fps |
|---|---:|---:|
| 8 s | 192 | 8.00 s |
| 12 s | 294 | 12.25 s |

Local calculation output: `8 192 8.0`, `12 294 12.25`. The provider describes 4–15-second generation; Comfy describes approximately 5–15 seconds as its trained range. [H3 timing specification](https://docs.comfy.org/tutorials/video/minimax/minimax-h3.md).

The runner’s `prepare_workflow` only rejects non-positive/non-integer durations (`comfy_cloud.py:75–80`). It does not enforce each model’s actual duration range. Its `--dry-run` does not detect these timing and canvas discrepancies.

## 3. Image models

All credit prices below come from the [Partner Node price table](https://docs.comfy.org/tutorials/partner-nodes/pricing.md), with additional USD estimates from the cited node implementations. Sizes are native choices or documented presets, not promises of exact typography.

### The five existing image branches

| Model | Sizes and references | Documented text capability | Price per image |
|---|---|---|---|
| [OpenAI GPT Image 2](https://docs.comfy.org/tutorials/partner-nodes/openai/gpt-image-2.md) | Square, portrait, landscape including 2048×1152 and 3840×2160; custom dimensions; up to 16 reference images, editing and masks | Dense text and UI; OpenAI still warns about exact placement and clarity | Token-based: 2,025.6 input / 7,600 image-output credits per million tokens. Node badge estimates $0.0057 low, $0.0509 medium, $0.2034 high at 2048×1152, before references |
| [Krea 2](https://docs.comfy.org/tutorials/partner-nodes/krea/krea-2-t2i.md) Medium Turbo / Medium / Large | 1K, including square and 16:9; up to 10 style references or moodboard | Specific title accuracy not found. Style references are not documented identity locks | 3.17 / 6.33 / 12.66. With style references 3.69 / 7.39 / 13.72 |
| [FLUX.2 Pro / Max](https://docs.bfl.ml/flux_2/flux2_overview.md) | 256–2048 per axis, step 32 in Comfy; up to 8 references; identity-preserving composition | Comfy documents legible multilingual and UI text for the FLUX.2 family | Pro 6.33 + 3.17 per extra output MP or input MP; Max 14.77 + 6.33 per extra/input MP |
| [Seedream 5.0 Pro](https://docs.comfy.org/tutorials/partner-nodes/bytedance/seedream-5-pro.md) | 1K/1.5K/2K; identity-preserving editing; tutorial says 14 references but current node caps Pro at **10** | Typography and spatial instructions explicitly supported | 9.50 up to 2.61 MP, 18.99 above |
| [Ideogram V4](https://docs.comfy.org/tutorials/partner-nodes/ideogram/ideogram-v4.md) | Preset canvases including 2048×2048 and 2560×1440. Current Partner Node has no character-image input | Explicitly marketed for literal text and poster compositions | Turbo 9.05; Default 18.10; Quality 30.17 |

Sources: [OpenAI node and size/price tables](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_openai.py#L416-L706), [OpenAI limitations](https://developers.openai.com/api/docs/guides/image-generation/), [Krea node](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_krea.py), [FLUX.2 dimensions](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_bfl.py#L754-L788), [Seedream legacy schema](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_bytedance.py#L1115-L1222), [Ideogram implementation](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_ideogram.py).

**Existing graph limitation:** local `resources/image_fanout.json` connects only a shared text prompt. None of its five branches receives a character reference image. The current Codex still workflow does receive references; the two implementations are not equivalent.

Local `jq` inspection of the image graph:

| Node | Selection made by graph |
|---|---|
| 20 | `gpt-image-2`, low quality, 2048×1152 |
| 22 | `Krea 2 Medium`, 1K, 16:9 |
| 24 | `Flux.2 [pro]`, 1312×736 |
| 26 | `seedream 5.0 pro`, 1312×736 preset, legacy `ByteDanceSeedreamNodeV2` |
| 28 | `IdeogramV4`, 2560×1440, Default |

The current source flags `ByteDanceSeedreamNodeV2` deprecated and registers V3. GPT Image’s current V2 implementation remains present; the earlier `OpenAIGPTImage1` implementation is the deprecated one.

### Other current Partner Node models

| Model | Size; image consistency and text features | Price |
|---|---|---:|
| [GPT Image 2.5 Flare / Sunburst](https://docs.comfy.org/tutorials/partner-nodes/openai/gpt-image-2-5.md) | Square/portrait/landscape, custom up to 4K-class presets; 16 references, masks, dense editorial typography | Token-based per million: 1,508.65 text input, 2,413.84 image input, 9,051.9 image output |
| [GPT Image 2.6 Flare / Sunburst](https://docs.comfy.org/tutorials/partner-nodes/openai/gpt-image-2-6.md) | Up to 3840×2160 presets, custom sizes, 16 references, annotations and masks; dense poster layouts | 1024² low/medium/high/xhigh/max: 7.45/13.12/15.89/28.25/63.57; each reference +2.47–3.71 |
| [FLUX 3 Image](https://docs.comfy.org/tutorials/partner-nodes/black-forest-labs/flux-3-image.md) | 0.75K/1K/1.5K/2K/4K, 10 references, bounding-box layouts, multilingual titles | 12.37/14.48/21.12/30.17/183.15 |
| [FLUX 3.1 Image](https://docs.bfl.ml/flux_3_1/flux31_image_overview.md) | 1–4K, 10 references or 9 with mask; match source size; layout and edit controls | Fast 4.53–33.19; Quality 9.05–84.48; references included |
| [FLUX 1.1 Pro Ultra / FLUX.1 Kontext Pro / Max](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_bfl.py) | Ultra generation; Kontext image editing and identity-oriented reference workflows | 12.66 / 8.44 / 16.88 |
| [Seedream 5.5](https://docs.comfy.org/tutorials/partner-nodes/bytedance/seedream-5-5.md) | 1K–4K; 10 reference images; captions, labels and headlines | 6.03/10.56/23.84 by tier; +2.41 per reference |
| [Seedream 5.0 Flash](https://docs.comfy.org/tutorials/partner-nodes/bytedance/seedream-5-flash.md) | 1K–2K, 10 references; captions and layout text | 5.43 base, +0.63 per additional image under published billing rule |
| [Seedream 5.0 Lite](https://docs.comfy.org/tutorials/partner-nodes/bytedance/seedream-5-lite.md) / 4.5 / 4.0 | Size presets vary; current schema allows 14 references for Lite, 10 for 4.5/4.0 | 7.39 / 8.44 / 6.33 |
| [Krea 3](https://docs.comfy.org/tutorials/partner-nodes/krea/krea-3.md) | 1K/2K, 8 specifically addressed references | 1K Fast/High 9.05/15.09; 2K Fast/High/Ultra 18.10/24.14/78.45; references extra |
| [Ideogram 4.5](https://docs.comfy.org/tutorials/partner-nodes/ideogram/ideogram-4-5.md) | 1K/2K including 1280×720; edits combine up to five source images; custom edit sizes | Very low/low/medium/high 2.41/9.05/18.10/60.35 |
| [Ideogram 4.6](https://docs.comfy.org/tutorials/partner-nodes/ideogram/ideogram-4-6.md) | Native up to 4096²; multi-image editing and typography | 1K/2K 2.41–30.17; 4K 18.10–60.35 for text generation; editing up to 181.04 |
| [Ideogram V3](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_ideogram.py#L269-L380) | Many presets including 1024² and 1280×704; dedicated `character_image` and `character_mask` | Node badge $0.0429–0.1287; character reference $0.143–0.286 |
| [Ideogram & Pruna P-Image](https://docs.comfy.org/tutorials/partner-nodes/ideogram/ideogram-p-image.md) | 1K/2K; fast text-to-image | 0.91–4.53 / 1.81–9.05 |
| [Nano Banana](https://ai.google.dev/gemini-api/docs/image-generation) `gemini-2.5-flash-image` | 1K-class, multiple aspect ratios, references | Approximately $0.039/image, token-billed |
| [Nano Banana Pro](https://docs.comfy.org/tutorials/partner-nodes/google/nano-banana-pro.md) `gemini-3-pro-image` | 1K/2K/4K, 14 references, typography | Node estimates $0.1608/$0.1608/$0.288 |
| [Nano Banana 2](https://docs.comfy.org/tutorials/partner-nodes/google/nano-banana-2.md) `gemini-3.1-flash-image` | 1K/2K/4K in current Comfy node; up to five consistent characters, 14 objects; text and translation | Approximately $0.0835/$0.1217/$0.1848 |
| [Nano Banana 2 Lite](https://docs.comfy.org/tutorials/partner-nodes/google/nano-banana-2-lite.md) | 1K, reference-capable node; in-image text | Approximately $0.0408 |
| [Nano Banana 2.1](https://docs.comfy.org/tutorials/partner-nodes/google/nano-banana-2-1.md) | 1K/2K/4K, up to 14 references | Approximately $0.048/$0.072/$0.162 before reasoning |
| [Nano Banana 3](https://docs.comfy.org/tutorials/partner-nodes/google/nano-banana-3.md) | 1K/2K/4K/8K and custom; 14 references, edits and text | Minimum reasoning 10.14/15.21/34.22/102.65; higher reasoning extra |
| [MiniMax H3 Image / Highspeed](https://platform.minimax.io/docs/guides/image-generation.md) | 2K/4K; 1–16 references | Standard 5.32–8.17 / 19.41–22.26; Highspeed 10.02–12.86 / 38.20–41.04, text-only estimates |
| [Qwen Image 3.0 / Pro](https://docs.comfy.org/tutorials/partner-nodes/qwen/qwen-image-3-0-pro.md) | 1K/2K; edits up to 3 images; documented small text across 12 languages | 9.05; Pro 12.07/22.63; editing +0.91/input |
| [Kling Image 4.0](https://docs.comfy.org/tutorials/partner-nodes/kling/kling-image-4-0.md) | 2K/4K/8K; up to ten images; face and framing preservation | 19.01/28.36/47.37; +0.91/reference |
| [Kling Image 3.0 / Omni / O1](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_kling.py#L1370-L1466) | 1K/2K; Omni supports 4K; Omni/O1 accept up to ten references | 5.91; 4K 11.82 |
| [Grok Imagine Image / 2.0](https://docs.comfy.org/tutorials/partner-nodes/grok/grok-image-2-0.md) | 2.0 1K/2K, 1–3 edit references | Original 4.22; 2.0 8.44–16.88 plus edit inputs |
| [Luma Uni-1 / Uni-1 Max](https://docs.comfy.org/tutorials/partner-nodes/luma/luma-uni-1.md) | 9 creation references, 8 edit references with defined roles; readable text claimed; exact pixel sizes not found | 8.52 / 21.10; edits 9.16 / 21.73; +0.63/reference |
| [Meta Muse Image 1.0](https://docs.comfy.org/tutorials/partner-nodes/meta/muse-image.md) | Approximately 2.5 MP, 14 ratios including square and wide; 1–10 edit references | 3.017 |
| [Tencent HY Image 3.5 Preview](https://docs.comfy.org/tutorials/partner-nodes/tencent/hy-image-3-5.md) | 1K/2K/4K and custom, five edit references; 4K via upscale | 7.24 or 9.66 |
| [Recraft V4 / V4.1](https://docs.comfy.org/tutorials/partner-nodes/recraft/recraft-v4.md) | Raster/vector, Pro up to 2048²; reusable style from 1–10 images; short and medium text | V4 12.07, Pro 75.43; V4.1 Flash 2.11, standard 10.56, Pro 63.36 |
| [Runway Gen-4 Image](https://docs.comfy.org/tutorials/partner-nodes/runway/image-generation.md) | 1024², 1920×1080 and other presets; reference image | 24.14 |
| [Bria FIBO 2.0](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_bria.py) | 1 MP/4 MP; generation and editing | 12.07 |
| [Wan 2.5 T2I / I2I Preview](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_wan.py) | Text node dimensions 768–1440 per axis; separate image-edit node | 6.33 |
| [Quiver Arrow 2 / Arrow 2 Telos](https://docs.comfy.org/tutorials/partner-nodes/pricing.md) | SVG generation and image-to-SVG rather than fixed raster output | Token-billed; input/output per million 1,206.92/6,034.6 and 1,810.38/9,051.9 |

Additional sources: [Gemini node estimates](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_gemini.py), [OpenAI pricing and references](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_openai.py), [Runway dimensions](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/apis/runway.py), [BFL’s own typography guide](https://docs.bfl.ml/guides/prompting_unified_style.md), [Google’s image generation documentation](https://ai.google.dev/gemini-api/docs/image-generation).

**Retirement warning:** `gpt-image-1`, `gpt-image-1.5`, DALL·E 2/3, Imagen 3, Luma Photon, Seedream 3 and Reve are not current choices. Grok’s old Quality and Pro labels can remain selectable while billing against a replacement. [Comfy deprecations](https://docs.comfy.org/tutorials/partner-nodes/deprecations.md) · [Pricing](https://docs.comfy.org/tutorials/partner-nodes/pricing.md).

### Open-weight image workflows

Again, per-image cost depends on measured GPU runtime. The official template catalogue contains the following additional relevant models.

| Model | Sizes, consistency, typography |
|---|---|
| [Qwen-Image-2.1 / Turbo](https://huggingface.co/Qwen/Qwen-Image-2.1) | Native up to 2048²; provider documents 10 references, identity preservation and improved typography. [Comfy tutorial](https://docs.comfy.org/tutorials/image/qwen/qwen-image-2-1.md) describes 16 slots; provider-supported limit is not identical to exposed slots. |
| [Qwen-Image-Edit-2511](https://huggingface.co/Qwen/Qwen-Image-Edit-2511) | Specifically documents improved character consistency and preserving identity through edits. |
| [Qwen-Image](https://docs.comfy.org/tutorials/image/qwen/qwen-image.md), [2512](https://docs.comfy.org/tutorials/image/qwen/qwen-image-2512.md) | Multilingual text generation, improved text layout; 2512 presets include 1328² and 1664×928. |
| [FLUX.2 Dev](https://docs.comfy.org/tutorials/flux/flux-2-dev.md) / [Klein 4B and 9B](https://docs.comfy.org/tutorials/flux/flux-2-klein.md) | Up to 4 MP for Dev, multi-reference editing, multilingual text; Klein base and distilled templates. |
| [FLUX 3 Image Klein](https://docs.comfy.org/tutorials/flux/flux-3-klein.md) | Full and distilled checkpoints; multi-reference instruction editing; adjustable dimensions. |
| [FLUX.1 Kontext Dev](https://docs.comfy.org/tutorials/flux/flux-1-kontext-dev.md), FLUX.1 Dev/Schnell/Krea Dev | Kontext documents character consistency across scenes; additional text-to-image and reference templates. |
| [Ideogram 4.0](https://docs.comfy.org/tutorials/image/ideogram/ideogram-v4.md) / [4.6 Dev](https://docs.comfy.org/tutorials/image/ideogram/ideogram-4-6.md) | Typography and design composition; 4.6 provides multi-reference editing and configurable megapixel canvases. |
| [Krea 2 RAW / Turbo](https://docs.comfy.org/tutorials/image/krea/krea-2.md) | RAW up to 1024 per side; Turbo 1024–2048; style-reference and style-LoRA workflows. |
| [MiniMax H3 Image](https://docs.comfy.org/tutorials/image/minimax/minimax-h3-image.md), [Pruna P-H3-Image](https://docs.comfy.org/tutorials/image/pruna/p-h3-image.md) | H3 image template starts at 4096², edit and character-swap workflows; P-H3 template 4 MP. |
| [Z-Image / Turbo](https://github.com/Tongyi-MAI/Z-Image) | 1024² example; provider documents accurate English/Chinese text rendering. |
| [HiDream-O1](https://docs.comfy.org/tutorials/image/hidream/hidream-o1.md), [I1](https://docs.comfy.org/tutorials/image/hidream/hidream-i1.md), [E1](https://docs.comfy.org/tutorials/image/hidream/hidream-e1.md) | O1 up to 2048² with reference images; E1 editing at 768². |
| [OmniGen2](https://docs.comfy.org/tutorials/image/omnigen/omnigen2.md) | 1024² example, natural-language editing and text rendering. |
| [ERNIE-Image](https://docs.comfy.org/tutorials/image/ernie-image/ernie-image.md), [Ovis-Image](https://docs.comfy.org/tutorials/image/ovis/ovis-image.md), [MOSS-Image](https://docs.comfy.org/tutorials/image/moss-image/moss-image.md), [Ming-Image-0.1 Design](https://docs.comfy.org/tutorials/image/ming-image/ming-image-0-1-design.md) | Explicitly documented typography or dense text capabilities; MOSS and Ming also have edit templates. |
| [Mage-Flow](https://docs.comfy.org/tutorials/image/mage-flow/mage-flow.md), [Boogu-Image-0.1](https://docs.comfy.org/tutorials/image/boogu/boogu-image-0.1.md), [Lens](https://docs.comfy.org/tutorials/image/lens/lens.md), [PixelDiT](https://docs.comfy.org/tutorials/image/pixeldit/pixeldit.md), [Chroma](https://docs.comfy.org/tutorials/image/chroma/chroma1.md), [Anima](https://docs.comfy.org/tutorials/image/anima/anima.md) | Mage-Flow 512–2048 per side and editing; Boogu generation/editing; Lens mixed aspect ratios; PixelDiT and Chroma 1024-class examples. Anima explicitly lists weak text rendering. |
| SD1.5, [SDXL](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0), FIBO 2.0, SenseNova U1.6, LongCat, NewBie, FireRed Image Edit 1.1, JoyAI Image Edit, Capybara v0.1 | Further templates in the [official catalogue](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/index.json). Full size/reference matrices not established. |

OpenAI itself cautions:

> “Although significantly improved, the model can still struggle with precise text placement and clarity.”

It separately acknowledges recurring-character consistency problems across generations. No provider guarantee of verbatim episode-title reproduction was found. [OpenAI image guide](https://developers.openai.com/api/docs/guides/image-generation/).

### Cover and thumbnail dimensions

The local show instructions in `yelling-at-robots/references/stills.md:64,80` specify a final 1000×1000 square and a thumbnail JPEG below 2,000,000 bytes.

Apple’s [Show Cover requirements](https://podcasters.apple.com/support/5514-show-cover-template) specify 3000×3000, accepting 1400×1400 through 3000×3000 via RSS. Its [Episode Art requirements](https://podcasters.apple.com/support/5516-episode-art-template) specify the same size range and advise avoiding logos or text because the player displays the episode title separately.

These are separate deliverables from 1280×720 video frames.

## 4. Real people and public figures

### Interpretation of the evidence

Three questions must remain separate:

1. Does a provider prohibit a particular use?
2. Does a model automatically reject a request?
3. Does a publishing platform require disclosure or permission?

The absence of a prohibition in the retrieved text is **not permission**. Commercial model rights do not establish rights to use someone's likeness.

Comfy’s [provider table](https://docs.comfy.org/tutorials/partner-nodes/model-providers.md) confirms commercial Cloud licensing for numerous providers, including MiniMax, BFL, ByteDance, Google, Kling, Lightricks and Vidu. This table does not grant public-figure rights.

### Comfy-wide rules

Comfy’s [Terms of Service, §3](https://www.comfy.org/terms-of-service) prohibit:

> “any Customer Data that infringes or misappropriates the intellectual property rights, privacy rights, or publicity rights of any third party”

and:

> “any content or information that is intentionally deceptive or misleading, including without limitation synthetic media designed to impersonate a real individual without their consent”

and content reasonably expected to cause harm.

An express satire or public-figure exception was **not found**. These conditions apply to use of the managed product regardless of the graph selected.

### Provider policies

The following quotations apply at the provider or license level indicated. Where a sentence is part of a longer enumerated restriction, the relevant clause is quoted verbatim.

| Provider and models covered | Published rule | Satire / automatic enforcement |
|---|---|---|
| **ByteDance / BytePlus — Seedance and Seedream** | [Acceptable Use Policy](https://docs.byteplus.com/en/legal/docs/acceptable-use-policy): “depict any person’s voice or likeness without appropriate consent or rights” is prohibited. [Portrait usage rules](https://docs.byteplus.com/en/docs/ModelArk/copyright_and_portrait_feature_usage_rules): “You must not use voice materials to create deepfakes or otherwise generate misleading content involving public figures.” | No explicit satire exception found. Seedance has specific automatic restrictions below. |
| **MiniMax — H3 video and H3 Image open weights, including related adapters** | [H3 license](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) and [H3 Image license](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE): “Use to impersonate another person without that person’s consent, authorization, or lawful right to do so;” | No express public-figure or parody exception found. Automatic celebrity blocking not found. |
| **MiniMax hosted API — H3, Hailuo, I2V-01, H3 Image** | [API terms](https://platform.minimax.io/docs/guides/terms-of-service.md): “If Client Data includes personal information, you guarantee that you have obtained the consent of data subjects and have the right to transmit their personal information to us for data processing.” | Specific public-figure satire statement not found. |
| **Black Forest Labs — FLUX image and video families** | [Usage Policy](https://bfl.ai/legal/usage-policy) prohibits use to “realistically depict a real person in a sexual, intimate, degrading, defamatory, fraudulent, misleading, or otherwise abusive manner without their verified, documented, and informed consent.” [Terms](https://bfl.ai/legal/terms-of-service) separately prohibit impersonating a person without authorization. | No express satire exception found. The stated restriction on degrading or defamatory depictions is relevant even when the intent is comedy. |
| **fal — FLUX 3 Max and MiniMax H3 Max hosting** | [Acceptable Use Policy](https://fal.ai/legal/acceptable-use-policy): “Identity theft, impersonation, or deepfakes, including using another person's name, image, voice, or other likeness without their consent to impersonate them in any commercial, profane, defamatory, illegal, or otherwise harmful manner.” | No express parody exception found. The underlying Comfy [BFL](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_bfl.py) and [MiniMax](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api_nodes/nodes_minimax.py) nodes identify fal routes. |
| **Google — Veo, Gemini Omni, Nano Banana families** | [Generative AI Prohibited Use Policy](https://policies.google.com/terms/generative-ai/use-policy?hl=en) prohibits “Impersonating an individual (living or dead) without explicit disclosure, in order to deceive.” | No general public-figure satire allowance found. Veo’s automatic restriction is documented separately below. |
| **Kling — image and video families** | [Terms of Service](https://app.klingai.com/global/docs/user-policy) prohibit users from “impersonate any person or entity, or falsely state or otherwise misrepresent you or your affiliation with any person or entity”. | Specific named-public-figure or satire exception not found. |
| **Lightricks — LTX-2.x open weights** | [Model license FAQ](https://ltx.io/model/license): prohibited uses include “to create deepfakes or impersonate people without consent, to harass or defame people”. Also: “You also may not present generated content without clearly disclosing that it is machine generated.” | No satire exception found. Separate hosted API public-figure terms not confirmed. |
| **PixVerse — V3.5/V6/V6 Max/V7** | [Terms](https://pixverse.ai/en/terms-of-service): “Public figures or third-party IP: If your content includes recognizable real people, celebrities, brands, characters, or other protected elements, you must ensure you have obtained the necessary permissions before sharing externally.” [Platform terms](https://pixverse.ai/en/pixverse-platform-terms-of-service) also prohibit infringement of portrait and reputation rights. | No satire exception found. |
| **Pruna — P-Video-2, Pro, P-Image** | [API terms](https://docs.api.pruna.ai/terms) prohibit “impersonate individuals without authorization” and, where required, publishing synthetic outputs without disclosure. | No satire exception found. The open P-H3 model separately cites the MiniMax license. |
| **Pika — H3 Flex** | [Acceptable Use Policy](https://pika.art/acceptable-use-policy): “You must not upload or submit photographs, portraits, or other likenesses of real individuals without their express consent.” Also: “You must not upload any images that depict or appear to depict individuals under the age of 18, or that include celebrity likenesses or copyrighted photographs without authorization.” | Explicit authorization restriction. No satire exception found. |
| **Runway — Gen-4 Turbo, Gen-4 Image** | [Usage policy](https://runway.com/safety/usage-policy) prohibits “Use of an image, video, or audio of another person without their permission” and “Use of the service to impersonate an individual or entity, or to misrepresent your affiliation with an individual or entity”. | Automated systems and human review explicitly documented. No satire exception found. |
| **Luma — Ray 3.2, Uni-1/Max** | [Terms](https://lumalabs.ai/legal/tos) prohibit using the service for deceptive, fraudulent or abusive purposes, including “create deepfakes or similarly deceptive Output; impersonate any person or entity or claim a false affiliation or identity”. | No specific public-figure satire exception found. |
| **Vidu — Q1/Q2/Q3/Q4** | [Terms, prohibited activities](https://www.vidu.com/terms): “Content that parodies, distorts, or denigrates classic characters, public figures, or celebrities;” | **Explicit prohibition of public-figure parody.** Automated identification and manual review are documented. |
| **Sand.ai — MAGI-2** | [Terms](https://sand.ai/terms-of-service): “Impersonate any person or entity, including any employee or representative of SandAI.” | Specific public-figure satire allowance not found. |
| **Alibaba Cloud — hosted Wan, HappyWan, HappyHorse, Qwen** | [Model Studio terms, §4.48.1(e)](https://www.alibabacloud.com/help/en/legal/latest/alibaba-cloud-international-website-product-terms-of-service): “You shall ensure you and your end users’ provision and use of the Input and Output, and the processing of the Member Content for your purposes and on your behalf by Alibaba Cloud does not infringe any rights or interests of others”. | [I2V documentation](https://www.alibabacloud.com/help/en/model-studio/image-to-video-api-reference) specifies input and output content safety review. Named-person blocking and parody exceptions not found. |
| **Tencent — HunyuanVideo 1.5 and HunyuanImage community licenses** | [Video license](https://github.com/Tencent-Hunyuan/HunyuanVideo-1.5/blob/main/LICENSE), [image license](https://huggingface.co/tencent/HunyuanImage-3.0/blob/main/LICENSE): “To impersonate another individual without consent, authorization, or legal right;” | No express satire exception found. Application of this exact image license to hosted HY Image 3.5 was not verified. |
| **Krea — Krea 2 and 3 hosted** | [Terms](https://www.krea.ai/terms): prohibited “actions and content which impersonate individuals without their consent (e.g. ‘deepfakes’)”. | No express satire exception found. [Krea 2 community license](https://www.krea.ai/krea-2-licensing) is separate. |
| **Ideogram — V3/V4/4.5/4.6 and P-Image** | [Terms §6](https://ideogram.ai/legal/tos) prohibit content that is “(vi) political,” “(viii) false or misleading,” or “(x) attempts to impersonate another person.” [Usage Policy](https://ideogram.ai/legal/usage-policy): “Do not use or distribute User Output in a misleading way, including, for instance, by representing that the User Output is entirely human generated or that the User Output depicts an actual photograph of a real event.” | Specific public-figure satire allowance not found. |
| **Recraft — V3/V4/V4.1** | [Terms](https://www.recraft.ai/terms) prohibit content that “impersonates or attempts to impersonate others” and deceptive political depictions of identifiable people. | No satire exception found. |
| **Stability AI — SD1.5/SDXL family** | [Acceptable Use Policy](https://stability.ai/use-policy): “impersonation of others without consent or legal right, including defamatory content.” | No express satire exception found. Exact applicability to each historical checkpoint/license not verified. |
| **Quiver — Arrow 2/Telos** | [Terms](https://www.quiver.ai/terms) prohibit “imitate or impersonate the likeness of another person (living or dead) without that person’s consent or the legal right to do so;” | No express satire exception found. |

### Seedance’s real-person gate

BytePlus’s [portrait reference guide](https://docs.byteplus.com/en/docs/ModelArk/seedance-portrait-asset-guide) states:

> “Seedance-2.5 series and Seedance-2.0 series models do not support directly uploading reference images/videos that contain real human faces.”

For authorized real-person assets:

> “After real-person verification and authorization by the person, you can upload assets related to the real person (such as the real person's image, video, and audio) to ModelArk.”

Comfy’s [Real Human guide](https://docs.comfy.org/tutorials/partner-nodes/bytedance/seedance-2-0-real-human.md) says:

> “Verification is required before any real person can appear in a Seedance 2.0 generation.”

The [ordinary Seedance guide](https://docs.comfy.org/tutorials/partner-nodes/bytedance/seedance-2-0.md) describes an AI-generated portrait as one that “must not correspond to an identifiable natural person” and states:

> “If it is flagged as protected real-person-related content, the node returns an error.”

**The existing runner provides a direct image, not a verified asset.** Its two asset-ID inputs are empty. An AI-generated still depicting an identifiable person is not thereby documented as eligible for the fictional-character route.

### Google’s real-person filtering

Google’s [Veo responsible AI documentation](https://cloud.google.com/vertex-ai/generative-ai/docs/video/responsible-ai-and-usage-guidelines) identifies the `Celebrity` category, code `15236754`:

> “Rejects requests to generate a photorealistic representation of a prominent person or if the project isn't on the allowlist for this feature.”

Google’s [Imagen filtering documentation](https://cloud.google.com/vertex-ai/generative-ai/docs/image/responsible-ai-imagen) states:

> “Detects a photorealistic representation of a celebrity in the request.”

The Imagen rule is not evidence that every Gemini/Nano Banana version uses precisely the same filter. An equivalent named-person blocking rule for Nano Banana and Gemini Omni was not found.

### OpenAI — Codex, ChatGPT and GPT Image Partner Nodes

OpenAI’s [Usage Policies](https://openai.com/policies/usage-policies/) prohibit:

> “use of someone’s likeness, including their photorealistic image or voice, without their consent in ways that could confuse authenticity”

and separately prohibit deceit and impersonation.

The [Service Terms §6](https://openai.com/policies/service-terms/) define Visual Capabilities in relation to accepting images and videos as inputs, then state:

> “You may not use Visual Capabilities to reproduce the likeness of any person without express consent and all necessary rights.”

This distinction is material to the show’s reference-image library. A text-only request and uploading a real person’s headshot for likeness reproduction are not described identically in the terms.

OpenAI’s earlier [4o native image generation system card, Public Figures](https://deploymentsafety.openai.com/4o-native-image-generation/public-figures) stated:

> “At launch, we are not blocking the capability to generate adult public figures but are instead implementing the same safeguards that we have implemented for editing images of photorealistic uploads of people.”

It also stated:

> “Public figures who wish for their depiction not to be generated can opt out.”

That is documentation of **4o at launch**, not a guarantee for GPT Image 2, 2.5 or 2.6.

The current [Images 2.0 safety stack](https://deploymentsafety.openai.com/chatgpt-images-2-0/safety-stack), [2.5 safety stack](https://deploymentsafety.openai.com/chatgpt-images-2-5/safety-stack) and [2.6 model safety](https://deploymentsafety.openai.com/chatgpt-images-2-6/model-safety) document input and output blocking. Public-figure-related examples appear in safety evaluations, but a general affirmative exception authorizing the show’s particular realistic satire was **not found**.

No separate Codex-specific public-figure permission was found.

### Models for which a relevant statement was not found

| Models | Primary-source result |
|---|---|
| xAI Grok Image and Video families | **Not found.** The official [acceptable-use page](https://x.ai/legal/acceptable-use-policy) returned HTTP 403. The [video API documentation](https://docs.x.ai/developers/model-capabilities/video/generation) documents generation capabilities, not permission for named-person satire. |
| Meta Muse Image | **Not found.** [Meta AI terms](https://www.meta.ai/legal/terms/) required authentication. |
| Bria FIBO | **Not found** in retrieved [Bria terms](https://bria.ai/terms-of-use/) for public-figure satire. |
| Open Wan 2.1/2.2 and open Qwen Image variants | **Not found** as a specific public-figure rule in the inspected [Wan license](https://github.com/Wan-Video/Wan2.2/blob/main/LICENSE.txt) and [Qwen-Image license](https://huggingface.co/Qwen/Qwen-Image/blob/main/LICENSE). Hosted Alibaba conditions are separate. |
| Kandinsky, Cosmos, FastPAN2, Capybara, Causal Forcing, Wan-Move | **Not found** for the relevant checkpoints. [Kandinsky repository license](https://github.com/ai-forever/Kandinsky-5/blob/main/LICENSE); [Comfy catalogue](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/index.json). |
| Z-Image, HiDream, OmniGen2, ERNIE-Image, Ovis, MOSS, Ming, Mage-Flow, Boogu, Lens, PixelDiT, Chroma, Anima, SenseNova, LongCat, NewBie, FireRed, JoyAI | **Not found** for the individual open-weight checkpoints in the inspected [official model tutorials](https://docs.comfy.org/_llms/en/tutorials.txt) and model materials. |
| FLUX 3 Klein, Ideogram 4.6 Dev specific weight licenses | **Not verified.** The [FLUX license](https://huggingface.co/black-forest-labs/flux-3-image-klein-comfy/blob/main/LICENSE.md) and [Ideogram model](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev) were gated. Hosted usage policies above remain separate evidence. |

**Commercial-use distinction:** MiniMax’s community licenses exclude the EU, UK, Republic of Korea and USA from their default territorial grant. Comfy expressly says commercial use of H3 generations on Comfy Cloud is included. This does not resolve consent requirements. [MiniMax license](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) · [Comfy H3 licensing](https://docs.comfy.org/tutorials/video/minimax/minimax-h3.md).

**Routing conclusion:** no model in the verified material has an express, unconditional allowance for realistic, named-public-figure satire. Vidu explicitly prohibits it; Seedance and several other services require authorization for the relevant inputs or uses; the remaining policies must not be interpreted as affirmative permission merely because they prohibit narrower categories.

## 5. Building workflows in a repository

### JSON format

There are two distinct formats:

| Format | Shape | Use |
|---|---|---|
| Editor/save JSON | `nodes`, `links`, groups, layout, widget values | Reopening an editable canvas |
| API JSON | Object keyed by node IDs, each with `class_type`, `inputs`, optional `_meta` | Programmatic submission |

The official [API-format guide](https://docs.comfy.org/development/api-development/workflow-api-format.md) demonstrates the latter. The [Workflow JSON specifications](https://docs.comfy.org/specs/workflow_json.md) describe the editor format; they are not a complete schema for validating API graphs.

A minimal structural example, **not submitted**:

```json
{
  "1": {
    "class_type": "LoadImage",
    "inputs": {
      "image": "input.png"
    }
  },
  "2": {
    "class_type": "SaveImage",
    "inputs": {
      "images": ["1", 0],
      "filename_prefix": "result"
    }
  }
}
```

The array `["1", 0]` links a node to output slot zero of node `"1"`. Literal input values are stored directly. Dynamic selections can produce names such as `model.duration` or `keyframes.image_0`, as demonstrated by the existing local graphs.

For v2 the filename would be replaced with a typed asset reference, and the whole object wrapped in `workflow`.

Sources: [API-format documentation](https://docs.comfy.org/development/api-development/workflow-api-format.md), [API examples](https://docs.comfy.org/development/comfyui-server/api-examples.md), [v2 schema](https://docs.comfy.org/openapi-v2.yaml).

### Node and model discovery

`GET https://cloud.comfy.org/api/object_info`

This is still a v1 capability. The node-information schema includes:

- `input`, `input_order`;
- output types, names and list flags;
- `output_node`, `api_node`;
- `name`, `display_name`, `category`;
- `deprecated`, `experimental`, `description`.

The local-server counterpart is `/object_info`. Cloud also lists `/api/experiment/models` and `/api/experiment/models/{folder}` in its OpenAPI specification.

Sources: [Cloud object information](https://docs.comfy.org/development/cloud/api-reference.md#object-info), [v1 OpenAPI specification](https://docs.comfy.org/openapi-cloud.yaml), [server source](https://github.com/Comfy-Org/ComfyUI/blob/master/server.py).

These are authenticated Cloud endpoints. They were not called during this research.

### Validation without execution

**Comfy’s official CLI now contains a real offline validator.**

From the current [implementation](https://github.com/Comfy-Org/comfy-cli/blob/main/comfy_cli/command/workflow.py#L3003-L3020):

> “Validate an API-format workflow without submitting it.”

> “Checks class_types, input shapes, enum values, and edge wiring against object_info loaded from the run target.”

The [command signature](https://github.com/Comfy-Org/comfy-cli/blob/main/comfy_cli/command/workflow.py#L3405-L3448) establishes these forms:

```bash
comfy workflow validate --workflow workflow.json --input object_info.json
```

```bash
comfy workflow validate --workflow workflow.json --where local
```

```bash
comfy workflow validate --workflow workflow.json --where cloud
```

The first reads a saved schema offline. The other forms resolve the respective server’s node definitions. `--full-options` expands rejected enum values. The previous top-level `comfy validate` command is deprecated.

The CLI also implements:

```bash
comfy workflow check workflow.json --where cloud
```

This checks Cloud compatibility, including unavailable models and model remapping. It reads `object_info` and, when needed, the user’s uploaded assets. It is not an offline check.

Sources: [workflow validator](https://github.com/Comfy-Org/comfy-cli/blob/main/comfy_cli/command/workflow.py), [Cloud compatibility check](https://github.com/Comfy-Org/comfy-cli/blob/main/comfy_cli/command/workflow_check.py), [validation engine](https://github.com/Comfy-Org/comfy-cli/blob/main/comfy_cli/cql/engine.py).

### What validation does not establish

- The validator does not execute the provider’s own request-time validation or content moderation.
- Lookups against a saved `object_info` describe that snapshot, not necessarily today’s deployed Cloud build.
- A graph can be structurally valid but produce the wrong duration, dimensions or branch.
- An API-only Cloud dry-run endpoint was **not found** in either OpenAPI specification.
- v2 submission validation is synchronous but **successful submission queues execution**. It is not a free validation call.

[Comfy v2 submission schema](https://docs.comfy.org/openapi-v2.yaml) · [CLI validation source](https://github.com/Comfy-Org/comfy-cli/blob/main/comfy_cli/command/workflow.py).

The local `comfy_cloud.py --dry-run` checks its own request and bindings. It does not constitute Comfy schema validation.

## 6. Codex image generation from the command line

### What OpenAI documents

OpenAI’s [image generation guide](https://developers.openai.com/codex/image-generation/) says:

> “Describe the image in an interactive session or include $imagegen to invoke the image generation skill explicitly.”

> “Attach an existing image with -i or --image when it should guide the result.”

It identifies the built-in generator as `gpt-image-2`. The current [OpenAI image generation skill source](https://github.com/openai/codex/blob/main/codex-rs/skills/src/assets/samples/imagegen/SKILL.md) distinguishes built-in generation from its separately billed API-based alternative.

[Non-interactive mode](https://developers.openai.com/codex/noninteractive/) documents `codex exec` for scripted runs. The [CLI reference](https://developers.openai.com/codex/cli/reference/) documents these useful options:

| Option | Function |
|---|---|
| `--json` | JSONL event stream, including `thread.started` |
| `-i`, `--image` | Attach one or more images; repeatable or comma-separated |
| `-s read-only` | Read-only command sandbox |
| `-C <directory>` | Working directory |
| `-o <path>` | Save the assistant’s final text response, **not the image** |
| `--skip-git-repo-check` | Permit execution outside a Git repository |
| `codex exec resume <SESSION_ID>` | Continue a previous non-interactive session |

A command composed from these documented features, **not executed**:

```bash
codex exec --json -s read-only \
  --skip-git-repo-check \
  -i character.png \
  -o last-message.md \
  '$imagegen Generate exactly one 16:9 image of the supplied fictional character in a recording studio.'
```

The documentation does not explicitly promise that `codex exec` will always invoke the image tool from that prompt. It documents the image skill and non-interactive command separately.

### Image location and reference inputs

OpenAI’s source resolves the artifact location as:

```text
$CODEX_HOME/generated_images/<session-id>/<call-id>.png
```

The implementation also accommodates GIF artifacts; session and call IDs are sanitized. The root is supplied by the host. OpenAI’s image skill explicitly instructs copying a desired output from `$CODEX_HOME/generated_images/...` rather than relying on a destination-path argument to the built-in tool.

Sources: [artifact implementation](https://github.com/openai/codex/blob/main/codex-rs/ext/image-generation/src/artifact.rs#L33-L65), [image tool](https://github.com/openai/codex/blob/main/codex-rs/ext/image-generation/src/tool.rs), [official skill](https://github.com/openai/codex/blob/main/codex-rs/skills/src/assets/samples/imagegen/SKILL.md).

The current source defines `MAX_EDIT_IMAGES = 5`. For editing:

- `referenced_image_paths` accepts local reference paths.
- `num_last_images_to_include` uses recent conversation images.
- The two mechanisms are mutually exclusive.

[Tool input validation](https://github.com/openai/codex/blob/main/codex-rs/ext/image-generation/src/tool.rs#L74-L160) · [Tool description](https://github.com/openai/codex/blob/main/codex-rs/ext/image-generation/imagegen_description.md).

This cap differs from the 16-image reference capacity of the GPT Image Partner Node.

### ChatGPT plan limits

OpenAI’s [pricing documentation](https://developers.openai.com/codex/pricing/) says:

> “Built-in image generation in Codex counts toward the same limits as local messages and cloud chats.”

> “On average, generating an image uses 3–5 times as much of your allowance as a similar turn without an image, depending on image quality and size.”

> “The Free plan doesn’t include built-in image generation in Codex.”

ChatGPT Free can still generate images separately. Eligible paid plans can use credits after the included allowance; API-key usage is billed separately. The [ChatGPT plan help page](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan) describes shared usage on eligible plans and directs users to Settings → Usage.

A fixed number of Codex images per day or per five-hour window was **not found**.

`codex exec` reuses saved CLI authentication. OpenAI recommends API-key authentication for automation by default but also documents ChatGPT-managed Codex authentication for trusted runners requiring that account’s limits. [Non-interactive authentication](https://developers.openai.com/codex/noninteractive/).

### Existing helper

Local `/home/jshlyd/etc/ai/skills/yelling-at-robots/scripts/codex_image.py`:

- Lines 35–36 construct `codex exec` or `codex exec resume`, using read-only mode for new sessions.
- Line 43 requests `referenced_image_paths`; references are supplied as prompt text rather than `-i` attachments.
- Line 62 reads `thread.started`.
- Line 81 uses `generated_images`.
- Lines 102–106 select the newest new file in the thread folder and copy it using exclusive creation.

`grep -nE 'codex", "exec|generated_images|referenced_image_paths|thread.started|source =|xb' scripts/codex_image.py` confirmed those bindings.

The helper accepts arbitrarily many `--ref` flags, while the inspected current Codex tool limits edit references to five. It recognizes PNG/JPEG/WebP headers, not GIF. The published documentation and current source support the general approach, but no live generation was performed.

## 7. Disclosure

### YouTube

[YouTube Help — Disclosing use of GenAI content](https://support.google.com/youtube/answer/14328491?hl=en):

> “We require creators to disclose AI-generated or altered content that seems realistic.”

Specifically included:

> “Makes a real person appear to say or do something they didn’t do.”

The current upload control is **YouTube Studio → Attributes → AI use → Yes**. YouTube adds a label; photorealistic footage can receive a video-player label.

YouTube distinguishes:

| Content | Disclosure |
|---|---|
| Realistic generated footage of a real person doing something they did not do | Required |
| Realistic, materially altered footage | Required |
| Clearly non-realistic imagery or minor aesthetic changes | Generally not required |
| Generative assistance creating a thumbnail, title, outline or script | Listed among examples not requiring disclosure |

YouTube also states:

> “Disclosing AI content alone won’t limit a video’s audience or impact its eligibility to earn money.”

Persistent failure to disclose can result in applied labels, content removal or suspension from the Partner Program.

Separately, [YouTube’s privacy complaint guidance](https://support.google.com/youtube/answer/2801895?hl=en) lists factors for realistic synthetic likeness claims, including:

> “Whether the content contains parody, satire or other public interest value”

and whether a public figure is shown engaging in sensitive behavior such as criminal activity or endorsing a product or political candidate.

**Satire is a factor in removal decisions, not a stated exemption from realistic-content disclosure.**

### Apple Podcasts

[Apple Podcasts Content and Subscription Guidelines, §1.11](https://podcasters.apple.com/support/891-content-and-subscription-guidelines):

> “Creators using AI to generate audio or video content — including synthetic voices, AI-generated hosts or on-screen personas, or AI-synthesized replicas of real individuals — must prominently disclose this to audiences in the content and metadata for each episode and show.”

Section 1.12 adds:

> “Creators must not use AI in violation of these guidelines, including to mislead or deceptively portray real-life events in their content (e.g., using AI to fabricate news stories or manipulate audio or video clips to present false narratives).”

The requirement is **both in the content and in metadata**, at the episode and show level. The retrieved rule specifies neither a minimum duration threshold nor an exception for short bumpers or satire.

Apple’s §1.4 independently prohibits misleading impersonation and claiming an unauthorized affiliation.

### Spotify

[Spotify Platform Rules — Deceptive Content](https://www.spotify.com/us/safetyandprivacy/platform-rules/) prohibit:

> “Content that promotes manipulated and synthetic media as authentic in ways that pose the risk of harm”

Examples include manufactured audio or visual media presented as true, such as falsely suggesting someone committed a crime.

[Spotify for Creators community guidelines](https://support.spotify.com/us/creators/article/spotify-for-creators-community-guidelines/) state:

> “Avoid content that impersonates others in a way that is intended or likely to deceive.”

The more specific [podcast impersonation policy](https://support.spotify.com/us/creators/article/impersonation-policy/) says:

> “Spotify will remove podcast content that impersonates another creator or host’s likeness without their permission — whether that’s using AI cloning or any other method.”

Likeness includes voice, image and other identifying characteristics. Identifying the imitation as an “AI version” does not automatically make it permissible. The policy expressly adds:

> “There are some exceptions to this policy, such as certain forms of parody.”

It does not define every qualifying form of parody. Its subject is another **creator or host**; it is not an affirmative license to depict any public figure.

A general mandatory AI disclosure checkbox or prescribed disclosure wording for every realistic podcast video was **not found** in the retrieved Spotify podcast policies. The separate [Spotify Clips policy](https://support.spotify.com/us/creators/article/clips-content-policy/) prohibits harmful deception and requires rights to the material.

### Cross-platform requirements

| Requirement | YouTube | Apple Podcasts | Spotify |
|---|---|---|---|
| Explicit AI disclosure for realistic generated footage | Yes | Yes | General mandatory rule not found |
| Specific upload field | AI use → Yes | Not specified in retrieved rule | Not found |
| Disclosure inside episode | No separate requirement found beyond upload disclosure | **Yes, prominent** | No general requirement found |
| Metadata disclosure | Platform label | **Episode and show** | No general requirement found |
| Parody acknowledged | Privacy-review factor | No exception found | Certain forms expressly excepted from creator-impersonation policy |
| Disclosure alone resolves unauthorized likeness | No such guarantee | No such guarantee | Explicitly insufficient for unauthorized creator replicas |

## Not verified

- **Live Cloud inventory:** no authenticated `object_info`, model list, queue, balance or billing requests were made. Public documentation, registered node classes and templates establish documented availability, not that every model is enabled on this particular account today.
- **Complete model enumeration:** custom builds, imported checkpoints, account-specific nodes and third-party workflows make the possible model set larger than the public catalogue. The tables cover general-purpose documented choices, not every specialized model or imported checkpoint.
- **Exact media properties:** no generated file was inspected. Unknown FPS values, exact codec, audio duration, actual provider rounding, input-dependent dimensions and guaranteed frame-accurate delivery remain unverified where marked.
- **Open-weight cost:** fixed 8- and 12-second prices were not found. They require measured workflow execution times.
- **Validation:** the official CLI implementation was inspected, not installed or executed. No remote validation-only endpoint or v2 partial-execution substitute was found.
- **Policies:** xAI’s legal page returned HTTP 403; Meta’s terms and several weight licenses required authenticated access. Public-figure permission for the remaining models marked “not found” is unverified. No moderation behavior was tested.
- **Codex:** no Codex call was made. Built-in tool availability under this machine’s installed version and account, exact remaining image allowance and guaranteed non-interactive invocation were not verified.
- **Publishing:** Spotify’s exact parody eligibility criteria and any universal podcast-video AI disclosure control were not found. Apple’s required disclosure prominence is not quantified in the cited rule.
- **Research environment:** `defuddle` was not on `PATH`; public pages were retrieved with unauthenticated `curl` and inspected from a fresh scratch directory. No repository files were changed.

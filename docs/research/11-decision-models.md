## Summary

- **Anthropic sign-in is a billing risk.** pi 1.10.0 prints: "Third-party harness usage draws from extra usage and is billed per token, not your Claude plan limits." This is a string in pi's own bundle. Your `~/.pi/agent/settings.json` sets `warnings.anthropicExtraUsage: false`, so pi stays silent about it. pi's `docs/subscriptions.md` has no Anthropic section. Anthropic's own pages say products should use API keys (details in Q6). I found no Anthropic page confirming pi's claim (UNVERIFIED).
- **`auth.json` holds only two OAuth credentials:** `anthropic` and `openai` (`openai` is "Sign in with ChatGPT"). `pi auth check` reports both `ready` and `typesafe` `not_ready` (`credentials_not_configured`). `TYPESAFE_API_KEY` is not set in this shell.
- **OpenAI Decisions needs an API key.** OpenAI's page shows `Authorization: Bearer $OPENAI_API_KEY`. The statement that a ChatGPT sign-in does not work comes only from pi's docs. The price is $0.10 per 1M input tokens, and output is free.
- **Jev:** `POST https://api.typesafe.ai/v1/systemone`, Bearer key, $0.042 per 1M input tokens, output free. Default limits are 64k tokens per request and 32k per question. pi's `classify()` does not send the long-context header unless you pass `headers`. A per-word-timed hour (~59k tokens) breaks the 32k limit.
- **Jev and Luna-decisions cannot write text.** TypeSafe says Jev "is not trained to generate text". They can score or choose among candidates your code lists. Cut lists and still-image prompts need a chat model.
- **pi has no JSON-schema response-format option** (grep of docs and pi-ai types: none; `ToolChoice` is only `"auto" | "none"`). Schema-checked output means a terminating tool whose parameters are a JSON Schema (`structured-output.ts`), or your own validation.
- **The SDK is on npm:** `@earendil-works/pi-coding-agent@1.10.0` (MIT, Node >=22.19.0). `ModelRuntime.create()` reads `~/.pi/agent/auth.json` by default. `RpcClient` spawns `node <cliPath>`, so it needs the npm package's JS CLI, not the Nix-compiled `pi` binary.
- **Sizing:** one transcript pass is about 15k–59k input tokens. List-price cost per pass is $0.002 (Haiku, Luna) to $0.15 (Sonnet, Sol), plus output. See Q7.

All pages were fetched 2026-12-16. Scratch directory: `/tmp/tmp.aquDGW1xwU`. I made no model calls. The only request to a vendor API host was one unauthenticated `GET https://api.typesafe.ai/v1/systemone`, which returned 405.

## 1. Jev / TypeSafe System One API

Sources: `https://docs.typesafe.ai/api/system-one.md`, `/api/errors.md`, `/models.md`, `/images.md`, `/legal.md`, `/introduction/quickstart.md`, `/model-jaggedness.md`.

| Item | Fact |
|---|---|
| Endpoint | `POST https://api.typesafe.ai/v1/systemone`. `GET /v1/models` lists model names. |
| Auth | `Authorization: Bearer <API_KEY>`. Keys come from `console.typesafe.ai/keys`. |
| Request | `{model, state, questions}`. `state` is a string, object or array. `questions` is an object keyed by your own names, minimum 1. |
| Question types | `noul` (yes/no), `choice`, `score`, `box`. The docs call yes/no `noul`; pi's public `bool` is mapped to `noul` on the wire. |
| Choice | `criteria` is a map of label to description, 1–255 entries. |
| Score | `criteria` is an ordered array, 1–10 levels. |
| Box | Image only. Needs Jev 1.14. |
| Response | `{model, answers, usage}`. `noul` returns `{noul: p}`. `choice` returns `choice`, `confidence`, `probabilities`. `score` returns `score` (a probability-weighted average), `confidence`, `legend`, `probabilities`. `usage` is `{input_tokens, output_tokens}`. |
| Models | `jev-1.14.0` (from 2026-10-14), `jev-1.13.0`. Alias `jev-latest` → `jev-1.14.0`. |
| Context | Default 64k per request (state plus all questions) and 32k per question (state plus one question). No separate cap on question count. |
| Long context | Header `TypeSafe-Danger-Zone-Long-Context: true` raises both limits to 262k tokens. The price is unchanged. TypeSafe says it gets "slower and may become less accurate". |
| Body limits | 32 MiB, UTF-8 JSON, nesting at most 64. gzip or zstd bodies are accepted. |
| Errors | 400 (includes `max_tokens_exceeded`), 401, 413, 415, 422, 429, 529. Retry 429 and 529 with exponential backoff. |
| Rate limits | Per organization, in tokens/s and requests/s. Values are in `console.typesafe.ai/rate-limits` (not read; needs an account). |
| Price | $42 per 1B input tokens ($0.042 per 1M). Output free. Same page: `typesafe.ai/pricing`. |
| Latency | No SLA found. One cookbook data point: a 13-question batch over a ~54,000-character article took 0.24 s (mean of 5 runs). |
| Retention | Not trained on customer requests. The DPA says data is "retained for as long as necessary", with no fixed period. Zero data retention is offered to enterprise customers only. Sources: `/models.md`, `/legal.md`, `typesafe.ai/legal/data-processing`. |
| Image input | PNG or JPEG only, 280–1568 px per side, 16 MiB per file. Experimental ("Dreamer-ready"). Needs header `TypeSafe-Danger-Zone-Images: true`. Sent via `assets` (base64) or multipart. |
| JS SDK | `@typesafe-ai/sdk` 0.7.0 on npm, MIT, Node >=22. `new TypeSafeClient({defaultModel:"jev-latest"})` reads `TYPESAFE_API_KEY`. |

**Credential pi reads.** For provider `typesafe`, pi first uses a stored credential (`/login typesafe` or `pi auth login typesafe --api-key`, saved in `auth.json`). Otherwise it reads env `TYPESAFE_API_KEY`. Sources: pi `docs/providers.md`, and pi-ai 1.10.0 `dist/providers/typesafe.js` plus `dist/auth/helpers.js`. pi's catalogue entry is `typesafe/jev-latest`, base URL `https://api.typesafe.ai/v1/`, context 64000, cost 0, text and image input.

## 2. Calling a decision model from a local app

| Option | Minimal invocation (not run) | Chat model involved? |
|---|---|---|
| Direct HTTPS | Docs example: `curl https://api.typesafe.ai/v1/systemone -H "Authorization: Bearer $TYPESAFE_API_KEY" -H "Content-Type: application/json" -d '{"model":"jev-latest","state":"…","questions":{"billing":{"type":"noul","instructions":"Is this message about billing?"}}}'`. For a long state add `-H "TypeSafe-Danger-Zone-Long-Context: true"`. | No. Deterministic. |
| pi SDK | The equivalent exists as `ModelRuntime.classify(model, context, options?)` (from the 1.10.0 `model-runtime.d.ts`). `ctx.modelRegistry.classify(jev, {state, questions}, {signal})` is shown in `jev-router.ts`. A program would do `const rt = await ModelRuntime.create(); const jev = rt.getModelOfType("classifier","typesafe","jev-latest"); const r = await rt.classify(jev, {state, questions}, {headers:{"TypeSafe-Danger-Zone-Long-Context":"true"}})`. `options.headers` exists because `ClassifierOptions` extends `ProviderRequestOptions`. `classify` never rejects: check `r.stopReason` and `r.errorMessage`. Answers are `{type:"bool", probability}`, `{type:"choice", choice, probabilities, confidence}` and `{type:"score", score, confidence}`. | No. pi makes the HTTPS call and maps the response. |
| pi extension | A slash command registered with `pi.registerCommand`, whose handler calls `ctx.modelRegistry.classify()`. Per `rpc-commands.md`, an extension command sent via RPC `prompt` runs immediately and returns `disposition:"handled"`. How the result gets back out (`pi.appendEntry` then RPC `get_entries`, or a notification event) is my inference. Registered as a tool instead, it goes through a chat model. | Command: no. Tool: yes. |
| `codemode` | Off by default. Enable with `"defaultTools":["+codemode"]`. The chat model writes a script that calls `models.classify(jev, {state, questions})`. At most 4 concurrent `classify` calls per script. | Yes. A chat model writes and drives the script. Not deterministic plumbing. |

pi's own docs say the pi-side usage cost for `typesafe/jev-latest` is reported as zero, because pi has no price for it.

## 3. Chat models on a subscription sign-in

| | `pi -p` | `pi --mode json` | `pi --mode rpc` + `RpcClient` | SDK in-process |
|---|---|---|---|---|
| No tools, no session file | `pi -p --no-session --no-tools --no-extensions --no-skills --no-prompt-templates --no-context-files --no-mcp --system-prompt "…" --model anthropic/claude-haiku-5-5 --thinking low "…"`. Flags are from `pi --help`. Piped stdin is prepended to the prompt (`cli.md`). | Same flags plus `--mode json`. Prompts are given at start. | Same flags plus `--mode rpc --no-session`. Pass them via `RpcClient({args:[…]})`. | `createAgentSession({noTools:"all", sessionManager:SessionManager.inMemory(), …})`. Lower level and no session at all: `ModelRuntime.completeSimple(model, {systemPrompt, messages}, {reasoning})`. |
| Schema-checked output | None built in. | Same. | Same. | Same. |
| Failure reporting | Errors go to stderr. A final `error`, `aborted` or `length` stop reason gives a nonzero exit. A `length` cut-off still prints partial text. | A failed response appears in the events with exit 0. Check `message_end.message.stopReason`. | A rejected command returns `success:false`. Provider failures after acceptance appear in the events. Wait for `agent_settled`. Also handle child exit and stderr yourself. | `completeSimple` returns an `AssistantMessage`. `streamSimple` setup failures become error events and error results (`extensions.md`). `session.prompt()` resolves when the run ends, including retries. |
| Concurrency | One process per request. `auth.json` writes are guarded by `proper-lockfile` (pi-coding-agent source, `core/auth-storage.js`). | Same. | One conversation per process. A `prompt` while streaming errors unless `streamingBehavior` is set. Use a pool of processes. | `session.prompt()` during a run rejects unless you steer or follow up. `completeSimple` concurrency: not documented. |
| Standalone Node needs | The `pi` binary on PATH. Nothing from npm. | Same. | `npm i @earendil-works/pi-coding-agent` (Node >=22.19.0). `RpcClient` runs `spawn("node", [cliPath, …])` with default `cliPath` `dist/cli.js`, so point it at `node_modules/@earendil-works/pi-coding-agent/dist/cli.js`. Or write your own JSONL client, as in `rpc.md`. `promptAndWait` has a default 60,000 ms timeout. | Same npm package. It depends on `@earendil-works/pi-ai` and others 1.10.0. |

**Schema-checked output.**
- **Extension tool.** Register one tool whose `parameters` are a JSON Schema and whose `execute` returns `terminate:true` (`structured-output.ts`).
  - pi validates arguments with `pi-schema`, with coercion (`extensions.md`). Invalid arguments go back to the model as an error result.
  - Read the data from the `tool_execution_end` event (`result.details`).
  - Load the extension explicitly with `-e` and use `--no-builtin-tools`, which keeps extension tools. `--no-tools` disables extension tools too.
  - Tool definitions accept `constrainedSampling` (`extensions.md`).
- **SDK, no agent loop.** Pass `Context.tools` and validate the returned `toolCall` with `validateToolArguments(tool, toolCall)` (`pi-ai/utils/validation`). The call cannot be forced, because `ToolChoice` is only `"auto"` or `"none"`.
- **Plain text.** Ask for JSON and validate it yourself.

**Is the SDK a published package, and does it read the same sign-ins?** Yes to both. `@earendil-works/pi-coding-agent@1.10.0` is on npm (published 2026-12-11, MIT, repository `earendil-works/pi`). `ModelRuntime.create()` defaults to `getAgentDir()/auth.json`. That is `~/.pi/agent/auth.json`, or `PI_CODING_AGENT_DIR`, or `authPath` if given. `allowModelNetwork` defaults to false.

## 4. OpenAI Decisions API

- **Endpoint and model.** `POST /v1/decisions`, only `gpt-6-luna` (`developers.openai.com/api/docs/guides/decisions.md`, fetched 2026-12-16).
- **Auth.** `Authorization: Bearer $OPENAI_API_KEY`, as shown in OpenAI's own examples.
- **ChatGPT sign-in.** pi's `docs/models.md` and `docs/subscriptions.md` say it does not work. `gpt-6-luna` is not listed as available while `openai` is logged in through `/login`, even with `OPENAI_API_KEY` set. You must log out of `openai` to use the key. OpenAI's help page `…/9039756-billing-settings-in-chatgpt-vs-platform` says ChatGPT and the API platform have separate billing systems. It does not say anything about Decisions. The explicit "does not work" claim is therefore pi-only.
- **Price.** $0.10 per 1M uncached input tokens, output not charged. Cache read and write follow standard `gpt-6-luna` rates. Long-context multipliers apply. pi's catalogue: input 0.1, output 0, above 272,000 tokens 0.2.
- **Limits.**
  - 1–400 questions per request.
  - Question types are `predicate`, `choice`, `score`.
  - Input may be text, images, or `input_json`.
  - pi's docs: input above 922K tokens is rejected, and requests longer than about 5 s (roughly 600K input tokens) fail with a gateway timeout.
  - ZDR is available to eligible customers.
- **Local state.** You have no `OPENAI_API_KEY`. In this environment the decision model is unavailable. I did not run `getAvailableOfType("classifier")`, because it may refresh OAuth tokens and write `auth.json`.

## 5. Cheap tiers (catalogue: `~/.pi/agent/models-store.json`, `pi --offline --list-models`)

Prices are USD per 1M tokens, list price. All seven are `type: chat` and take image input. They are listed by `--list-models` with your two sign-ins present. I did not verify that your plans can use each one.

| Model | In / out | Higher tier | Context | Max out | Thinking levels offered |
|---|---|---|---|---|---|
| `anthropic/claude-haiku-5-5` | 0.10 / 0.50 | 0.50 / 2.50 above 100k input | 1,000,000 | 128,000 | off, low, medium, high, xhigh, max |
| `anthropic/claude-sonnet-5-5` | 2 / 10 | none | 1,000,000 | 128,000 | low, medium, high, xhigh, max (off hidden) |
| `openai/gpt-6-luna` | 0.10 / 0.50 | 0.20 / 0.75 above 272k | 272,000 | 128,000 | off, low, medium, high, xhigh, max |
| `openai/gpt-6.1-terra` | 1 / 5 | 2 / 7.5 above 272k | 272,000 | 128,000 | off, low, medium, high, xhigh, max |
| `openai/gpt-6.2-sol` | 2 / 10 | 4 / 15 above 272k | 272,000 | 128,000 | low, medium, high, xhigh, max (off hidden) |
| `openai/gpt-5.4-nano` | 0.20 / 1.25 | none | 400,000 | 128,000 | off, low, medium, high, xhigh |
| `openai/gpt-5.4-mini` | 0.75 / 4.50 | none | 400,000 | 128,000 | off, low, medium, high, xhigh |

Notes on the table:
- `minimal` is hidden (null) on all seven.
- Haiku's `off` is inferred. It is not in its `thinkingLevelMap`, and `models.md` says omitted levels from `off` through `high` use the provider default.
- Decision models in the catalogue are separate entries. `openai/gpt-6-luna` as `classifier` has API `openai-decisions`, input 0.1, output 0, context 922,000, text and image. `typesafe/jev-latest` is context 64,000, text and image, cost 0 in pi.

## 6. Limits of subscription use

- **pi docs.**
  - `subscriptions.md`: usage counts against the plan's limits, "Each provider decides which plans include API use, which models you get, and how much." No numbers.
  - `settings.md`: `retry.enabled` true, `maxRetries` 3, `baseDelayMs` 2000, `maxAgentDelayMs` 60000, `retry.provider.maxRetries` 0. Keep provider retries at 0 so pi can handle quota and usage-limit errors itself.
  - `cacheWarming` defaults to `"idle"`. It sends refresh requests for up to 30 minutes between runs, and they count toward session usage. Whether it applies to one-shot `-p` runs is not documented. Set `"off"` in agent-dir settings for the app.
  - Your settings: `baseDelayMs` 4000, `maxRetries` 5, `provider.maxRetries` 0.
- **OpenAI.** Source: `help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan` (fetched 2026-12-16).
  - Codex usage limits "vary by plan".
  - Plus and Business Standard have five-hour and weekly shared limits. Pro and Business Premium have a weekly limit only.
  - API-key sessions are billed separately.
  - No numeric caps are published on the page. Nothing was found on the usage-limit status of third-party clients using ChatGPT OAuth.
- **Anthropic.**
  - Support articles `…/11145838-use-claude-code-with-your-pro-max-or-ultra-plan` and `…/11647753-how-do-usage-and-length-limits-work` (fetched 2026-12-16): Pro and Max have a five-hour session limit and a weekly limit, shared across Claude and Claude Code.
  - Anthropic may adjust limits "at our discretion".
  - No numeric caps are published. If `ANTHROPIC_API_KEY` is set, Claude Code bills the API instead of the plan.
  - `code.claude.com/docs/en/legal-and-compliance.md` (fetched 2026-12-16):
    - OAuth is "intended exclusively for purchasers of … subscription plans and is designed to support ordinary use of Claude Code and other native Anthropic applications".
    - "Developers building products or services … should use API key authentication."
    - Anthropic does not permit "route[ing] requests through … plan credentials on behalf of their users".
    - Advertised limits "assume ordinary, individual usage of Claude Code and the Agent SDK".
  - Whether a personal local app calling Claude through pi counts as covered "ordinary use" is not answered by these pages (UNVERIFIED). pi's per-token warning (Summary) is the only statement about third-party harness billing.

## 7. Sizing sketch (arithmetic, not a measurement)

Assumptions:
- 11,000 words.
- About 1.35 tokens per word for conversational English. This is a rule of thumb. The Claude tokenizer may differ by ±20%.
- Segment-timed means about 15 words per segment, with a roughly 8-token marker such as `[s123 1234.5 A]`.
- Per-word timed means about 4 extra tokens per word for a decimal time.
- Output is a JSON edit proposal of about 3,000 tokens. Reasoning tokens are extra, billed as output. I estimated 5,000 more as an unmeasured guess.

Tokens per pass:

| Form | Tokens |
|---|---|
| Text only | ~14,850 |
| Text with segment timings | ~20,700 |
| Per-word timings | ~58,900 |

List price per pass, USD:

| Model | Segment-timed, input only | Per-word, input only | Segment-timed + 3k out | Per-word + 3k out |
|---|---|---|---|---|
| haiku-5-5 | 0.0021 | 0.0059 | 0.0036 | 0.0074 |
| sonnet-5-5 | 0.0414 | 0.1177 | 0.0714 | 0.1477 |
| gpt-6-luna | 0.0021 | 0.0059 | 0.0036 | 0.0074 |
| gpt-6.1-terra | 0.0207 | 0.0588 | 0.0357 | 0.0738 |
| gpt-6.2-sol | 0.0414 | 0.1177 | 0.0714 | 0.1477 |
| gpt-5.4-nano | 0.0041 | 0.0118 | 0.0079 | 0.0155 |
| gpt-5.4-mini | 0.0155 | 0.0441 | 0.0290 | 0.0576 |
| Jev ($0.042/M, output free) | 0.0009 | 0.0025 | n/a | n/a |
| Luna decisions ($0.10/M, output free) | 0.0021 | 0.0059 | n/a | n/a |

- Adding 5,000 reasoning tokens to a segment-timed pass adds $0.0025 on Haiku or Luna, $0.050 on Sonnet or Sol, and $0.025 on Terra.
- No pass crosses any higher-price tier. The thresholds are 100k tokens for Haiku and 272k for the GPT-6 models.
- Per-word timing (58.9k) exceeds Jev's 32k per-question limit. It fits the 64k per-request limit but not the 32k one without the long-context header.
- On subscription sign-ins these dollar figures are not what is charged. The exception is the Anthropic extra-usage case that pi's warning describes (Summary), which would bill per token.
- **Assessment (opinion):** per-segment timing is enough for choosing start and end points, and per-word timing is only needed for fine cuts. Jev's own docs warn about accuracy loss on a large state full of irrelevant detail, which argues for narrowing candidates before asking Jev anything.

## Not verified

- No model call was made. I did not run Jev, Luna-decisions or any chat model, and I did not check which of the seven chat models your two plans can use.
- Anthropic's own confirmation that third-party harness use through a subscription is billed as extra usage. Only pi's bundled warning string says so.
- Whether OpenAI's ChatGPT sign-in is meant for third-party clients. pi documents it, and OpenAI's pages do not address it.
- TypeSafe's per-organization rate limits (in the console), any fixed retention period, and any latency SLA.
- That `ModelRuntime.classify()` with `typesafe/jev-latest` works end to end. It was read from the types and source only, not run.
- The pi extension-command route, including how results are returned.
- Concurrency of several `createAgentSession` sessions in one process, and of `completeSimple`: not documented.
- Whether `cacheWarming` applies to `pi -p --no-session`.
- Numeric usage caps for ChatGPT and Claude plans: not published on the pages read.
- The 1.35 tokens per word and the segment and per-word marker sizes in Q7 are assumptions.

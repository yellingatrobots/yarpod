# Brief 11: how the application reaches models, and the cheap ones

## Context

yarpod is a custom editor for the *Yelling at Robots* video podcast. It will
be a local application (a server process with an interface). On ingest it
calls models to propose a starting edit from a word-timed transcript of about
an hour of two-person conversation: where the show starts and ends, where
segments begin, which passages to cut. Later it calls them to draft prompts
for generated stills.

The owner's direction: "USE OPENAI or jev decision model as needed for cost
savings. I will add a jev token momentarily. assume we have it." He has no
pay-per-use API keys for OpenAI or Anthropic. He has subscription sign-ins
for both, held by `pi` (the coding agent this project is built with), and the
`codex` and `claude` command-line tools. It is acceptable for the application
to call `pi` as a child process.

Network access is allowed for reading public documentation. Make no call that
spends money or quota: `--help`, `--list-models` and reading files are fine;
sending a prompt to a model is not. Never print a credential or the contents
of `~/.pi/agent/auth.json`.

Local material:

- pi 1.10.0 documentation: `$D/docs/` and `$D/examples/`, where
  `D=/nix/store/8ffp5nkpqvmx5w0g8sch7xb255jw6mkq-pi-1.10.0/libexec/pi`.
  Start with `docs/models.md` ("Use decision models"), `docs/codemode.md`,
  `docs/cli-integration.md`, `docs/rpc.md`, `docs/rpc-commands.md`,
  `docs/json.md`, `docs/sdk.md`, `docs/providers.md`,
  `examples/extensions/structured-output.ts`,
  `examples/extensions/jev-router.ts`, `examples/rpc-client.ts`,
  `examples/sdk/`.
- The model catalogue with list prices: `~/.pi/agent/models-store.json`
  (fields `id`, `cost`, `contextWindow`, `thinkingLevelMap`), and
  `pi --offline --list-models`.

## Questions

1. **Jev and TypeSafe's System One API.** From TypeSafe's own documentation:
   the endpoint, authentication, the request (state, questions of type
   yes/no, choice and score, criteria), the response (answers and
   probabilities), limits on input size and questions per request, typical
   latency, price, data retention, and image input. Which environment
   variable or stored credential pi reads for the `typesafe` provider.
2. **Calling a decision model from a local application.** The options, each
   with a minimal invocation taken from the documentation and not run: a
   direct HTTPS request to TypeSafe; pi's SDK (`ModelRegistry.classify()` or
   its equivalent); a small pi extension; `codemode`. Say for each whether
   the result is deterministic plumbing or passes through a chat model.
3. **Calling a chat model on a subscription sign-in from a local
   application.** The options: `pi --print`, `pi --mode json`,
   `pi --mode rpc` with `RpcClient`, and the SDK in-process. For each: how a
   request is made with no tools and no session file, how to get output that
   is checked against a JSON schema (the `structured-output.ts` example, or
   anything else pi offers), how failure is reported, how concurrent requests
   behave, and what a standalone Node program must install to use it. Is the
   SDK published as a package a program outside pi can depend on, and does
   it read the same stored sign-ins?
4. **OpenAI's Decisions API.** What it needs (the pi docs say an API key, and
   that a ChatGPT sign-in does not work): confirm from pi's docs and
   OpenAI's, and give the price.
5. **The cheap tiers on these sign-ins.** A table from the catalogue: for
   `claude-haiku-5-5`, `claude-sonnet-5-5`, `gpt-6-luna`, `gpt-6.1-terra`,
   `gpt-6.2-sol`, `gpt-5.4-nano` and `gpt-5.4-mini`: list price in and out
   per million tokens, context window, output limit, thinking levels, image
   input. Note which are chat models and which are decision models.
6. **Limits of subscription use.** What OpenAI and Anthropic publish about
   rate limits or usage caps on their consumer plans when used through a
   coding agent, and anything in pi's `docs/subscriptions.md` or
   `docs/settings.md` that bears on running many short requests in a row.
7. **A sizing sketch.** An hour of two-person conversation is roughly 10,000
   to 12,000 words. Estimate tokens for the whole transcript with word
   timings in a compact form, and the list-price cost of one pass over it on
   each model in question 5. State your assumptions; this is arithmetic, not
   a measurement.

Budget: about 20 minutes.

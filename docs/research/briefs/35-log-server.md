You are a researcher with network access. You have no context beyond this
message. Investigate the question below against primary sources (official
documentation, source repositories, specifications, the nixpkgs and NixOS
option sets) and write one Markdown report. Cite the source of every claim
by URL; mark anything you could not confirm from a primary source as
UNVERIFIED. Facts first; a recommendation only at the end, and only one that
the facts support. Do not modify any file.

## The question

Where should one small application send its event log and its traces of
model calls, beyond a local file, and what would each choice cost to run?

## The situation

- **The application** is yarpod, a single-user editor for one podcast: a
  local Node 24 server in TypeScript with **no runtime dependencies** (it
  uses Node's built-ins, such as `fetch`, and runs other programs like
  `ffmpeg` as commands). It runs on three or four of the owner's laptops.
- **What it logs**: every editorial decision and every change to one; and a
  trace of every turn with a model (the prompt as sent, the reply, the model,
  the time taken, the cost), where a prompt or a reply is text of up to some
  tens of kilobytes. Volume: on the order of a thousand to ten thousand
  events per episode, one episode a week. Pictures and video are named by
  path, never stored in the log.
- **The owner's wish**: the log is written locally first (under
  `$XDG_STATE_HOME`), and also reaches a log server. His candidate is
  PostgreSQL on his home server. He is open to alternatives.
- **The home server** ("hub"): an Intel i7 MacBook Pro with 16 GB of memory
  running NixOS, already serving git, a headscale tailnet coordinator, a Nix
  binary cache and nightly restic backups to a Hetzner Storage Box. The
  owner calls it memory constrained. Everything on it is configured through
  NixOS modules in a flake. The laptops reach it over the tailnet and may be
  offline or away from it for days.
- **What matters**, in this order: nothing is lost when the server is out of
  reach; the store can be queried later (who changed what, which prompt made
  which picture, how the proposer's suggestions were corrected over many
  episodes); little memory and little upkeep on the server; it can be backed
  up with what is there (restic of files or of a dump); a ready-made viewer
  for model traces would be welcome but is not required.

## What to compare

For each option: the processes it needs and their documented memory needs;
whether nixpkgs has a package and NixOS a module (name them); how an
application with no dependencies would write to it (an HTTP endpoint that
`fetch` can call, a command-line client, or a client library it would have
to add); how it behaves when the server cannot be reached; how it is backed
up; its licence; and what viewing and querying it offers.

1. PostgreSQL alone, one table with a JSONB column. Include the ways to
   write to it without a client library: `psql` as a command, and an HTTP
   layer in front such as PostgREST.
2. An OpenTelemetry route: the OTLP/HTTP protocol from the application, a
   collector, and a store behind it (which stores are light enough?). Say
   what the GenAI semantic conventions define for model calls, and their
   stability status today.
3. Self-hosted tools made for traces of model calls: Langfuse and Arize
   Phoenix at least, and any other you find that fits. State exactly what
   each needs to run in its current version.
4. Log stores: Grafana Loki, VictoriaLogs, OpenObserve, or a better fit if
   you find one.
5. No server at all: a local SQLite or JSONL file per machine, carried to
   the server by replication or file sync (Litestream, restic, rsync), with
   queries run on the gathered files.

Also answer: what is the usual pattern for "write locally, forward when the
server is reachable, never lose or duplicate an event" (an outbox with
idempotent keys, say), and what does each option give for it?

## The report

Under 1200 words, plus one comparison table. Sections: Findings per option;
Comparison table; The forwarding pattern; Recommendation; Sources.

# A config folder for the prompts, and one log that reaches hub

Decided with the owner, one decision at a time, on 2026-12-19. Nothing here
is built.
It answers the two items under "Queued by the owner" in `decisions.md`. Facts
about the alternatives are in `docs/research/35-log-server.md`; the database
is configured in the owner's fleet repository (`hosts/hub/postgres.nix`).

## What exists

- The five prompts sent to models as instructions are files in the sources:
  `src/assist/instructions/{proposer,setup,enhance-still,enhance-video,learn}.md`.
  An installed copy cannot change them, so Learn's Accept fails there.
- Each episode has its own `yarpod/events.jsonl`: every change to the
  decisions and one line for everything generated or filed (ADR 0004).
- Only the proposer's call to a model is kept whole (prompt and reply, in
  `proposals/N.json`). Stills keep the prompt as sent. Setup, Enhance and
  Learn keep less.

## Part A: the config folder

1. **Where and what.** `$XDG_CONFIG_HOME/yarpod/` (default
   `~/.config/yarpod/`). It holds `prompts/`: one Markdown file for each of
   the five prompts above, and the fixed framing put around an image prompt,
   one file for each kind of still. All of it in one piece of work.
2. **The folder is the truth.** On first start the app copies each default it
   ships into the folder. From then on it reads prompts only from there, at
   every use, so an edit takes effect without a restart. "Reset" writes the
   shipped default over the file.
3. **Following a new default.** The folder remembers which default each file
   was copied from. When a new version ships a different default: a file the
   owner never changed is replaced; a file he changed is kept, and the app
   says the default has moved on and shows the difference.
4. **An editor in the app.** A "Prompts" panel: the five prompts, each with
   its text, Save, Reset, and a mark with a diff when it differs from the
   default. The files can also be edited with any editor.
5. **Learn writes there.** Accept installs a lesson into
   `prompts/proposer.md` in the folder, so it works from an installed copy.
   A lesson becomes the shipped default only by a commit to this repository.
   Prompts are per machine: a lesson accepted on one laptop is not on the
   other.

## Part B: the log

6. **One shape, two places.** Every event has an id (a UUID that sorts by
   time), a time, the machine, the episode, who did it and its type. yarpod
   always has one episode open, so every event has one. Each event is
   written to that episode's `events.jsonl`, which stays as it is (the
   episode still carries its own lineage), and to the machine's log, under
   `$XDG_STATE_HOME/yarpod/log/` (default `~/.local/state/yarpod/log/`).
   There are no exceptions. A change to a prompt is recorded in the episode
   that was open, since that episode caused it, and its line says that it
   applies to every episode on the machine. A prompt edited outside the app
   is found at the next start and recorded then. The machine's log has one
   job: it is the queue for hub. An event that reached the episode's file
   and not the machine's log, after a crash, is copied over when the
   episode is next opened; the ids make that safe to repeat.
7. **The machine's log is lines of JSON in monthly files**, with one small
   file that records how far forwarding has got. Not SQLite, which the
   research suggests: lines of JSON are what the episodes already use, need
   nothing new, and can be read with any tool. SQLite would add queries on
   the laptop; the database on hub gives those.
8. **Every turn with a model is traced whole**: who asked (proposer, setup,
   Enhance, Learn, stills, video), the runner and the model, the prompt as
   sent, the reply as it came, how long it took, how it ended, and the cost
   where it is known. One function runs every model, so no call can go
   untraced. Pictures and video are named by path. No key reaches the log.
9. **On hub, one table** in the `yarpod` database: the id as its key, the
   machine, the episode, the time, the type, who did it, and the whole event
   as JSON. The forwarder creates it if it is missing. A second arrival of
   the same id is ignored.
10. **Forwarding** runs inside the yarpod server, in the background: at
    start, after writes, and every few minutes. It sends what has not been
    acknowledged, in batches, through `psql`, which the launcher brings as
    it brings ffmpeg, so the app keeps no runtime dependency. Each attempt
    has a deadline; after a bounded number of failures it stops, says so in
    the header with the number of events waiting, and tries again at the
    next start or when asked. The address is in `config.toml` in the config
    folder; the password comes from the env file sops renders
    (`YARPOD_CRED` in `~/.config/yarpod-db/env`), never from the config. With no address, the log stays local.

## Not in this proposal

A viewer for the traces (SQL on hub only, for now); ids for the events of
episodes edited before this; syncing the config folder between machines.

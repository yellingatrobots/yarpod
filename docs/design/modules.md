# What each module offers the others

The installed editor has two entry points in the [Blood workspace](../../blood/workspace.blood):
`yarpod.main` in `blood/src/main.blood` runs the local server and `editor`
in `blood/ui/` runs in the browser. Both use `yarpod.core`. The HTTP
contract is in [api.md](api.md); the terms are in the [glossary](../../GLOSSARY.md).

An edit makes a round trip. The page sends a command with the revision it
saw. The server checks it against the episode aggregate and appends events
to `yarpod/events.jsonl`, or refuses it. The reply contains the new
projection. A server-sent event tells other tabs to read it. On reopen the
server replays the log, not the last page or the last `decisions.json`
([ADR 0006](../adr/0006-the-event-log-is-the-episode.md)).

## `yarpod.core` — `blood/src/core/`

Pure, with no files, processes, clock or browser handles. `types.blood`,
`time.blood` and `rules.blood` define the shared contract. Ranges are
half-open and positions are whole frames at 24 per second. The source
clock measures the recording; the output clock measures the edited show.

- `parse_episode` and `parse_decisions` validate incoming JSON. A new
  episode starts with `default_decisions` and an empty slot has `empty_slot`.
- `read_events`, `replay_events` and the `project_*` functions recover the
  decisions, history, editor place, work, media and credits. Old event
  shapes are read without rewriting the log.
- `derive(episode, decisions)` produces the `Timeline`: pictures, sounds
  and markers on the output clock. `clock.blood` maps between clocks.
  The editor and renderer consume this result; neither invents an edit.

## `yarpod.ingest` — `blood/src/ingest/`

`load_episode` scans the [episode folder](../../README.md#an-episode-folder),
probes the takes, measures claps and screen-share activity, and reads
podio's transcripts and analysis. `run_podio_prep` prepares missing takes;
`--no-prep` allows raw takes without words. `join.blood` aligns a host's
split recording against the other host and records the absence in
`Take.away`. `episode.json` caches measurements, not editorial decisions.
`turns_of`, `peaks_of`, `fine_peaks_of` and `file_peaks_of` supply the
script and waveforms.

`YELLING_AT_ROBOTS_LIBRARY` supplies `opening_sequence.mp4`,
`closing_credits.mp4`, the optional `hackers_opening_sequence.mp4` and
`MX/31 70S COP SHOW/POOR BUT HONEST s.AIF`. Ingest measures these too.

## `yarpod.render` — `blood/src/render/`

`plan.blood`, `layout.blood` and `graph.blood` turn the same timeline into
ffmpeg arguments for preview and final output. `render_chunk` caches a
stretch of one stream. `render_still` gives a JPEG at an output frame;
`render_share` gives an uncropped frame of a share. `render_final` reports
progress as it assembles batches into an H.264 movie with 24-bit PCM for
`podio master`. The title font and its licence live in `blood/assets/fonts/`.
See [ADR 0002](../adr/0002-the-preview-is-the-render.md).

## `yarpod.assist` — `blood/src/assist/`

`propose` turns the conversation into proposed decisions, their reasons
and a log. The module also refines edges, drafts notes and setups, enhances
prompts and compares proposals with the accepted edit for Learn. Runner
adapters own the subprocess arguments, deadlines and reply validation.
The server decides which results to accept. The instruction sources live
in `blood/assets/instructions/`; `blood/judge/run instructions` checks their embedded
copies. Learn's Accept needs a writable checkout.

## `yarpod.generate` — `blood/src/generate/`

`catalogue.blood` reads the model data in `blood/assets/catalogue.json`.
Stills, video and bake-off workers report progress, files, refusals and
failures. The provider interface separates the Comfy client from the
stand-ins used in tests. Reservation and submission are distinct steps:
the owner records them so a restart need not guess whether to submit a
paid request again. Generation does not edit the timeline.

## `yarpod.server` — `blood/src/server/`

`cli.blood` resolves the recording, library and state directories.
`lock.blood` excludes a second writer. `store.blood` opens and appends the
log, importing legacy decisions only when needed. `app.blood` and
`routes.blood` handle commands and queries. The loop in `main.blood` owns
the aggregate, serves HTTP on loopback and sends revision and job events.
Workers run long jobs; the owner records their results. `resume.blood`
handles interrupted work. `master.blood` coordinates rendering and
mastering; `save.blood` checks the current master and files the selected
assets in the library. Save is not how an edit becomes durable.

## `editor` and `web` — `blood/ui/` and `blood/web/`

`ui/app.blood` receives events and draws the page from projections.
`commands.blood` sends edits; `place.blood` persists selection, view and
preferences. The player, listening passes, tracks, inspector, galleries,
notes and recording controls live here, not in the host. `web/src/`
compares successive page descriptions and describes what to change.
`web/js/page.js` applies those changes and delivers browser events;
`ui/host.js` holds browser resources such as MediaSource, Web Audio,
EventSource and the clipboard. The HTML and styles live beside `host.js`
in `blood/ui/`. `static.blood` serves the document at `/`, its two styles,
the two host modules and `ui.wasm` only. It never serves source folders.

## Builds and comparisons

[ADR 0007](../adr/0007-blood-native-and-wasm.md) explains the two targets.
`nix flake check` builds the native command and Wasm page and checks the
Blood workspace. The installed page at `/` loads `/blood/host.js` and
`/blood/ui.wasm`. The local and installed layouts match. The server streams
movie byte ranges; this is the only intended difference in behaviour.

`blood/judge/run` caches a Git archive of `22b8daa`, extracts a fresh
reference tree per invocation and runs the comparisons beside it. Neither
building nor running the editor needs that history. The adapters exercise
native Blood and Wasm with the original tests. `blood/judge/stage/` is a
test-only Wasm entry point for the browser stand-ins. The server and
generation fixtures are separate executables, not production routes. See
[How it is judged](../../README.md#how-it-is-judged) for commands, what each
check covers, differences and the episode 29 comparison. Run editors only
on disposable copies when testing real recordings.

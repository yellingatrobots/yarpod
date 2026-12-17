# Brief: server (HTTP and the episode's state)

You own: `src/server/**` and `test/server/**`.

Build the server described in `docs/design/api.md`. It joins the other
modules, which are being written at the same time, so everything it needs
from them is passed in.

## Shape

- `app.ts`: `createApp(deps)` returns a Node `http` request handler. `deps`
  holds the episode and the functions from `docs/design/modules.md`
  (`derive`, `parseDecisions`, `defaultDecisions`, `turnsOf`, `peaksOf`,
  `renderChunk`, `renderStill`, `renderFinal`), the store, and the
  directories. Tests pass stand-ins; `main.ts` passes the real ones.
- `store.ts`: the episode's state in `<episode folder>/yarpod/`:
  `decisions.json` (written whole, to a temporary name and renamed) and
  `events.jsonl` (append-only: one line per accepted change with time,
  revision and the ops; and one per proposer run later). `revision` rises by
  one per accepted change and survives a restart. When the episode folder is
  read-only, keep the state under `$XDG_STATE_HOME/yarpod/<folder name>/`.
- The routes of `docs/design/api.md`, exactly. `POST /api/decisions` applies
  the ops to a copy, runs `parseDecisions` on the result, and on a
  `DecisionError` answers 422 with its message and changes nothing. The
  timeline is derived once per revision and kept.
- Chunks: `GET /api/chunk/video/:n` and `/audio/:n` call `renderChunk` for
  output frames `[48n, min(48n + 48, timeline.frames))`, answer 404 past the
  end, stream the file, and set `x-render-ms`. Requests for the same chunk
  that arrive while it renders share one render.
- Static files: `/` serves `src/ui/index.html`; `/ui/*` serves `src/ui/`;
  `/core/*` serves `src/core/`. A `.ts` file is served as JavaScript with
  its types stripped (`stripTypeScriptTypes` from `node:module`) and
  `Content-Type: text/javascript`; strip once and keep the result until the
  file changes. Refuse any path that leaves those folders.
- `GET /api/events`: server-sent events; a `state` event on every accepted
  change; job events for the final render.
- `main.ts`: `node src/server/main.ts <episode folder> [--port N] [--no-open]`.
  It loads the episode, opens the store (starting from `defaultDecisions`
  when there is none), listens on `127.0.0.1` (default port 4930, the next
  free one when taken), prints the URL, and opens it with `xdg-open` unless
  told not to. It imports the real modules from `src/core/index.ts`,
  `src/ingest/index.ts` and `src/render/index.ts`, which may not exist in
  your worktree yet: keep `main.ts` to wiring only, and exclude nothing from
  the type check. If the type check cannot pass without those modules, write
  `main.ts` against small local declarations in `src/server/deps.ts` that
  restate the signatures, and say so under "Contract".

## Tests

With stand-in dependencies, through real HTTP on an ephemeral port:

- state round trip; a `put` and a `remove`; a stale `revision` gives 409 and
  changes nothing; an invalid set gives 422 and changes nothing; the event
  log gains exactly one line per accepted change; the revision survives a
  restart of the store.
- chunk routes: the right range is asked of `renderChunk`, including the
  short last chunk; 404 past the end; two simultaneous requests cause one
  render.
- static: a `.ts` file arrives as JavaScript that a `new Function` or
  `import` accepts; a path with `..` is refused.
- property test: any sequence of valid ops applied one request at a time
  ends in the same decisions as applying them to a plain list.

Budget: 40 minutes.

# Brief: server, second part (starting point, setups, generation, master)

You own: `src/server/**` and `test/server/**`.

The server, core, ingest, render, assist and generate modules are joined on
your branch. Add the routes in `docs/design/api.md` from "The starting
point" to the end of the file, exactly as written there, on top of what the
server already does. The functions to call are the exports of
`src/assist/index.ts` (`propose`, `setupFor`, `enhance`) and
`src/generate/index.ts` (stills, video, the catalogue, the ledger, jobs, the
bake-off, filing); read those two files first and use what is there.

Also, in this brief:

- Replace the by-path loading in `src/server/deps.ts` with plain imports of
  the modules' `index.ts` files, now that they exist, and keep `createApp`
  taking its dependencies as an argument so the tests still pass stand-ins.
- On first open of an episode with no stored decisions, `main.ts` starts the
  starting-point job and applies the proposal when it is done, so the owner
  finds an edit waiting. Until then the state holds the default decisions.
  A flag `--no-propose` turns it off.
- Every proposer run, with its note, is also a line in the event log.
- The episode's generated files and its credit ledger live in the episode's
  state folder (`<state>/generated/`, `<state>/ledger.jsonl`); finished
  videos and chosen stills are filed in the library by generate's filing
  code.
- `POST /api/render` with `master`: run `podio master <mov>` with a
  deadline of 30 minutes; check `podio master --help` for its output naming.
- Jobs are reported on `/api/events` as the existing render job is, with
  `kind` one of `starting-point`, `stills`, `video`, `bakeoff`, `render`.
  `GET /api/jobs` lists the jobs of this run of the server with their last
  state, for an interface that connects late.

Model and generation calls are not authorized in your tests: pass stand-ins
for `propose`, `setupFor`, `enhance` and everything from generate.

## Tests

Through real HTTP with stand-ins: each new route's happy path; a proposal
applied carries a filled slot over to the nearest segment; a video job that
finishes sets the slot's video as a new revision and files nothing outside
the folders it is given; a job over the ceiling fails with its message and
calls nothing; `/api/file` refuses a path outside its two folders, including
through `..` and through a symlink; first open starts exactly one
starting-point job and applies it.

Then once by hand, and say what happened: start the real server on
`~/.cache/yarpod/research/ep29-prep/` with `--no-open --no-propose` on a
free port, and call `GET /api/models`, `GET /api/ledger` and
`GET /api/proposals` (a proposal already exists there).

Budget: 40 minutes.

## One thing not yet on your branch

`setupFor` and `enhance` are being written at this moment by another worker.
Their signatures are fixed:

```ts
export function setupFor(
  episode: Episode,
  decisions: readonly Decision[],
  segmentId: string,
  options?: { runner?: RunnerChoice },
): Promise<{ topic: string; bullets: string[]; log: unknown }>;

export function enhance(
  text: string,
  target: "still" | "video",
  options?: { runner?: RunnerChoice; still?: string },
): Promise<{ text: string; log: unknown }>;
```

If `src/assist/index.ts` on your branch does not export them yet, restate
these two types in `src/server/deps.ts`, load the two functions from
`src/assist/index.ts` at start-up by name, fail at start-up with a clear
message when they are missing, and say so under "Contract".

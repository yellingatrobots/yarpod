# What each module offers the others

The types are in `src/core/types.ts`, the rules in `src/core/rules.ts`, the
HTTP interface in `docs/design/api.md`. Those three files and
`src/core/time.ts` are frozen while modules are built in parallel: a worker
who needs one changed says so in the report and does not edit it.

A module imports another only through the file named here.

## core: `src/core/index.ts`

Pure. Runs in Node and in the browser.

```ts
/** The timeline of an episode as decided. Asserts what parseDecisions guarantees. */
export function derive(episode: Episode, decisions: readonly Decision[]): Timeline;

/** Untrusted JSON to decisions valid for this episode, or a DecisionError naming what is wrong. */
export function parseDecisions(value: unknown, episode: Episode): Decision[];
export class DecisionError extends Error {}

/** Untrusted JSON to an Episode, or an Error naming what is wrong. */
export function parseEpisode(value: unknown): Episode;

/** The least a new episode needs: the show is the whole recording, nothing cut. */
export function defaultDecisions(episode: Episode): Decision[];

/** Where a moment of the recording falls in the finished show; null when it is not in it. */
export function sourceToOut(episode: Episode, timeline: Timeline, source: Frame): Frame | null;
/** The moment of the recording an output frame shows; null for clips and black. */
export function outToSource(episode: Episode, timeline: Timeline, out: Frame): Frame | null;

/** The part a source frame belongs to, and the frame within it. */
export function partAt(episode: Episode, source: Frame): { part: Part; frame: Frame };

/** The cover a cut gets when nobody says otherwise: the host talking before it, then the other. */
export function defaultCover(episode: Episode, cut: Range): Cover;

/** A slot with nothing chosen. */
export function emptySlot(): Slot;
```

## ingest: `src/ingest/index.ts`

```ts
/**
 * Read an episode folder: find the parts and files, measure them, read podio's
 * outputs onto the part clock, find claps and screen-share activity. The
 * result is cached in `<dir>/yarpod/episode.json` and reused while the files
 * it was made from are unchanged.
 */
export function loadEpisode(dir: string, options?: { library?: string }): Promise<Episode>;

/** The two transcripts as speaker turns on the source clock. */
export function turnsOf(episode: Episode): Turn[];

export function peaksOf(episode: Episode, framesPerPeak: number): Promise<Peaks>;
```

An episode folder holds, flat or in one subfolder per part (`pt1`, `pt2`):
`josh.mp4`, `josh.wav`, `ian.mp4`, `ian.wav` (the second host's files may be
named `foz`), any `screenshare*.mp4`, and after `podio prep --keep-temp kept`:
`<host>_prepped.mov` and `kept/<host>/<host>_transcript.json`,
`<host>_manifest.json`, `audio_analysis.toml`. A take uses the prepped `.mov`
when it exists and the raw `.mp4` otherwise, in which case it has no words.

The library (`$YELLING_AT_ROBOTS_LIBRARY`) supplies the show's assets:
`opening_sequence.mp4`, `closing_credits.mp4`,
`MX/31 70S COP SHOW/POOR BUT HONEST s.AIF`.

## render: `src/render/index.ts`

```ts
/** Render one stretch of the timeline, or return the cached file that already shows it. */
export function renderChunk(
  episode: Episode,
  timeline: Timeline,
  request: ChunkRequest,
  cacheDir: string,
): Promise<{ path: string; renderMs: number }>;

/** A JPEG of one output frame. */
export function renderStill(
  episode: Episode,
  timeline: Timeline,
  out: Frame,
  width: number,
  cacheDir: string,
): Promise<{ path: string }>;

/** The whole show as H.264 with 24-bit PCM in a `.mov`, the input `podio master` expects. */
export function renderFinal(
  episode: Episode,
  timeline: Timeline,
  outPath: string,
  onProgress: (fraction: number) => void,
): Promise<void>;
```

## assist: `src/assist/index.ts`

```ts
/** A starting point for the episode: decisions, each with its reason. */
export function propose(
  episode: Episode,
  options: { note?: string; runner?: RunnerChoice },
): Promise<{ decisions: Decision[]; log: ProposalLog }>;
```

## Material to develop against

- Episode 29, prepared: `~/.cache/yarpod/research/ep29-prep/`. It is an
  episode folder as described above (raw files, `josh_prepped.mov`,
  `ian_prepped.mov`, `kept/`). Read-only.
- Episode 30 part 1, raw, with screen shares:
  `/home/jshlyd/sbox/yellingatrobots/ep30/pt1/`. Read-only.
- The library: `/home/jshlyd/sbox/yellingatrobots/`. Read-only.
- Measured facts to test against: `docs/research/13-show-anatomy.md` (claps
  in ep29 at 14.660, 543.634, 2173.576 and 3561.025 s; in ep30/pt1 at
  58.839 s), `05` (file inventory; `pt1/screenshare2.mp4` shows something
  from 728.000 s, `screenshare1.mp4` from 883.125 s), `09` (share layouts and
  their filter graphs in `docs/design/screen-share-layouts/filters.md` of the
  main checkout at `/home/jshlyd/tech/yarpod`).
- Working references, throwaway, in the main checkout:
  `/home/jshlyd/tech/yarpod/prototypes/chunked-preview/` (chunk rendering and
  the Media Source player, measured gap-free) and
  `/home/jshlyd/tech/yarpod/prototypes/watchdown/` (the interface the owner
  chose: variants A and C, with B's script pane).

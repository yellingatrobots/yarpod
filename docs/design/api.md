# The server's interface

What the browser asks of the server. Types are those of `src/core/types.ts`.
Everything is JSON unless stated. Errors are `{ "error": string }` with a 4xx
or 5xx status; the interface shows the message and never guesses.

## State

`GET /api/state`

```ts
interface State {
  /** Rises by one on every change to the decisions. */
  revision: number;
  episode: EpisodeView;
  decisions: Decision[];
  timeline: Timeline;
}

/** The Episode without its words, which `/api/turns` serves. */
interface EpisodeView {
  number: number;
  frames: Frame;
  parts: {
    id: string;
    offset: Frame;
    frames: Frame;
    claps: Frame[];
    shares: { id: string; active: Range[] }[];
    /** Where podio bleeped a word, on the source clock, in whole frames. */
    bleeps: { host: HostId; range: Range; term: string }[];
  }[];
}
```

`POST /api/decisions`, body `{ revision: number; ops: Op[] }`

```ts
type Op = { op: "put"; decision: Decision } | { op: "remove"; id: string };
```

`put` adds the decision or replaces the one with the same id. The body's
`revision` must be the current one; otherwise 409 and nothing changes. The
ops are applied in order, the result is parsed as a whole, and either all of
it is accepted or none of it. The answer is the new `State`. Every accepted
change is appended to the episode's event log.

A slot's video or voice-over must be a file inside the episode's state
folder or the library: 403 when it is elsewhere, 422 when it is not there.

While the episode is still being prepared and read, every route answers 503
with `retry-after`.

## Preview

The timeline is cut into chunks of `CHUNK_FRAMES` (48). Chunk `n` covers
output frames `[48n, 48n + 48)`; the last one may be shorter.

- `GET /api/chunk/video/:n?rev=R`: a fragmented MP4 holding H.264 for that
  chunk, its first frame a keyframe, timestamps starting at 0.
- `GET /api/chunk/audio/:n?rev=R`: a fragmented MP4 holding FLAC, 48 kHz
  stereo, exactly 2000 samples per frame of the chunk.

Both render on demand and are cached by what they show, so a chunk that a
change did not touch is never rendered twice. `rev` only defeats the
browser's cache. Header `x-render-ms` reports the render time, `0` for a
cache hit. The player appends video and audio to separate Media Source
buffers, each with `timestampOffset` at the chunk's start
(`docs/research/14-chunked-preview-spike.md`).

- `GET /api/frame?out=N&width=W`: a JPEG of output frame `N`, `W` pixels
  wide (default 320). For film strips and thumbnails.

### The show without one decision

For auditioning a cut: what the show is without it.

- `GET /api/without/:decisionId`: `{ revision: number; timeline: Timeline }`,
  the timeline derived from the current decisions with that one left out.
  404 when there is no such decision (`.` and `..` are never one); 422 when
  what is left is not a valid set of decisions (the show itself cannot be
  left out).
- `GET /api/without/:decisionId/chunk/video/:n?rev=R` and
  `GET /api/without/:decisionId/chunk/audio/:n?rev=R`: chunk `n` of that
  timeline, made and cached exactly as the chunks of the show are.

## Words and sound

- `GET /api/turns`: `Turn[]`, the two transcripts merged into speaker turns.

```ts
interface Turn {
  host: HostId;
  /** Source clock. */
  range: Range;
  words: { text: string; range: Range }[];
}
```

- `GET /api/peaks`: `{ framesPerPeak: number; hosts: Record<HostId, number[]> }`,
  one loudness value from 0 to 1 per `framesPerPeak` source frames.
- `GET /api/peaks/fine?start=S&end=E`:
  `{ peaksPerFrame: number; range: Range; hosts: Record<HostId, number[]> }`,
  `peaksPerFrame` (8) loudness values from 0 to 1 for each source frame of
  `range`, which is `[S, E)` cut down to the episode. For drawing sound
  closely enough to place a cut. At most 2880 frames (two minutes) a
  request: 400 beyond that. Two windows are decoded at a time and the rest
  wait; 503 when more than 32 are waiting.
- `GET /api/peaks/file?path=P`: `{ framesPerPeak: number; peaks: number[] }`,
  one loudness value from 0 to 1 per `framesPerPeak` (1) frames of the
  sound file at the absolute path `P`, from its first frame. For the tracks
  that draw a voice-over, the music and the credits' sound. `P` must be the
  file of a sound on the current timeline whose role is not `host`: 404
  otherwise. A file is measured once and kept while it does not change.

## Work that takes time

- `POST /api/render`: start the final render. `{ job: string }`. 409, naming
  the decisions, while a voice-over that plays in the show is not finalized.
- `GET /api/events`: server-sent events, one JSON object per message:
  `{ type: "job"; job: string; kind: string; state: "running" | "done" | "failed"; progress?: number; message?: string; result?: unknown }`
  and `{ type: "state"; revision: number }` when the decisions change.
- `GET /api/jobs`: every job of this run, in the shape of the `job` event.
  The kinds are `starting-point`, `stills`, `video`, `bakeoff`, `render`,
  `voice-over`, `finalize` and `learn`.

## The starting point

The first time an episode is opened (no decisions stored yet) the server
starts a starting-point job by itself and applies its result. It is applied
only if the decisions are still the ones the job started from, apart from
the art decision, which is kept; otherwise the proposal waits to be applied
by hand.

- `POST /api/starting-point`, body `{ note?: string; runner?: "claude" | "codex" }`:
  run the proposer. `{ job: string }`. When it is done the proposal is stored
  under the next number and the job's `result` is `{ proposal: number }`. It
  does not change the decisions.
- `GET /api/proposals`:
  `{ n: number; note: string; runner: string; createdAt: string; frames: Frame; cuts: number; segments: number }[]`.
- `GET /api/proposals/:n`: `{ n; note; decisions: Decision[]; timeline: Timeline }`,
  the timeline derived from them, for comparing with the current one.
- `POST /api/proposals/:n/apply`, body `{ revision: number }`: replace the
  decisions with the proposal's. A slot that already has a video or a
  voice-over is carried over to the proposal's segment nearest in time (and
  the closing's to the closing). The art decision is kept as it is. The
  answer is the new `State`.

## Segment setup and Enhance

- `GET /api/setup/:segmentId`: `{ topic: string; bullets: string[] }`, what
  was said in that segment. Kept until the decisions change.
- `POST /api/enhance`, body `{ text: string; target: "still" | "video"; still?: string }`:
  `{ text: string }`, the owner's prompt made more explicit. The interface
  keeps the original for Undo.

## Generation

- `GET /api/models`: the video models for a picker.

```ts
interface ModelView {
  id: string;
  name: string;
  provider: string;
  /** Shown as a chip wherever a model can be picked. */
  gate:
    | "none"
    | "anti-deception"
    | "needs-permission"
    | "blocks-real-people"
    | "bans-parody"
    | "unknown";
  gateNote: string;
  credits8: number | null; // null when the model cannot do that length
  credits12: number | null;
  output: string; // for example "720p, silent"
}
```

- `GET /api/ledger`:
  `{ creditsPerUsd: number; ceilingCredits: number; reservedCredits: number }`.
- `POST /api/slots/:decisionId/stills`, body `{ prompt: string; count?: number }`:
  `{ job }`. `count` is how many alternates to make, each by its own agent:
  a whole number from 1 to 6, and 3 when it is left out; 400 for any other.
  409 while a set for the same slot is still being made. The job's `result`
  is
  `{ candidates: ({ file: string; reply: string } | { refused: string } | { failed: string })[] }`:
  `refused` carries the model's words, `failed` what went wrong with that
  one alternate. While it runs, the job has one event for each agent that
  ends: its `progress` is the share of agents that ended and its `message`
  says how many.
- `GET /api/stills`: the newest set of stills for each slot and each kind
  of art, as
  `{ for: { slot: string } | { art: "cover" | "thumbnail" }; job: string; state: "waiting" | "running" | "done" | "failed"; prompt: string; time: string; candidates: (candidate | null)[]; error?: string }[]`.
  - A set is listed from the moment it is asked for, with one place for
    each alternate. A place is `null` until that alternate's agent ends.
    `waiting` is a set whose turn has not come. `time` is when the set was
    asked for.
  - `failed` is a set that broke as a whole, with why in `error`. Its
    places hold what its agents made before it broke. A set whose pictures
    were made and whose line could not be written to the event log is
    `failed` with all its candidates.
  - A set that ended in an earlier run of the server is read from the event
    log: its `time` is when it ended, and a candidate whose picture was
    since removed is a `failed` that says so. The log holds no candidates
    for a set that failed as a whole, so after a restart the newest set
    that ended with candidates is listed in its place.
  - The page shows stills from this list and from nothing else. It asks for
    the list again on every `stills` job event, when it loads, when its
    connection comes back, and every ten seconds while a set is being made,
    so that a page which missed a set's end still learns of it. It reads
    the list once at a time. When the server does not answer three times,
    the page says the list is stale and no longer holds Generate for it.
- `POST /api/slots/:decisionId/video`, body
  `{ still: string; prompt: string; model: string; seconds: 8 | 12 }`:
  `{ job }`. When it is done the video is filed in the library, the
  decision's slot gets it as a new revision, and the job's `result` is
  `{ media: Media }`, or `{ refused: string }` with the model's words.
- `POST /api/bakeoff`, body
  `{ still: string; prompt: string; seconds: 8 | 12; models: string[] }`:
  `{ job }`; `result` is one entry per model:
  `{ model: string; media?: Media; refused?: string; failed?: string; seconds: number }[]`.
- `POST /api/art/:kind/stills`, `kind` is `cover` (square) or `thumbnail`
  (16:9), body `{ prompt: string; count?: number }`: `{ job }`, a `stills`
  job with the `count` (and its 400), the 409 while a set of the same kind
  is still being made, and the result that a slot's stills job has. The prompt is the owner's,
  used as written, and can be asked for at any time. The interface keeps the
  two prompts in the art decision (kind `art`, id `art`, at most one), which
  it writes through `POST /api/decisions` like any other; that decision
  places nothing in the show.
- `POST /api/art/:kind/pick`, body `{ still: string }`: `{ file: string }`.
  The candidate is filed in the library's `ASSETS` folder for this episode.
  A cover is filed as `podcast_cover.png` at the size it was made: it is
  never scaled or cropped. A thumbnail is scaled to fill 1280x720 (cropped
  about the centre when its shape differs) and filed as
  `video_thumbnail.jpg`. A file is never replaced: when the name is taken, the next free
  one is used (`podcast_cover_2.png`). `still` must be a picture inside the
  episode's `yarpod/generated` folder: 403 for a file elsewhere, 404 for none.
- `GET /api/art`: `{ cover: string | null; thumbnail: string | null }`, the
  filed file of each kind that was written last.
- `GET /api/file?path=P`: a generated file, for showing candidates and
  results. Only paths inside the episode's `yarpod` folder or the library's
  `ASSETS` folder for this episode are served.

A job that would take the ledger over its ceiling fails before anything is
sent, with a message that says so.

## Final render and master

- `POST /api/render`, body `{ master?: boolean }`: render the final `.mov`;
  with `master`, run `podio master` on it afterwards. `result` is
  `{ mov: string; mastered?: string }`.

## Voice-over

The voice-over for a slot is recorded on this machine through podio.

- `GET /api/devices`: `{ id: string; name: string }[]`, the microphones
  podio lists.
- `POST /api/slots/:decisionId/voice-over/start`, body `{ device?: string }`:
  start recording. `{ job }`. One recording at a time (409 otherwise); 400
  for a device name that cannot be one.
- `POST /api/slots/:decisionId/voice-over/stop`: stop it. The recording is
  prepared with Josh's settings and no bleeping, filed with the episode's
  generated files, and becomes the slot's voice-over in a new revision:
  `{ recorded, finalized: null, range, offset }`, with `range` the whole
  recording and `offset` 8 frames, whatever the slot held before. The answer is the new `State`.
- `POST /api/slots/:decisionId/voice-over/finalize`: `{ job }`, of kind
  `finalize`. The job sends the recording as the microphone gave it through
  podio with Josh's settings and with bleeping, and puts the result in the
  voice-over's `finalized` in a new revision. Its `result` is
  `{ media: Media; bleeps: number }`. 404 when the slot has no voice-over;
  409 when it is finalized already, when a finalize job for the slot runs,
  and when the file the microphone gave is gone. When the slot's voice-over
  is not the recording the job started from by the time podio ends, the job
  fails and nothing changes. In, Out and the offset are not the job's: a
  change to them while it runs is kept.
- `DELETE /api/slots/:decisionId/voice-over`: remove it from the slot. The
  answer is the new `State`.

A voice-over's In, Out and offset change as any decision does, through
`POST /api/decisions`.

## Settings

What this machine remembers for every episode, kept in
`$XDG_CONFIG_HOME/yarpod/settings.json` (default
`~/.config/yarpod/settings.json`), which the server writes whole.

- `GET /api/settings`: `{ microphone: string | null }`. `microphone` is the
  name of the device the owner picked last, as `/api/devices` names it;
  null when he has picked none. A file that is missing reads as null. A
  file that is not what the server writes is a 500 that names it.
- `PUT /api/settings`, body `{ microphone: string | null }`: keep it. The
  answer is what was kept. 400 for another shape.

## Learn

- `POST /api/learn`, body `{ runner?: "claude" | "codex"; replay?: boolean }`:
  `{ job }`. The job reads what the owner changed after the last applied
  proposal and the notes he gave, drafts an edit to the proposer's
  instructions, and with `replay` runs the edited instructions on this
  episode again. Its `result` is
  `{ corrections: string[]; reasons: string[]; diff: string; lesson: string; replay?: { before: string; after: string; changes: string[] } }`,
  where `lesson` names the draft.
- `POST /api/learn/accept`, body `{ lesson: string }`: replace the proposer's
  instructions with that draft. `{ accepted: true }`. Nothing else ever
  writes that file. 404 when there is no such draft; 409 when the
  instructions have changed since the draft was made, and 409 when they
  cannot be written because yarpod runs from a built copy of its sources.

## The event log

`events.jsonl` in the episode's state folder is the episode's lineage: one
JSON object per line, each with `time` (ISO 8601) and `type`, appended and
never rewritten. Besides every change to the decisions and every proposer
run, it has one line for each thing generated or filed, written when the
work ends, well or badly. A line holds what the work was given and what the
browser was told came of it, and nothing else: no conversation log, no key.

Lines are written one after another, in the order the work ended, each
whole whatever its length.

The Comfy key is struck out of every string and every field name of every
line, `change` lines too, where the line is written: a key pasted into a
prompt, or quoted in an error, is `<redacted>` in the log. `decisions.json`
is not treated so: a key pasted into a prompt is kept there as typed.

- `change`: `{ revision, ops }`, an accepted `POST /api/decisions` or a
  change the server made itself. Prompts are in here, as decisions are put.
- `proposer`, `proposal-applied`, `lesson-accepted`: a proposer run, a
  proposal applied, a lesson accepted.
- `stills`: `{ job, for, prompt, sent, candidates }`. `for` is
  `{ slot: <decision id> }` or `{ art: "cover" | "thumbnail" }`; `prompt` is
  the owner's text and `sent` the whole text the image model was handed, the
  prompt inside the show's scaffold as it was that day; `candidates` is the
  job's result. `error` in its place when the job failed.
- `video`: `{ job, slot, model, seconds, still, prompt, outcome }`, where
  `outcome` is `{ file, credits }` for a video filed and placed,
  `{ refused }` with the model's words, or `{ failed }` with the error.
- `bakeoff`: `{ job, still, prompt, seconds, models, results }`, `models`
  being the ids that were asked for and `results` the job's result; `error`
  in place of `results` when the job failed. A video that could not be
  measured is its own model's `failed`, with the file named; the other
  models' results stand.
- `enhanced`: `{ target, before, after }`; `error` in place of `after` when
  the model call failed.
- `art-filed`: `{ kind, still, file }`; `error` in place of `file` when the
  filing failed.
- `still-filed`: `{ slot, still, file }`, the candidate a slot's video was
  made from, filed in the library when the video was placed; `file` is the
  name the library gave it, which has a number when the name was taken.
  `error` in place of `file` when the filing failed.
- `voice-over`: `{ slot, file }`, a recording placed in its slot; `error` in
  place of `file` when it was stopped but could not be placed.
- `voice-over-finalized`: `{ slot, recorded, file, bleeps }`, podio's
  finished sound for the recording at `recorded`, placed in its slot;
  `error` in place of `file` and `bleeps` when the job failed.
- `rendered`: `{ revision, mov, mastered? }`; with `error` when the render or
  the master failed.

The lines the server records are one type, `LogLine` in
`src/server/lineage.ts`, a member per `type`: a line with a field missing or
of the wrong kind does not compile.

A request that was refused before any work started (a 4xx) leaves no line.
When a line cannot be written, the job fails, or the request answers 500,
and the message says what was made all the same.

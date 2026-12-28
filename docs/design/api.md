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
    shares: { id: string; active: Range[]; width: number; height: number }[];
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
- `GET /api/share?part=P&share=S&frame=N`: a JPEG of frame `N` of a screen
  share as it was recorded, uncropped and without the hosts. The page moves it
  while the owner drags. 404 for a share or a frame that there is not.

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
  `{ type: "job"; job: string; kind: string; slot?: string; state: "running" | "done" | "failed"; progress?: number; message?: string; result?: unknown }`
  and `{ type: "state"; revision: number }` when the decisions change. A
  stream that opens is told the revision and the jobs that run. What has
  ended is in the list.
- `GET /api/jobs`: every job there ever was in this episode, the oldest
  first, a projection of the event log, in the shape of the `job` event with
  its `time`. The kinds are `starting-point`, `stills`, `video`, `bakeoff`,
  `render`, `voice-over`, `finalize`, `learn`, `save` and `notes`.

The request for work of any kind is in the event log before it is answered.
A server that starts goes on with all that was asked for and has not ended,
under the same job:

- stills: the agents that had not ended run again;
- a video, and each video of a bake-off: from its last event, by the job that
  Comfy gave. One that was never sent is sent. One that was about to be sent,
  and that no event says Comfy took, is not sent again;
- a render: the show as it was at the revision that was asked for; only
  mastered when it was rendered already;
- Finalize, Learn and the proposer: from the start;
- a voice-over that was stopped: placed. One that was still
  being recorded cannot be gone on with: it ends, and says where its file is.

## Where the owner is

- `GET /api/place`:
  `{ decision: string | null; marks: { start: Frame; end: Frame | null } | null; view: "watch" | "review"; script: boolean; panel: string | null; preferences }`,
  a projection of the event log. `decision` is the one that the owner
  selected, made or changed last. `preferences` are
  `{ stillsCount; stillsVariety; cutRoll; transitionRoll; hiddenTracks; coverTitle; thumbnailTitle }`,
  of this episode.
- `POST /api/place`, body one of `{ decision }`, `{ marks }`,
  `{ view, script, panel }` and `{ preference, value }`, or `{ steps }`, a list
  of them in their order, taken all or none: the same answer. An
  event is written when it says something new. 404 for a decision that is
  not there, or that is the art; 400 for anything else. The page sends steps of one kind that
  come within 0.3 s of each other as one, the last. The playhead as it moves
  and the zoom are not sent.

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
- `POST /api/undo` and `POST /api/redo`, body `{ revision: number }`: undo the
  owner's last change, or do again the last one he undid.
  `{ state: State; label: string; decision: string | null; kept: string[] }`:
  what it was, and the decision to be at. A segment that something was made
  for since stays when the change that brought it is undone: `kept` has the
  names, and the next Undo goes on past it. 409 when there is nothing to undo
  and when the page shows an older revision. `history` in
  the `State` has `{ undo, redo }`: what the next of each is about, or null.
  - What a job put in a slot is not the owner's change: it is not undone, and
    it stays when an edit beside it is.
  - An edit after an Undo leaves nothing to redo.
  - A proposal is undone whole. What is in the slots by then, and the stills
    and videos, go back to the decisions they came from; the art stays.
- `POST /api/proposals/:n/apply`, body `{ revision: number }`: replace the
  decisions with the proposal's. A slot that holds anything (a prompt, a
  pick, a video, a voice-over), or that anything was made for, is carried over to the proposal's segment
  nearest in time, and the closing's to the closing. One that the proposal
  has no segment for stays, at the nearest frame that is in the show and in
  no cut. Its stills and videos go along. The art decision is kept as it is.
  What a segment removes before it, and each host's audio there, are not
  carried over, as a cut is not: the proposal's segment keeps its own. A
  segment that stays keeps them, shortened where a cut or another segment is
  in the way.
  The answer is the new `State`.

## Segment setup and Enhance

- `GET /api/setup/:segmentId`: `{ topic: string; bullets: string[] }`, what
  was said in that segment. A model is asked once for the words as they are:
  the answer is in the event log and holds until the segment's stretch, a
  cut in it, or what it or the next segment removes changes.
- `GET /api/setups`: every setup that was made, by the key of what it was made
  from (`setupContext` in `src/core/setups.ts`).
- `POST /api/enhance`, body
  `{ text: string; target: "still" | "video"; still?: string; decision?: string; prompt?: "stillPrompt" | "motionPrompt" | "coverPrompt" | "thumbnailPrompt" }`:
  `{ text: string; state?: State }`, the finished prompt that takes the place
  of the owner's.
  With `decision` and `prompt` the server puts it in that box and answers
  with the new `State`; 409 when the box says something else by then, and
  what was written since is kept. `undo` in the `State` has what it said
  before.

## Show notes

- `POST /api/notes/write`: `{ job }`, of kind `notes`. A model writes the notes
  decision from what is heard in the show. It fails, and changes nothing, when
  the notes were changed since it was asked for. Its `result` is `{ chapters }`,
  how many. In the log: `notes-requested`: `{ job, revision }`, and a `change`
  with `written`, the job.
- `GET /api/notes`: `{ heard }`, which names the words heard in the show. The
  notes were written for this show's words when their `heard` is the same.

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
  credits10: number | null;
  credits12: number | null;
  output: string; // for example "720p, silent"
}
```

- `GET /api/ledger`:
  `{ creditsPerUsd: number; ceilingCredits: number; reservedCredits: number }`.
- `GET /api/balance`: `{ credits: number }`, what is left in the owner's Comfy
  account, asked of Comfy each time. 502 with the reason when Comfy does not say.
- `POST /api/slots/:decisionId/pick`, body `{ job: string; model?: string }`:
  put a video that was made in the slot, `model` for one of a bake-off. The
  answer is the new `State`. 404 when there is no such video, or its file is
  gone. It is a change of the owner's: Undo takes it back. A video that ends
  after he picked another does not take its place; it is one more to pick.
- `POST /api/slots/:decisionId/stills`, body
  `{ prompt: string; count?: number; variety?: Variety }`:
  `{ job }`, answered when the request is in the event log. `count` is how
  many alternates to make, each by its own agent: a whole number from 1 to
  6, and 3 when it is left out; 400 for any other. Any number of sets can be
  asked for, also for one slot: two are made at once and the others wait.
  `variety` has for each of `film`, `moment`, `camera`, `colours`, `people` and
  `robots` either `off`, `random` or the name of an entry of its list
  (`src/core/variety.ts`); all are random when it is left out. The first still
  of the first set of a slot, or of the cover or the thumbnail, is the prompt as
  it is written, whatever `variety` says. A set is the first while no set of that
  place has made a picture and none is under way.
  The job's `result` is
  `{ candidates: ({ file: string; reply: string } | { refused: string } | { failed: string })[] }`:
  `refused` carries the model's words, `failed` what went wrong with that
  one alternate. While it runs, the job has one event for each agent that
  ends: its `progress` is the share of agents that ended and its `message`
  says how many.
- `GET /api/characters`: `{ plushies: { name }[]; normal: { name }[] }`, who
  there is a picture of in the library's `CHARACTER_REF`, read each time. A
  prompt for stills that names one is sent with his picture: from `plushies`
  for the cover, from `normal` for everything else. `<name>_full` goes before
  `<name>`; `ian` is `foz` and `hacker` is `red`; `red` itself is a character only with a capital. More
  than 5 in one prompt is 422.
- `GET /api/stills`: every set of stills ever asked for, the newest first, a
  projection of the event log:
  `{ for: { slot: string } | { art: "cover" | "thumbnail" }; job: string; state: "waiting" | "running" | "done" | "failed" | "interrupted"; prompt: string; time: string; candidates: (candidate | null)[]; characters: string[]; styles: { [part]: string }[]; error?: string }[]`.
  - A set is listed from the moment it is asked for, with one place for
    each alternate. A place is `null` while that alternate's agent has not
    ended. `waiting` is a set whose turn has not come. `time` is when the
    set was asked for; of a set from before 2026-12-23, when it ended.
  - `failed` is a set that broke as a whole, with why in `error`.
    `interrupted` is one whose events could not all be written. Both have what
    their agents made before that.
  - A candidate whose picture was since removed is a `failed` that says so.
  - The page shows stills from this list and from nothing else. It asks for
    the list again on every `stills` job event, when it loads, when its
    connection comes back, and every ten seconds while a set is being made.
- `POST /api/slots/:decisionId/video`, body
  `{ still: string; prompt: string; model: string; seconds: 8 | 12 }`:
  `{ job }`. When it is done the video is filed in the episode's folder, the
  decision's slot gets it as a new revision, and the job's `result` is
  `{ media: Media }`, or `{ refused: string }` with the model's words.
  The video goes to its slot once. It does not take the place of a video that
  the owner chose, or that was asked for, after it was: the job then fails
  and says where the video is filed.
- `POST /api/bakeoff`, body
  `{ slot: string; still: string; prompt: string; seconds: 8 | 12; models: string[] }`:
  `{ job }`; `result` is one entry per model:
  `{ model: string; media?: Media; refused?: string; failed?: string; seconds: number }[]`.
  A model whose video is paid for and could not be fetched has no entry yet:
  the job fails and says so, and the next start goes on with it.
- `GET /api/videos`: `{ videos; bakeoffs }`, every one there ever was, the
  newest first, projections of the event log. A video is
  `{ job; slot; model; seconds; still; prompt; time; state: "running" | "stalled" | "done"; outcome; error? }`,
  a bake-off
  `{ job; slot; still; prompt; seconds; time; state: "running" | "stalled" | "done" | "failed"; models; results; error? }`.
  `stalled` is paid for and waits for the next start.
- `POST /api/art/:kind/stills`, `kind` is `cover` (square) or `thumbnail`
  (16:9), body `{ prompt: string; count?: number; title?: boolean }`: `{ job }`, a `stills`
  job with the `count` (and its 400) and the result that a slot's stills job
  has. With `title` the pictures have the show's title, and the set and its
  event say so. The prompt is the owner's,
  used as written, and can be asked for at any time. The interface keeps the
  two prompts in the art decision (kind `art`, id `art`, at most one), which
  it writes through `POST /api/decisions` like any other; that decision
  places nothing in the show.
- `POST /api/art/:kind/pick`, body `{ still: string }`: `{ file: string }`.
  The candidate is filed in the episode's folder.
  A cover is filed as `podcast_cover.png`, 1000x1000 and never scaled up, a
  thumbnail as `video_thumbnail.jpg`, scaled to fill 1280x720. Each is cropped
  about the centre when its shape differs, and always smaller than 2,000,000
  bytes, which is what Riverside takes. The one that has the name goes to `archive/` there, as
  `podcast_cover_1.png` and so on. `still` must be a picture inside the
  episode's `yarpod/generated` folder: 403 for a file elsewhere, 404 for none.
  A set's body can have `from`, a still of the episode: each alternate is then
  that still with what `prompt` says changed, and all the rest as it is. It is
  a set like any other, for the same slot or art; the still it is from stays.
  Variety is not used. `from` is in the set and in its event. It holds for
  `POST /api/slots/:decisionId/stills` as well.
- `GET /api/art`: `{ cover: string | null; thumbnail: string | null }`, the
  filed file of each kind that was written last.
- `GET /api/file?path=P`: a generated file, for showing candidates and
  results. Only paths inside the episode's folder, its `yarpod` folder or the
  library's `ASSETS` folder for this episode are served.

A job that would take the ledger over its ceiling fails before anything is
sent, with a message that says so.

## Final render and master

- `POST /api/render`, body `{ master?: boolean }`: render the final `.mov`;
  with `master`, run `podio master` on it afterwards. `result` is
  `{ mov: string; mastered?: string; final?: string }`, `final` the master in
  the episode's folder. 409 while a Save runs.
- `POST /api/save`: `{ job }`, of kind `save`. Copies what the episode uses to
  the library (`docs/design/save.md`). Its `result` is
  `{ revision; files: { kind; file; sha256; was: "copied" | "there" }[]; archived: { from; to }[]; note?: string }`.
  409 while a render or another Save runs.

## Voice-over

The voice-over for a slot is recorded on this machine through podio.

- `GET /api/devices`: `{ id: string; name: string }[]`, the microphones
  podio lists.
- `POST /api/slots/:decisionId/voice-over/start`, body `{ device?: string }`:
  start recording. `{ job }`. `device` is the microphone's name, as
  `/api/devices` gives it; without it podio records from the system's own.
  Never its `id`: that number shifts when a device comes or goes, and podio
  lists anew when it records. A name that is not there fails the job. One
  recording at a time (409 otherwise); 400 for a device name that cannot be
  one.
- `POST /api/slots/:decisionId/voice-over/stop`: stop it. The recording is
  filed with the episode's generated files as the microphone gave it, and
  becomes the slot's voice-over in a new revision:
  `{ recorded, finalized: null, range, offset }`, with `offset` 8 frames,
  whatever the slot held before, and `range` the whole recording. podio is
  asked for nothing but the recording. The job's `result` is
  `{ media: Media }`. The answer is the new `State`.
- `POST /api/slots/:decisionId/voice-over/trim`: Trim to speech, for a
  voice-over that is there. Its `range` is set to hold the speech that
  `podio speech` finds in the recording, in a new revision: whole frames, the
  start rounded down and the end up. `offset`, `recorded` and `finalized` stay, and no file changes.
  The answer is the new `State`. 404 when the slot has no voice-over; 409
  when podio finds no speech, and when the slot got another recording
  meanwhile; 500 with podio's words when it fails, and with how to update it
  when it is too old. Nothing changes then.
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
- `GET /api/learn`: `{ job }`, the last Learn job when it is done and the
  owner has neither accepted nor dismissed it, else null.
- `POST /api/learn/dismiss`, body `{ job: string }`, the Learn job whose
  lesson is shown: that one waits no more. `{ job }`, the lesson that waits
  after that: another page can have learned since.
- `POST /api/learn/accept`, body `{ lesson: string }`: replace the proposer's
  instructions with that draft. `{ accepted: true }`. Nothing else ever
  writes that file. 404 when there is no such draft; 409 when it does not
  wait (it was dismissed, or Learn ran again), 409 when the
  instructions have changed since the draft was made, and 409 when they
  cannot be written because yarpod runs from a built copy of its sources.

## The event log

`events.jsonl` in the episode's state folder is the episode's only truth
(ADR 0006): one JSON object per line, each with `time` (ISO 8601) and
`type`, appended and never rewritten. The server rebuilds the decisions from
it when it starts. A line holds what the work was given and what the browser
was told came of it, and nothing else: no conversation log, no key.

Events are written one after another, in the order they were asked for. A
command is answered when its event is on the disk. A write that fails part
way is taken out of the file again. A last line that a write left unfinished
is cut off at the next start, with a message; one that lacks only its line
end gets it. Any other line that cannot be read stops the start, by its
number.

`decisions.json` is written from the log after each change and at each
start. Nobody edits it. It is read only when the log has no decisions: they
then become the first event.

A file in the state folder is named by its path from that folder, so an
episode can be moved. A file elsewhere (the library) has its whole path, and
so has every `Media` object: those in the slots of the decisions and in the
results of a bake-off.

The Comfy key is struck out of every string and every field name of every
line, where the line is written, out of `decisions.json`, and out of a change
the browser asks for before it is checked: a key pasted
into a prompt, or quoted in an error, is `<redacted>` in both.

- `episode-started`: `{ from, revision, decisions }`, where the history of
  the decisions begins: `from` is `defaults`, `decisions.json` or
  `older-events`. It is written before the first change. A log from before
  2026-12-23 gets it when it is first opened, with what `decisions.json`
  held: the `change` events before it are history and are not replayed.
- `change`: `{ revision, job?, ops }`, an accepted `POST /api/decisions` or a
  change the server made itself. `job` is there when a job put a video or a
  recording in its slot. Prompts are in here, as decisions are put.
  A change that set a voice-over's In and Out from its speech has `trimmed`,
  `{ start, end }`: where podio found the speech, in seconds. In a
  log of 2026-12-27 the change that placed a recording can have it too, or
  `untrimmed`, a reason; nothing reads either.
  A proposal that was applied has `proposal`, its number, and `carried`: for
  each slot whose contents were kept, the decision they are in now. The
  stills and videos of the slot go along. A prompt that Enhance wrote has
  `enhanced`.
- `<kind>-requested`, `<kind>-ended` and `<kind>-interrupted`, for work of
  every kind but stills and videos, which have their own below. The request
  holds all that was asked; the end `{ job, result }` or `{ job, error }`;
  `interrupted` has a `reason` for work that a start could not go on with.
  - `starting-point-requested`: `{ job, note, runner?, applyOver }`, the
    revision the proposal is applied over, or null. `proposal-made`:
    `{ job, n, note, runner, createdAt, decisions }`. The conversation is in
    `proposals/<n>.json`. `proposal-applied`: `{ proposal, revision }`.
  - `render-requested`: `{ job, revision, master }`; `render-made`:
    `{ job, mov }`, before it is mastered.
  - `voice-over-requested`: `{ job, slot, raw, device }`, before the
    microphone opens, `device` its name or null for the system's own;
    `voice-over-stopped`: `{ job }`, when the recording is whole.
  - `finalize-requested`: `{ job, slot, recorded }`; `finalize-made`:
    `{ job, file, bleeps }`, before it is placed.
  - `learn-requested`: `{ job, runner?, replay }`; `lesson-drafted`:
    `{ lesson, instructions, base, createdAt }`; `lesson-accepted`:
    `{ lesson }`; `lesson-dismissed`: `{ job }`.
  - `bakeoff-requested`: `{ job, slot, still, prompt, seconds, models }`, and
    for each model `bakeoff-submitting` `{ job, model }`, `bakeoff-submitted`
    `{ job, model, comfyJob, credits }`,
    `bakeoff-made` `{ job, model, file }`, `bakeoff-stalled`
    `{ job, model, error }` and `bakeoff-result` `{ job, result }`, which
    mean what a video's events mean. `bakeoff-ended` comes when every model
    has a result, or has `error` when none was sent.
- `credits-reserved`: `{ id, credits }`, before anything is sent for them;
  `credits-released`: `{ id, reason }`. `credits-imported`: `{ entries }`,
  what the `ledger.jsonl` of an older yarpod held. The file is not read again.
- `decision-selected`, `marks-set`, `view-opened`, `preference-set`: the body
  of a `POST /api/place`.
- `setup-made`: `{ segment, key, topic, bullets }`.
- Stills, written as they go. `job` ties the events of one set together.
  - `stills-requested`: `{ job, for, prompt, sent, directions, references, count, dir, name }`,
    before the request is answered. `for` is `{ slot: <decision id> }` or
    `{ art: "cover" | "thumbnail" }`; `prompt` is the owner's text and `sent`
    the whole text the image model was handed; `directions` has for each
    alternate how it sees the scene, "" for the prompt as it is written (left
    out in older events); `references` are the pictures of the characters the
    prompt names; the pictures go to
    `<dir>/<name>_<n>.<ext>`.
  - `stills-started`: `{ job }`, when its turn came.
  - `still-made`: `{ job, index, file, reply, thread }`; `still-refused`:
    `{ job, index, words }`; `still-failed`: `{ job, index, error }`. One for
    each alternate, when its agent ends. `thread` is the Codex session.
  - `stills-ended`: `{ job, error? }`. `stills-interrupted`: `{ job }`, for a
    set whose events could not all be written. A picture in the set's folder
    that no event names gets its `still-made` without a `thread`, at the next
    start or before `stills-interrupted`.
- Videos, written as they go. A server that starts goes on with each one
  that has not ended, from its last event.
  - `video-requested`: `{ job, slot, model, seconds, still, prompt, name }`,
    before the request is answered.
  - `video-submitting`: `{ job }`, just before it is sent. A video without it
    was never sent: the next start gives back what was reserved for it, and
    sends it. One with it and without the next event is not sent again: Comfy
    may have taken it, and it would be paid for twice. It ends as failed.
  - `video-submitted`: `{ job, comfyJob, credits }`: Comfy took it. The
    server waits for the job only when this is written.
  - `video-made`: `{ job, file }`, downloaded. `video-filed`:
    `{ job, file }`, in the episode's folder.
  - `video-stalled`: `{ job, error }`: the server could not go on with a
    video that Comfy took (the download failed, the library or the key is
    not there). The job fails and says so. The video is not over: the next
    start goes on with it.
  - `video-ended`: `{ job, outcome }`, where `outcome` is
    `{ file, credits }` for a video in its slot, `{ refused }` with the
    model's words, or `{ failed }`.
- `stills`, `video`, `bakeoff`, `voice-over`, `voice-over-finalized`,
  `rendered` and `proposer`: one event for the whole, written when it ended,
  in logs from before 2026-12-24. They are still read.
- `enhanced`: `{ target, decision?, prompt?, before, after }`; `error` in place of `after` when
  the model call failed.
- `art-filed`: `{ kind, still, file }`; `error` in place of `file` when the
  filing failed.
- `still-filed`: `{ slot, still, file }`, the candidate a slot's video was
  made from, filed in the episode's folder when the video was placed; `file` is
  the name it got, which has a number when the name was taken.
- `take-filed`: `{ job, model, still, made, file }`, a video of a bake-off that
  was picked, filed in the episode's folder.
- `save-requested`: `{ job }`; `save-ended` with the Save's `result`, which the
  next one reads to know what in the library is its own.
  `error` in place of `file` when the filing failed.
  The lines the server records are one type, `LogLine` in
  `src/server/lineage.ts`, a member per `type`: a line with a field missing or
  of the wrong kind does not compile.

A request that was refused before any work started (a 4xx) leaves no line.
When a line cannot be written, the job fails, or the request answers 500,
and the message says what was made all the same.

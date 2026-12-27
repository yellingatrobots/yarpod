import { hash } from "node:crypto";
import { isAbsolute } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { assert } from "../core/assert.ts";
import { audibleRanges } from "../core/mute.ts";
import { CHUNK_FRAMES, OUTPUT_HEIGHT, OUTPUT_WIDTH } from "../core/rules.ts";
import {
  FRAME_RATE,
  SAMPLE_RATE,
  SAMPLES_PER_FRAME,
  frameToSeconds,
  intersect,
  isFrame,
  lengthOf,
  overlaps,
  range,
  type Frame,
  type Range,
} from "../core/time.ts";
import type { ChunkRequest, Episode, Media, Part, Shot, Timeline } from "../core/types.ts";
import { fillFrame, layoutVideo } from "./layout.ts";
import { drawSign } from "./sign.ts";

const prerollFrames = 3;
/** 5 ms, well inside a frame: a microphone that is muted at once clicks. */
const muteFadeSamples = SAMPLE_RATE / 200;
const pcmStepFrames = FRAME_RATE / 2;
export const firstPcmSeekFrame = pcmStepFrames + prerollFrames;
// By default ffmpeg builds the filter graph anew when an input's frames change
// a property mid-stream, as a screen share does where its colour range and
// space first appear. The new graph starts every `trim` and `concat` over:
// frames are lost, and a unit whose first shot has ended waits for ever on
// inputs that have closed (docs/research/ep30-stall).
const noGraphRebuild = ["-reinit_filter", "0"];

/** Destination-free: the caller appends a private output path. */
export interface Plan {
  readonly args: readonly string[];
  readonly paths: readonly string[];
  readonly extension: "mp4" | "jpg";
  readonly sounds: readonly { path: string; range: Range }[];
  readonly frames: Frame;
}

interface Stamp {
  readonly size: bigint;
  readonly mtimeNs: bigint;
}

/** The command contains only the requested stream, on the chunk's own clock. */
export function cacheKey(plan: Plan, stamps: ReadonlyMap<string, Stamp>): string {
  const inputs = plan.paths.map((path) => {
    const stamp = stamps.get(path);
    assert(stamp, `missing file stamp for ${path}`);
    return [String(stamp.size), String(stamp.mtimeNs)];
  });
  return hash("sha256", JSON.stringify([plan.args, inputs]));
}

function partOf(episode: Episode, id: string): Part {
  const part = episode.parts.find((candidate) => candidate.id === id);
  assert(part, `missing part ${id}`);
  return part;
}

class Graph {
  private readonly paths = new Set<string>();
  private readonly inputs: string[] = [];
  private readonly filters: string[] = [];
  private readonly checks: { label: string; path: string; range: Range }[] = [];
  private inputCount = 0;
  private readonly pcm: ReadonlySet<string>;

  constructor(pcm: ReadonlySet<string> = new Set()) {
    this.pcm = pcm;
  }

  input(media: Media, kind: "v" | "a", start: Frame, frames: Frame) {
    assert(isAbsolute(media.path), `expected absolute path: ${media.path}`);
    assert(isFrame(start), `invalid source frame ${start}`);
    assert(
      kind === "v" ? media.hasVideo : media.hasAudio,
      `missing ${kind} stream in ${media.path}`,
    );
    // Even -ss 0 can drop the priming packet. A fresh AAC or Opus decoder
    // midstream also produces different samples from a continuous decode.
    // Half-second PCM seeks land on whole samples even at 44.1 kHz.
    const step = kind === "a" ? pcmStepFrames : 3;
    const canSeek = kind === "v" || this.pcm.has(media.path);
    const seek = canSeek ? Math.max(0, Math.floor((start - prerollFrames) / step) * step) : 0;
    const lead = start - seek;
    this.paths.add(media.path);
    this.inputs.push(
      "-threads",
      "3",
      ...(kind === "v" ? noGraphRebuild : []),
      ...(seek > 0 || kind === "v" ? ["-ss", String(frameToSeconds(seek))] : []),
      "-t",
      String(frameToSeconds(lead + frames + 3)),
      "-i",
      media.path,
    );
    return { label: `[${this.inputCount++}:${kind}:0]`, lead };
  }

  filter(expression: string): string {
    const label = `[f${this.filters.length}]`;
    this.filters.push(expression + label);
    return label;
  }

  // A full-length silent track anchors the mix, so its duration can't prove
  // that each source reached its last requested sample. Check those separately.
  checkedSound(expression: string, path: string, source: Range): string {
    const check = `[check${this.checks.length}]`;
    const track = this.filter(`${expression},asplit=2${check}`);
    const last = lengthOf(source) * SAMPLES_PER_FRAME - 1;
    const label = this.filter(`${check}atrim=start_sample=${last},asetpts=N/SR/TB`);
    this.checks.push({ label, path, range: source });
    return track;
  }

  output(label: string, frames: Frame, codec: string[], extension: Plan["extension"]): Plan {
    const checks = this.checks.flatMap((check) => ["-map", check.label]);
    return {
      frames,
      sounds: this.checks,
      paths: [...this.paths],
      extension,
      args: [
        "-filter_complex_threads",
        "2",
        ...this.inputs,
        "-filter_complex",
        this.filters.join(";"),
        ...(checks.length ? [...checks, "-f", "null", "-"] : []),
        "-map",
        label,
        ...codec,
      ],
    };
  }
}

function continues(previous: Shot, next: Shot): boolean {
  if (previous.out.end !== next.out.start) return false;
  const a = previous.source;
  const b = next.source;
  if (a.kind === "black" || b.kind === "black") return a.kind === b.kind;
  if (a.start + lengthOf(previous.out) !== b.start) return false;
  if (a.kind === "clip") {
    return b.kind === "clip" && a.media.path === b.media.path && isDeepStrictEqual(a.sign, b.sign);
  }
  return b.kind === "hosts" && a.part === b.part && isDeepStrictEqual(a.layout, b.layout);
}

function mergedShots(timeline: Timeline, requested: Range): Shot[] {
  const shots: Shot[] = [];
  for (const shot of timeline.shots) {
    if (!overlaps(shot.out, requested)) continue;
    const previous = shots.at(-1);
    if (previous && continues(previous, shot)) {
      shots[shots.length - 1] = { ...previous, out: range(previous.out.start, shot.out.end) };
    } else {
      shots.push(shot);
    }
  }
  return shots;
}

function picture(graph: Graph, episode: Episode, timeline: Timeline, requested: Range): string {
  const shots: string[] = [];
  let next = requested.start;
  for (const { out, source } of mergedShots(timeline, requested)) {
    const span = intersect(out, requested);
    assert(span, "merged shot outside request");
    assert(span.start === next, `gap or overlap at output frame ${next}`);
    next = span.end;
    const frames = lengthOf(span);
    if (source.kind === "black") {
      shots.push(
        graph.filter(
          `color=black:s=${OUTPUT_WIDTH}x${OUTPUT_HEIGHT}:r=${FRAME_RATE},trim=end_frame=${frames}`,
        ),
      );
      continue;
    }
    const start = source.start + span.start - out.start;
    function read(media: Media): string {
      const { label, lead } = graph.input(media, "v", start, frames);
      return graph.filter(
        `${label}fps=${FRAME_RATE}:start_time=0,trim=start_frame=${lead}:end_frame=${lead + frames},setpts=PTS-STARTPTS`,
      );
    }
    if (source.kind === "clip") {
      const clip = graph.filter(`${read(source.media)}${fillFrame}`);
      shots.push(source.sign ? drawSign(graph, clip, source.sign, start, frames) : clip);
      continue;
    }
    shots.push(
      layoutVideo(
        { read, filter: (expression) => graph.filter(expression) },
        partOf(episode, source.part),
        source.layout,
      ),
    );
  }
  assert(next === requested.end, `picture ends at ${next}, expected ${requested.end}`);
  // Recount after concat: a one-frame shot alone has no second PTS for
  // concat to measure its frame interval from.
  return graph.filter(
    `${shots.join("")}concat=n=${shots.length}:v=1:a=0,setpts=N/(${FRAME_RATE}*TB)`,
  );
}

function sound(graph: Graph, episode: Episode, timeline: Timeline, requested: Range): string {
  const samples = lengthOf(requested) * SAMPLES_PER_FRAME;
  const tracks = [graph.filter(`anullsrc=r=${SAMPLE_RATE}:cl=stereo,atrim=end_sample=${samples}`)];
  const heard = timeline.sounds.flatMap((item) =>
    audibleRanges(item, requested).map((span) => ({ ...item, span })),
  );
  for (const { out, source, gainDb, silent = [], span } of heard) {
    assert(Number.isFinite(gainDb), `invalid gain ${gainDb}`);
    const media =
      source.kind === "file" ? source.media : partOf(episode, source.part).takes[source.host].media;
    const start = source.start + span.start - out.start;
    const frames = lengthOf(span);
    const { label, lead } = graph.input(media, "a", start, frames);
    const delay = (span.start - requested.start) * SAMPLES_PER_FRAME;
    // FC is the mono channel. A default mono-to-stereo conversion loses 3 dB.
    const trimmed = graph.checkedSound(
      `${label}aresample=${SAMPLE_RATE}:osf=fltp:async=1:first_pts=0,pan=stereo|FL=FL+FC|FR=FR+FC,` +
        `atrim=start_sample=${lead * SAMPLES_PER_FRAME}:end_sample=${(lead + frames) * SAMPLES_PER_FRAME}`,
      media.path,
      range(start, start + frames),
    );
    // Only where a mute starts or ends: at the edge of a chunk the sound goes on in the next.
    const fades = [
      silent.some(({ end }) => end === span.start) ? `,afade=t=in:ns=${muteFadeSamples}` : "",
      silent.some(({ start }) => start === span.end)
        ? `,afade=t=out:ss=${frames * SAMPLES_PER_FRAME - muteFadeSamples}:ns=${muteFadeSamples}`
        : "",
    ].join("");
    tracks.push(
      graph.filter(`${trimmed}asetpts=N/SR/TB${fades},volume=${gainDb}dB,adelay=${delay}S:all=1`),
    );
  }
  return graph.filter(
    `${tracks.join("")}amix=inputs=${tracks.length}:duration=first:normalize=0,asetpts=N/SR/TB`,
  );
}

export function planChunk(
  episode: Episode,
  timeline: Timeline,
  request: ChunkRequest,
  pcm?: ReadonlySet<string>,
): Plan {
  const span = range(request.range.start, request.range.end);
  assert(lengthOf(span) > 0, "empty chunk");
  assert(span.end <= timeline.frames, "chunk past end of timeline");
  const graph = new Graph(pcm);
  const preview = request.quality === "preview";
  const format = ["-movflags", "+frag_keyframe+empty_moov+default_base_moof", "-f", "mp4"];
  if (request.kind === "audio") {
    return graph.output(
      sound(graph, episode, timeline, span),
      lengthOf(span),
      [
        "-c:a",
        "flac",
        "-sample_fmt",
        preview ? "s16" : "s32",
        "-bits_per_raw_sample",
        preview ? "16" : "24",
        "-frame_size",
        String(2 * SAMPLES_PER_FRAME),
        "-strict",
        "experimental",
        ...format,
      ],
      "mp4",
    );
  }
  return graph.output(
    picture(graph, episode, timeline, span),
    lengthOf(span),
    [
      "-c:v",
      "libx264",
      "-threads",
      "6",
      "-preset",
      preview ? "veryfast" : "medium",
      "-crf",
      preview ? "23" : "18",
      "-g",
      String(CHUNK_FRAMES),
      "-bf",
      "0",
      "-pix_fmt",
      "yuv420p",
      "-r:v",
      String(FRAME_RATE),
      "-fps_mode",
      "cfr",
      "-frames:v",
      String(lengthOf(span)),
      ...format,
    ],
    "mp4",
  );
}

const jpeg = ["-frames:v", "1", "-c:v", "mjpeg", "-q:v", "2", "-f", "image2", "-update", "1"];

/** One frame of a recording as it is, whatever its shape. */
export function planRecorded(media: Media, frame: Frame): Plan {
  assert(frame < media.frames, `frame ${frame} is past the end of ${media.path}`);
  const graph = new Graph();
  const { label, lead } = graph.input(media, "v", frame, 1);
  return graph.output(
    graph.filter(
      `${label}fps=${FRAME_RATE}:start_time=0,trim=start_frame=${lead}:end_frame=${lead + 1},setpts=PTS-STARTPTS,` +
        // What a JPEG is read as: without this its colours are not those of the video.
        `scale=out_color_matrix=bt601:out_range=pc,format=yuvj420p`,
    ),
    1,
    jpeg,
    "jpg",
  );
}

export function planStill(episode: Episode, timeline: Timeline, out: Frame, width: number): Plan {
  assert(out < timeline.frames, "still past end of timeline");
  assert(Number.isInteger(width) && width > 0, `invalid still width ${width}`);
  const graph = new Graph();
  const frame = picture(graph, episode, timeline, range(out, out + 1));
  return graph.output(graph.filter(`${frame}scale=${width}:-1`), 1, jpeg, "jpg");
}

import { assert } from "../core/assert.ts";
import { segmentCuts } from "../core/derive.ts";
import {
  FRAME_RATE,
  frameToSeconds,
  intersect,
  lengthOf,
  timecode,
  type Range,
} from "../core/time.ts";
import type { CutDecision, HostId, Layout, Peaks, Sound, SoundSource } from "../core/types.ts";
import { get } from "./api.ts";
import { bleepMarker, type Tone } from "./bleeps.ts";
import { mutedBands } from "./mutes.ts";
import type { Places } from "./place.ts";
import type { State } from "./timeline.ts";
import { el, errorText, hostName, icon, layoutName, nameOf, resumeAt } from "./view.ts";
import { visible, waves, type HostBlock } from "./waves.ts";
import { fit, position, type Viewport } from "./zoom.ts";

const picture = ["joshCamera", "ianCamera", "share", "video"] as const;
const sound = ["josh", "ian", "music", "voice"] as const;
const groups = [
  { keys: picture, kind: "picture", menu: "#picture-tracks" },
  { keys: sound, kind: "audio", menu: "#sound-tracks" },
];
type TrackId = (typeof picture)[number] | (typeof sound)[number];
const names = {
  joshCamera: hostName.josh,
  ianCamera: hostName.ian,
  share: "Screen share",
  video: "Credits & bumpers",
  ...hostName,
  music: "Music",
  voice: "Voice-over",
};
interface Block {
  out: Range;
  decision: string | null;
  label: string;
  source?: Extract<SoundSource, { kind: "file" }>;
  row: number;
}
interface FilePeaks {
  framesPerPeak: number;
  peaks: number[];
}

function soundName(state: State, sound: Sound) {
  switch (sound.role) {
    case "opening":
      return "Opening";
    case "closing":
      return "Closing";
    case "music":
      return "First part";
    case "sting":
      return "Sting";
    case "voiceOver": {
      const d = state.decisions.find((item) => item.id === sound.decision);
      assert(d && "slot" in d && d.slot.voiceOver, "a voice-over sound belongs to a recorded slot");
      const { range, finalized } = d.slot.voiceOver;
      return `In ${timecode(range.start)} · Out ${timecode(range.end)} · ${finalized ? "Finalized" : "Not finalized"}`;
    }
    case "host":
      throw Error("Host sound on a file track");
  }
}

function cameras(layout: Layout): (typeof picture)[number][] {
  switch (layout.kind) {
    case "single":
      return [layout.host === "josh" ? "joshCamera" : "ianCamera"];
    case "twoUp":
      return ["joshCamera", "ianCamera"];
    case "share":
      return ["joshCamera", "ianCamera", "share"];
  }
}

/** Long tails can play under the next slot. Both must remain selectable. */
function stackOverlaps(track: Block[]) {
  const ends: number[] = [];
  for (const block of track.toSorted((a, b) => a.out.start - b.out.start)) {
    const free = ends.findIndex((end) => end <= block.out.start);
    block.row = free < 0 ? ends.length : free;
    ends[block.row] = block.out.end;
  }
}

interface AudioMark {
  edge: "in" | "out";
  at: number;
}

/** Touching cuts share a marker. Only the outside edges can be heard. */
function joins(state: State) {
  const cuts = new Map(
    [...state.decisions.filter((d) => d.kind === "cut"), ...segmentCuts(state.decisions)].map(
      (cut) => [cut.id, cut],
    ),
  );
  const result = new Map<number, { first: CutDecision; last: CutDecision }>();
  for (const { decision, out } of state.timeline.markers) {
    const cut = cuts.get(decision);
    if (!cut) continue;
    const join = result.get(out);
    if (!join) result.set(out, { first: cut, last: cut });
    else if (cut.range.start < join.first.range.start) join.first = cut;
    else if (cut.range.end > join.last.range.end) join.last = cut;
  }
  return result;
}

/** Each side stays in sync with its own picture. Look for actual sound ends on
 * that clock: derive can shorten a move or leave a side with no sound at all. */
export function audioMarks(state: State, host: HostId, blocks: HostBlock[]) {
  const marks: AudioMark[] = [];
  const sounds = visible(state, fit(state.timeline.frames), blocks);
  const synced = Map.groupBy(sounds, ({ source, out }) => source - out.start);
  for (const [join, { first, last }] of joins(state)) {
    const stop = first.audio[host].in;
    const start = last.audio[host].out;
    if (!stop && !start) continue;
    const before = synced.get(first.range.start - join);
    const end = before?.findLast(({ out }) => out.end <= join + Math.max(0, stop))?.out.end;
    if (end !== undefined && end >= join + Math.min(0, stop)) marks.push({ edge: "in", at: end });
    const resume = resumeAt(state, join);
    const after = synced.get(last.range.end - resume);
    const begin = after?.find(({ out }) => out.start >= resume + Math.min(0, start))?.out.start;
    if (begin !== undefined && begin <= resume + Math.max(0, start))
      marks.push({ edge: "out", at: begin });
  }
  return marks;
}

export function tracks(state: State) {
  const result: Record<Exclude<TrackId, HostId>, Block[]> & Record<HostId, HostBlock[]> = {
    joshCamera: [],
    ianCamera: [],
    share: [],
    video: [],
    josh: [],
    ian: [],
    music: [],
    voice: [],
  };
  const { shots, sounds } = state.timeline;
  for (const { out, decision, source } of shots) {
    if (source.kind === "hosts") {
      const label = source.layout.kind === "single" ? "Single" : layoutName(source.layout);
      for (const key of cameras(source.layout)) result[key].push({ out, decision, label, row: 0 });
    } else if (source.kind === "clip") {
      const d = state.decisions.find((item) => item.id === decision);
      // The opening and stock closing have no decision. The opening is always the first clip.
      const label = d ? nameOf(d) : result.video.length ? "Closing" : "Opening";
      result.video.push({ out, decision, label, row: 0 });
    }
  }
  for (const item of sounds) {
    const { source, decision, out, role } = item;
    if (source.kind === "host") {
      assert(role === "host", "a microphone sound belongs on its host's track");
      result[source.host].push({ out, decision, source, row: 0 });
    } else {
      const track = role === "voiceOver" ? result.voice : result.music;
      track.push({ out, decision, source, label: soundName(state, item), row: 0 });
    }
  }
  stackOverlaps(result.music);
  stackOverlaps(result.voice);
  return result;
}

/** Maximum amplitude in each pixel of the visible part of one block. */
export function levels(block: Block, file: FilePeaks, visible: Viewport, width: number) {
  assert(block.source, "only a sound has peaks");
  const start = block.source.start + (visible.left - block.out.start);
  const index = (x: number) => (start + (x * visible.span) / width) / file.framesPerPeak;
  return Array.from({ length: width }, (_, x) => {
    let peak = 0;
    const end = Math.ceil(index(x + 1));
    for (let i = Math.floor(index(x)); i < end; i++) peak = Math.max(peak, file.peaks[i] ?? 0);
    return peak;
  });
}

function wave(node: HTMLElement, block: Block, visible: Viewport, file: FilePeaks) {
  if (!node.isConnected) return;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, node.clientWidth);
  canvas.height = 40;
  const context = canvas.getContext("2d");
  if (!context) throw Error("No canvas context for file sound");
  context.fillStyle = getComputedStyle(node).color;
  levels(block, file, visible, canvas.width).forEach((peak, x) => {
    const half = Math.max(1, Math.round((peak * canvas.height) / 2));
    context.fillRect(x, canvas.height / 2 - half, 1, half * 2);
  });
  node.append(canvas);
}

function place(track: HTMLElement, block: Block, view: Viewport) {
  const left = Math.max(block.out.start, view.left);
  const span = Math.min(block.out.end, view.left + view.span) - left;
  if (span <= 0) return;
  const node = document.createElement(block.decision === null ? "div" : "button");
  if (block.decision !== null) node.dataset.id = block.decision;
  node.className = "block";
  node.style.left = `${100 * position(view, left)}%`;
  node.style.width = `${(100 * span) / view.span}%`;
  node.style.setProperty("--row", String(block.row));
  node.title = block.label;
  const text = document.createElement("span");
  text.textContent = block.label;
  node.append(text);
  track.append(node);
  return { node, visible: { left, span } };
}

export function filePeaks(
  notify: (message: string) => void,
  load = (path: string) => get<FilePeaks>(`/api/peaks/file?path=${encodeURIComponent(path)}`),
) {
  const files = new Map<string, Promise<FilePeaks | undefined>>();
  const failed = new Set<string>();
  function read(path: string) {
    const existing = files.get(path);
    if (existing) return existing;
    const request = load(path).then(
      (file) => {
        if (files.get(path) === request) failed.delete(path);
        return file;
      },
      (error): undefined => {
        if (files.get(path) !== request) return;
        files.delete(path);
        if (!failed.has(path)) notify(`File sound: ${errorText(error)}`);
        failed.add(path);
      },
    );
    files.set(path, request);
    return request;
  }
  function retain(current: Set<string>) {
    for (const path of files.keys()) if (!current.has(path)) files.delete(path);
    for (const path of failed) if (!current.has(path)) failed.delete(path);
  }
  return { read, retain };
}

/** Which tracks are not shown, as the owner prefers it in this episode. */
export type TrackPreference = Pick<Places, "preferences" | "prefer">;

function trackMenu(draw: () => void, places: TrackPreference) {
  const hidden = new Set<TrackId>(places.preferences.hiddenTracks);
  for (const group of groups) {
    const menu = el(group.menu);
    for (const key of group.keys) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.name = `track-${key}`;
      label.append(input, names[key]);
      menu.append(label);
      input.checked = !hidden.has(key);
      input.onchange = () => {
        if (input.checked) hidden.delete(key);
        else hidden.add(key);
        draw();
        places.prefer("hiddenTracks", [...hidden]);
      };
    }
  }
  return hidden;
}

export function drawTracks(
  peaks: Peaks,
  notify: (message: string) => void,
  places: TrackPreference,
) {
  const files = filePeaks(notify);
  const hosts = waves(peaks, notify);
  const root = el("#tracks");
  const labels = el("#track-labels");
  const hidden = trackMenu(draw, places);
  let blocks: ReturnType<typeof tracks>;
  let view: Viewport;
  let state: State;
  let tones: Tone[];

  function drawBlocks(track: HTMLElement, items: Block[]) {
    let rows = 1;
    for (const block of items) {
      const placed = place(track, block, view);
      if (!placed || !block.source) continue;
      rows = Math.max(rows, block.row + 1);
      void files
        .read(block.source.media.path)
        .then((file) => {
          if (file) wave(placed.node, block, placed.visible, file);
        })
        .catch((error) => notify(`Drawing sound: ${errorText(error)}`));
    }
    track.style.setProperty("--rows", String(rows));
  }
  function hostCanvas(track: HTMLElement, host: HostId) {
    const canvas = document.createElement("canvas");
    canvas.width = 1800;
    canvas.height = 60;
    track.append(canvas);
    for (const { id, out } of mutedBands(state, host)) {
      const seen = intersect(out, { start: view.left, end: view.left + view.span });
      if (!seen) continue;
      const band = document.createElement("button");
      band.className = "muted";
      band.dataset.id = id;
      band.style.left = `${100 * position(view, seen.start)}%`;
      band.style.width = `${(100 * lengthOf(seen)) / view.span}%`;
      band.title = `${hostName[host]} muted · ${frameToSeconds(lengthOf(out)).toFixed(2)}s · Shift+click to unmute`;
      band.setAttribute("aria-label", band.title);
      track.append(band);
    }
    for (const { edge, at } of audioMarks(state, host, blocks[host])) {
      const x = position(view, at);
      if (x < 0 || x > 1) continue;
      const mark = document.createElement("span");
      mark.className = `audio-edge ${edge}`;
      mark.style.left = `${100 * x}%`;
      const label = edge === "in" ? "Stop" : "Start";
      mark.title = `${hostName[host]} audio · ${label} · ${timecode(at)}`;
      if (view.span <= 10 * FRAME_RATE) mark.textContent = label;
      track.append(mark);
    }
    tones.forEach((tone, index) => {
      if (tone.host === host)
        track.insertAdjacentHTML("beforeend", bleepMarker(tone, index, view.span, view.left));
    });
    return canvas;
  }
  function draw() {
    root.replaceChildren();
    labels.replaceChildren();
    const canvases: Partial<Record<HostId, HTMLCanvasElement>> = {};
    for (const { kind, keys } of groups) {
      for (const key of keys) {
        if (hidden.has(key)) continue;
        const label = document.createElement("span");
        const track = document.createElement("div");
        track.className = label.className = `track track-${kind} track-${key}`;
        label.innerHTML = icon(kind);
        label.append(names[key]);
        labels.append(label);
        root.append(track);
        if (key === "josh" || key === "ian") canvases[key] = hostCanvas(track, key);
        else drawBlocks(track, blocks[key]);
      }
    }
    hosts(state, view, blocks, canvases);
  }
  return (next: State, viewport: Viewport, markers: Tone[]) => {
    state = next;
    blocks = tracks(state);
    view = viewport;
    tones = markers;
    files.retain(
      new Set(
        state.timeline.sounds.flatMap(({ source }) =>
          source.kind === "file" ? [source.media.path] : [],
        ),
      ),
    );
    draw();
  };
}

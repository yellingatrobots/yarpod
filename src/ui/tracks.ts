import { assert } from "../core/assert.ts";
import { timecode, type Range } from "../core/time.ts";
import type { HostId, Layout, Peaks, Sound, SoundSource } from "../core/types.ts";
import { get } from "./api.ts";
import { bleepMarker, type Tone } from "./bleeps.ts";
import type { State } from "./timeline.ts";
import { el, errorText, hostName, icon, layoutName, nameOf } from "./view.ts";
import { waves, type HostBlock } from "./waves.ts";
import { position, type Viewport } from "./zoom.ts";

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

function trackMenu(draw: () => void, notify: (message: string) => void) {
  const hidden = new Set<TrackId>();
  for (const group of groups) {
    const menu = el(group.menu);
    for (const key of group.keys) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.name = `track-${key}`;
      label.append(input, names[key]);
      menu.append(label);
      const setting = `yarpod.track.${key}`;
      try {
        if (localStorage.getItem(setting) === "hidden") hidden.add(key);
      } catch (error) {
        notify(`Cannot read track settings: ${errorText(error)}`);
      }
      input.checked = !hidden.has(key);
      input.onchange = () => {
        if (input.checked) hidden.delete(key);
        else hidden.add(key);
        draw();
        try {
          localStorage.setItem(setting, input.checked ? "shown" : "hidden");
        } catch (error) {
          notify(`Cannot remember track settings: ${errorText(error)}`);
        }
      };
    }
  }
  return hidden;
}

export function drawTracks(peaks: Peaks, notify: (message: string) => void) {
  const files = filePeaks(notify);
  const hosts = waves(peaks, notify);
  const root = el("#tracks");
  const labels = el("#track-labels");
  const hidden = trackMenu(draw, notify);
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

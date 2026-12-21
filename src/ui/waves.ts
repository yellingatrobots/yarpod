import { FRAME_RATE, intersect } from "../core/time.ts";
import { HOSTS, type HostId, type Peaks, type Sound, type SoundSource } from "../core/types.ts";
import { get } from "./api.ts";
import type { State } from "./timeline.ts";
import { errorText } from "./view.ts";
import { position, type Viewport } from "./zoom.ts";

// Four tiles span the widest detailed view. Keep the adjoining views for loops.
const tileFrames = 30 * FRAME_RATE;
interface Fine {
  peaksPerFrame: number;
  hosts: Peaks["hosts"];
}

export interface HostBlock extends Pick<Sound, "out" | "decision"> {
  source: Extract<SoundSource, { kind: "host" }>;
  row: number;
}

export function visible(state: State, view: Viewport, blocks: HostBlock[]) {
  const window = { start: Math.floor(view.left), end: Math.ceil(view.left + view.span) };
  return blocks.flatMap((block) => {
    const out = intersect(window, block.out);
    if (!out) return [];
    const part = state.episode.parts.find((p) => p.id === block.source.part);
    if (!part) throw Error(`Unknown part: ${block.source.part}`);
    const source = part.offset + block.source.start + out.start - block.out.start;
    return [{ out, source }];
  });
}

const tileAt = (frame: number) => frame - (frame % tileFrames);

/** Half the height of each bar. A quiet microphone still has a baseline;
 * where there is no sound the canvas stays empty. */
export function waveHeights(
  parts: ReturnType<typeof visible>,
  { view, width, height }: { view: Viewport; width: number; height: number },
  { host, peaks, tiles }: { host: HostId; peaks: Peaks; tiles: ReadonlyMap<number, Fine> },
) {
  const bars = new Float32Array(width);
  for (const { out, source } of parts) {
    for (let frame = out.start; frame < out.end; frame++) {
      const at = source + frame - out.start;
      const tile = tiles.get(tileAt(at));
      const count = tile?.peaksPerFrame ?? 1;
      for (let i = 0; i < count; i++) {
        const value = tile
          ? tile.hosts[host][(at % tileFrames) * count + i]!
          : (peaks.hosts[host][Math.floor(at / peaks.framesPerPeak)] ?? 0);
        const half = Math.max(1, Math.round((value * height) / 2));
        const first = Math.max(0, Math.floor(position(view, frame + i / count) * width));
        const end = Math.min(width, Math.ceil(position(view, frame + (i + 1) / count) * width));
        for (let x = first; x < end; x++) bars[x] = Math.max(bars[x]!, half);
      }
    }
  }
  return bars;
}

export function waves(peaks: Peaks, notify: (message: string) => void) {
  const tiles = new Map<number, Fine>();
  let requested = new Set<number>();
  let loading = false;
  let repaint: () => void;

  // One decode at a time. A zoom or seek replaces the queue, not the in-flight tile.
  async function load() {
    if (loading) return;
    loading = true;
    const queue = requested;
    try {
      for (const start of queue) {
        if (queue !== requested) break;
        if (tiles.has(start)) continue;
        const tile = await get<Fine>(`/api/peaks/fine?start=${start}&end=${start + tileFrames}`);
        tiles.set(start, tile);
        if (tiles.size > 12) tiles.delete(tiles.keys().next().value!);
        if (requested.has(start)) repaint();
      }
    } catch (error) {
      notify(`Detailed sound: ${errorText(error)}`);
    } finally {
      loading = false;
      if (queue !== requested) void load();
    }
  }

  return (
    state: State,
    view: Viewport,
    blocks: Record<HostId, HostBlock[]>,
    canvases: Partial<Record<HostId, HTMLCanvasElement>>,
  ) => {
    requested = new Set();
    const tracks = HOSTS.flatMap((host) => {
      const canvas = canvases[host];
      if (!canvas) return [];
      const parts = visible(state, view, blocks[host]);
      if (view.span <= tileFrames * 4) {
        for (const { out, source } of parts) {
          for (let tile = tileAt(source); tile < source + out.end - out.start; tile += tileFrames)
            requested.add(tile);
        }
      }
      return [{ host, canvas, parts }];
    });
    repaint = () => {
      for (const { host, canvas, parts } of tracks) {
        const context = canvas.getContext("2d");
        if (!context) throw Error("No canvas context for waveforms");
        const { width, height } = canvas;
        context.clearRect(0, 0, width, height);
        const bars = waveHeights(parts, { view, width, height }, { host, peaks, tiles });
        context.fillStyle = getComputedStyle(document.body).getPropertyValue(`--${host}`);
        bars.forEach((half, x) => {
          if (half) context.fillRect(x, height / 2 - half, 1, half * 2);
        });
      }
    };
    repaint();
    void load();
  };
}

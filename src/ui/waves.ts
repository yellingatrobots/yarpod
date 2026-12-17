import { FRAME_RATE, intersect } from "../core/time.ts";
import type { Peaks } from "../core/types.ts";
import { get } from "./api.ts";
import { shotStart, type State } from "./timeline.ts";
import { el, errorText } from "./view.ts";
import { position, type Viewport } from "./zoom.ts";

// Four tiles span the widest detailed view. Keep the adjoining views for loops.
const tileFrames = 30 * FRAME_RATE;
interface Fine {
  peaksPerFrame: number;
  hosts: Peaks["hosts"];
}

function visible(state: State, view: Viewport) {
  const window = { start: Math.floor(view.left), end: Math.ceil(view.left + view.span) };
  return state.timeline.shots.flatMap((shot) => {
    const out = intersect(window, shot.out);
    const source = shotStart(state, shot);
    if (!out || source === null) return [];
    return [{ out, source: source + out.start - shot.out.start }];
  });
}

const tileAt = (frame: number) => frame - (frame % tileFrames);

export function waves(peaks: Peaks, notify: (message: string) => void) {
  const canvas = el<HTMLCanvasElement>("#scrub canvas");
  const context = canvas.getContext("2d");
  if (!context) throw Error("No canvas context for waveforms");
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

  return (state: State, view: Viewport) => {
    const parts = visible(state, view);
    requested = new Set();
    if (view.span <= tileFrames * 4) {
      for (const { out, source } of parts) {
        for (let tile = tileAt(source); tile < source + out.end - out.start; tile += tileFrames)
          requested.add(tile);
      }
    }
    repaint = () => {
      const { width, height } = canvas;
      context.clearRect(0, 0, width, height);
      for (const host of ["josh", "ian"] as const) {
        const levels = new Float32Array(width);
        for (const { out, source } of parts) {
          for (let frame = out.start; frame < out.end; frame++) {
            const at = source + frame - out.start;
            const tile = tiles.get(tileAt(at));
            const count = tile?.peaksPerFrame ?? 1;
            for (let i = 0; i < count; i++) {
              const value = tile
                ? tile.hosts[host][(at % tileFrames) * count + i]!
                : (peaks.hosts[host][Math.floor(at / peaks.framesPerPeak)] ?? 0);
              const first = Math.max(0, Math.floor(position(view, frame + i / count) * width));
              const end = Math.min(
                width,
                Math.ceil(position(view, frame + (i + 1) / count) * width),
              );
              for (let x = first; x < end; x++) levels[x] = Math.max(levels[x]!, value);
            }
          }
        }
        context.fillStyle = getComputedStyle(document.body).getPropertyValue(`--${host}`);
        const middle = host === "josh" ? height / 4 : (height * 3) / 4;
        levels.forEach((v, x) => {
          const half = Math.max(1, Math.round((v * height) / 4));
          context.fillRect(x, middle - half, 1, half * 2);
        });
      }
    };
    repaint();
    void load();
  };
}

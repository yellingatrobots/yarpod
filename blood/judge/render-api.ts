// Test-only adapter. The project's original Vitest files import this instead
// of src/render through vitest-render.ts. Do not duplicate renderer logic here.
import type {
  ChunkRequest,
  Episode,
  Media,
  ShareLayout,
  ShareView,
  Timeline,
} from "../../src/core/types.ts";
import type { Plan } from "../../src/render/plan.ts";
import { invoke, invokeAsync } from "./run.ts";

export const planChunk = (
  episode: Episode,
  timeline: Timeline,
  request: ChunkRequest,
  pcm?: ReadonlySet<string>,
) => invoke<Plan>({ op: "renderPlan", episode, timeline, request, pcm: [...(pcm ?? [])] });
export const planStill = (episode: Episode, timeline: Timeline, out: number, width: number) =>
  invoke<Plan>({ op: "renderPlan", episode, timeline, out, width });
export function cacheKey(
  plan: Plan,
  inputs: ReadonlyMap<string, { size: bigint; mtimeNs: bigint }>,
) {
  const stamps = Object.fromEntries(
    [...inputs].map(([path, s]) => [path, { size: String(s.size), mtimeNs: String(s.mtimeNs) }]),
  );
  return invoke<string>({ op: "renderCacheKey", plan, stamps });
}
export const escaped = (value: string) => invoke<string>({ op: "renderEscaped", value });
export function signLines(title: string) {
  const { lines, size } = invoke<{ lines: string[]; size: number }>({ op: "renderSign", title });
  return { lines, size };
}
export const viewedShare = (media: Media, layout: ShareLayout, view: ShareView) =>
  invoke<string>({ op: "renderViewedShare", media, layout, view });
export const renderChunk = (
  episode: Episode,
  timeline: Timeline,
  request: ChunkRequest,
  cacheDir: string,
  limitBytes?: number,
) =>
  invokeAsync<{ path: string; renderMs: number }>({
    op: "renderChunk",
    episode,
    timeline,
    request,
    cacheDir,
    limitBytes,
  });
export const renderStill = (
  episode: Episode,
  timeline: Timeline,
  out: number,
  width: number,
  cacheDir: string,
  limitBytes?: number,
) =>
  invokeAsync<{ path: string }>({
    op: "renderStill",
    episode,
    timeline,
    out,
    width,
    cacheDir,
    limitBytes,
  });
export const renderShare = (media: Media, frame: number, cacheDir: string) =>
  invokeAsync<{ path: string }>({ op: "renderShare", media, frame, cacheDir });
export async function renderFinal(
  episode: Episode,
  timeline: Timeline,
  outPath: string,
  onProgress: (f: number) => void,
) {
  const { progress } = await invokeAsync<{ progress: number[] }>(
    { op: "renderFinal", episode, timeline, outPath },
    240000,
  );
  for (const f of progress) onProgress(f);
}

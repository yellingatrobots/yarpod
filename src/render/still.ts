import type { Frame } from "../core/time.ts";
import type { Episode, Timeline } from "../core/types.ts";
import { cached } from "./cache.ts";
import { planStill } from "./plan.ts";
import { ffmpeg } from "./run.ts";

export async function renderStill(
  episode: Episode,
  timeline: Timeline,
  out: Frame,
  width: number,
  cacheDir: string,
  limitBytes?: number,
): Promise<{ path: string }> {
  const plan = planStill(episode, timeline, out, width);
  const { path } = await cached(plan, cacheDir, limitBytes, (temp) =>
    ffmpeg([...plan.args, temp], { frames: plan.frames }),
  );
  return { path };
}

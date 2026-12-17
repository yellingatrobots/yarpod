import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { frameToSeconds, type Frame } from "../core/time.ts";
import type { ChunkRequest, Episode, Timeline } from "../core/types.ts";
import { cached } from "./cache.ts";
import { firstPcmSeekFrame, planChunk, type Plan } from "./plan.ts";

const exec = promisify(execFile);

// The preview spike allowed 90 seconds per encoder, including slow source seeks.
export async function ffmpeg(
  args: readonly string[],
  { frames, timeout = 90_000 }: { frames: Frame; timeout?: number },
): Promise<void> {
  const flags = [
    "-nostdin",
    "-v",
    "error",
    "-xerror",
    "-abort_on",
    "empty_output+empty_output_stream",
  ];
  const { stdout } = await exec(
    "ffmpeg",
    [...flags, "-progress", "pipe:1", "-stats_period", "10", ...args],
    { timeout, killSignal: "SIGKILL" },
  );
  // -frames:v is a ceiling. A truncated input can exit successfully below it.
  const end = stdout.match(/^out_time_us=\d+$/gm)?.at(-1);
  const expected = Math.round(frameToSeconds(frames) * 1_000_000);
  if (end !== `out_time_us=${expected}`) {
    throw new Error(`ffmpeg reported ${end}, expected ${frames} frames (${expected} us)`);
  }
}

// Keep the full-decode command as the cache identity. Only on a miss, seek
// past unused PCM in long takes without changing the requested samples.
async function seekablePcm(plan: Plan): Promise<Set<string>> {
  const paths = new Set(
    plan.sounds.filter(({ range }) => range.start >= firstPcmSeekFrame).map(({ path }) => path),
  );
  const pcm = new Set<string>();
  for (const path of paths) {
    const { stdout } = await exec(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=codec_name,sample_rate",
        "-of",
        "csv=p=0",
        path,
      ],
      { timeout: 30_000, killSignal: "SIGKILL" },
    );
    if (/^pcm_\w+,(44100|48000)$/.test(stdout.trim())) pcm.add(path);
  }
  return pcm;
}

async function encode(plan: Plan, temp: string) {
  try {
    await ffmpeg([...plan.args, temp], { frames: plan.frames });
  } catch (error) {
    if (!plan.sounds.length || !(error instanceof Error)) throw error;
    const ranges = plan.sounds.map(({ path, range }) => `${path} [${range.start}, ${range.end})`);
    const stderr = "stderr" in error ? String(error.stderr) : "";
    const empty =
      /^\[aost#0:(\d+)\/.*(?:Empty output stream|Could not open encoder before EOF)/m.exec(stderr);
    const short = empty && ranges[Number(empty[1])];
    if (short) throw new Error(`short sound: ${short}`, { cause: error });
    throw new Error(`failed to render sound from ${ranges.join(", ")}: ${error.message}`, {
      cause: error,
    });
  }
}

export async function renderChunk(
  episode: Episode,
  timeline: Timeline,
  request: ChunkRequest,
  cacheDir: string,
  limitBytes?: number,
): Promise<{ path: string; renderMs: number }> {
  const plan = planChunk(episode, timeline, request);
  return cached(plan, cacheDir, limitBytes, async (temp) => {
    const pcm = await seekablePcm(plan);
    await encode(pcm.size ? planChunk(episode, timeline, request, pcm) : plan, temp);
  });
}

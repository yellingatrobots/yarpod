import { deepStrictEqual, ok } from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { planChunk, type Plan } from "../../src/render/plan.ts";
import { ffmpeg } from "../../src/render/run.ts";
import { frames, recording, samples, scratch } from "./media.ts";
import { invoke } from "./run.ts";

const { episode, timeline, blood, range } = recording();
const dir = scratch();
try {
  for (const kind of ["video", "audio"] as const) {
    const request = { kind, range, quality: "final" } as const;
    const ref = planChunk(episode, timeline, request);
    const port = invoke<Plan>({ op: "renderPlan", episode, timeline: blood, request });
    deepStrictEqual(port, ref);
    const a = join(dir, `typescript-${kind}.mp4`);
    const b = join(dir, `blood-${kind}.mp4`);
    await ffmpeg([...ref.args, a], { frames: ref.frames });
    await ffmpeg([...port.args, b], { frames: port.frames });
    if (kind === "video") deepStrictEqual(frames(b), frames(a));
    else ok(samples(b).equals(samples(a)), "decoded PCM differs");
  }
  console.log("clip (ep29): identical arguments, 240 decoded frames, 480000 stereo samples");
} finally {
  rmSync(dir, { recursive: true });
}

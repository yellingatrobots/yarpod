// Goal: recover report 13's edit on the actual conversation. Each opt-in case makes one model call.
import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { propose } from "../../src/assist/index.ts";
import { table } from "../../src/assist/main.ts";
import { routes } from "../../src/assist/routes.ts";
import { frameToSeconds, secondsToFrame } from "../../src/core/time.ts";
import { episode29, episode29Dir } from "./episode.ts";

for (const runner of ["claude", "codex"] as const) {
  it(`episode 29: ${runner}`, { timeout: routes.proposer.deadlineMs + 10000 }, async ({ skip }) => {
    if (!existsSync(episode29Dir)) {
      console.warn(`Skipping live ${runner}: no ${episode29Dir}`);
      skip("Episode 29 is not prepared");
    }
    if (process.env.YARPOD_LIVE_ASSIST !== "1")
      skip("Set YARPOD_LIVE_ASSIST=1 to authorize model calls");
    const { decisions, log } = await propose(await episode29(), { runner });
    console.log(
      `${runner}: ${log.model}, ${log.elapsedMs} ms\n${table(decisions)}\nClamped: ${JSON.stringify(log.clamped)}\nDropped: ${JSON.stringify(log.dropped)}`,
    );
    const cold = decisions.find((d) => d.kind === "coldOpen")!;
    const show = decisions.find((d) => d.kind === "show")!;
    expect(Math.abs(frameToSeconds(cold.range.end) - 15.5)).toBeLessThanOrEqual(1);
    expect(Math.abs(frameToSeconds(show.range.start) - 178.8)).toBeLessThanOrEqual(3);
    expect(Math.abs(frameToSeconds(show.range.end) - 3562.5)).toBeLessThanOrEqual(3);
    for (const joke of [543.6, 2173.6])
      expect(show.range.end).toBeGreaterThan(secondsToFrame(joke));
    expect(
      decisions.some(
        (d) =>
          d.kind === "cut" &&
          d.certainty === "certain" &&
          d.range.start <= secondsToFrame(2173) &&
          d.range.end >= secondsToFrame(2180),
      ),
    ).toBe(true);
  });
}

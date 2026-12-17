// Goal: keep every name and noun in both examples. Check the entire premise verbatim,
// then check for framing or timing in the model's contribution alone. One call per case.
import { expect, it } from "vitest";
import { enhance } from "../../src/assist/index.ts";
import { routes } from "../../src/assist/routes.ts";
import { isObject } from "../../src/assist/schema.ts";

const examples = {
  still:
    "The NVIDIA boardroom. A giant hand reaches in from Washington, picks up Jensen in his black leather jacket like a chess piece, and sets him back in the big chair.",
  video:
    "The hand lowers him into the chair, he straightens his jacket, the board members applaud nervously, he gives a thumbs up to camera.",
};

for (const target of ["still", "video"] as const) {
  it(`Enhance: ${target}`, { timeout: routes.enhance.deadlineMs + 10000 }, async ({ skip }) => {
    if (process.env.YARPOD_LIVE_ASSIST !== "1")
      skip("Set YARPOD_LIVE_ASSIST=1 to authorize model calls");
    const original = examples[target];
    const { text, log } = await enhance(original, target);
    if (!isObject(log) || typeof log.model !== "string" || typeof log.elapsedMs !== "number") {
      throw new Error("Missing Enhance run details");
    }
    console.log(`${target} (${log.model}, ${log.elapsedMs} ms): ${text}`);
    expect(text.startsWith(original)).toBe(true);
    const directions = text.slice(original.length);
    if (target === "still") {
      expect(directions).toMatch(/16:9/);
      expect(directions).toMatch(/light|shadow/i);
    } else {
      expect(directions).toMatch(/\d\s*s|seconds/i);
      expect(directions).toMatch(/camera|frame|shot/i);
    }
  });
}

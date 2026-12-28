import { readFile } from "node:fs/promises";
import { isRunnerChoice, routes, type RunnerChoice } from "./routes.ts";
import { object } from "./schema.ts";

const schema = object({ text: { type: "string" } });

/**
 * The owner's prompt carried out: what it asks for, decided and written down for the
 * model that will receive it. It takes the place of his; the log and Undo have his words.
 */
export async function enhance(
  text: string,
  target: "still" | "video",
  options: { runner?: RunnerChoice; still?: string; seconds?: number } = {},
): Promise<{ text: string; log: unknown }> {
  if (!text.trim()) throw new Error("Cannot enhance an empty prompt");
  if (target !== "still" && target !== "video") throw new Error("Unknown Enhance target");
  const route = routes.enhance;
  const runner = options.runner ?? route.default;
  if (!isRunnerChoice(runner)) throw new Error("Unknown Enhance runner");
  const system = await readFile(
    new URL(`./instructions/enhance-${target}.md`, import.meta.url),
    "utf8",
  );
  const withStill = route.withStill[runner];
  const still = target === "video" && withStill ? options.still : undefined;
  const frame = still === undefined ? "No starting image attached." : "Starting image attached.";
  const { seconds } = options;
  const length = seconds === undefined ? "" : `The video lasts ${seconds} seconds.\n`;
  const user = `${target === "video" ? `${frame}\n${length}` : ""}Owner's prompt:\n${text}`;
  const request = { system, prompt: user, schema, deadlineMs: route.deadlineMs };
  const { answer, model, raw, elapsedMs } =
    withStill && still !== undefined
      ? await withStill(request, still)
      : await route.choices[runner](request);
  const finished = answer.text.trim();
  if (!finished) throw new Error("Empty Enhance answer");
  const log = { prompt: { system, user, still }, runner, model, raw, elapsedMs };
  return { text: finished, log };
}

// Goal: the Comfy key is in no line of the event log, wherever in a line it
// was: a prompt, an error, a path, a field's name, a decision of a change, or
// a JSON document carried inside a string.
// Method: a generated key is put inside generated text in every string of
// lines of several shapes, flat and nested, which are recorded and committed
// through the store; the file is then searched for the key, as text and as
// the strings its lines decode to.
import { fc, test } from "@fast-check/vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openStore } from "../../src/server/store.ts";
import { postJson, segment, startServer, tempDir } from "./helpers.ts";

const now = () => new Date(Date.UTC(2026, 11, 16));

/** A key as Comfy issues them: letters, digits, `_` and `-`. */
const key = fc.stringMatching(/^[A-Za-z0-9_-]{16,48}$/);

/** Makes text that holds the key: bare, or inside a JSON document, as an error quoting a response does. */
const holder = fc.tuple(fc.string(), fc.string(), fc.boolean()).map(
  ([before, after, quoted]) =>
    (secret: string) =>
      quoted ? JSON.stringify({ [before]: `${secret}${after}` }) : `${before}${secret}${after}`,
);

function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([name, each]) => [name, ...stringsOf(each)]);
}

describe("the event log and the Comfy key", () => {
  test.prop([key, fc.array(holder, { minLength: 12, maxLength: 12 })], { numRuns: 60 })(
    "no line holds the key, wherever it was put",
    async (secret, holders) => {
      const dir = await tempDir("log-key");
      const store = await openStore({
        dir,
        now,
        secret: async () => secret,
        defaults: [],
        log: () => undefined,
      });
      const held = holders.map((hold) => hold(secret));
      const text = (index: number): string => held[index]!;

      const decision = { ...segment(text(0), 30, text(1)), reason: text(2) };
      await store.commit({ revision: 1, decisions: [decision], ops: [{ op: "put", decision }] });
      await store.record({ type: "enhanced", target: "still", before: text(3), error: text(4) });
      await store.record({
        type: "stills-requested",
        job: "stills-1",
        for: { slot: text(5) },
        prompt: text(6),
        sent: text(7),
        count: 1,
        dir: text(8),
        name: text(9),
      });
      await store.record({ type: "still-refused", job: "stills-1", index: 0, words: text(10) });
      await store.record({
        type: "bakeoff-requested",
        job: "bakeoff-1",
        slot: "seg-1",
        still: text(11),
        prompt: text(0),
        seconds: 8,
        models: [text(1)],
      });

      const written = await readFile(join(dir, "events.jsonl"), "utf8");
      expect(written).not.toContain(secret);
      const lines = written.trimEnd().split("\n");
      // The start of the episode, the change and the four recorded.
      expect(lines).toHaveLength(6);
      // What is projected now is what a restart projects.
      expect(store.events().map(({ fields }) => fields)).toEqual(
        lines.map((line) => JSON.parse(line)),
      );
      for (const line of lines) {
        for (const string of stringsOf(JSON.parse(line))) expect(string).not.toContain(secret);
      }
      // The projection on disk says what the log says, so it does not hold the key either.
      const projected = await readFile(join(dir, "decisions.json"), "utf8");
      for (const string of stringsOf(JSON.parse(projected))) expect(string).not.toContain(secret);
    },
  );

  it("writes a line as it is when this machine has no key", async () => {
    const dir = await tempDir("log-no-key");
    const store = await openStore({
      dir,
      now,
      secret: async () => null,
      defaults: [],
      log: () => undefined,
    });
    await store.record({
      type: "enhanced",
      target: "still",
      before: "a hand",
      after: "a big hand",
    });
    const written = await readFile(join(dir, "events.jsonl"), "utf8");
    expect(JSON.parse(written)).toEqual({
      time: now().toISOString(),
      type: "enhanced",
      target: "still",
      before: "a hand",
      after: "a big hand",
    });
  });

  it("strikes the key out of a prompt the owner pasted it into, and out of an error", async () => {
    const secret = "comfyui-0123456789abcdef";
    const harness = await startServer({
      secret,
      overrides: {
        enhance: () => Promise.reject(new Error(`the runner said: token ${secret} was refused`)),
      },
    });
    try {
      const body = { text: `a hand holding ${secret}`, target: "still" };
      expect((await postJson(`${harness.url}/api/enhance`, body)).status).toBe(500);
      const written = await readFile(join(harness.stateDir, "events.jsonl"), "utf8");
      expect(written).not.toContain(secret);
      expect(JSON.parse(written)).toMatchObject({
        type: "enhanced",
        before: "a hand holding <redacted>",
        error: "the runner said: token <redacted> was refused",
      });
    } finally {
      await harness.close();
    }
  });
});

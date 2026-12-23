// Goal: the server's decisions are those the requests describe, whatever the
// order of puts and removes.
// Method: random sequences of valid ops, sent one request at a time through
// real HTTP, against a Map as the model: a Map keeps a replaced key in place
// and puts a new one last, which is what `put` promises.
import { fc, test } from "@fast-check/vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect } from "vitest";
import type { Decision } from "../../src/core/types.ts";
import { cut, getJson, postJson, show, startServer } from "./helpers.ts";

const IDS = ["a", "b", "c", "d", "e"] as const;

type Step =
  | { kind: "put"; id: (typeof IDS)[number]; start: number; length: number }
  | { kind: "putShow"; end: number }
  /** Removes the cut at `pick` modulo the number there are; nothing when there is none. */
  | { kind: "remove"; pick: number };

const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    kind: fc.constant("put" as const),
    id: fc.constantFrom(...IDS),
    start: fc.integer({ min: 0, max: 900 }),
    length: fc.integer({ min: 0, max: 100 }),
  }),
  fc.record({ kind: fc.constant("putShow" as const), end: fc.integer({ min: 0, max: 1000 }) }),
  fc.record({ kind: fc.constant("remove" as const), pick: fc.nat() }),
);

describe("ops", () => {
  test.prop([fc.array(step, { maxLength: 25 })], { numRuns: 40 })(
    "requests one at a time end in the decisions a plain list would hold",
    async (steps) => {
      const harness = await startServer({ showFrames: 100 });
      try {
        const model = new Map<string, Decision>([["show", show(0, 100)]]);
        let revision = 0;
        for (const next of steps) {
          let op: { op: "put"; decision: Decision } | { op: "remove"; id: string };
          if (next.kind === "put") {
            op = { op: "put", decision: cut(next.id, next.start, next.start + next.length) };
            model.set(next.id, op.decision);
          } else if (next.kind === "putShow") {
            op = { op: "put", decision: show(0, next.end) };
            model.set("show", op.decision);
          } else {
            const cuts = [...model.keys()].filter((id) => id !== "show");
            if (cuts.length === 0) continue;
            op = { op: "remove", id: cuts[next.pick % cuts.length]! };
            model.delete(op.id);
          }
          const answer = await postJson(`${harness.url}/api/decisions`, { revision, ops: [op] });
          expect(answer.status).toBe(200);
          revision += 1;
          expect(answer.body.revision).toBe(revision);
          expect(answer.body.decisions).toEqual([...model.values()]);
        }

        const state = (await getJson(`${harness.url}/api/state`)).body;
        expect(state).toMatchObject({ revision, decisions: [...model.values()] });

        // What is on disk says the same: the log has its start and one event per request.
        if (revision > 0) {
          const saved = JSON.parse(
            await readFile(join(harness.stateDir, "decisions.json"), "utf8"),
          );
          expect(saved).toEqual({ revision, decisions: [...model.values()] });
          const log = await readFile(join(harness.stateDir, "events.jsonl"), "utf8");
          expect(log.trimEnd().split("\n")).toHaveLength(1 + revision);
        }
      } finally {
        await harness.close();
      }
    },
  );
});

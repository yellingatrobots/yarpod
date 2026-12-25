// Goal: the sum of the reservations that stand never passes the ceiling, and
// a refused reservation changes nothing.
// Method: any order of reserve and release against a model that keeps its own
// sum; examples for the older file.
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { CeilingError, Ledger, readEntries } from "../../src/generate/ledger.ts";
import type { LedgerEntry } from "../../src/generate/ledger.ts";

type Step =
  | { readonly kind: "reserve"; readonly hundredths: number }
  | { readonly kind: "release"; readonly pick: number };

const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    kind: fc.constant("reserve" as const),
    hundredths: fc.integer({ min: 1, max: 400 }),
  }),
  fc.record({ kind: fc.constant("release" as const), pick: fc.nat() }),
);

describe("Ledger", () => {
  test.prop([fc.integer({ min: 1, max: 1000 }), fc.array(step, { maxLength: 60 })])(
    "never holds more than the ceiling, whatever is reserved, released or refused",
    (ceilingHundredths, steps) => {
      const recorded: LedgerEntry[] = [];
      const ledger = new Ledger(ceilingHundredths / 100, [], (entry) => recorded.push(entry));
      const standing = new Map<string, number>();
      const sum = () => [...standing.values()].reduce((total, each) => total + each, 0);
      for (const each of steps) {
        if (each.kind === "reserve") {
          const fits = sum() + each.hundredths <= ceilingHundredths;
          const before = recorded.length;
          if (fits) {
            standing.set(ledger.reserve("job", each.hundredths / 100), each.hundredths);
          } else {
            expect(() => ledger.reserve("job", each.hundredths / 100)).toThrow(CeilingError);
            expect(recorded).toHaveLength(before);
          }
        } else if (standing.size > 0) {
          const id = [...standing.keys()][each.pick % standing.size];
          if (id === undefined) throw new Error("a standing reservation was picked");
          ledger.release(id, "cost nothing");
          standing.delete(id);
        }
        expect(Math.round(ledger.totalCredits * 100)).toBe(sum());
        expect(ledger.totalCredits).toBeLessThanOrEqual(ledger.ceilingCredits);
        expect(Math.round(ledger.remainingCredits * 100)).toBe(ceilingHundredths - sum());
      }
      // What was recorded rebuilds the same ledger.
      const replayed = new Ledger(ceilingHundredths / 100, recorded);
      expect(replayed.totalCredits).toBe(ledger.totalCredits);
    },
  );

  it("counts fractions of a hundredth upwards, so an estimate is never under", () => {
    const ledger = new Ledger(1);
    ledger.reserve("a", 0.991);
    expect(ledger.totalCredits).toBe(1);
    expect(() => ledger.reserve("b", 0.001)).toThrow(/Nothing was sent/);
  });
});

describe("the ledger file of an older yarpod", () => {
  it("is refused when it cannot be read back exactly: the total is never guessed", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "yarpod-ledger-")), "ledger.jsonl");
    await writeFile(path, '{"op":"reserve","id":"1:a","credits":5}\nnot json\n');
    expect(() => readEntries(path)).toThrow(/line 2 is not JSON/);
    await writeFile(path, '{"op":"release","id":"1:a","reason":"x"}\n');
    expect(() => new Ledger(1, readEntries(path))).toThrow(/released, not reserved/);
  });
});

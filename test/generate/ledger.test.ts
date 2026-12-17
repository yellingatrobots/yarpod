// Goal: the sum of the reservations that stand never passes the ceiling, and
// a refused reservation changes nothing.
// Method: any order of reserve and release against a model that keeps its own
// sum; then the file: what was written is what is read back.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  CEILING_USD_DEFAULT,
  CeilingError,
  CREDITS_PER_USD,
  Ledger,
  openLedger,
} from "../../src/generate/ledger.ts";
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

describe("openLedger", () => {
  it("has a ceiling of 30 dollars at 211 credits to the dollar unless told otherwise", async () => {
    const dir = await mkdtemp(join(tmpdir(), "yarpod-ledger-"));
    expect(CREDITS_PER_USD).toBe(211);
    expect(CEILING_USD_DEFAULT).toBe(30);
    expect(openLedger(join(dir, "a", "credits.jsonl")).ceilingCredits).toBe(6330);
    expect(openLedger(join(dir, "b.jsonl"), { ceilingUsd: 1 }).ceilingCredits).toBe(211);
  });

  it("keeps what was reserved across a restart, with the time of each entry", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "yarpod-ledger-")), "yarpod", "credits.jsonl");
    const now = () => new Date("2026-12-16T22:00:00.000Z");
    const first = openLedger(path, { ceilingUsd: 1, now });
    const kept = first.reserve("seedance/a", 150);
    const released = first.reserve("kling/a", 50);
    first.release(released, "rejected at submission");
    const second = openLedger(path, { ceilingUsd: 1, now });
    expect(second.totalCredits).toBe(150);
    expect(() => second.reserve("veo/a", 61.01)).toThrow(CeilingError);
    expect(second.reserve("veo/a", 61)).not.toBe(kept);
    const lines = (await readFile(path, "utf8")).trim().split("\n");
    expect(lines).toHaveLength(4);
    expect(JSON.parse(lines[0] ?? "")).toEqual({
      op: "reserve",
      id: kept,
      credits: 150,
      at: "2026-12-16T22:00:00.000Z",
    });
  });

  it("refuses to guess a total from a file it cannot read back", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "yarpod-ledger-")), "credits.jsonl");
    await writeFile(path, '{"op":"reserve","id":"1:a","credits":5}\nnot json\n');
    expect(() => openLedger(path)).toThrow(/line 2 is not JSON/);
    await writeFile(path, '{"op":"release","id":"1:a","reason":"x"}\n');
    expect(() => openLedger(path)).toThrow(/released, not reserved/);
  });
});

describe("two holders of one episode's ledger", () => {
  const newPath = async () =>
    join(await mkdtemp(join(tmpdir(), "yarpod-ledger-")), "yarpod", "credits.jsonl");

  it("cannot both reserve what only one could", async () => {
    const path = await newPath();
    const first = openLedger(path, { ceilingUsd: 3 });
    const second = openLedger(path, { ceilingUsd: 3 });
    expect(first.ceilingCredits).toBe(633);
    first.reserve("seedance/a", 560.8);
    expect(() => second.reserve("seedance/b", 560.8)).toThrow(CeilingError);
    expect((await readFile(path, "utf8")).trim().split("\n")).toHaveLength(1);
    expect(second.totalCredits).toBe(560.8);
  });

  it("see each other's releases, and never give two reservations one id", async () => {
    const path = await newPath();
    const first = openLedger(path, { ceilingUsd: 3 });
    const second = openLedger(path, { ceilingUsd: 3 });
    const a = first.reserve("kling/a", 400);
    expect(() => second.reserve("kling/a", 400)).toThrow(CeilingError);
    first.release(a, "rejected at submission");
    const b = second.reserve("kling/a", 400);
    expect(b).not.toBe(a);
    expect(() => first.reserve("kling/a", 400)).toThrow(CeilingError);
    expect(openLedger(path, { ceilingUsd: 3 }).totalCredits).toBe(400);
  });

  it("reserve no more than the ceiling between them, from separate processes", async () => {
    // Four processes open the ledger while it is empty, then each try 40 times
    // from the same moment to reserve one credit of a ceiling of 100; a ledger
    // that trusted its own memory would let through 160.
    const path = await newPath();
    const holder = fileURLToPath(new URL("ledger-holder.ts", import.meta.url));
    const ceilingUsd = 100 / CREDITS_PER_USD;
    const run = promisify(execFile);
    const startAt = String(Date.now() + 1500);
    const ended = await Promise.all(
      Array.from({ length: 4 }, () =>
        run(process.execPath, [holder, path, String(ceilingUsd), "40", startAt], {
          timeout: 30_000,
        }),
      ),
    );
    const made = ended.map((each) => Number(each.stdout.trim()));
    expect(made.reduce((total, each) => total + each, 0)).toBe(100);
    const lines = (await readFile(path, "utf8")).trim().split("\n");
    expect(lines).toHaveLength(100);
    const ids = lines.map((line) => (JSON.parse(line) as { id: string }).id);
    expect(new Set(ids).size).toBe(100);
    const after = openLedger(path, { ceilingUsd });
    expect(after.totalCredits).toBe(100);
    expect(after.remainingCredits).toBe(0);
  }, 40_000);

  it("reserves nothing while another holds the lock past the wait, and says which file", async () => {
    const path = await newPath();
    const ledger = openLedger(path, { ceilingUsd: 3, lockWaitMs: 60 });
    await writeFile(`${path}.lock`, "held by a stand-in\n");
    expect(() => ledger.reserve("kling/a", 1)).toThrow(
      /credits\.jsonl\.lock.*Nothing was reserved/,
    );
    await expect(readFile(path, "utf8")).rejects.toThrow(/ENOENT/);
    expect(await readFile(`${path}.lock`, "utf8")).toBe("held by a stand-in\n");
  });
});

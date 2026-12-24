// Goal: the stills of a set differ as much as was asked for, and the next set
// is not the last one again.
// Method: properties over any chance, since chance is what picks.
import { fc, test } from "@fast-check/vitest";
import { describe, expect } from "vitest";
import { STILL_KINDS } from "../../src/generate/stills.ts";
import { stillDirections, WORLDS } from "../../src/generate/variety.ts";

const kind = fc.constantFrom(...STILL_KINDS);
const count = fc.integer({ min: 1, max: 6 });
/** Any run of chance from 0 up to 1, round again when it ends. */
const chance = fc
  .array(fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }), { minLength: 1 })
  .map((values) => {
    let at = 0;
    return () => values[at++ % values.length]!;
  });
const worldsOf = (directions: readonly string[]) =>
  directions.map((text) => WORLDS.filter((world) => text.includes(world)));

describe("the variety of a set of stills", () => {
  test.prop([kind, count, chance])("low is the prompt as written, every time", (one, n, random) => {
    const made = stillDirections({ kind: one, count: n, variety: "low", earlier: [], random });
    expect(made).toEqual(Array.from({ length: n }, () => ""));
  });

  test.prop([kind, count, chance])(
    "medium is the prompt as written once, and then another camera each",
    (one, n, random) => {
      const made = stillDirections({ kind: one, count: n, variety: "medium", earlier: [], random });
      expect(made).toHaveLength(n);
      expect(made[0]).toBe("");
      expect(new Set(made).size).toBe(n);
    },
  );

  // Each run goes through every film there is: fewer runs see as much.
  test.prop([kind, count, chance], { numRuns: 20 })(
    "high is another film for each, and no film comes back before all were seen",
    (one, n, random) => {
      const seen: string[] = [];
      for (let set = 0; seen.length + n <= WORLDS.length; set += 1) {
        const made = stillDirections({
          kind: one,
          count: n,
          variety: "high",
          earlier: seen,
          random,
        });
        expect(made).toHaveLength(n);
        for (const worlds of worldsOf(made)) expect(worlds).toHaveLength(1);
        seen.push(...made);
      }
      expect(new Set(worldsOf(seen).flat()).size).toBe(seen.length);
      // After that they are used again: there is always a next set.
      const more = stillDirections({ kind: one, count: n, variety: "high", earlier: seen, random });
      expect(more).toHaveLength(n);
    },
  );
});

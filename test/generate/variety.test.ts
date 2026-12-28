// Goal: the stills of a set differ in the parts that are set to, take what was
// picked for a part, and the next set is not the last one again.
// Method: properties over any setting and any chance, since chance is what picks.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  drawnFrom,
  entryName,
  OFF,
  RANDOM,
  VARIETY,
  VARIETY_OFF,
  VARIETY_PARTS,
  VARIETY_RANDOM,
  varietyIn,
  varietyOf,
  type Variety,
} from "../../src/core/variety.ts";
import { STILL_KINDS } from "../../src/generate/stills.ts";
import { stillDirections } from "../../src/generate/variety.ts";

const kind = fc.constantFrom(...STILL_KINDS);
const count = fc.integer({ min: 1, max: 6 });
/** Any run of chance from 0 up to 1, round again when it ends. */
const chance = fc
  .array(fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }), { minLength: 1 })
  .map((values) => {
    let at = 0;
    return () => values[at++ % values.length]!;
  });
const setting = fc.record(
  Object.fromEntries(
    VARIETY_PARTS.map((part) => [
      part,
      fc.constantFrom(OFF, RANDOM, ...VARIETY[part].entries.map(entryName)),
    ]),
  ),
) as fc.Arbitrary<Variety>;

describe("the lists", () => {
  it("have a name of its own for each entry, which is what a setting holds", () => {
    for (const part of VARIETY_PARTS) {
      const { entries } = VARIETY[part];
      expect(new Set([...entries.map(entryName), OFF, RANDOM]).size, part).toBe(entries.length + 2);
    }
  });

  it("read the words that the setting was before it had parts, and refuse what is none", () => {
    expect(varietyOf("low")).toEqual(VARIETY_OFF);
    expect(varietyOf("high")).toEqual(VARIETY_RANDOM);
    expect(varietyOf("medium")).toEqual({ ...VARIETY_OFF, camera: RANDOM });
    expect(varietyOf({ ...VARIETY_OFF, film: "Pirate film" })).toBeDefined();
    for (const wrong of ["wild", null, {}, { ...VARIETY_OFF, film: "Tax return" }]) {
      expect(varietyOf(wrong)).toBeUndefined();
    }
  });
});

describe("what each still of a set is told", () => {
  test.prop([kind, count, chance])("nothing, when every part is off", (one, n, random) => {
    const made = stillDirections({
      kind: one,
      count: n,
      variety: VARIETY_OFF,
      earlier: [],
      random,
    });
    expect(made).toEqual(Array.from({ length: n }, () => ""));
  });

  test.prop([kind, count, setting, chance])(
    "what was picked, something else each time where it is random, and nothing of what is off",
    (one, n, variety, random) => {
      const made = stillDirections({ kind: one, count: n, variety, earlier: [], random });
      const styles = made.map(varietyIn);
      expect(styles).toHaveLength(n);
      for (const part of VARIETY_PARTS) {
        const told = styles.map((style) => style[part]);
        if (variety[part] === OFF) expect(told).toEqual(told.map(() => undefined));
        else if (variety[part] === RANDOM) {
          expect(new Set(told).size).toBe(n);
          const names = drawnFrom(part, one === "cover").map(entryName);
          for (const name of told) expect(names).toContain(name);
        } else expect(told).toEqual(told.map(() => variety[part]));
      }
    },
  );

  test.prop([kind, count, setting, chance])(
    "the first as written when asked, and the others as they are without it",
    (one, n, variety, random) => {
      const made = stillDirections({
        kind: one,
        count: n,
        variety,
        earlier: [],
        random,
        firstAsWritten: true,
      });
      expect(made).toHaveLength(n);
      expect(made[0]).toBe("");
      const isOff = VARIETY_PARTS.every((part) => variety[part] === OFF);
      for (const direction of made.slice(1)) expect(direction === "").toBe(isOff);
    },
  );

  // Each run goes through every film there is: fewer runs see as much.
  test.prop([kind, count, chance], { numRuns: 20 })(
    "no film twice before all were seen, and then they come again",
    (one, n, random) => {
      const variety = VARIETY_RANDOM;
      const seen: string[] = [];
      while (seen.length + n <= VARIETY.film.entries.length) {
        seen.push(...stillDirections({ kind: one, count: n, variety, earlier: seen, random }));
      }
      expect(new Set(seen.map((text) => varietyIn(text).film)).size).toBe(seen.length);
      const more = stillDirections({ kind: one, count: n, variety, earlier: seen, random });
      expect(more).toHaveLength(n);
    },
  );
});

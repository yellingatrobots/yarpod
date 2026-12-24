// Goal: the page says in one line how the stills will differ, and can ask for more like one of them.
import { expect, it } from "vitest";
import { VARIETY_OFF, VARIETY_RANDOM, varietyOf } from "../../src/core/variety.ts";
import { styleLine, VARIETY_FIELD, varietyLike, varietySummary } from "../../src/ui/variety.ts";

it("sums up the setting", () => {
  expect(varietySummary(VARIETY_RANDOM)).toBe("everything random");
  expect(varietySummary(VARIETY_OFF)).toBe("off, your prompt as written");
  expect(varietySummary({ ...VARIETY_OFF, film: "Pirate film", camera: "random" })).toBe(
    "random camera · Pirate film",
  );
});

it("makes a setting of a still's style, with off what it had none of", () => {
  const style = { film: "Pirate film", colours: "Lilac and lemon" };
  expect(styleLine(style)).toBe("Pirate film · Lilac and lemon");
  expect(varietyLike(style)).toEqual({ ...VARIETY_OFF, ...style });
  expect(varietyOf(varietyLike(style))).toBeDefined();
});

it("offers every part off, random, and each of its entries", () => {
  for (const part of ["film", "moment", "camera", "colours", "people", "robots"])
    expect(VARIETY_FIELD).toContain(`data-variety="${part}"><option value="off">`);
  expect(VARIETY_FIELD).toContain('<option value="Pirate film" title="a pirate film: deck');
});

// Goal: a video that nobody picked a model for costs the least there is for its length.
import { fc, test } from "@fast-check/vitest";
import { expect } from "vitest";
import { VIDEO_SECONDS } from "../../src/core/rules.ts";
import type { Model } from "../../src/ui/api.ts";
import { cheapest, price } from "../../src/ui/models.ts";

const credits = fc.option(fc.integer({ min: 1, max: 5 }), { nil: null });
const aModel: fc.Arbitrary<Model> = fc
  .record({ credits8: credits, credits10: credits, credits12: credits })
  .map((prices) => ({
    id: "m",
    name: "M",
    provider: "P",
    gate: "none" as const,
    gateNote: "",
    output: "720p",
    ...prices,
  }));

test.prop([fc.array(aModel, { maxLength: 6 }), fc.constantFrom(...VIDEO_SECONDS)])(
  "is the first of those that make the length for the least, and none when none makes it",
  (models, seconds) => {
    const prices = models.map((model) => price(model, seconds));
    const known = prices.filter((each) => each !== null);
    const first = known.length === 0 ? undefined : models[prices.indexOf(Math.min(...known))];
    expect(cheapest(models, seconds)).toBe(first);
  },
);

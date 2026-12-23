// Goal: a position can be typed as the box shows it, and what cannot be read is refused.
// Method: a property that every shown position reads back as itself; examples for the rest.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { shownAs, typedValue } from "../../src/ui/typed.ts";

test.prop([fc.integer({ min: 0, max: 500_000 }), fc.integer({ min: -999, max: 999 })])(
  "reads what a box shows as the same position",
  (frame, count) => {
    expect(typedValue("clock", shownAs("clock", frame), 0)).toBe(frame);
    expect(typedValue("frames", shownAs("frames", count), 7)).toBe(count);
  },
);

it.each([
  ["12:18:04", 17716],
  ["12.18.04", 17716],
  ["121804", 17716],
  ["12:18", 17712],
  [" 0:00:05 ", 5],
  ["+10", 110],
  ["-10", 90],
  ["−10", 90],
])("reads %s", (text, frame) => {
  expect(typedValue("clock", text, 100)).toBe(frame);
});

it.each(["", "soon", "12:60:00", "12:18:24", "18", "1804", "1:2:3:4", "1e3"])(
  "does not guess what %s is",
  (text) => {
    expect(typedValue("clock", text, 100)).toBeNull();
  },
);

it("takes a host's audio as frames from the cut", () => {
  expect(typedValue("frames", "12", 5)).toBe(12);
  expect(typedValue("frames", "-0", 5)).toBe(0);
  expect(typedValue("frames", "12:00:00", 5)).toBeNull();
});

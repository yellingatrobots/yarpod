// Goal: parse untrusted model fields strictly. Method: substitute arbitrary JSON into a nested proposal.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { proposalSchema } from "../../src/assist/decisions.ts";
import { checkAnswer } from "../../src/assist/schema.ts";

const show = { start: 5, end: 100, reason: "Greeting", turns: [1] };
const draft = { show, coldOpen: [], cuts: [], segments: [] };

test.prop([fc.oneof(fc.jsonValue(), fc.integer())])("accepts only integer citations", (value) => {
  const parse = () =>
    checkAnswer({ ...draft, show: { ...show, turns: [1, value] } }, proposalSchema);
  if (Number.isInteger(value)) expect(parse).not.toThrow();
  else expect(parse).toThrow(/schema.*show\.turns\[1\]/);
});

it("rejects missing required keys, unknown certainty labels and numeric overflow", () => {
  expect(() => checkAnswer({}, proposalSchema)).toThrow(/missing/);
  const cut = { ...show, certainty: "maybe" };
  expect(() => checkAnswer({ ...draft, cuts: [cut] }, proposalSchema)).toThrow(
    /cuts\[0\].certainty/,
  );
  expect(() => checkAnswer({ ...draft, show: { ...show, end: Infinity } }, proposalSchema)).toThrow(
    /show.end/,
  );
});

// Goal: a prompt that names a character gets that character's picture, however
// the name is written, and a word that only looks like one gets none.
import { fc, test } from "@fast-check/vitest";
import { expect, it } from "vitest";
import { calledName, characterName, charactersIn } from "../../src/core/characters.ts";

const of = (...names: string[]) => names.map((name) => ({ name }));
const CAST = of("angel", "carl", "devil", "foz", "josh", "josh_full", "octoclop", "red");
const ALL = [...CAST, ...of("roboface", "roboface_red", "shai_hulud")];
const named = (prompt: string) => charactersIn(prompt, ALL).map(({ name }) => name);

it("finds them in the owner's own prompts, in their order, each once", () => {
  expect(
    named("The angel and the devil as two aliens. They levitate carl. Carl looks panicked."),
  ).toEqual(["angel", "devil", "carl"]);
  // Ian's picture is filed as foz, and Josh has one of his whole figure.
  expect(named("Josh, ian and carl in a saloon")).toEqual(["josh_full", "foz", "carl"]);
});

it.each([
  ["Shai Hulud eats shai-hulud's shai_hulud", ["shai_hulud"]],
  ["ROBOFACE RED meets Roboface", ["roboface_red", "roboface"]],
  ["Red drives a red car", ["red"]],
  ["a red car in red light", []],
  ["the hacker and Carl", ["red", "carl"]],
  ["evangeline, scarlet and joshing carlos", []],
  ["", []],
])("reads %s", (prompt, names) => {
  expect(named(prompt)).toEqual(names);
});

test.prop([
  fc.shuffledSubarray(["Angel", "Carl", "Devil", "Octoclop"]),
  fc.constantFrom(", ", " & ", "/"),
])("finds everyone who is named, whatever is between them", (names, between) => {
  expect(named(`${names.join(between)}.`)).toEqual(names.map((name) => name.toLowerCase()));
});

it("has the name of a file, and the name the page says", () => {
  expect(characterName("Shai Hulud")).toBe("shai_hulud");
  expect(["josh_full", "foz", "shai_hulud"].map(calledName)).toEqual(["Josh", "Ian", "Shai Hulud"]);
});

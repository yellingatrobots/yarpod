/** The show's characters by name: which of them a prompt is about. */

/** Names that a prompt can use for a character whose picture is filed under another. */
const ALSO_CALLED: Readonly<Record<string, string>> = { ian: "foz", hacker: "red" };
/** What the page and the image model call those whose file has another name. */
const SHOWN: Readonly<Record<string, string>> = { foz: "Ian", red: "Hacker (Red)" };
/** Names that are plain words as well: only with a capital are they the character's. */
const PLAIN_WORDS: ReadonlySet<string> = new Set(["red"]);
/** A character's whole figure, beside one of his head: the one to use. */
const WHOLE = "_full";

export interface Character {
  /** The name of his picture's file, in lower case, with `_` between words. */
  readonly name: string;
}

/** A file's stem as a name: `Shai Hulud` and `shai-hulud` are `shai_hulud`. */
export function characterName(stem: string): string {
  return stem.toLowerCase().replace(/[\s-]+/g, "_");
}

/** What a character is called: `josh_full` is Josh, and `foz` is Ian, as prompts call him. */
export function calledName(name: string): string {
  const own = name.endsWith(WHOLE) ? name.slice(0, -WHOLE.length) : name;
  const words = own.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return SHOWN[own] ?? words.join(" ");
}

const isPlain = (name: string) => PLAIN_WORDS.has(name);

/**
 * The characters that a prompt names, in the order it names them, each once.
 * The longest name wins: `Roboface Red` is one character and not two.
 */
export function charactersIn<One extends Character>(
  prompt: string,
  characters: readonly One[],
): One[] {
  const byName = new Map(characters.map((character) => [character.name, character]));
  const called = new Map<string, One>();
  for (const character of characters) {
    const name = character.name.endsWith(WHOLE)
      ? character.name.slice(0, -WHOLE.length)
      : character.name;
    called.set(name, byName.get(`${name}${WHOLE}`) ?? character);
  }
  for (const [name, filed] of Object.entries(ALSO_CALLED)) {
    const character = called.get(filed);
    if (character !== undefined && !called.has(name)) called.set(name, character);
  }
  if (called.size === 0) return [];
  const names = [...called.keys()].toSorted((a, b) => b.length - a.length);
  const pattern = names
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("_", "[\\s_-]+"))
    .join("|");
  const found = new Set<One>();
  // `\p{L}` and not `\b`: a name can begin or end with any letter.
  for (const [word] of prompt.matchAll(
    new RegExp(`(?<![\\p{L}\\p{N}_])(?:${pattern})(?![\\p{L}\\p{N}_])`, "giu"),
  )) {
    const name = characterName(word);
    if (isPlain(name) && word[0] !== word[0]!.toUpperCase()) continue;
    const character = called.get(name);
    if (character !== undefined) found.add(character);
  }
  return [...found];
}

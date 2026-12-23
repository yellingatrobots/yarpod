/**
 * The pictures of the show's characters in the library, which an image model
 * is given for each character a prompt names. The cover has plush figures and
 * everything else the real ones: never one for the other.
 */
import { readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { characterName, charactersIn, type Character } from "../core/characters.ts";
import type { StillKind } from "../generate/index.ts";

const FOLDER = "CHARACTER_REF";
export const CASTS = ["plushies", "normal"] as const;
export type Cast = (typeof CASTS)[number];
const EXTENSIONS: ReadonlySet<string> = new Set([".png", ".jpg", ".jpeg", ".webp"]);
/** In the folder of the plush figures, and no character. */
const NO_CHARACTER: ReadonlySet<string> = new Set(["title"]);

export interface FiledCharacter extends Character {
  readonly path: string;
}

export const castOf = (kind: StillKind): Cast => (kind === "cover" ? "plushies" : "normal");

/** Everyone in a cast, as the folder has them now. None when the library has no such folder. */
export async function readCast(library: string, cast: Cast): Promise<FiledCharacter[]> {
  const folder = join(library, FOLDER, cast);
  let names: string[];
  try {
    names = await readdir(folder);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  return names.toSorted().flatMap((file) => {
    const extension = extname(file);
    const name = characterName(file.slice(0, file.length - extension.length));
    const isOne =
      !file.startsWith(".") && EXTENSIONS.has(extension.toLowerCase()) && !NO_CHARACTER.has(name);
    return isOne ? [{ name, path: join(folder, file) }] : [];
  });
}

/** The pictures to give for a prompt, in the order it names the characters. */
export async function referencesFor(
  library: string,
  kind: StillKind,
  prompt: string,
): Promise<string[]> {
  return charactersIn(prompt, await readCast(library, castOf(kind))).map(({ path }) => path);
}

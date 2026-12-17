import { stripVTControlCharacters } from "node:util";

/**
 * Preserve Markdown line breaks; never terminal commands, direction overrides
 * or characters that take no space on screen, which would hide text from the
 * person reviewing it.
 */
export function plainText(text: string): string {
  return stripVTControlCharacters(text)
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[\p{Cc}\p{Cf}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, (char) => (char === "\n" ? char : ""))
    .toWellFormed();
}

// A label or a sentence, not a document. Mark truncation in the review itself.
function short(text: string): string {
  return text.length <= 512 ? text : text.slice(0, 511).toWellFormed() + "…";
}

export function line(text: string): string {
  return short(plainText(text).replace(/\s+/g, " ").trim());
}

/** JSON replacer for model answers, including the copy kept in the log. */
export function modelField(key: string, value: unknown): unknown {
  if (typeof value !== "string") return value;
  if (key !== "instructions" && key !== "text") return line(value);
  // Leave room for several pages of instructions or a page of directions.
  const text = plainText(value);
  const limit = key === "instructions" ? 16_384 : 4096;
  if (text.length > limit) throw new Error(`Model ${key} too long (limit ${limit})`);
  return text;
}

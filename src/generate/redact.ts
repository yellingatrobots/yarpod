/**
 * Striking a secret out of text before the text leaves the module. The
 * secret is found as written and as JSON writes it: any character as a
 * `\uXXXX` escape, a quote, slash or backslash behind a backslash, and either
 * of those escaped again, however many times, as happens to a JSON document
 * carried inside a JSON string. Other encodings (percent, base64) are not
 * looked for.
 */

/** What is left where the secret was. */
export const REDACTED = "<redacted>";

export type Redact = (text: string) => string;

/** Characters JSON may write as a backslash and one letter, by that letter. */
const SHORT_ESCAPES: Readonly<Record<string, string>> = {
  "\b": "b",
  "\f": "f",
  "\n": "n",
  "\r": "r",
  "\t": "t",
};

function literal(unit: string): string {
  return unit.replaceAll(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
}

/** A pattern for one UTF-16 unit of the secret, in every way JSON writes it. */
function patternOf(unit: string): string {
  const hex = unit.charCodeAt(0).toString(16).padStart(4, "0");
  const digits = hex
    .split("")
    .map((digit) => `[${digit}${digit.toUpperCase()}]`)
    .join("");
  const ways = [`\\\\+u${digits}`];
  const letter = SHORT_ESCAPES[unit];
  if (unit === "\\") ways.push("\\\\+");
  else if (unit === '"' || unit === "/") ways.push(`\\\\*${literal(unit)}`);
  else ways.push(literal(unit));
  if (letter !== undefined) ways.push(`\\\\+${letter}`);
  return `(?:${ways.join("|")})`;
}

/** A function that strikes `secret` out of any text. */
export function redactorOf(secret: string): Redact {
  if (secret === "" || REDACTED.includes(secret)) {
    throw new Error("the secret is too short to strike out of text");
  }
  const pattern = new RegExp(
    [...Array(secret.length).keys()].map((at) => patternOf(secret.charAt(at))).join(""),
    "g",
  );
  return (text) => text.replaceAll(pattern, REDACTED);
}

/** A decoded JSON value with the secret struck out of every string and every key. */
export function redactValue(value: unknown, redact: Redact): unknown {
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map((each) => redactValue(each, redact));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, each]) => [redact(name), redactValue(each, redact)]),
  );
}

/** An error's message, or the thing thrown as text. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

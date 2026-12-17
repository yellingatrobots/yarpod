/**
 * An assertion that works in Node and in the browser, since `src/core` runs in
 * both. A failed assertion is a programmer error: it throws and is not caught.
 */
export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`assertion failed: ${message}`);
}

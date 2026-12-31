// Refresh the checked-in native constants when an instruction changes.
// A normal check is read-only. Neither the build nor the program needs Node.
import { deepStrictEqual, ok } from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { invoke } from "./run.ts";
const dir = new URL("../assets/instructions/", import.meta.url);
const target = new URL("../src/assist/instructions.blood", import.meta.url);
const names = readdirSync(dir)
  .filter((name) => name.endsWith(".md"))
  .sort();
const sources = names.map((name) => [name, readFileSync(new URL(name, dir), "utf8")] as const);
const constants = sources.map(([name, source]) => {
  const key = name.slice(0, -3).replaceAll("-", "_").toUpperCase();
  ok(/^[A-Z_]+$/.test(key));
  ok(!source.includes('"#'));
  return `priv const ${key}: str = r#"${source}"#`;
});
const content =
  [
    "namespace yarpod.assist",
    "// Embedded verbatim by node judge/instructions.ts --write. Do not edit.",
    ...constants,
  ].join("\n\n") + "\n";
if (process.argv.includes("--write")) writeFileSync(target, content);
else {
  deepStrictEqual(readFileSync(target, "utf8"), content);
  for (const [name, source] of sources)
    deepStrictEqual(invoke({ op: "assistInstructions", name }), source);
  console.log(`instructions: ${sources.length} byte-identical embedded files`);
}

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished, vi } from "vitest";

interface Invocation {
  args: string[];
  input: string;
  system?: string;
}

// Capture each invocation before the runner removes its private files.
export async function program(name: "claude" | "codex" | "pi", body: string) {
  const dir = await mkdtemp(join(tmpdir(), "yarpod-test-"));
  onTestFinished(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true });
  });
  const log = join(dir, "calls.jsonl");
  await writeFile(
    join(dir, name),
    `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const input = fs.readFileSync(0, 'utf8');
const flag = args.findIndex(arg => arg === '--system-prompt-file' || arg === '--system-prompt');
const system = flag < 0 ? undefined : fs.readFileSync(args[flag + 1], 'utf8');
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({args, input, system}) + '\\n');
${body}
`,
    { mode: 0o700 },
  );
  vi.stubEnv("PATH", dir);
  const calls = async (): Promise<Invocation[]> =>
    (await readFile(log, "utf8"))
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
  const last = async () => (await calls()).at(-1)!;
  return Object.assign(async () => (await last()).args, { calls, last });
}

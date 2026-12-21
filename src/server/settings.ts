import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { RequestError } from "./ops.ts";
import { writeWhole } from "./store.ts";

interface Settings {
  readonly microphone: string | null;
}

const FILE = "settings.json";
const SHAPE = "expected only a microphone name or null in the microphone field";

function parseSettings(value: unknown): Settings | null {
  if (typeof value !== "object" || value === null || !("microphone" in value)) return null;
  if (Object.keys(value).length !== 1) return null;
  const { microphone } = value;
  return typeof microphone === "string" || microphone === null ? { microphone } : null;
}

/** Another episode's server can change this file between requests. */
export async function readSettings(dir: string): Promise<Settings> {
  const path = join(dir, FILE);
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { microphone: null };
    }
    throw new Error(`cannot read ${path}: ${String(error)}`, { cause: error });
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} is not JSON: ${String(error)}`, { cause: error });
  }
  const settings = parseSettings(value);
  if (!settings) throw new Error(`${path}: ${SHAPE}`);
  return settings;
}

export async function saveSettings(dir: string, value: unknown): Promise<Settings> {
  const settings = parseSettings(value);
  if (!settings) throw new RequestError(400, SHAPE);
  await mkdir(dir, { recursive: true });
  await writeWhole(join(dir, FILE), `${JSON.stringify(settings, null, 2)}\n`);
  return settings;
}

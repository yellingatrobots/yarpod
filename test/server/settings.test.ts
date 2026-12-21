// Exercise the shared preference through HTTP and inspect the file independently.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, expect, it } from "vitest";
import { getJson, startServer, type Harness } from "./helpers.ts";

let server: Harness;
let url: string;
let folder: string;
let file: string;
beforeEach(async () => {
  server = await startServer();
  url = `${server.url}/api/settings`;
  folder = join(server.root, "config");
  file = join(folder, "settings.json");
});
afterEach(() => server.close());

async function put(value: unknown) {
  const response = await fetch(url, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
  });
  return { status: response.status, body: await response.json() };
}

test.prop([fc.oneof(fc.string(), fc.constant(null))])(
  "round-trips the name or default through the config file, not the episode",
  async (microphone) => {
    const body = { microphone };
    expect(await put(body)).toEqual({ status: 200, body });
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(body);
    expect(await getJson(url)).toEqual({ status: 200, body });
    expect((await getJson(`${server.url}/api/state`)).body).toMatchObject({ revision: 0 });
  },
);

test.prop([fc.jsonValue(), fc.boolean()], { seed: 4960 })(
  "accepts the same settings on disk and over HTTP without coercing arbitrary JSON",
  async (value, extra) => {
    const body = extra ? { microphone: "USB", other: value } : { microphone: value };
    const valid = !extra && (value === null || typeof value === "string");
    await mkdir(folder, { recursive: true });
    await writeFile(file, JSON.stringify(body));
    expect((await getJson(url)).status).toBe(valid ? 200 : 500);
    expect((await put(body)).status).toBe(valid ? 200 : 400);
  },
);

it("reads a missing file as no choice and sees another server's changes", async () => {
  expect(await getJson(url)).toEqual({ status: 200, body: { microphone: null } });
  await mkdir(folder, { recursive: true });
  const body = { microphone: "Büro · USB" };
  await writeFile(file, JSON.stringify(body));
  expect(await getJson(url)).toEqual({ status: 200, body });
});

it("refuses another shape without replacing a saved name", async () => {
  const kept = { microphone: "Desk" };
  await put(kept);
  for (const bad of [null, [], {}, "Desk", { microphone: 2 }, { ...kept, device: "1" }]) {
    expect(await put(bad)).toEqual({ status: 400, body: { error: expect.any(String) } });
  }
  expect(await getJson(url)).toEqual({ status: 200, body: kept });
});

it("names a corrupt settings file rather than treating it as missing", async () => {
  await mkdir(folder, { recursive: true });
  for (const text of ["{", "null", "{}", '{"microphone":false}', '{"microphone":null,"id":1}']) {
    await writeFile(file, text);
    expect(await getJson(url)).toEqual({
      status: 500,
      body: { error: expect.stringContaining(file) },
    });
  }
});

it("reports failed writes and does not mistake a blocked config path for a missing file", async () => {
  await writeFile(folder, "not a directory");
  expect((await put({ microphone: null })).status).toBe(500);
  expect((await getJson(url)).status).toBe(500);
});

it("allows only GET and PUT, and rejects a cross-origin change", async () => {
  const post = await fetch(url, { method: "POST" });
  expect(post.status).toBe(405);
  expect(post.headers.get("allow")).toBe("GET, PUT");
  const other = await fetch(url, { method: "PUT", headers: { origin: "https://elsewhere.test" } });
  expect(other.status).toBe(403);
});

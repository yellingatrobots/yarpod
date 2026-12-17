// Goal: the browser gets the interface's sources as JavaScript it can run, and
// nothing from outside the two folders.
// Method: files in temporary folders, real HTTP with the path sent as written.
import { symlink, utimes, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { getRaw, startServer, tempDir, type Harness } from "./helpers.ts";

let open: Harness[] = [];
async function server(): Promise<Harness> {
  const harness = await startServer();
  open.push(harness);
  return harness;
}
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

const SCRIPT = `
interface Pair { a: number; b: number }
const add = (pair: Pair): number => pair.a + pair.b;
export const value = add({ a: 2, b: 3 } satisfies Pair);
`;

/** What a module exports when Node, which knows no types in an \`.mjs\` file, imports the code. */
async function imported(code: string): Promise<Record<string, unknown>> {
  const path = join(await tempDir("import"), "served.mjs");
  await writeFile(path, code);
  return (await import(/* @vite-ignore */ pathToFileURL(path).href)) as Record<string, unknown>;
}

const MODULE = `
import type { Frame } from "../core/time.ts";
export type Twice = (frame: Frame) => Frame;
export const twice: Twice = (frame) => frame * 2;
export function label<T extends { id: string }>(thing: T): string {
  return thing.id as string;
}
`;

describe("static files", () => {
  it("serves index.html at /", async () => {
    const harness = await server();
    const response = await fetch(`${harness.url}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await response.text()).toContain("<title>yarpod</title>");
  });

  it("serves a .ts file as JavaScript that runs", async () => {
    const harness = await server();
    await writeFile(join(harness.uiDir, "script.ts"), SCRIPT);
    const response = await fetch(`${harness.url}/ui/script.ts`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const code = await response.text();
    await expect(imported(SCRIPT)).rejects.toThrow();
    expect((await imported(code)).value).toBe(5);
  });

  it("serves a .ts module from /core that import accepts", async () => {
    const harness = await server();
    await writeFile(join(harness.coreDir, "module.ts"), MODULE);
    const response = await fetch(`${harness.url}/core/module.ts`);
    expect(response.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const code = await response.text();
    expect(code).not.toContain("Frame");

    const loaded = (await imported(code)) as {
      twice: (frame: number) => number;
      label: (thing: { id: string }) => string;
    };
    expect(loaded.twice(21)).toBe(42);
    expect(loaded.label({ id: "show" })).toBe("show");
  });

  it("serves the file as it is now after it changes", async () => {
    const harness = await server();
    const path = join(harness.uiDir, "changing.ts");
    await writeFile(path, "export const value: number = 1;");
    const first = await (await fetch(`${harness.url}/ui/changing.ts`)).text();
    expect((await imported(first)).value).toBe(1);
    expect(await (await fetch(`${harness.url}/ui/changing.ts`)).text()).toBe(first);

    await writeFile(path, "export const value: number = 2;");
    // Same size: only the time tells the two apart.
    await utimes(path, new Date(), new Date(Date.now() + 5000));
    const second = await (await fetch(`${harness.url}/ui/changing.ts`)).text();
    expect((await imported(second)).value).toBe(2);
  });

  it("answers 500 naming the file when a source cannot be stripped", async () => {
    const harness = await server();
    await writeFile(join(harness.uiDir, "enum.ts"), "enum Colour { Red }");
    const response = await fetch(`${harness.url}/ui/enum.ts`);
    expect(response.status).toBe(500);
    expect(((await response.json()) as { error: string }).error).toContain("/ui/enum.ts");
  });

  it("serves other files with their type, and 404 for what is not there", async () => {
    const harness = await server();
    await writeFile(join(harness.uiDir, "watch.css"), "body { margin: 0 }");
    const css = await fetch(`${harness.url}/ui/watch.css`);
    expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(await css.text()).toBe("body { margin: 0 }");

    for (const path of ["/ui/absent.ts", "/ui/", "/ui", "/core/", "/ui/index.html/x", "/other"]) {
      expect((await getRaw(harness.port, path)).status, path).toBe(404);
    }
  });

  it("refuses a path that leaves the folder", async () => {
    const harness = await server();
    const root = dirname(harness.uiDir);
    await writeFile(join(root, "secret.txt"), "the secret");
    await writeFile(join(harness.coreDir, "inside.ts"), "const inside: number = 1;");
    await symlink(join(root, "secret.txt"), join(harness.uiDir, "link.txt"));

    // The file exists and is served by its own path, so a refusal below is the server's doing.
    expect((await getRaw(harness.port, "/core/inside.ts")).status).toBe(200);

    const paths = [
      "/ui/../secret.txt",
      "/ui/../core/inside.ts",
      "/ui/%2e%2e/secret.txt",
      "/ui/%2E%2E/core/inside.ts",
      "/ui/..%2fsecret.txt",
      "/ui/..%5csecret.txt",
      "/core/./inside.ts",
      "/ui/link.txt",
      "/ui/%00",
    ];
    for (const path of paths) {
      const answer = await getRaw(harness.port, path);
      expect(answer.status, path).toBe(403);
      expect(answer.body, path).not.toContain("the secret");
      expect(answer.body, path).not.toContain("inside");
    }
    expect((await getRaw(harness.port, "/../secret.txt")).status).toBe(404);
    expect((await getRaw(harness.port, "/ui/%zz")).status).toBe(400);
  });
});

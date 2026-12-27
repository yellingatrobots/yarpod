// Goal: the command reads its arguments, finds a free port, and names what is
// missing when the assist module lacks the two functions loaded by name.
// Method: the pure parts of main.ts directly; real sockets; a stand-in assist
// module written to a temporary folder.
import { writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pathToFileURL } from "node:url";
import { loadSetupAndEnhance } from "../../src/server/deps.ts";
import { configDirOf, listen, parseArguments } from "../../src/server/main.ts";
import { getJson, startServer, tempDir } from "./helpers.ts";

let servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers.map(
      (server) => new Promise((done) => (server.listening ? server.close(done) : done(null))),
    ),
  );
  servers = [];
});

function aServer(): Server {
  const server = createServer();
  servers.push(server);
  return server;
}

describe("main", () => {
  it("uses an absolute XDG config home only, otherwise the owner's .config", () => {
    const HOME = "/scratch/home";
    expect(configDirOf({ HOME, XDG_CONFIG_HOME: "/scratch/config" })).toBe(
      "/scratch/config/yarpod",
    );
    for (const XDG_CONFIG_HOME of [undefined, "", "relative/config"]) {
      expect(configDirOf({ HOME, XDG_CONFIG_HOME })).toBe("/scratch/home/.config/yarpod");
    }
  });

  it("reads the episode folder, the port, --no-open and --no-propose", () => {
    expect(parseArguments(["ep29"])).toEqual({
      episodeDir: resolve("ep29"),
      port: 4930,
      open: true,
      propose: true,
      first: null,
    });
    expect(parseArguments(["--port", "5000", "/media/ep30", "--no-open"])).toEqual({
      episodeDir: "/media/ep30",
      port: 5000,
      open: false,
      propose: true,
      first: null,
    });
    expect(parseArguments(["ep29", "--no-propose"]).propose).toBe(false);
    expect(parseArguments(["ep31", "--first", "2561"]).first).toBe("2561");
  });

  it("refuses arguments it does not understand", () => {
    expect(() => parseArguments([])).toThrow("usage:");
    expect(() => parseArguments(["a", "b"])).toThrow("more than one episode folder");
    expect(() => parseArguments(["a", "--verbose"])).toThrow("unknown option --verbose");
    for (const port of ["0", "65536", "http", "-1", "49.5"]) {
      expect(() => parseArguments(["a", "--port", port]), port).toThrow("--port is not a port");
    }
    expect(() => parseArguments(["a", "--port"])).toThrow("--port is not a port");
    expect(() => parseArguments(["a", "--first"])).toThrow("--first needs");
    expect(() => parseArguments(["a", "--first", "--no-open"])).toThrow("--first needs");
  });

  it("listens on the next free port when the first is taken", async () => {
    const taken = aServer();
    await new Promise<void>((done) => taken.listen(0, "127.0.0.1", done));
    const first = (taken.address() as AddressInfo).port;

    const server = aServer();
    const port = await listen(server, first);
    expect(port).toBeGreaterThan(first);
    expect(port).toBeLessThanOrEqual(first + 20);
    expect((server.address() as AddressInfo).port).toBe(port);
  });

  it("names the function the assist module lacks, and loads both when they are there", async () => {
    const source = await tempDir("assist");
    const lacking = join(source, "lacking.ts");
    await writeFile(lacking, "export const setupFor = () => 1, propose = () => 2;\n");
    await expect(loadSetupAndEnhance(pathToFileURL(lacking).href)).rejects.toThrow(
      /lacking\.ts does not export a function named enhance/,
    );
    const whole = join(source, "whole.ts");
    await writeFile(whole, "export const setupFor = () => 1, enhance = () => 2;\n");
    const loaded = await loadSetupAndEnhance(pathToFileURL(whole).href);
    expect(Object.keys(loaded).sort()).toEqual(["enhance", "setupFor"]);
  });
});

describe("the real core folder", () => {
  it("is served as JavaScript, file by file", async () => {
    const harness = await startServer({
      overrides: {
        dirs: {
          ui: resolve("src/core"),
          core: resolve("src/core"),
          config: await tempDir("config"),
          cache: await tempDir("cache"),
          final: await tempDir("final"),
          generated: await tempDir("generated"),
          assets: await tempDir("assets"),
          library: await tempDir("library"),
        },
      },
    });
    try {
      for (const file of ["assert.ts", "rules.ts", "time.ts", "types.ts"]) {
        const response = await fetch(`${harness.url}/core/${file}`);
        expect(response.status, file).toBe(200);
        expect(response.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
        const code = await response.text();
        expect(code, file).not.toMatch(/\binterface\b|import type/);
      }
      const types = await (await fetch(`${harness.url}/core/types.ts`)).text();
      expect(types).toContain('export const HOSTS                    = ["josh", "ian"];');
      expect((await getJson(`${harness.url}/`)).status).toBe(404);
    } catch (error) {
      await harness.close();
      throw error;
    }
    await harness.close();
  });
});

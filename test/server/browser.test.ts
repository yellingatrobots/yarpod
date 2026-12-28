// Goal: Ctrl+C on yarpod does not end the browser it opened, and a browser that cannot be
// opened is reported.
// Method: a stand-in for xdg-open that starts a "browser" and stays with it, as xdg-open does
// with one that was not running; then the signal of Ctrl+C to the whole process group.
import { spawn } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { lastingEnv, openBrowser } from "../../src/server/browser.ts";

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

it("leaves the browser running when Ctrl+C ends yarpod", async () => {
  const dir = await mkdtemp(join(tmpdir(), "yarpod-browser-"));
  onTestFinished(() => rm(dir, { recursive: true }));
  const pidFile = join(dir, "pid");
  const command = join(dir, "opener");
  await writeFile(
    command,
    `#!/bin/sh\necho "$$ $1" > '${pidFile}.new'\nmv '${pidFile}.new' '${pidFile}'\nexec sleep 60\n`,
  );
  await chmod(command, 0o755);
  const module = join(import.meta.dirname, "../../src/server/browser.ts");
  const script = `
    import { openBrowser } from ${JSON.stringify(module)};
    openBrowser("http://127.0.0.1:1/", console.error, { command: ${JSON.stringify(command)} });
    setInterval(() => {}, 1000);`;
  // In a process group of its own, as a command in a terminal is.
  const yarpod = spawn(process.execPath, ["--input-type=module", "-e", script], {
    detached: true,
    stdio: "ignore",
  });
  const ended = new Promise((done) => yarpod.on("exit", done));
  const said = await vi.waitFor(() => readFile(pidFile, "utf8"), { timeout: 10_000 });
  const [pid, url] = said.trim().split(" ");
  const browser = Number(pid);
  onTestFinished(() => void (isAlive(browser) && process.kill(browser, "SIGKILL")));
  expect(url).toBe("http://127.0.0.1:1/");
  process.kill(-yarpod.pid!, "SIGINT");
  await ended;
  await new Promise((done) => setTimeout(done, 200));
  expect(isAlive(browser)).toBe(true);
});

it("says why none could be opened, and nothing of one that opened or stays", async () => {
  const said = (command: string) =>
    new Promise<string>((done) => {
      openBrowser("http://127.0.0.1:1/", done, { command, deadlineMs: 300 });
      setTimeout(() => done("nothing"), 600);
    });
  expect(await said("no-such-opener")).toContain("ENOENT");
  expect(await said("false")).toBe("false ended with 1");
  expect(await said("true")).toBe("nothing");
});

it("hands on neither the folder that a nix shell deletes nor the Comfy key", () => {
  const env = { TMPDIR: "/tmp/nix-shell.y99qyW", TEMP: "/tmp/nix-shell.y99qyW/", HOME: "/home/me" };
  const key = { COMFY_CLOUD_API_KEY: "a-key" };
  expect(lastingEnv({ ...env, ...key, TMP: "/tmp" })).toEqual({ HOME: "/home/me", TMP: "/tmp" });
});

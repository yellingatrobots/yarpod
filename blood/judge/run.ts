import { deepStrictEqual, ok } from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const output = new URL("../out/", import.meta.url);
const wasm = process.argv.includes("--wasm") || process.env.YARPOD_WASM === "1";
type Core = {
  memory: WebAssembly.Memory;
  blood_alloc: (size: number, alignment: number) => number;
  blood_free: (p: number, size: number) => void;
  __wasm_call_ctors?: () => void;
  yarpod_core: (p: number, n: number, dst: number, cap: number) => number;
};
function browser() {
  const module = new WebAssembly.Module(readFileSync(new URL("core.wasm", output)));
  deepStrictEqual(WebAssembly.Module.imports(module), []);
  const e = new WebAssembly.Instance(module).exports as Core;
  e.__wasm_call_ctors?.();
  return (input: Buffer) => {
    const n = input.length;
    const p = e.blood_alloc(n, 16) >>> 0;
    ok(p);
    try {
      new Uint8Array(e.memory.buffer, p, n).set(input);
      let cap = n + 4096;
      for (let attempt = 0; attempt < 2; attempt++) {
        const dst = e.blood_alloc(cap, 16) >>> 0;
        ok(dst);
        let size: number;
        try {
          size = e.yarpod_core(p, n, dst, cap) >>> 0;
          if (size <= cap) return Buffer.from(e.memory.buffer, dst, size).toString();
        } finally {
          e.blood_free(dst, cap);
        }
        cap = size;
      }
      throw new Error("core response changed size on retry");
    } finally {
      e.blood_free(p, n);
    }
  };
}
function native(input: Buffer, timeout = 30000) {
  const r = spawnSync(new URL("yarpod", output).pathname, [], {
    input,
    timeout,
    maxBuffer: 128 << 20,
  });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${r.signal ?? r.status}: ${r.stderr.toString()}`);
  return r.stdout.toString();
}
const run = wasm ? browser() : native;
export const target = wasm ? "wasm" : "native";
export function response(request: object, timeout = 30000) {
  return JSON.parse(run(Buffer.from(JSON.stringify(request)), timeout));
}
export function invoke<T>(request: object, timeout = 30000): T {
  const reply = response(request, timeout);
  if (reply.error) throw new Error(`${reply.error}: ${reply.message}`);
  return reply.ok;
}
export function invokeAsync<T>(request: object, timeout = 120000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const child = spawn(new URL("yarpod", output).pathname, [], { timeout, killSignal: "SIGKILL" });
    let stdout = "",
      stderr = "";
    child.stdout.setEncoding("utf8").on("data", (b) => {
      stdout += b;
    });
    child.stderr.setEncoding("utf8").on("data", (b) => {
      stderr += b;
    });
    child.once("error", reject);
    child.stdin.once("error", reject);
    child.once("close", (code) => {
      try {
        if (code !== 0) throw new Error(stderr);
        const r = JSON.parse(stdout);
        if (r.error) throw new Error(r.message);
        resolve(r.ok);
      } catch (e) {
        reject(e);
      }
    });
    child.stdin.end(JSON.stringify(request));
  });
}
let count = 0;
export function compare(request: object, oracle: () => unknown) {
  let expected;
  try {
    expected = { ok: oracle() };
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    expected = { error: e.constructor.name, message: e.message };
  }
  try {
    const actual = response(request);
    deepStrictEqual(actual, JSON.parse(JSON.stringify(expected)));
    count++;
  } catch (e) {
    console.error(`case ${count + 1}, ${target}, ${JSON.stringify(request).slice(0, 160)}`);
    throw e;
  }
}
export function report(unit: string) {
  console.log(`${unit} (${target}): ${count} comparisons passed`);
}
export function real(n: number) {
  const dir = join(
    homedir(),
    n === 31 ? "sbox" : "creative",
    "yellingatrobots",
    `ep${n}`,
    "yarpod",
  );
  const read = (file: string) => readFileSync(join(dir, file), "utf8");
  return {
    episode: JSON.parse(read("episode.json")).episode,
    text: read("events.jsonl"),
    saved: JSON.parse(read("decisions.json")),
  };
}
export function random(seed: number) {
  return (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
}

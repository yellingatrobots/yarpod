import { readFileSync } from "node:fs";

const module = new WebAssembly.Module(readFileSync(new URL("../out/stage.wasm", import.meta.url)));
// One state handle per component. No global session or clock in Wasm.
export function instance() {
  let value: string | undefined;
  const wasm = new WebAssembly.Instance(module, {
    env: {
      web_answer(at: number, length: number) {
        if (!(wasm.memory instanceof WebAssembly.Memory)) throw Error("No Wasm memory");
        value = new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, at, length));
      },
    },
  }).exports;
  function invoke(name: string, ...args: (number | bigint)[]) {
    const fn = wasm[name];
    if (typeof fn !== "function") throw Error(`Missing export ${name}`);
    return fn(...args);
  }
  const id = invoke("stage_start");
  function call<T>(entry: string, facts: unknown): T {
    const bytes = new TextEncoder().encode(JSON.stringify(facts));
    const at = invoke("blood_alloc", bytes.length, 16);
    if (!at || !(wasm.memory instanceof WebAssembly.Memory)) throw Error("No Wasm memory");
    new Uint8Array(wasm.memory.buffer, at, bytes.length).set(bytes);
    value = undefined;
    invoke(entry, id, at, bytes.length);
    invoke("blood_free", at, bytes.length);
    if (value === undefined) throw Error(`No reply from ${entry}`);
    const answer = JSON.parse(value);
    if (answer.error) throw Error(answer.error);
    return answer;
  }
  return {
    event<T>(facts: unknown) {
      return call<T>("stage_event", facts);
    },
    probe<T>(facts: unknown) {
      return call<{ ok: T }>("stage_probe", facts).ok;
    },
  };
}

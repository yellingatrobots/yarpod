import type { Decision } from "../../src/core/types.ts";
import { instance } from "./ui-wasm.ts";

type Modifiers = Partial<Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey">>;
function keys() {
  const wasm = instance();
  return <T>(op: string, key = "", m: Modifiers = {}, facts = {}) =>
    wasm.probe<T>({
      Key: {
        cmd: {
          op,
          event: {
            msg: "keydown",
            key,
            alt: m.altKey,
            ctrl: m.ctrlKey,
            shift: m.shiftKey,
            meta: m.metaKey,
          },
          ...facts,
        },
      },
    });
}
const ask = keys();
export const KEYS = ask<Record<string, string>>("keys");
export const focusOf = (tag: string, typed: string, editable: boolean) =>
  ask<string>("focus", tag, {}, { typed, editable });
export const focusedAction = (key: string, m: Modifiers, focus: string) =>
  ask<string | null>("focused", key, m, { focus });
export const keyAction = (key: string, m: Modifiers = {}) => focusedAction(key, m, "page");
export const historyKey = (key: string, m: Modifiers, focus: string) =>
  ask<string | null>("history", key, m, { focus });
export const leavesPage = (key: string, m: Modifiers) => ask<boolean>("leaves", key, m);
export const pickEdge = (key: string, action: string) =>
  ask<string | null>("edge", key, {}, { action }) ?? undefined;
export const repeatsWhileHeld = (action: string) => ask<boolean>("repeats", "", {}, { action });
export function holding() {
  const run = keys();
  return {
    down: (key: string, action: string, repeat: boolean) =>
      run<boolean>("down", key, {}, { action, event: { msg: "keydown", key, repeat } }),
    up: (key: string) => run("up", key),
  };
}
export function trimFocus() {
  let picked = "cut";
  const listeners = new Set<() => void>();
  return {
    get picked() {
      return picked;
    },
    pick(group: string) {
      if (group === picked) return;
      picked = group;
      for (const draw of listeners) draw();
    },
    onChange(draw: () => void) {
      listeners.add(draw);
    },
    active: (decision: Decision) => ask<string>("active", "", {}, { picked, decision }),
  };
}
export const trimTarget = (
  action: string,
  decision: Decision,
  busy: boolean,
  focus: ReturnType<typeof trimFocus>,
) => ask<string | null>("target", "", {}, { action, decision, busy, picked: focus.picked });

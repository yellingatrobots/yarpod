import type { Decision, VoiceOver } from "../../src/core/types.ts";
import type { Range } from "../../src/core/time.ts";
import type { State } from "../../src/ui/timeline.ts";
import { desk, project } from "./ui-desk.ts";
import { instance } from "./ui-wasm.ts";

const pure = instance();
export const typedValue = (unit: string, text: string, now: number) =>
  pure.probe<number | null>({ Typed: { unit, text, now } });
export const shownAs = (unit: string, value: number) =>
  pure.probe<string>({ Shown: { unit, value } });
export const moveVoice = (take: VoiceOver, edit: { part: string; by: number }) =>
  pure.probe<VoiceOver>({ Moved: { take, ...edit } });
export const defaultRoll = pure.probe<{ before: number; after: number }>("DefaultRoll");
export const audition = (state: State, decision: Decision, mode = "around", roll = defaultRoll) => {
  return pure.probe<Range | null>({ Audition: { state, decision, mode, ...roll } });
};
export const audioFrame = (state: State & { without?: string }, cut: Decision, side: string) =>
  pure.probe<number>({
    AudioFrame: { state, cut, stop: side === "in", restored: state.without === cut.id },
  });
export function voiceMoves(actions: {
  selected(): Decision;
  state(): State;
  frame(): number;
  changed(): void;
  notify(message: string): void;
  save(d: Decision): Promise<Decision | "busy" | undefined>;
}) {
  const run = desk();
  let current: ReturnType<typeof run>;
  function send(
    key = "",
    event: { msg: string; key?: string; ok?: boolean; checked?: boolean } = { msg: "keydown" },
  ) {
    const result = run("voice-trim", key, {
      json: actions.selected().id,
      n: actions.frame(),
      state: actions.state(),
      event,
    });
    current = result;
    if (result.note !== null) actions.notify(result.note);
    for (const ask of result.asks) {
      if ("After" in ask) {
        const { then, ms } = ask.After;
        if (then.startsWith("voice:move:")) setTimeout(() => send("", { msg: then }), ms);
      } else throw Error("Unexpected trim effect: " + JSON.stringify(ask));
    }
    if (result.edit)
      void actions.save(result.edit).then(
        (answer) =>
          send("", { msg: "saved", ok: !!answer && answer !== "busy", checked: answer === "busy" }),
        (error: Error) => {
          actions.notify(error.message);
          send("", { msg: "saved", ok: false });
        },
      );
    actions.changed();
  }
  return {
    select: () => send("", { msg: "select" }),
    pick: (part: string) => send(part),
    key: (action: string, held?: string) => send(action, { msg: "keydown", key: held }),
    release: (key?: string) => send("", { msg: "keyup", key }),
    get picked() {
      return current.part;
    },
    get draft() {
      return current.voice ?? undefined;
    },
  };
}
interface Actions {
  selected(): Decision;
  state(): State;
  notify(message: string): void;
  preview: { frame(): number };
  put(cut: Decision): Promise<Decision | undefined>;
  saveSegment(segment: Decision): Promise<Decision | undefined>;
}
export function trimming(actions: Actions) {
  const run = desk();
  function send(
    key = "",
    msg = "",
    held = "",
    input?: HTMLInputElement,
    field?: string,
    ok = true,
  ) {
    const path = field
      ? [
          {
            id: "",
            tag: "input",
            kind: "text",
            name: "",
            css: "tc",
            index: 0,
            left: 0,
            top: 0,
            width: 0,
            height: 0,
            editable: false,
            data: { field },
          },
        ]
      : [];
    const result = run("trim", key, {
      json: actions.selected().id,
      n: actions.preview.frame(),
      state: actions.state(),
      event: { msg, key: held, value: input?.value ?? "", path, ok },
    });
    if (result.note !== null) actions.notify(result.note);
    for (const ask of result.asks) {
      if ("After" in ask) {
        const { then, ms } = ask.After;
        if (then.startsWith("trim:")) setTimeout(() => send("", then), ms);
      } else if ("Reflect" in ask && ask.Reflect.name === ".value" && input)
        input.value = ask.Reflect.value;
      else project(ask);
    }
    if (result.edit) {
      const save = result.edit.kind === "segment" ? actions.saveSegment : actions.put;
      void save(result.edit).then(
        (accepted) => send("", "saved", "", undefined, undefined, !!accepted),
        (error: Error) => {
          actions.notify(error.message);
          send("", "saved", "", undefined, undefined, false);
        },
      );
    }
  }
  document.addEventListener("keyup", (event) => send("", "keyup", event.key));
  window.addEventListener("blur", () => send("", "keyup"));
  return {
    draw: () => send(),
    key: (action: string, held?: string) => send(action, "keydown", held),
    typed: (field: string, input: HTMLInputElement) => send("change", "change", "", input, field),
    button: (field: string, button: HTMLElement) =>
      send(button.classList.contains("tc") ? "jump-field" : "nudge", "click", "", undefined, field),
  };
}

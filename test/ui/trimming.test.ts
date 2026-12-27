// Exercise the cut controls on the player's stage. Record which steppers light up.
import { afterEach, expect, it, vi } from "vitest";
import { range } from "../../src/core/time.ts";
import { focusedAction, trimFocus, trimTarget } from "../../src/ui/keys.ts";
import { trimming } from "../../src/ui/trim.ts";
import { cut as anotherCut, show } from "../core/scenario.ts";
import { cut, stage } from "./stage.ts";

async function editor() {
  const { world, preview, hearing, change, video, settle } = await stage();
  const other = anotherCut("second", 1200, 1220);
  world.state = { ...world.state, decisions: [show(900, 1300), cut, other] };
  const picked = new Set<string>();
  const page = new EventTarget();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal(
    "document",
    Object.assign(page, {
      querySelectorAll: () => [],
      querySelector: (selector: string) => ({
        classList: { toggle() {}, contains: (name: string) => selector.endsWith(`.${name}`) },
        scrollIntoView() {},
        dataset: { unit: selector.includes("-") ? "frames" : "clock" },
        value: "",
        setAttribute(name: string, value: string) {
          expect(name).toBe("aria-pressed");
          if (value === "true") picked.add(selector);
          else picked.delete(selector);
        },
      }),
    }),
  );
  const focus = trimFocus();
  const trim = trimming({
    focus,
    selected: () => world.selected,
    state: () => world.state,
    turns: [],
    source: () => null,
    jump: vi.fn(),
    preview,
    hearing,
    saving: () => false,
    async saveSegment() {
      throw Error("No segment is trimmed here");
    },
    notify: (message) => world.notes.push(message),
    async put(next) {
      const decisions = world.state.decisions;
      const accepted = change(next);
      world.state = {
        ...world.state,
        decisions: decisions.map((d) => (d.id === next.id ? accepted : d)),
      };
      hearing.revise(true);
      return accepted;
    },
  });
  trim.draw();
  return { trim, focus, world, picked, other, preview, hearing, page, video, settle };
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("picks with Alt down, holds through the repeat delay, saves a host's audio once and plays nothing", async () => {
  const { trim, focus, world, picked, video, hearing, page, settle } = await editor();
  await hearing.play("uncut");
  await settle();
  expect(hearing.mode).toBe("uncut");
  expect(video.paused).toBe(false);
  vi.useFakeTimers();
  function down(key: string) {
    const action = focusedAction(key, { altKey: true }, "page")!;
    expect(trimTarget(action, world.selected, false, focus)).toBe("cut");
    trim.key(action, key);
  }
  down("6");
  down("arrowright");
  await vi.advanceTimersByTimeAsync(1000);
  down("arrowright");
  expect(world.state.revision).toBe(1);
  expect([...picked]).toEqual(['.trim-controls [data-field="ian-out"] .pick-edge']);
  page.dispatchEvent(Object.assign(new Event("keyup"), { key: "ArrowRight" }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(world.selected).toEqual({ ...cut, audio: { ...cut.audio, ian: { in: 0, out: 2 } } });
  expect(world.state.revision).toBe(2);
  expect(hearing.mode).toBeUndefined();
  expect(video.paused).toBe(true);
  expect(world.notes).toEqual([]);
});

it.each([true, false])(
  "plays nothing after a move of the cut's Start (a paused loop: %s)",
  async (loop) => {
    const { trim, world, video, preview, hearing } = await editor();
    await hearing.play("uncut", loop);
    preview.pause();
    vi.useFakeTimers();
    trim.key("end");
    trim.key("trim-forward");
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.selected).toEqual({ ...cut, range: range(1000, 1151) });
    expect(world.state.revision).toBe(2);
    expect(preview.rate).toBe(0);
    expect(video.paused).toBe(true);
    expect(world.notes).toEqual([]);
  },
);

it("puts an edge where its box says, and says what can be typed when it cannot be read", async () => {
  const { trim, world } = await editor();
  vi.useFakeTimers();
  const box = (value: string, unit: string) =>
    ({ value, dataset: { unit } }) as unknown as HTMLInputElement;
  trim.typed("end", box("48:01", "clock"));
  await vi.advanceTimersByTimeAsync(500);
  expect(world.notes).toEqual([]);
  expect(world.selected).toMatchObject({ range: range(1000, (48 * 60 + 1) * 24) });
  trim.typed("end", box("+2", "clock"));
  trim.typed("josh-in", box("-3", "frames"));
  await vi.advanceTimersByTimeAsync(500);
  expect(world.selected).toMatchObject({
    range: range(1000, (48 * 60 + 1) * 24 + 2),
    audio: { josh: { in: -3 } },
  });
  const wrong = box("soon", "clock");
  trim.typed("start", wrong);
  expect(wrong.value).toBe("00:41:16");
  expect(world.notes).toEqual(["Type a time such as 12:18:04, or +10 or -10 frames."]);
});

it("keeps the picked stepper highlighted on the next cut", async () => {
  const { trim, world, picked, other } = await editor();
  trim.key("ian-out");
  const row = '.trim-controls [data-field="ian-out"] .pick-edge';
  expect([...picked]).toEqual([row]);
  world.selected = other;
  trim.draw();
  expect([...picked]).toEqual([row]);
});

it.each(["E", "click"])(
  "explains %s on a missing join without moving, seeking or picking",
  async (action) => {
    const { trim, world, picked, other, preview } = await editor();
    vi.useFakeTimers();
    world.selected = other;
    trim.draw();
    trim.key("ian-out");
    const before = [...picked];
    const frame = preview.frame();
    if (action === "E") trim.key("extend");
    else trim.button("josh-in", document.querySelector<HTMLButtonElement>(".tc")!);
    expect(world.notes).toEqual(["This cut is not in the show."]);
    expect([...picked]).toEqual(before);
    expect(preview.frame()).toBe(frame);
    await vi.advanceTimersByTimeAsync(500);
    expect(world.state.revision).toBe(1);
  },
);

it("reports all four previous values when the button puts the audio back", async () => {
  const { trim, world } = await editor();
  vi.useFakeTimers();
  world.selected = { ...cut, audio: { josh: { in: -8, out: -1 }, ian: { in: 3, out: 9 } } };
  world.state = { ...world.state, decisions: [show(900, 1300), world.selected] };
  trim.key("ian-out");
  trim.key("trim-forward");
  trim.key("reset-audio");
  expect(world.notes).toEqual(["Before: Josh Stop −8, Start −1 · Ian Stop +3, Start +10 frames."]);
  await vi.advanceTimersByTimeAsync(500);
  expect(world.selected).toEqual(cut);
});

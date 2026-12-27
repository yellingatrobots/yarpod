// Goal: the owner's place, his preferences and what Undo gives are what the
// events say, however many there are and whoever made the changes between.
// Method: random edits of a prompt, undone and written again, against a plain
// stack as the model; examples for the place and for what is refused.
import { VARIETY_OFF } from "../../src/core/variety.ts";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  marksOf,
  preferenceOf,
  PREFERENCES_DEFAULT,
  projectPlace,
  projectUndo,
  viewOf,
} from "../../src/core/editor.ts";
import { readEvents } from "../../src/core/events.ts";

const eventsOf = (...lines: object[]) =>
  readEvents(lines.map((line) => `${JSON.stringify(line)}\n`).join("")).events;
const put = (id: string, fields: object = {}) => ({ op: "put", decision: { id, ...fields } });
const change = (...ops: object[]) => ({ type: "change", revision: 1, ops });
const place = (...lines: object[]) => projectPlace(eventsOf(...lines), (id) => id !== "gone");

describe("the owner's place", () => {
  it("is the decision he selected, made or changed last", () => {
    const selected = (decision: string) => ({ type: "decision-selected", decision });
    expect(place().decision).toBeNull();
    expect(place(selected("a"), change(put("b"))).decision).toBe("b");
    expect(place(change(put("b")), selected("a")).decision).toBe("a");
    // The cold open he made, not the show that was moved for it.
    expect(place(change(put("show"), put("open"))).decision).toBe("open");
    // One that is not there any more is passed over.
    expect(place(selected("a"), selected("gone"), change(put("gone"))).decision).toBe("a");
    expect(place(selected("a"), change({ op: "remove", id: "b" })).decision).toBe("a");
  });

  it("does not move for a change that he did not make at a decision", () => {
    const at = { type: "decision-selected", decision: "a" };
    for (const by of [{ job: "video-1" }, { proposal: 2, carried: {} }, { enhanced: true }]) {
      expect(place(at, { ...change(put("b")), ...by }).decision).toBe("a");
    }
  });

  it("has his marks, his view and his preferences as he left them", () => {
    expect(
      place(
        { type: "marks-set", marks: { start: 10, end: null } },
        { type: "marks-set", marks: { start: 10, end: 20 } },
        { type: "view-opened", view: "review", script: true, panel: "tray" },
        { type: "preference-set", name: "stillsCount", value: 5 },
        // As it was before it had parts.
        { type: "preference-set", name: "stillsVariety", value: "low" },
        { type: "preference-set", name: "hiddenTracks", value: ["music"] },
        { type: "preference-set", name: "hiddenTracks", value: ["ian", "music"] },
      ),
    ).toEqual({
      decision: null,
      marks: { start: 10, end: 20 },
      view: "review",
      script: true,
      panel: "tray",
      preferences: {
        ...PREFERENCES_DEFAULT,
        stillsVariety: VARIETY_OFF,
        stillsCount: 5,
        hiddenTracks: ["ian", "music"],
      },
    });
    expect(
      place({ type: "marks-set", marks: { start: 1, end: 2 } }, { type: "marks-set", marks: null })
        .marks,
    ).toBeNull();
  });

  it.each([
    [marksOf({ start: 5, end: 5 })],
    [marksOf({ start: 5 })],
    [marksOf({ start: -1, end: 5 })],
    [marksOf("here")],
    [viewOf({ view: "both", script: true, panel: null })],
    [viewOf({ view: "watch", script: "yes", panel: null })],
    [viewOf({ view: "watch", script: true, panel: "picker" })],
    [preferenceOf("stillsCount", 7)],
    [preferenceOf("stillsVariety", "wild")],
    [preferenceOf("stillsCount", 2.5)],
    [preferenceOf("cutRoll", { before: 0.1, after: 2 })],
    [preferenceOf("cutRoll", { before: 2 })],
    [preferenceOf("coverTitle", "yes")],
    [preferenceOf("hiddenTracks", ["drums"])],
    [preferenceOf("hiddenTracks", ["ian", "ian"])],
    [preferenceOf("zoom", 2)],
  ])("takes nothing that is none of these: %#", (read) => {
    expect(read).toBeUndefined();
  });
});

describe("what Undo gives", () => {
  const slot = (stillPrompt: string, motionPrompt = "") =>
    put("s", { slot: { stillPrompt, motionPrompt } });
  const step = fc.oneof(
    fc.constant("undo" as const),
    fc.constant("other" as const),
    fc.constantFrom("a", "b", "c", "d"),
  );

  test.prop([fc.array(step, { maxLength: 40 })])(
    "is the text before the last, for every step back, across edits of anything else",
    (steps) => {
      const texts = [""];
      const lines: object[] = [
        { type: "episode-started", revision: 0, decisions: [slot("").decision] },
      ];
      for (const each of steps) {
        if (each === "other") {
          lines.push(change(slot(texts.at(-1)!, "a motion prompt"), put("cut")));
          continue;
        }
        if (each === "undo") {
          if (texts.length < 2) continue;
          texts.pop();
        } else if (each === texts.at(-1)) continue;
        else if (each === texts.at(-2)) texts.pop();
        else texts.push(each);
        lines.push(change(slot(texts.at(-1)!, "a motion prompt")));
      }
      expect(projectUndo(eventsOf(...lines)).s?.stillPrompt).toBe(texts.at(-2));
    },
  );

  it("goes with a slot that a proposal carried, and not to another that has its name now", () => {
    const start = [change(slot("one")), change(slot("two"))];
    const applied = {
      ...change(
        put("new", { slot: { stillPrompt: "two", motionPrompt: "" } }),
        put("s", { slot: { stillPrompt: "", motionPrompt: "" } }),
      ),
      proposal: 1,
      carried: { s: "new" },
    };
    expect(projectUndo(eventsOf(...start, applied))).toEqual({ new: { stillPrompt: "one" } });
  });

  it("is there for the art's prompts, and not for one with nothing before it", () => {
    const art = (coverPrompt: string) => change(put("art", { coverPrompt, thumbnailPrompt: "t" }));
    expect(projectUndo(eventsOf(art("one"), art("two")))).toEqual({ art: { coverPrompt: "one" } });
    expect(projectUndo(eventsOf(art("one")))).toEqual({});
  });
});

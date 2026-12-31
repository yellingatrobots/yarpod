import * as fc from "fast-check";
import * as e from "../../src/core/editor.ts";
import * as h from "../../src/core/history.ts";
import * as v from "../../src/core/variety.ts";
import * as setup from "../../src/core/setups.ts";
import * as chars from "../../src/core/characters.ts";
import * as c from "../../src/core/events.ts";
import * as s from "../../test/core/scenario.ts";
import { compare, random, real, report } from "./run.ts";

const pick = random(12345);
const log = (rows: unknown[]) => rows.map((row) => JSON.stringify(row) + "\n").join("");
const keep: h.Keep = (decisions, decision) => ({
  decisions: [...decisions, decision],
  id: decision.id,
});
function check(text: string, ids: string[], used: string[]) {
  compare({ op: "editor", text, ids, used }, () => {
    const events = c.readEvents(text).events;
    const history = h.projectHistory(events);
    const place = e.projectPlace(events, (id) => ids.includes(id));
    const current = c.projectDecisions(events, [])?.decisions ?? [];
    const swap = (direction: "undo" | "redo") => {
      const entry = history[direction].at(-1);
      return entry ? h.swapOf(entry, direction, current, new Set(used), keep) : null;
    };
    return {
      history,
      place,
      prompts: e.projectUndo(events),
      setups: setup.projectSetups(events),
      undo: swap("undo"),
      redo: swap("redo"),
    };
  });
}
const start = {
  type: "episode-started",
  revision: 0,
  decisions: [s.show(0, 800), s.segment("s", 100), s.segment("r", 500)],
};
const ids = ["show", "s", "r", "x", "art"];
const put = (decision: object) => ({ op: "put", decision });
const remove = (id: string) => ({ op: "remove", id });
const change = (revision: number, ops: object[], fields = {}) => ({
  type: "change",
  revision,
  ops,
  ...fields,
});
for (let run = 0; run < 100; run++) {
  const rows: unknown[] = [start];
  let revision = 0;
  for (let i = 0; i < 30; i++) {
    const k = pick(6);
    if (k === 0)
      rows.push({ type: "decision-selected", decision: pick(2) ? "gone" : ids[pick(ids.length)] });
    else if (k === 1)
      rows.push({
        type: "marks-set",
        marks: [
          null,
          { start: 1, end: null },
          { start: 12, end: 9 },
          { start: 1.2, end: 6 },
          { start: 0, end: 23 },
        ][pick(5)],
      });
    else if (k === 2)
      rows.push({
        type: "view-opened",
        view: pick(2) ? "watch" : "review",
        script: !pick(2),
        panel: [null, "bad", ...e.PANELS][pick(7)],
      });
    else if (k === 3)
      rows.push({
        type: "preference-set",
        name: Object.keys(e.PREFERENCES_DEFAULT)[pick(7)],
        value: [
          1,
          6,
          9,
          true,
          false,
          "high",
          "low",
          "medium",
          { before: 2.5, after: 3 },
          ["ian", "share"],
          ["ian", "ian"],
          { ...v.VARIETY_OFF, film: v.entryName(v.VARIETY.film.entries[2]!) },
        ][pick(12)],
      });
    else if (k === 4)
      rows.push({ type: "setup-made", key: "key", topic: String(i), bullets: ["yes", 1, "ok"] });
    else {
      const id = pick(2) ? "s" : "r";
      const decision = pick(3)
        ? s.segment(id, pick(800), { stillPrompt: `p${pick(3)}`, motionPrompt: "🎬" })
        : s.art(String(pick(3)));
      rows.push(
        change(
          ++revision,
          [put(decision)],
          [{}, { job: "j" }, { enhanced: true }, { written: true }][pick(4)],
        ),
      );
    }
  }
  check(log(rows), ids, ["s"]);
}
const edit = change(1, [put(s.segment("s", 140))]);
const proposal = change(1, [remove("s"), put(s.segment("x", 102))], {
  proposal: 2,
  carried: { s: "x" },
});
const undo = change(2, [put(s.segment("s", 100)), put(s.segment("r", 530))], { undoes: 1 });
const redo = change(3, [put(s.segment("s", 140)), put(s.segment("r", 500))], { redoes: 1 });
for (const rows of [
  [edit, undo],
  [edit, undo, redo],
  [edit, undo, undo],
  [undo],
  [redo],
  [edit, change(2, [remove("x")])],
  [proposal],
  [
    proposal,
    change(2, [remove("x"), put(s.segment("s", 100))], { undoes: 1, carried: { x: "s" } }),
  ],
  [change(1, [put(s.closing())])],
  [change(1, [remove("s")])],
  [change(1, [put(s.art("a"))]), change(2, [put(s.art("b"))]), change(3, [put(s.art("a"))])],
  [
    change(1, [put(s.segment("s", 100, { voiceOver: s.voiceOver(s.media("/v", 35)) }))]),
    change(
      2,
      [
        put(
          s.segment("s", 100, {
            voiceOver: s.voiceOver(s.media("/v", 35), { finalized: s.media("/f", 35) }),
          }),
        ),
      ],
      { job: "j" },
    ),
  ],
])
  check(log([start, ...rows]), ids, []);
for (const n of [29, 30, 31]) {
  const { text, saved } = real(n);
  check(
    text,
    saved.decisions.map((d: c.RawDecision) => d.id),
    [],
  );
}
for (const { episode, decisions } of fc.sample(s.aScenario, { numRuns: 70, seed: 10 })) {
  const slots = decisions.filter((d) => d.kind === "segment" || d.kind === "closing");
  compare({ op: "contexts", episode, decisions }, () =>
    slots.map((slot) => setup.setupContext(decisions, slot)),
  );
}
const names = [
  "foz",
  "red",
  "josh",
  "josh_full",
  "roboface_red",
  "shai_hulud",
  "éloïse",
  "ó",
  "小明",
  "a+b",
  "a.b",
];
const characters = names.map((name, index) => ({ name, index }));
for (const prompt of [
  "Ian and Josh, red Red, Roboface Red, Shai-Hulud",
  "小明 与小明 Shai__Hulud hacker RED",
  "a.b A+B red-hand Josh_full 雪Josh Josh雪",
  "ÉLOÏSE — ó! foz ian, josh",
  ...Array.from({ length: 60 }, () =>
    Array.from({ length: 12 }, () => names[pick(names.length)]).join(
      [", ", " - ", "_", "-", "•"][pick(5)],
    ),
  ),
]) {
  compare({ op: "characters", prompt, characters }, () => ({
    found: chars.charactersIn(prompt, characters),
    name: chars.characterName(prompt),
    called: names.map(chars.calledName),
  }));
}
compare({ op: "variety" }, () =>
  v.VARIETY_PARTS.map((part) => ({
    part,
    name: v.VARIETY[part].name,
    entries: v.VARIETY[part].entries.map(v.entryName),
    cover: v.drawnFrom(part, true),
    other: v.drawnFrom(part, false),
  })),
);
for (const part of v.VARIETY_PARTS)
  for (const entry of v.VARIETY[part].entries) {
    const value = { ...v.VARIETY_RANDOM, [part]: v.entryName(entry) };
    compare({ op: "varietyIn", value, entry }, () => ({
      variety: v.varietyOf(value),
      found: v.varietyIn(entry),
    }));
  }
report("editor");

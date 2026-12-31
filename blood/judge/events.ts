import * as events from "../../src/core/events.ts";
import { defaultDecisions } from "../../src/core/defaults.ts";
import { compare, random, real, report } from "./run.ts";

const pick = random(0xb100d);
const log = (rows: unknown[]) => rows.map((v) => JSON.stringify(v) + "\n").join("");
function check(text: string, defaults: events.RawDecision[], at: number) {
  compare({ op: "readEvents", text }, () => events.readEvents(text));
  compare({ op: "projectDecisions", text, defaults }, () => {
    const { events: rows } = events.readEvents(text);
    return {
      started: events.hasStart(rows),
      counts: events.countEvents(rows),
      projection: events.projectDecisions(rows, defaults),
    };
  });
  compare({ op: "projectDecisionsAt", text, defaults, at }, () =>
    events.projectDecisionsAt(events.readEvents(text).events, defaults, at),
  );
}
const start = { type: "episode-started", decisions: [{ id: "old" }], revision: 0 };
const change = { type: "change", revision: 1, ops: [{ op: "remove", id: "old" }] };
for (let i = 0; i < 80; i++) {
  const rows: unknown[] = [];
  const ids = new Set(["old"]);
  if (pick(2)) rows.push(start);
  for (let revision = 1, n = pick(36); revision <= n; revision++) {
    const ops = [];
    for (let left = pick(6); left > 0; left--) {
      const id = `id-${pick(10)}`;
      if (pick(3) === 0 && ids.delete(id)) ops.push({ op: "remove", id });
      else {
        ids.add(id);
        ops.push({ op: "put", decision: { id, title: "🎬", at: pick(9000) } });
      }
    }
    if (pick(5) === 0) rows.push({ type: "other", revision });
    rows.push({ type: "change", revision, ops });
  }
  check(log(rows), start.decisions, pick(38));
}
for (const rows of [
  [start, start],
  [start, change, change],
  [change, change],
  [change, start],
  [start, { ...change, revision: 2 }],
  [{ ...start, decisions: null }],
  [{ ...start, decisions: [null] }],
  [{ ...start, decisions: [{ id: "" }] }],
  [{ ...change, revision: 1.2 }],
  [{ ...change, ops: false }],
  [change],
  [{ type: "\ue000" }, { type: "🎬" }, { type: "É" }],
  ...[
    null,
    {},
    { op: "put" },
    { op: "put", decision: {} },
    { op: "remove", id: 2 },
    { op: "remove", id: 'a"b' },
  ].map((op) => [{ ...change, ops: [op] }]),
])
  check(log(rows), [], 1);
for (const text of [
  "",
  "\n \n{",
  " \nnull\n",
  "\n}\n",
  "\ufeff\n",
  "{}\n",
  "\n" + log([start]) + "{unfinished",
])
  check(text, [], 0);
for (const raw of [
  "",
  "x\n",
  '{"type":"🎬"}',
  "\ufeff\n🎬",
  log([start]) + "{}\n",
  log([start]) + log([change]),
]) {
  const data = Buffer.from(raw);
  for (let i = 0; i <= data.length; i++) {
    const bytes = data.subarray(0, i);
    compare({ op: "decodeLog", bytes: [...bytes] }, () => events.decodeLog(bytes));
  }
}
for (const bytes of [
  [255, 10],
  [10, 255],
  [239, 187, 191, 255],
])
  compare({ op: "decodeLog", bytes }, () => events.decodeLog(Uint8Array.from(bytes)));
for (const n of [29, 30, 31]) {
  const { episode, text, saved } = real(n);
  check(text, defaultDecisions(episode), saved.revision - 1);
}
report("events");

import * as g from "../../src/core/generation.ts";
import { projectWork } from "../../src/core/work.ts";
import { readEvents } from "../../src/core/events.ts";
import { compare, random, real, report } from "./run.ts";

const pick = random(20261223);
const log = (rows: unknown[]) => rows.map((row) => JSON.stringify(row) + "\n").join("");
function check(text: string) {
  compare({ op: "work", text, present: "/v" }, () => {
    const events = readEvents(text).events;
    const work = projectWork(events);
    const stills = g.projectStills(events);
    const videos = g.projectVideos(events);
    return {
      work,
      stills,
      videos,
      bakeoffs: g.projectBakeoffs(events),
      credits: g.projectCredits(events),
      first: g.isFirstSet(stills),
      filed: g.filedStill(events, new Set(videos.map((v) => v.still))),
      slots: videos.map((v) => ({
        names: g.slotNames(events, v.slot, v.line),
        now: g.slotNow(events)(v.slot, v.line),
        carried: g.slotCarried(events, v.slot, v.line),
        recording: g.recordingChanged(events, v.slot, v.line),
        place: g.placeOf(events, v.job, "/v"),
        empty: g.placeOf(events, v.job, null),
      })),
    };
  });
}
const time = "2026-01-02T03:04:05.000Z";
const still = {
  time,
  type: "stills-requested",
  job: "s",
  for: { slot: "a" },
  prompt: "🎬",
  sent: "",
  directions: ["1", "2"],
  references: ["/r"],
  from: "/other",
  title: "name",
  count: 2,
  dir: "art",
  name: "s",
};
const video = {
  time,
  type: "video-requested",
  job: "v",
  slot: "a",
  model: "m",
  still: "/s",
  seconds: 10,
  prompt: "",
  name: "n",
};
const bake = { ...video, type: "bakeoff-requested", job: "b", models: ["m", "m2"] };
const render = { time, type: "render-requested", job: "r" };
const stillSteps = [
  { type: "stills-started" },
  { type: "still-made", index: 1, file: "/s", reply: "a" },
  { type: "still-refused", index: 0, words: "no" },
  { type: "stills-ended" },
];
const videoSteps = [
  { type: "video-submitting" },
  { type: "video-submitted", comfyJob: "service", credits: 12.5 },
  { type: "video-stalled", error: "wait" },
  { type: "video-made", file: "/raw" },
  { type: "video-filed", file: "/v" },
  { type: "video-ended", outcome: { file: "/v", credits: null } },
];
const bakeSteps = [
  { type: "bakeoff-submitting", model: "m" },
  { type: "bakeoff-submitted", model: "m", comfyJob: "other", credits: 0 },
  { type: "bakeoff-stalled", model: "m", error: "wait" },
  { type: "bakeoff-made", model: "m", file: "/f" },
  { type: "bakeoff-result", result: { model: "m", media: { path: "/f" }, seconds: 12.34 } },
  { type: "bakeoff-result", result: { model: "m2", refused: "no", seconds: 1 } },
  { type: "bakeoff-ended" },
];
const renderSteps = [{ type: "render-made" }, { type: "render-ended", result: { file: "/r" } }];
const change = (id: string, path: string, extra = {}) => ({
  type: "change",
  ops: [
    { op: "put", decision: { id, slot: { video: { path }, voiceOver: { recorded: { path } } } } },
  ],
  ...extra,
});
for (let run = 0; run < 100; run++) {
  const rows: unknown[] = [];
  for (let i = 0; i < 1 + pick(10); i++) {
    const [request, steps] = (
      [
        [still, stillSteps],
        [video, videoSteps],
        [bake, bakeSteps],
        [render, renderSteps],
      ] as const
    )[pick(4)]!;
    const job = String(i);
    const count = pick(steps.length + 1);
    rows.push(
      { ...request, time: `${pick(3)}`, job },
      ...steps.slice(0, count).map((step) => ({ ...step, job })),
    );
    if (pick(3) === 0) rows.push(change("a", `/${i}`, pick(2) ? { job } : {}));
    if (pick(3) === 0) rows.push(change("b", `/${i}`, { carried: { a: "b" } }));
  }
  check(log(rows));
}
for (const [request, steps] of [
  [still, stillSteps],
  [video, videoSteps],
  [bake, bakeSteps],
  [render, renderSteps],
] as const) {
  const completed = [request, ...steps.map((step) => ({ ...step, job: request.job }))];
  for (const row of completed) {
    check(log([row]));
    check(log([...completed, row]));
    for (const key of Object.keys(row))
      check(log(completed.map((item) => (item === row ? { ...row, [key]: null } : item))));
  }
  check(log([request, request]));
  for (const key of Object.keys(request)) check(log([{ ...request, [key]: null }]));
}
const old = [
  {
    ...still,
    type: "stills",
    candidates: [{ failed: "gone" }, { refused: "words" }, { file: "/s", reply: "done" }],
  },
  { ...video, type: "video", outcome: { refused: "no" } },
  { ...bake, type: "bakeoff", results: [{ model: "m", failed: "sorry", seconds: 1 }] },
  ...["proposer", "rendered", "voice-over", "voice-over-finalized"].map((type) => ({
    type,
    time,
    job: "old",
    file: "/file",
    bleeps: 1,
    mov: "/mov",
    mastered: true,
    proposal: 1,
    revision: 0,
  })),
];
check(log([...old, ...old, ...old.map((row) => ({ ...row, error: "bad" }))]));
for (const rows of [
  [still, { type: "stills-interrupted", job: "s" }],
  [still, { type: "still-failed", job: "s", error: "bad", index: 0 }],
  [still, { type: "stills-ended", job: "s", error: "bad" }],
  [video, { type: "video-ended", job: "v", outcome: { failed: "no" } }],
  [bake, { type: "bakeoff-ended", job: "b", error: "no" }],
  [render, { type: "render-interrupted", job: "r", reason: "lost" }],
  [
    {
      type: "credits-imported",
      entries: [
        { op: "reserve", id: "a", credits: 0.1 },
        { op: "release", id: "a", reason: "no" },
      ],
    },
  ],
  [{ type: "credits-reserved", id: "b", credits: -2 }],
  [{ type: "credits-released", id: 3 }],
  [video, change("b", "a", { carried: { a: "b" } }), change("c", "y", { carried: { b: "c" } })],
  [video, change("a", "a", { carried: {} })],
  [video, { type: "still-filed", file: "/f", still: "/s" }],
  [still, { type: "still-refused", job: "s", index: 2, words: "no" }],
  [still, ...[1, 2].map(() => ({ type: "still-refused", job: "s", index: 0, words: "no" }))],
])
  check(log(rows));
for (const n of [29, 30, 31]) check(real(n).text);
report("work");

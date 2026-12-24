// Goal: every set of stills and every video that was ever asked for is in its
// projection, with exactly what the events say of it; and an event that
// cannot be true is refused by its line.
// Method: random runs of several sets at once, their events mixed, against a
// plain record of what was done to each. Examples for events from before
// 2026-12-23 and for each refusal.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { EventError, readEvents } from "../../src/core/events.ts";
import {
  filedStill,
  placeOf,
  projectStills,
  projectVideos,
  type StillCandidate,
} from "../../src/core/generation.ts";

const time = "2026-12-23T12:00:00.000Z";
const eventsOf = (...lines: object[]) =>
  readEvents(lines.map((line) => `${JSON.stringify({ time, ...line })}\n`).join("")).events;
const requested = (job: string, count: number, target: object = { slot: "seg-1" }) => ({
  type: "stills-requested",
  job,
  for: target,
  prompt: `the prompt of ${job}`,
  sent: `a scaffold around the prompt of ${job}`,
  count,
  dir: `generated/${job}`,
  name: "hand",
});

/** One set's life: how each alternate ends, in which order, and how far it gets. */
const life = fc
  .array(fc.constantFrom("made", "refused", "failed"), { minLength: 1, maxLength: 6 })
  .chain((ends) =>
    fc.record({
      ends: fc.constant(ends),
      order: fc.shuffledSubarray(
        ends.map((_, index) => index),
        { minLength: ends.length },
      ),
      reached: fc.nat(ends.length + 2),
      last: fc.constantFrom("done", "failed", "interrupted"),
    }),
  );

describe("the stills", () => {
  test.prop([fc.array(life, { minLength: 1, maxLength: 4 }), fc.infiniteStream(fc.nat())])(
    "are every set asked for, as far as each has come, however their events are mixed",
    (lives, picks) => {
      const expected = lives.map(({ ends, order, reached, last }, n) => {
        const job = `stills-${n + 1}`;
        const events: object[] = [requested(job, ends.length)];
        const candidates: (StillCandidate | null)[] = ends.map(() => null);
        let state = "waiting";
        if (reached > 0) {
          events.push({ type: "stills-started", job });
          state = "running";
        }
        for (const index of order.slice(0, Math.max(0, reached - 1))) {
          const end = ends[index];
          if (end === "made") {
            candidates[index] = { file: `f${index}.png`, reply: "A hand." };
            events.push({ type: "still-made", job, index, ...candidates[index], thread: "t" });
          } else if (end === "refused") {
            candidates[index] = { refused: "No." };
            events.push({ type: "still-refused", job, index, words: "No." });
          } else {
            candidates[index] = { failed: "broke" };
            events.push({ type: "still-failed", job, index, error: "broke" });
          }
        }
        if (reached === ends.length + 2) {
          state = last;
          if (last === "interrupted") events.push({ type: "stills-interrupted", job });
          else {
            events.push({
              type: "stills-ended",
              job,
              ...(last === "failed" ? { error: "x" } : {}),
            });
          }
        }
        return { events, view: { job, state, candidates } };
      });
      // Mixed as sets that run beside each other write them: each in its own order.
      const queues = expected.map(({ events }) => [...events]);
      const mixed: object[] = queues.map((queue) => queue.shift()!);
      while (queues.some((queue) => queue.length > 0)) {
        const left = queues.filter((queue) => queue.length > 0);
        mixed.push(left[picks.next().value! % left.length]!.shift()!);
      }
      const sets = projectStills(eventsOf(...mixed));
      expect(sets.map(({ job, state, candidates }) => ({ job, state, candidates }))).toEqual(
        expected.map(({ view }) => view),
      );
      for (const set of sets) {
        expect(set).toMatchObject({
          prompt: `the prompt of ${set.job}`,
          sent: `a scaffold around the prompt of ${set.job}`,
          time,
          files: { dir: `generated/${set.job}`, name: "hand" },
        });
      }
    },
  );

  it("have the sets of older events, and tell apart those whose job was named twice", () => {
    const old = { type: "stills", job: "stills-1", prompt: "p", sent: "s" };
    const picture = { file: "/abs/a_1.png", reply: "A hand." };
    const sets = projectStills(
      eventsOf(
        { ...old, for: { slot: "a" }, candidates: [picture, { refused: "No." }] },
        { ...old, for: { art: "cover" }, error: "codex is not here" },
        requested("stills-r2-1", 1, { art: "thumbnail" }),
      ),
    );
    expect(sets).toMatchObject([
      { job: "stills-1", for: { slot: "a" }, state: "done", candidates: [picture, {}] },
      { job: "stills-1@2", for: { art: "cover" }, state: "failed", error: "codex is not here" },
      { job: "stills-r2-1", for: { art: "thumbnail" }, state: "waiting", candidates: [null] },
    ]);
  });

  const ended = { type: "stills-ended", job: "s" };
  const made = { type: "still-made", job: "s", index: 0, file: "f", reply: "" };
  it.each([
    [[{ type: "stills-started", job: "s" }], "line 1 (stills-started): s was not asked for"],
    [[requested("s", 1), requested("s", 1)], "line 2 (stills-requested): s was already asked for"],
    [[requested("s", 1), ended, made], "line 3 (still-made): s has already ended"],
    [[requested("s", 1), made, made], "alternate 0 has already ended"],
    [[requested("s", 1), { ...made, index: 1 }], "s has no alternate 1"],
    [[requested("s", 0)], "its count is not a whole number from 1"],
    [[requested("s", 1, { art: "poster" })], "it is for neither a slot nor the art"],
    [[{ ...requested("s", 1), prompt: null }], "its prompt is not text"],
    [
      [{ type: "stills", job: "s", for: { slot: "a" }, prompt: "", sent: "", candidates: [{}] }],
      "no known kind",
    ],
  ])("refuse events that cannot be true: %#", (lines, message) => {
    expect(() => projectStills(eventsOf(...lines))).toThrow(EventError);
    expect(() => projectStills(eventsOf(...lines))).toThrow(message);
  });
});

describe("the videos", () => {
  const asked = {
    type: "video-requested",
    job: "v",
    slot: "seg-1",
    model: "kling",
    seconds: 8,
    still: "generated/a_1.png",
    prompt: "It rises.",
    name: "audit",
  };
  const steps = [
    { type: "video-submitted", job: "v", comfyJob: "c-1", credits: 100.5 },
    { type: "video-made", job: "v", file: "generated/v/audit.mp4" },
    { type: "video-filed", job: "v", file: "/library/audit.mp4" },
    { type: "video-ended", job: "v", outcome: { file: "/library/audit.mp4", credits: 100.5 } },
  ];

  it("say how far each has come, step by step", () => {
    const seen = [0, 1, 2, 3, 4].map((count) => {
      const [video] = projectVideos(eventsOf(asked, ...steps.slice(0, count)));
      const { submitted, made, filed, outcome } = video!;
      return [submitted?.comfyJob ?? null, made, filed, outcome];
    });
    const [made, filed] = ["generated/v/audit.mp4", "/library/audit.mp4"];
    expect(seen).toEqual([
      [null, null, null, null],
      ["c-1", null, null, null],
      ["c-1", made, null, null],
      ["c-1", made, filed, null],
      ["c-1", made, filed, { file: filed, credits: 100.5 }],
    ]);
  });

  it("have those of older events", () => {
    const { type: _type, name: _name, ...rest } = asked;
    const outcomes = [{ file: "/l/a.mp4", credits: null }, { refused: "No." }, { failed: "x" }];
    const videos = projectVideos(
      eventsOf(...outcomes.map((outcome) => ({ ...rest, type: "video", outcome }))),
    );
    expect(videos.map(({ job, outcome }) => [job, outcome])).toEqual([
      ["v", outcomes[0]],
      ["v@2", outcomes[1]],
      ["v@3", outcomes[2]],
    ]);
  });

  it.each([
    [[steps[0]!], "v was not asked for"],
    [[asked, steps[0]!, steps[0]!], "v was already submitted"],
    [[asked, steps[3]!, steps[1]!], "line 3 (video-made): v has already ended"],
    [[{ ...asked, seconds: 9 }], "its seconds are no length a video is made in"],
    [[asked, { type: "video-ended", job: "v", outcome: {} }], "its outcome is of no known kind"],
  ])("refuse events that cannot be true: %#", (lines, message) => {
    expect(() => projectVideos(eventsOf(...lines))).toThrow(message);
  });
});

it("says why a video stalled until it goes on", () => {
  const asked = { slot: "s", model: "m", seconds: 8, still: "a", prompt: "p", name: "n", job: "v" };
  const events = [
    { ...asked, type: "video-requested" },
    { type: "video-submitted", job: "v", comfyJob: "c", credits: 1 },
    { type: "video-stalled", job: "v", error: "no route" },
    { type: "video-stalled", job: "v", error: "no key" },
    { type: "video-made", job: "v", file: "f" },
  ];
  const seen = [2, 3, 4, 5].map((n) => projectVideos(eventsOf(...events.slice(0, n)))[0]!.stalled);
  expect(seen).toEqual([null, "no route", "no key", null]);
});

describe("the place of a video in its slot", () => {
  const video = (job: string) => ({
    type: "video-requested",
    job,
    slot: "seg-1",
    model: "m",
    seconds: 8,
    still: "a",
    prompt: "p",
    name: "n",
  });
  const put = (path: string | null, by: { id?: string; prompt?: string; job?: string } = {}) => ({
    type: "change",
    revision: 1,
    ...(by.job === undefined ? {} : { job: by.job }),
    ops: [
      {
        op: "put",
        decision: {
          id: by.id ?? "seg-1",
          slot: { video: path && { path }, stillPrompt: by.prompt ?? "" },
        },
      },
    ],
  });
  const place = (present: string | null, ...lines: object[]) =>
    placeOf(eventsOf(...lines), "a", present);
  const [old, chosen] = ["/l/old.mp4", "/l/chosen.mp4"];

  it("is free when nothing took it since the video was asked for", () => {
    expect(place(null, video("a"))).toBe("free");
    expect(place(old, put(old), video("a"))).toBe("free");
    // A prompt that was changed beside the old video, and another slot's video, take nothing.
    expect(place(old, put(old), video("a"), put(old, { prompt: "new words" }))).toBe("free");
    expect(place(null, video("a"), put("/l/x.mp4", { id: "seg-2" }))).toBe("free");
    // One the owner took out leaves it free.
    expect(place(null, put(old), video("a"), put(null))).toBe("free");
  });

  it("goes to the video that was asked for last, whichever ends first", () => {
    const other = put("/l/b.mp4", { job: "b" });
    expect(place("/l/b.mp4", video("b"), video("a"), other)).toBe("free");
    expect(place("/l/b.mp4", video("a"), video("b"), other)).toBe("taken");
  });

  it("is taken by one the owner chose, also when that is one an earlier job had made", () => {
    expect(place(chosen, video("a"), put(chosen))).toBe("taken");
    const made = [video("b"), put("/l/b.mp4", { job: "b" }), put(chosen)];
    expect(place("/l/b.mp4", ...made, video("a"), put("/l/b.mp4"))).toBe("taken");
  });

  it("is followed through a proposal that gives the slot another name", () => {
    const applied = {
      type: "change",
      revision: 1,
      proposal: 2,
      carried: { "seg-1": "new" },
      ops: [
        { op: "remove", id: "seg-1" },
        { op: "put", decision: { id: "new", slot: { video: { path: old } } } },
        // The old name is another segment's now, with a video of its own.
        { op: "put", decision: { id: "seg-1", slot: { video: { path: chosen } } } },
      ],
    };
    expect(place(old, put(old), video("a"), applied)).toBe("free");
    expect(place(chosen, put(old), video("a"), applied, put(chosen, { id: "new" }))).toBe("taken");
  });

  it("is had once: a video its own change put there does not come back", () => {
    const had = [video("a"), put("/l/a.mp4", { job: "a" })];
    expect(place("/l/a.mp4", ...had)).toBe("placed");
    expect(place(chosen, ...had, put(chosen))).toBe("placed");
    expect(place(null, ...had, put(null))).toBe("placed");
  });
});

it("knows a still that was filed by any of its names, and not one whose filing failed", () => {
  const events = eventsOf(
    { type: "still-filed", slot: "a", still: "generated/a_1.png", error: "read-only" },
    { type: "still-filed", slot: "a", still: "generated/b_1.png", file: "/library/b.png" },
  );
  expect(filedStill(events, new Set(["generated/a_1.png"]))).toBeNull();
  expect(filedStill(events, new Set(["/s/generated/b_1.png", "generated/b_1.png"]))).toBe(
    "/library/b.png",
  );
});

// Goal: stored decisions that reach past the end of an episode measured again
// are trimmed to it and the server starts, saying what it did; decisions that
// trimming cannot make valid still stop it, untouched. And the state carries
// each part's bleeps on the source clock.
// Method: the real store in a temporary folder behind real HTTP, with the
// stand-in parser and once with core's; a property on the trimming alone.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { DecisionError, parseDecisions } from "../../src/core/index.ts";
import { HOSTS } from "../../src/core/types.ts";
import type { Bleep, CutDecision, Episode } from "../../src/core/types.ts";
import { episodeViewOf } from "../../src/server/api.ts";
import { fitSaved, trimLine, trimToEpisode } from "../../src/server/fit.ts";
import { openStore } from "../../src/server/store.ts";
import { fitCutAudio } from "../core/scenario.ts";
import {
  EPISODE_FRAMES,
  cut,
  episode,
  getJson,
  segment,
  show,
  startServer,
  tempDir,
  type Harness,
} from "./helpers.ts";

let open: Harness[] = [];
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

async function saved(decisions: unknown, revision = 3): Promise<string> {
  const dir = await tempDir("fit");
  await writeFile(join(dir, "decisions.json"), JSON.stringify({ revision, decisions }));
  return dir;
}

async function eventsOf(dir: string): Promise<any[]> {
  const text = await readFile(join(dir, "events.jsonl"), "utf8");
  return text
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
}

describe("decisions that no longer fit the recording", () => {
  it("trims a show that reaches three frames past the end, and the server starts", async () => {
    const END = EPISODE_FRAMES;
    const dir = await saved([
      show(0, END + 3),
      cut("inside", 10, 20),
      cut("tail", END - 10, END + 3),
      cut("gone", END + 1, END + 3),
    ]);
    const harness = await startServer({ stateDir: dir });
    open.push(harness);

    const kept = [show(0, END), cut("inside", 10, 20), cut("tail", END - 10, END)];
    const { body } = (await getJson(`${harness.url}/api/state`)) as { body: any };
    expect(body.revision).toBe(4);
    expect(body.decisions).toEqual(kept);
    expect(JSON.parse(await readFile(join(dir, "decisions.json"), "utf8"))).toEqual({
      revision: 4,
      decisions: kept,
    });

    const events = await eventsOf(dir);
    expect(events.map((event) => event.type)).toEqual([
      "episode-started",
      "change",
      "decisions-trimmed",
    ]);
    // The decisions as they were found, before the trim.
    expect(events[0]).toMatchObject({
      from: "decisions.json",
      revision: 3,
      decisions: [{ range: { end: END + 3 } }, {}, {}, { id: "gone" }],
    });
    expect(events[1]).toMatchObject({
      revision: 4,
      ops: [
        { op: "put", decision: show(0, END) },
        { op: "put", decision: cut("tail", END - 10, END) },
        { op: "remove", id: "gone" },
      ],
    });
    expect(events[2]).toMatchObject({
      revision: 4,
      frames: END,
      trimmed: [
        { id: "show", kind: "show", from: { start: 0, end: END + 3 }, to: { start: 0, end: END } },
        {
          id: "tail",
          kind: "cut",
          from: { start: END - 10, end: END + 3 },
          to: { start: END - 10, end: END },
        },
      ],
      dropped: [{ id: "gone", kind: "cut", from: { start: END + 1, end: END + 3 } }],
    });
    expect(harness.calls.log).toEqual([
      `yarpod: show "show" (frames 0..1003) reached 3 frame(s) past the end of the episode at 1000: trimmed to 0..1000`,
      `yarpod: cut "tail" (frames 990..1003) reached 3 frame(s) past the end of the episode at 1000: trimmed to 990..1000`,
      `yarpod: cut "gone" (frames 1001..1003) lay past the end of the episode at 1000: dropped`,
    ]);

    // What was saved fits: a restart changes nothing and says nothing.
    await harness.close();
    open = [];
    const again = await startServer({ stateDir: dir });
    open.push(again);
    const after = (await getJson(`${again.url}/api/state`)) as { body: any };
    expect(after.body.revision).toBe(4);
    expect(again.calls.log).toEqual([]);
    expect(await eventsOf(dir)).toHaveLength(3);
  });

  it("still stops on decisions that trimming does not make valid, and leaves them alone", async () => {
    const unfit = [
      // Trimming drops the only show.
      [show(EPISODE_FRAMES, EPISODE_FRAMES + 3)],
      // Trimmed, and still two shows.
      [show(0, EPISODE_FRAMES + 3), { ...show(0, 10), id: "other" }],
      // Nothing reaches past the end.
      [cut("alone", 2, 4)],
    ];
    for (const decisions of unfit) {
      const dir = await saved(decisions);
      const before = await readFile(join(dir, "decisions.json"), "utf8");
      await expect(startServer({ stateDir: dir }), JSON.stringify(decisions)).rejects.toThrow(
        `the decisions saved in ${dir} do not fit the episode: `,
      );
      expect(await readFile(join(dir, "decisions.json"), "utf8")).toBe(before);
      expect(await readdir(dir)).toEqual(["decisions.json"]);
    }
  });

  it("makes decisions core's parser accepts, a segment at the old end aside", async () => {
    const END = EPISODE_FRAMES;
    const options = { episode, parseDecisions, DecisionError, log: () => undefined };
    const now = () => new Date(0);
    const secret = async () => null;

    const dir = await saved([
      show(5, END + 3),
      cut("tail", END - 4, END + 1),
      segment("s", 40, "A"),
    ]);
    const store = await fitSaved({
      ...options,
      store: await openStore({ dir, now, secret, defaults: [], log: () => undefined }),
    });
    expect(store.saved).toEqual({
      revision: 4,
      decisions: [show(5, END), cut("tail", END - 4, END), segment("s", 40, "A")],
    });

    // A segment is a point, not a range: one past the end is not trimmed.
    const pointDir = await saved([show(5, END + 3), segment("s", END + 1, "A")]);
    const unchanged = await openStore({
      dir: pointDir,
      now,
      secret,
      defaults: [],
      log: () => undefined,
    });
    expect(await fitSaved({ ...options, store: unchanged })).toBe(unchanged);
  });

  it("pulls a shortened cut's audio inside it, so the episode opens, and says so", async () => {
    const END = EPISODE_FRAMES;
    const lines: string[] = [];
    const options = {
      episode,
      parseDecisions,
      DecisionError,
      log: (line: string) => lines.push(line),
    };
    const withAudio = (start: number, end: number, audio: CutDecision["audio"]) => {
      return { ...cut("tail", start, end), audio };
    };
    // Ten frames, and each host's audio as far from the cut as ten frames allow.
    const audio = { josh: { in: -10, out: -10 }, ian: { in: 10, out: 12 } };
    const dir = await saved([show(0, END + 1), withAudio(END - 9, END + 1, audio)]);
    const opened = await openStore({
      dir,
      now: () => new Date(0),
      secret: async () => null,
      defaults: [],
      log: () => undefined,
    });
    const store = await fitSaved({ ...options, store: opened });
    // Only what the cut's length bounds is pulled: an Out before the cut, an In after it.
    const pulled = { josh: { in: -10, out: -9 }, ian: { in: 9, out: 12 } };
    expect(store.saved).toEqual({
      revision: 4,
      decisions: [show(0, END), withAudio(END - 9, END, pulled)],
    });
    expect(lines[1]).toBe(
      `yarpod: cut "tail" (frames 991..1001) reached 1 frame(s) past the end of the episode at 1000: trimmed to 991..1000, its audio pulled inside it: josh out -10 to -9, ian in 10 to 9`,
    );
    expect((await eventsOf(dir))[2].trimmed[1].audio).toEqual([
      { host: "josh", edge: "out", from: -10, to: -9 },
      { host: "ian", edge: "in", from: 10, to: 9 },
    ]);
  });

  it("leaves audio that was wrong before the cut was shortened, and the server stops", async () => {
    const END = EPISODE_FRAMES;
    const still = { in: 0, out: 0 };
    // A cut of ten frames, shortened to nine. Pulled inside nine frames each would read:
    // { in: -9, out: -9 }, { in: 9, out: 12 } and { in: -12, out: -9 }.
    const wrong = [
      {
        audio: { josh: { in: -9, out: -10 }, ian: still },
        named: "decisions[1].audio.josh.in is -9, later than its out of -10",
      },
      {
        audio: { josh: still, ian: { in: 11, out: 12 } },
        named: "decisions[1].audio.ian.in is 11, past the 10 frames of the cut",
      },
      {
        audio: { josh: { in: -12, out: -11 }, ian: still },
        named: "decisions[1].audio.josh.out is -11, before the 10 frames of the cut",
      },
    ];
    for (const { audio, named } of wrong) {
      const stored = [show(0, END + 1), { ...cut("tail", END - 9, END + 1), audio }];
      const dir = await saved(stored);
      const before = await readFile(join(dir, "decisions.json"), "utf8");
      const lines: string[] = [];
      const opened = await openStore({
        dir,
        now: () => new Date(0),
        secret: async () => null,
        defaults: [],
        log: () => undefined,
      });
      const store = await fitSaved({
        episode,
        parseDecisions,
        DecisionError,
        log: (line: string) => lines.push(line),
        store: opened,
      });
      expect(store, JSON.stringify(audio)).toBe(opened);
      expect(lines).toEqual([]);
      await expect(
        startServer({ stateDir: dir, overrides: { parseDecisions, DecisionError } }),
        JSON.stringify(audio),
      ).rejects.toThrow(`the decisions saved in ${dir} do not fit the episode: ${named}`);
      expect(await readFile(join(dir, "decisions.json"), "utf8")).toBe(before);
      expect(await readdir(dir)).toEqual(["decisions.json"]);
    }
  });

  it("leaves audio that still fits, audio that is absent and audio that is not audio as they are", () => {
    const base = cut("tail", 40, 60);
    const fits = { josh: { in: -5, out: 5 }, ian: { in: 0, out: 0 } };
    const { audio: _, ...bare } = base as CutDecision;
    const odd = [{ ...base, audio: fits }, bare, { ...base, audio: { josh: "loud", ian: null } }];
    for (const item of odd) {
      const { decisions, trims } = trimToEpisode([item], 50);
      expect(decisions).toEqual([{ ...item, range: { start: 40, end: 50 } }]);
      expect(trims).toEqual([
        {
          id: "tail",
          kind: "cut",
          from: { start: 40, end: 60 },
          to: { start: 40, end: 50 },
          audio: [],
        },
      ]);
      expect(trimLine(trims[0]!, 50)).toMatch(/trimmed to 40\.\.50$/);
    }
  });

  const anOffset = fc.integer({ min: -80, max: 80 });
  test.prop([
    fc.integer({ min: 0, max: EPISODE_FRAMES - 1 }),
    fc.integer({ min: 1, max: 60 }),
    fc.record({ in: anOffset, out: anOffset }),
    fc.record({ in: anOffset, out: anOffset }),
  ])(
    "a cut shortened to the episode is one core's parser accepts, whatever valid audio it had",
    (start, over, josh, ian) => {
      const end = EPISODE_FRAMES + over;
      const audio = { josh: fitCutAudio(josh, end - start), ian: fitCutAudio(ian, end - start) };
      const stored = [show(0, end), { ...cut("tail", start, end), audio }];
      const { decisions } = trimToEpisode(stored, EPISODE_FRAMES);
      const tail = parseDecisions(decisions, episode).find((decision) => decision.kind === "cut")!;
      const frames = EPISODE_FRAMES - start;
      expect(tail.audio).toEqual({
        josh: { in: Math.min(audio.josh.in, frames), out: Math.max(audio.josh.out, -frames) },
        ian: { in: Math.min(audio.ian.in, frames), out: Math.max(audio.ian.out, -frames) },
      });
    },
  );

  test.prop([
    fc.integer({ min: 0, max: EPISODE_FRAMES - 1 }),
    fc.integer({ min: 1, max: 60 }),
    fc.record({ in: anOffset, out: anOffset }),
    fc.record({ in: anOffset, out: anOffset }),
  ])(
    "audio core refused for the cut as it was stored is left as it was, and is refused still",
    (start, over, josh, ian) => {
      const end = EPISODE_FRAMES + over;
      const was = end - start;
      const audio = { josh, ian };
      const wrong = HOSTS.filter(
        (host) =>
          audio[host].in > audio[host].out || audio[host].in > was || audio[host].out < -was,
      );
      fc.pre(wrong.length > 0);
      const stored = [show(0, end), { ...cut("tail", start, end), audio }];
      const { decisions, trims } = trimToEpisode(stored, EPISODE_FRAMES);
      const tail = (decisions as { audio: CutDecision["audio"] }[])[1]!;
      for (const host of wrong) expect(tail.audio[host]).toEqual(audio[host]);
      expect(trims[1]!.audio.filter((pull) => wrong.includes(pull.host))).toEqual([]);
      expect(() => parseDecisions(decisions, episode)).toThrow(DecisionError);
    },
  );

  const stored = fc.oneof(
    fc.record({
      id: fc.string(),
      kind: fc.constantFrom("show", "cut", "picture"),
      range: fc.record({
        start: fc.integer({ min: -5, max: 60 }),
        end: fc.integer({ min: -5, max: 60 }),
      }),
    }),
    fc.record({ id: fc.string(), kind: fc.constant("segment"), at: fc.nat(60) }),
    fc.anything(),
  );
  test.prop([fc.array(stored, { maxLength: 12 }), fc.nat(50)])(
    "trimming leaves no range past the end, touches only those that were, and accounts for each",
    (decisions, frames) => {
      const pastEnd = (item: any) => Number.isInteger(item?.range?.end) && item.range.end > frames;
      const result = trimToEpisode(decisions, frames);
      const after = result.decisions as unknown[];
      expect(after.some(pastEnd)).toBe(false);
      expect(after.filter((item) => decisions.includes(item))).toEqual(
        decisions.filter((item) => !pastEnd(item)),
      );
      const dropped = result.trims.filter((trim) => trim.to === null);
      expect(after).toHaveLength(decisions.length - dropped.length);
      expect(result.trims).toHaveLength(decisions.filter(pastEnd).length);
      for (const trim of result.trims) {
        expect(trim.from.end).toBeGreaterThan(frames);
        if (trim.to === null) expect(trim.from.start).toBeGreaterThanOrEqual(frames);
        else expect(trim.to).toEqual({ start: trim.from.start, end: frames });
      }
    },
  );
});

describe("bleeps in the state", () => {
  function withBleeps(josh: Bleep[][], ian: Bleep[][]): Episode {
    const frames = [600, 400];
    const pt1 = episode.parts[0]!;
    return {
      ...episode,
      parts: frames.map((length, index) => ({
        ...pt1,
        id: `pt${index + 1}`,
        offset: index * 600,
        frames: length,
        takes: {
          josh: { ...pt1.takes.josh, bleeps: josh[index]! },
          ian: { ...pt1.takes.ian, bleeps: ian[index]! },
        },
      })),
    };
  }

  it("are on the source clock for a two-part episode, rounded outwards", async () => {
    const twoParts = withBleeps(
      // 2.51 s is frame 60.24 and 3.26 s is 78.24; 10 s and 10.5 s are whole frames.
      [[{ start: 2.51, end: 3.26, term: "fuck" }], [{ start: 10, end: 10.5, term: "shit" }]],
      [[], [{ start: 1.01, end: 1.02, term: "ass" }]],
    );
    const harness = await startServer({ overrides: { episode: twoParts } });
    open.push(harness);
    const { body } = (await getJson(`${harness.url}/api/state`)) as { body: any };
    expect(body.episode.parts.map((part: any) => part.bleeps)).toEqual([
      [{ host: "josh", range: { start: 60, end: 79 }, term: "fuck" }],
      [
        { host: "josh", range: { start: 600 + 240, end: 600 + 252 }, term: "shit" },
        { host: "ian", range: { start: 600 + 24, end: 600 + 25 }, term: "ass" },
      ],
    ]);
  });

  it("stay inside their part when a take runs longer than it", () => {
    // Part 1 is 600 frames: 25 s.
    const view = episodeViewOf(
      withBleeps(
        [
          [
            { start: 24.9, end: 25.2, term: "cut short" },
            { start: 25.5, end: 26, term: "past the end" },
          ],
          [],
        ],
        [[], []],
      ),
    );
    expect(view.parts[0]!.bleeps).toEqual([
      { host: "josh", range: { start: 597, end: 600 }, term: "cut short" },
    ]);
    expect(view.parts[1]!.bleeps).toEqual([]);
  });
});

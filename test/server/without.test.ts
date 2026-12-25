// Goal: the show without one decision is the timeline of the others at the current revision;
// its chunks come from the renderer as the show's own do; a decision that cannot be left out is
// 422 and an unknown one 404.
// Method: core's own parser and `derive` behind real HTTP, a stand-in renderer that records
// what it was asked; then the cache alone, with a `derive` that counts.
import { afterEach, describe, expect, it } from "vitest";
import { DecisionError, derive, parseDecisions } from "../../src/core/index.ts";
import { sourceToOut } from "../core/clock.ts";
import type { ChunkRequest, Decision, Timeline } from "../../src/core/types.ts";
import type { State } from "../../src/server/api.ts";
import { RequestError } from "../../src/server/ops.ts";
import { WITHOUT_KEPT_MAX, createWithout } from "../../src/server/without.ts";
import {
  cut,
  episode,
  getJson,
  getRaw,
  postJson,
  show,
  startServer,
  type Harness,
  type HarnessOptions,
} from "./helpers.ts";

let open: Harness[] = [];
async function server(options: HarnessOptions = {}): Promise<Harness> {
  const harness = await startServer({
    showFrames: 1000,
    ...options,
    overrides: { derive, parseDecisions, DecisionError, ...options.overrides },
  });
  open.push(harness);
  return harness;
}
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

/** As it comes back from JSON. */
function sent<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

async function put(harness: Harness, revision: number, ...decisions: Decision[]): Promise<State> {
  const changed = await postJson(`${harness.url}/api/decisions`, {
    revision,
    ops: decisions.map((decision) => ({ op: "put", decision })),
  });
  expect(changed.status).toBe(200);
  return changed.body as State;
}

interface Answer {
  revision: number;
  timeline: Timeline;
}

describe("the show without one decision", () => {
  it("is the timeline that holds the frames a cut removed", async () => {
    const harness = await server();
    const state = await put(harness, 0, cut("c", 100, 200), cut("d", 500, 530));
    const answer = await getJson(`${harness.url}/api/without/c`);
    expect(answer.status).toBe(200);
    const { revision, timeline } = answer.body as Answer;
    expect(revision).toBe(1);
    expect(timeline).toEqual(sent(derive(episode, [show(0, 1000), cut("d", 500, 530)])));
    expect(timeline.frames).toBe(state.timeline.frames + 100);
    for (const source of [100, 150, 199]) {
      expect(sourceToOut(episode, state.timeline, source), `${source}`).toBeNull();
      expect(sourceToOut(episode, timeline, source), `${source}`).not.toBeNull();
    }
    // The other cut is still made.
    expect(sourceToOut(episode, timeline, 510)).toBeNull();
    // Asking changes nothing.
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(state);
  });

  it("asks the renderer for chunks of that timeline", async () => {
    const harness = await server();
    const state = await put(harness, 0, cut("c", 100, 200));
    const timeline = sent(derive(episode, [show(0, 1000)]));
    // The last chunk of the show without the cut lies past the end of the show with it.
    const n = Math.floor((timeline.frames - 1) / 48);
    expect(n * 48).toBeGreaterThanOrEqual(state.timeline.frames);
    expect((await getJson(`${harness.url}/api/chunk/video/${n}`)).status).toBe(404);

    const video = await fetch(`${harness.url}/api/without/c/chunk/video/${n}?rev=1`);
    expect(video.status).toBe(200);
    expect(video.headers.get("content-type")).toBe("video/mp4");
    expect(video.headers.get("x-render-ms")).toBe("12");
    expect(await video.text()).toBe(`video ${n * 48}..${timeline.frames}`);
    const audio = await fetch(`${harness.url}/api/without/c/chunk/audio/0`);
    expect(audio.headers.get("content-type")).toBe("audio/mp4");
    expect(await audio.text()).toBe("audio 0..48");

    expect(harness.calls.chunks.map((call) => call.request)).toEqual<ChunkRequest[]>([
      { range: { start: n * 48, end: timeline.frames }, kind: "video", quality: "preview" },
      { range: { start: 0, end: 48 }, kind: "audio", quality: "preview" },
    ]);
    for (const call of harness.calls.chunks) {
      expect(sent(call.timeline)).toEqual(timeline);
      // The same cache as the show's own chunks: the renderer keeps a chunk by what it shows.
      expect(call.cacheDir).toBe(harness.calls.chunks[0]!.cacheDir);
    }
    await fetch(`${harness.url}/api/chunk/video/0`);
    expect(harness.calls.chunks[2]!.cacheDir).toBe(harness.calls.chunks[0]!.cacheDir);
    expect(sent(harness.calls.chunks[2]!.timeline)).toEqual(state.timeline);

    const past = await getJson(`${harness.url}/api/without/c/chunk/video/${n + 1}`);
    expect(past.status).toBe(404);
    expect(harness.calls.chunks).toHaveLength(3);
  });

  it("answers 422 without a decision that cannot be left out, and 404 for an unknown one", async () => {
    const harness = await server();
    await put(harness, 0, cut("c", 100, 200));
    for (const tail of ["", "/chunk/video/0", "/chunk/audio/0"]) {
      const theShow = await getJson(`${harness.url}/api/without/show${tail}`);
      expect(theShow.status, tail).toBe(422);
      expect((theShow.body as { error: string }).error, tail).toContain("show");
      const unknown = await getJson(`${harness.url}/api/without/nobody${tail}`);
      expect(unknown.status, tail).toBe(404);
      expect((unknown.body as { error: string }).error, tail).toContain("nobody");
    }
    for (const path of ["/api/without/c/chunk/still/0", "/api/without/c/chunk/video/-1"]) {
      expect((await getJson(`${harness.url}${path}`)).status, path).toBe(404);
    }
    expect((await getJson(`${harness.url}/api/without/`)).status).toBe(404);
    const posted = await fetch(`${harness.url}/api/without/c`, { method: "POST" });
    expect(posted.status).toBe(405);
    expect(harness.calls.chunks).toEqual([]);
  });

  it("finds a decision by an id that needs encoding", async () => {
    const harness = await server();
    await put(harness, 0, cut("a b/c?", 100, 200));
    const answer = await getJson(`${harness.url}/api/without/${encodeURIComponent("a b/c?")}`);
    expect(answer.status).toBe(200);
    expect((answer.body as Answer).timeline).toEqual(sent(derive(episode, [show(0, 1000)])));
    const chunk = await fetch(
      `${harness.url}/api/without/${encodeURIComponent("a b/c?")}/chunk/audio/1`,
    );
    expect(await chunk.text()).toBe("audio 48..96");
    expect((await getJson(`${harness.url}/api/without/%E0%A4%A`)).status).toBe(400);
  });

  it("answers 404 for `.` and `..`, though decisions have those ids", async () => {
    // A browser resolves `/api/without/../chunk/audio/0` to the show's own chunk before it
    // asks, so an answer under these names could never be told from the edited show.
    const harness = await server();
    await put(harness, 0, cut(".", 100, 200), cut("..", 300, 400));
    for (const name of [".", "..", "%2e", "%2E%2e", ".%2E"]) {
      for (const tail of ["", "/chunk/video/0", "/chunk/audio/0"]) {
        const path = `/api/without/${name}${tail}`;
        const answer = await getRaw(harness.port, path);
        expect(answer.status, path).toBe(404);
        expect(JSON.parse(answer.body), path).toEqual({
          error: `${decodeURIComponent(name)} is not the name of a decision`,
        });
      }
    }
    expect(harness.calls.chunks).toEqual([]);
    // Names that only hold dots among other things are ids like any other.
    await put(harness, 1, cut("...", 500, 520), cut(".a", 600, 620));
    for (const name of ["...", ".a"]) {
      expect((await getRaw(harness.port, `/api/without/${name}`)).status, name).toBe(200);
    }
  });

  it("derives once for a revision and a decision, and never serves an old revision's", async () => {
    const derived: string[][] = [];
    const harness = await server({
      overrides: {
        derive: (of, decisions) => {
          derived.push(decisions.map((decision) => decision.id));
          return derive(of, decisions);
        },
      },
    });
    const first = await put(harness, 0, cut("c", 100, 200));
    derived.length = 0;
    const before = (await getJson(`${harness.url}/api/without/c`)).body as Answer;
    await getJson(`${harness.url}/api/without/c`);
    await fetch(`${harness.url}/api/without/c/chunk/video/0`);
    await fetch(`${harness.url}/api/without/c/chunk/audio/3`);
    expect(derived).toEqual([["show"]]);

    const second = await put(harness, 1, cut("c", 100, 300), cut("d", 600, 610));
    derived.length = 0;
    const after = (await getJson(`${harness.url}/api/without/c`)).body as Answer;
    expect(after.revision).toBe(2);
    expect(after.timeline.frames).toBe(second.timeline.frames + 200);
    expect(after.timeline.frames).not.toBe(before.timeline.frames);
    await fetch(`${harness.url}/api/without/c/chunk/video/0`);
    expect(derived).toEqual([["show", "d"]]);
    expect(sent(harness.calls.chunks.at(-1)!.timeline)).toEqual(after.timeline);
    expect(first.revision).toBe(1);
  });
});

describe("the timelines kept", () => {
  function counting() {
    const derived: string[] = [];
    const without = createWithout({
      parse: (value) => {
        const decisions = value as Decision[];
        if (!decisions.some((decision) => decision.kind === "show")) {
          throw new RequestError(422, "0 show decisions, not one");
        }
        return decisions;
      },
      derive: (decisions) => {
        derived.push(decisions.map((decision) => decision.id).join(" "));
        return { frames: decisions.length, shots: [], sounds: [], markers: [] };
      },
    });
    return { derived, without };
  }
  const cuts = Array.from({ length: WITHOUT_KEPT_MAX + 1 }, (_, n) => cut(`c${n}`, n * 10, n * 10));
  const decisions = [show(0, 100), ...cuts];

  it("are a few: the oldest is dropped and derived again when asked for", () => {
    expect(WITHOUT_KEPT_MAX).toBeGreaterThanOrEqual(2);
    const { derived, without } = counting();
    const now = { revision: 3, decisions };
    for (const made of cuts) without.of(now, made.id);
    for (const made of cuts.slice(1)) without.of(now, made.id);
    expect(derived).toHaveLength(cuts.length);
    // The first was dropped for the last; asking for it again drops the second.
    without.of(now, "c0");
    expect(derived).toHaveLength(cuts.length + 1);
    without.of(now, "c1");
    expect(derived).toHaveLength(cuts.length + 2);
    without.of(now, cuts.at(-1)!.id);
    expect(derived).toHaveLength(cuts.length + 2);
  });

  it("are those of one revision", () => {
    const { derived, without } = counting();
    const first = without.of({ revision: 3, decisions }, "c0");
    expect(without.of({ revision: 3, decisions }, "c0")).toBe(first);
    const fewer = decisions.slice(0, 3);
    const second = without.of({ revision: 4, decisions: fewer }, "c0");
    expect(second.frames).toBe(2);
    expect(derived).toEqual(["show c1 c2 c3 c4", "show c1"]);
  });

  it("refuse `.` and `..` with 404, whatever the decisions hold", () => {
    const { derived, without } = counting();
    const dotted = [...decisions, cut(".", 80, 85), cut("..", 90, 95)];
    for (const id of [".", ".."]) {
      try {
        without.of({ revision: 1, decisions: dotted }, id);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(RequestError);
        expect((error as RequestError).status).toBe(404);
      }
    }
    expect(derived).toEqual([]);
  });

  it("keep no refusal: 404 and 422 each time", () => {
    const { derived, without } = counting();
    const now = { revision: 1, decisions };
    for (let time = 0; time < 2; time += 1) {
      expect(() => without.of(now, "nobody")).toThrow(RequestError);
      expect(() => without.of(now, "nobody")).toThrow(/nobody/);
      expect(() => without.of(now, "show")).toThrow(/show/);
    }
    try {
      without.of(now, "show");
      expect.unreachable();
    } catch (error) {
      expect((error as RequestError).status).toBe(422);
    }
    try {
      without.of(now, "nobody");
      expect.unreachable();
    } catch (error) {
      expect((error as RequestError).status).toBe(404);
    }
    expect(derived).toEqual([]);
  });
});

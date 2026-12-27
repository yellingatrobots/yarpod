// Goal: the decisions change only by an accepted request, all of it or none,
// and what was accepted is on disk and in the log.
// Method: stand-in core functions, the real store in a temporary folder, real
// HTTP on an ephemeral port.
import { mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { VoiceOver } from "../../src/core/types.ts";
import {
  cut,
  getJson,
  getRaw,
  media,
  postJson,
  segment,
  show,
  slot,
  startServer,
  tempDir,
  type Harness,
  type HarnessOptions,
} from "./helpers.ts";

let open: Harness[] = [];
async function server(options?: HarnessOptions): Promise<Harness> {
  const harness = await startServer(options);
  open.push(harness);
  return harness;
}
afterEach(async () => {
  await Promise.all(open.map((harness) => harness.close()));
  open = [];
});

async function logLines(harness: Harness): Promise<any[]> {
  let text: string;
  try {
    text = await readFile(join(harness.stateDir, "events.jsonl"), "utf8");
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return [];
    throw error;
  }
  expect(text.endsWith("\n")).toBe(true);
  return text
    .slice(0, -1)
    .split("\n")
    .map((line) => JSON.parse(line));
}

describe("state", () => {
  it("starts from the default decisions at revision 0, without the words", async () => {
    const harness = await server();
    const response = await fetch(`${harness.url}/api/state`);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain("secret-word");
    expect(JSON.parse(text)).toEqual({
      revision: 0,
      episode: {
        number: 99,
        frames: 1000,
        parts: [
          {
            id: "pt1",
            offset: 0,
            frames: 1000,
            claps: [30],
            shares: [
              { id: "screenshare1", active: [{ start: 10, end: 200 }], width: 1280, height: 720 },
            ],
            bleeps: [],
          },
        ],
      },
      decisions: [show(0, 100)],
      undo: {},
      history: { undo: null, redo: null },
      timeline: {
        frames: 100,
        shots: [{ out: { start: 0, end: 100 }, source: { kind: "black" }, decision: null }],
        sounds: [],
        markers: [{ decision: "show", kind: "show", out: 0 }],
      },
    });
  });

  it("puts, replaces in place and removes, answering with the new state", async () => {
    const harness = await server();
    const added = await postJson(`${harness.url}/api/decisions`, {
      revision: 0,
      ops: [
        { op: "put", decision: cut("a", 10, 20) },
        { op: "put", decision: cut("b", 30, 40) },
      ],
    });
    expect(added.status).toBe(200);
    expect(added.body.revision).toBe(1);
    expect(added.body.decisions).toEqual([show(0, 100), cut("a", 10, 20), cut("b", 30, 40)]);

    const replaced = await postJson(`${harness.url}/api/decisions`, {
      revision: 1,
      ops: [{ op: "put", decision: show(0, 60) }],
    });
    expect(replaced.body.revision).toBe(2);
    expect(replaced.body.decisions).toEqual([show(0, 60), cut("a", 10, 20), cut("b", 30, 40)]);
    expect(replaced.body.timeline.frames).toBe(60);

    const removed = await postJson(`${harness.url}/api/decisions`, {
      revision: 2,
      ops: [{ op: "remove", id: "a" }],
    });
    expect(removed.status).toBe(200);
    expect(removed.body.decisions).toEqual([show(0, 60), cut("b", 30, 40)]);
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(removed.body);
  });

  it("refuses a stale revision with 409 and changes nothing", async () => {
    const harness = await server();
    const url = `${harness.url}/api/decisions`;
    await postJson(url, { revision: 0, ops: [{ op: "put", decision: cut("a", 10, 20) }] });
    const before = (await getJson(`${harness.url}/api/state`)).body;

    for (const revision of [0, 2]) {
      const stale = await postJson(url, { revision, ops: [{ op: "remove", id: "a" }] });
      expect(stale.status).toBe(409);
      expect(stale.body.error).toContain(`revision ${revision}`);
    }
    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(before);
    expect((await logLines(harness)).map((line) => line.type)).toEqual([
      "episode-started",
      "change",
    ]);
  });

  it("refuses an invalid set with 422 and the parser's message, and changes nothing", async () => {
    const harness = await server();
    const url = `${harness.url}/api/decisions`;
    const before = (await getJson(`${harness.url}/api/state`)).body;

    // The first op alone would be accepted: none of the request is.
    const invalid = await postJson(url, {
      revision: 0,
      ops: [
        { op: "put", decision: cut("a", 10, 20) },
        { op: "put", decision: cut("b", 990, 2000) },
      ],
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body).toEqual({ error: "b ends after the episode" });

    const noShow = await postJson(url, { revision: 0, ops: [{ op: "remove", id: "show" }] });
    expect(noShow.status).toBe(422);
    expect(noShow.body).toEqual({ error: "0 show decisions, not one" });

    const absent = await postJson(url, { revision: 0, ops: [{ op: "remove", id: "nobody" }] });
    expect(absent.status).toBe(422);
    expect(absent.body).toEqual({ error: 'no decision with id "nobody"' });

    expect((await getJson(`${harness.url}/api/state`)).body).toEqual(before);
    expect(await logLines(harness)).toEqual([]);
    expect(await readdir(harness.stateDir)).toEqual([]);
  });

  it("answers 400 to a body that is not a change", async () => {
    const harness = await server();
    const url = `${harness.url}/api/decisions`;
    const bodies: unknown[] = [
      "{not json",
      [],
      { ops: [] },
      { revision: 0 },
      { revision: 0, ops: [] },
      { revision: 0.5, ops: [{ op: "remove", id: "a" }] },
      { revision: 0, ops: [{ op: "drop", id: "a" }] },
      { revision: 0, ops: [{ op: "put", decision: { kind: "cut" } }] },
      { revision: 0, ops: [{ op: "remove", id: 7 }] },
    ];
    for (const body of bodies) {
      const answer = await postJson(url, body);
      expect(answer.status, JSON.stringify(body)).toBe(400);
      expect(typeof answer.body.error).toBe("string");
    }
    expect((await getJson(`${harness.url}/api/state`)).body).toMatchObject({ revision: 0 });
    expect(await logLines(harness)).toEqual([]);
  });

  it("adds one event per accepted change, after one that says what the first was made to", async () => {
    const harness = await server();
    const url = `${harness.url}/api/decisions`;
    const first = [{ op: "put", decision: cut("a", 10, 20) }];
    const second = [
      { op: "remove", id: "a" },
      { op: "put", decision: cut("b", 30, 40) },
    ];
    await postJson(url, { revision: 0, ops: first });
    await postJson(url, { revision: 0, ops: first }); // 409
    await postJson(url, { revision: 1, ops: [{ op: "remove", id: "show" }] }); // 422
    await postJson(url, { revision: 1, ops: second });

    const lines = await logLines(harness);
    expect(lines).toEqual([
      {
        time: "2026-12-16T00:00:01.000Z",
        type: "episode-started",
        from: "defaults",
        revision: 0,
        decisions: [show(0, 100)],
      },
      { time: "2026-12-16T00:00:01.000Z", type: "change", revision: 1, ops: first },
      { time: "2026-12-16T00:00:02.000Z", type: "change", revision: 2, ops: second },
    ]);
  });

  it("keeps the revision and the decisions across a restart", async () => {
    const first = await server();
    const url = `${first.url}/api/decisions`;
    await postJson(url, { revision: 0, ops: [{ op: "put", decision: cut("a", 10, 20) }] });
    await postJson(url, { revision: 1, ops: [{ op: "put", decision: show(5, 85) }] });
    const before = (await getJson(`${first.url}/api/state`)).body;
    await first.close();
    open = [];

    // A different default shows the decisions come from the folder, not from the start.
    const second = await server({ stateDir: first.stateDir, showFrames: 7 });
    const after = (await getJson(`${second.url}/api/state`)).body;
    expect(after).toEqual(before);
    expect(after).toMatchObject({ revision: 2, timeline: { frames: 80 } });

    const next = await postJson(`${second.url}/api/decisions`, {
      revision: 2,
      ops: [{ op: "remove", id: "a" }],
    });
    expect(next.status).toBe(200);
    expect(next.body.revision).toBe(3);
    expect((await logLines(second)).map((line) => line.revision)).toEqual([0, 1, 2, 3]);
    expect((await readdir(second.stateDir)).sort()).toEqual(["decisions.json", "events.jsonl"]);
  });

  it("accepts one of several changes made at once against the same revision", async () => {
    const harness = await server();
    const url = `${harness.url}/api/decisions`;
    const answers = await Promise.all(
      ["a", "b", "c", "d"].map((id) =>
        postJson(url, { revision: 0, ops: [{ op: "put", decision: cut(id, 10, 20) }] }),
      ),
    );
    expect(answers.map((answer) => answer.status).sort((a, b) => a - b)).toEqual([
      200, 409, 409, 409,
    ]);
    const state = (await getJson(`${harness.url}/api/state`)).body as any;
    expect(state.revision).toBe(1);
    expect(state.decisions).toHaveLength(2);
    expect((await logLines(harness)).map((line) => line.revision)).toEqual([0, 1]);
  });

  it("answers 500 and changes nothing when the change cannot be saved", async () => {
    const harness = await server({
      overrides: {
        store: {
          dir: "/nowhere",
          saved: null,
          size: { events: 0, bytes: 0, types: [] },
          close: () => undefined,
          safely: async (value) => value,
          events: () => [],
          adopt: () => Promise.reject(new Error("nothing was saved")),
          commit: () => Promise.reject(new Error("disk full")),
          record: () => Promise.resolve(),
        },
      },
    });
    const answer = await postJson(`${harness.url}/api/decisions`, {
      revision: 0,
      ops: [{ op: "put", decision: cut("a", 10, 20) }],
    });
    expect(answer.status).toBe(500);
    expect(answer.body).toEqual({ error: "disk full" });
    expect(harness.calls.log.join("\n")).toContain("disk full");
    expect((await getJson(`${harness.url}/api/state`)).body).toMatchObject({
      revision: 0,
      decisions: [show(0, 100)],
    });
  });

  it("derives the timeline once per revision", async () => {
    let derived = 0;
    const harness = await server({
      overrides: {
        derive: (_episode, decisions) => {
          derived += 1;
          return { frames: decisions.length, shots: [], sounds: [], markers: [] };
        },
      },
    });
    const url = `${harness.url}/api/decisions`;
    await getJson(`${harness.url}/api/state`);
    await getJson(`${harness.url}/api/state`);
    await fetch(`${harness.url}/api/chunk/video/0`);
    expect(derived).toBe(1);
    await postJson(url, { revision: 0, ops: [{ op: "put", decision: cut("a", 10, 20) }] });
    await postJson(url, { revision: 0, ops: [{ op: "put", decision: cut("b", 10, 20) }] }); // 409
    const state = (await getJson(`${harness.url}/api/state`)).body;
    expect(state).toMatchObject({ revision: 1, timeline: { frames: 2 } });
    expect(derived).toBe(2);
  });

  it("answers only as localhost, and takes a change only from its own page", async () => {
    const harness = await server();
    const rebound = await getRaw(harness.port, "/api/state", { host: "evil.example:80" });
    expect(rebound.status).toBe(403);
    expect(rebound.body).not.toContain("decisions");
    const byName = await getRaw(harness.port, "/api/state", { host: `localhost:${harness.port}` });
    expect(byName.status).toBe(200);

    const change = JSON.stringify({ revision: 0, ops: [{ op: "put", decision: cut("a", 1, 2) }] });
    const post = (origin: string) =>
      fetch(`${harness.url}/api/decisions`, { method: "POST", body: change, headers: { origin } });
    expect((await post("http://evil.example")).status).toBe(403);
    expect((await getJson(`${harness.url}/api/state`)).body).toMatchObject({ revision: 0 });
    expect((await post(harness.url)).status).toBe(200);
  });

  it("answers 404 to an unknown route and 405 to the wrong method", async () => {
    const harness = await server();
    expect((await getJson(`${harness.url}/api/nothing`)).status).toBe(404);
    expect((await getJson(`${harness.url}/api/decisions`)).status).toBe(405);
    expect((await postJson(`${harness.url}/api/state`, {})).status).toBe(405);
  });

  it("serves the turns, and the peaks measured once", async () => {
    const harness = await server();
    const turns = await getJson(`${harness.url}/api/turns`);
    expect(turns.body).toEqual([
      {
        host: "josh",
        range: { start: 24, end: 48 },
        words: [{ text: "hello", range: { start: 24, end: 48 } }],
      },
    ]);
    const peaks = await getJson(`${harness.url}/api/peaks`);
    await getJson(`${harness.url}/api/peaks`);
    expect(peaks.body).toEqual({ framesPerPeak: 6, hosts: { josh: [0, 0.5], ian: [1, 0.25] } });
    expect(harness.calls.peaks).toEqual([6]);
  });
});

function voiceOver(path: string, finalized: string | null = null): VoiceOver {
  return {
    recorded: media(path, 12),
    finalized: finalized === null ? null : media(finalized, 12),
    range: { start: 0, end: 12 },
    offset: 8,
  };
}

describe("a slot's media that arrives through POST /api/decisions", () => {
  it("must be a file inside the state folder or the library", async () => {
    const harness = await server();
    const put = (revision: number, title: string, filled: ReturnType<typeof slot>) =>
      postJson(`${harness.url}/api/decisions`, {
        revision,
        ops: [{ op: "put", decision: segment("seg", 30, title, filled) }],
      });

    const outside = join(await tempDir("outside"), "secret.mp4");
    await writeFile(outside, "mp4");
    const refused = {
      status: 403,
      body: {
        error: `a slot's media is outside the episode's state folder and the library: ${outside}`,
      },
    };
    expect(await put(0, "T", slot(media(outside, 10)))).toEqual(refused);
    expect(await put(0, "T", { ...slot(), voiceOver: voiceOver(outside) })).toEqual(refused);

    // A link inside the state folder to a file outside it is outside.
    const link = join(harness.stateDir, "link.mp4");
    await symlink(outside, link);
    expect((await put(0, "T", slot(media(link, 10)))).status).toBe(403);

    const missing = join(harness.stateDir, "generated", "missing.mp4");
    expect(await put(0, "T", slot(media(missing, 10)))).toEqual({
      status: 422,
      body: { error: `a slot's media names a file that does not exist: ${missing}` },
    });

    // Nothing of that was accepted.
    expect((await getJson(`${harness.url}/api/state`)).body).toMatchObject({ revision: 0 });
    expect(await logLines(harness)).toEqual([]);

    const generated = join(harness.stateDir, "generated", "voice-over", "line.wav");
    await mkdir(join(generated, ".."), { recursive: true });
    await writeFile(generated, "wav");
    const filed = join(harness.libraryDir, "ASSETS", "episode99", "BUMPERS", "tax.mp4");
    await mkdir(join(filed, ".."), { recursive: true });
    await writeFile(filed, "mp4");
    const filled = { ...slot(media(filed, 192)), voiceOver: voiceOver(generated) };
    expect((await put(0, "T", filled)).status).toBe(200);

    // The finalized file of a voice-over is confined as its recording is.
    const finalized = { ...filled, voiceOver: voiceOver(generated, outside) };
    expect(await put(1, "T", finalized)).toEqual(refused);

    // Media the decisions hold already is not asked about again: the file may have gone since.
    await rm(generated);
    const renamed = await put(1, "Tax", filled);
    expect(renamed.status).toBe(200);
    expect(renamed.body.revision).toBe(2);
  });

  it("is refused when a voice-over's finalized is its recorded by another spelling of the path", async () => {
    // A finalized file says podio bleeped it. The two paths are compared by
    // what they lead to, so `./` and a link do not pass the recording off as that.
    const harness = await server();
    const put = (revision: number, title: string, finalized: string) =>
      postJson(`${harness.url}/api/decisions`, {
        revision,
        ops: [
          {
            op: "put",
            decision: segment("seg", 30, title, {
              ...slot(),
              voiceOver: voiceOver(recorded, finalized),
            }),
          },
        ],
      });
    const folder = join(harness.stateDir, "generated", "voice-over");
    await mkdir(folder, { recursive: true });
    const recorded = join(folder, "line_prepped.wav");
    await writeFile(recorded, "wav");
    const refused = (finalized: string) => ({
      status: 400,
      body: {
        error: `"seg" has a voice-over whose finalized, ${finalized}, is the same file as its recorded, ${recorded}`,
      },
    });

    const dotted = `${folder}/./line_prepped.wav`;
    expect(await put(0, "T", dotted)).toEqual(refused(dotted));
    const final = join(folder, "line_final_1_prepped.wav");
    await symlink(recorded, final);
    expect(await put(0, "T", final)).toEqual(refused(final));
    expect((await getJson(`${harness.url}/api/state`)).body).toMatchObject({ revision: 0 });
    expect(await logLines(harness)).toEqual([]);

    // A file of its own is accepted, and still is once it has gone.
    await rm(final);
    await writeFile(final, "bleeped");
    expect((await put(0, "T", final)).status).toBe(200);
    await rm(final);
    expect((await put(1, "Tax", final)).status).toBe(200);

    // A pair the decisions hold is compared again: a file can become a link.
    await symlink(recorded, final);
    expect(await put(2, "Taxes", final)).toEqual(refused(final));
    expect((await getJson(`${harness.url}/api/state`)).body).toMatchObject({ revision: 2 });
  });
});

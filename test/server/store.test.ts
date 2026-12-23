// Goal: the store keeps the state where the brief says, rebuilds it from the
// event log when it is reopened, and refuses what it cannot read instead of
// starting over.
// Method: the real file system under temporary folders; for a write that
// fails part way, a process whose files may not grow past a limit.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFile,
  chmod,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { openStore, stateDirOf, writeWhole } from "../../src/server/store.ts";
import { cut, segment, show, startServer, tempDir } from "./helpers.ts";

const now = () => new Date(Date.UTC(2026, 11, 16));
/** This machine has no Comfy key. */
const secret = async () => null;
const defaults = [show(0, 10)];
const log = () => {};

describe("store", () => {
  it("keeps the state in the episode folder when it can be written to", async () => {
    const episodeDir = await tempDir("episode");
    const dir = await stateDirOf(episodeDir, { XDG_STATE_HOME: "/nowhere" });
    expect(dir).toBe(join(episodeDir, "yarpod"));
    expect(await readdir(episodeDir)).toEqual(["yarpod"]);
  });

  it("keeps the state under XDG_STATE_HOME when the episode folder is read-only", async () => {
    const root = await tempDir("readonly");
    const episodeDir = join(root, "ep77");
    const stateHome = join(root, "state-home");
    await mkdir(episodeDir);
    await chmod(episodeDir, 0o555);
    try {
      const dir = await stateDirOf(episodeDir, { XDG_STATE_HOME: stateHome });
      const name = `ep77-${createHash("sha256").update(episodeDir).digest("hex").slice(0, 16)}`;
      expect(dir).toBe(join(stateHome, "yarpod", name));
      expect(await readdir(episodeDir)).toEqual([]);

      const store = await openStore({ dir, now, secret, defaults, log });
      await store.commit({
        revision: 1,
        decisions: [show(0, 10)],
        ops: [{ op: "put", decision: show(0, 10) }],
      });
      expect((await readdir(dir)).sort()).toEqual(["decisions.json", "events.jsonl"]);

      const home = await stateDirOf(episodeDir, { HOME: join(root, "home") });
      expect(home).toBe(join(root, "home", ".local", "state", "yarpod", name));
    } finally {
      await chmod(episodeDir, 0o755);
    }
  });

  it("keeps two read-only episodes whose folders share a name apart", async () => {
    const root = await tempDir("readonly");
    const stateHome = join(root, "state-home");
    const parts = [join(root, "ep29", "pt1"), join(root, "ep30", "pt1")];
    for (const part of parts) {
      await mkdir(part, { recursive: true });
      await chmod(part, 0o555);
    }
    try {
      const [first, second] = await Promise.all(
        parts.map((part) => stateDirOf(part, { XDG_STATE_HOME: stateHome })),
      );
      expect(first).toMatch(/\/yarpod\/pt1-[0-9a-f]{16}$/);
      expect(second).toMatch(/\/yarpod\/pt1-[0-9a-f]{16}$/);
      expect(first).not.toBe(second);
      // The same episode gets the same folder again.
      expect(await stateDirOf(parts[0]!, { XDG_STATE_HOME: stateHome })).toBe(first);
    } finally {
      for (const part of parts) await chmod(part, 0o755);
    }
  });

  it("does not write through a link left where a temporary file was expected", async () => {
    const dir = await tempDir("store");
    const victim = join(await tempDir("victim"), "precious.txt");
    await writeFile(victim, "precious");
    await symlink(victim, join(dir, "decisions.json.tmp"));
    const store = await openStore({ dir, now, secret, defaults, log });
    const decisions = [show(0, 10)];
    await store.commit({ revision: 1, decisions, ops: [{ op: "put", decision: show(0, 10) }] });
    expect(await readFile(victim, "utf8")).toBe("precious");
    expect((await openStore({ dir, now, secret, defaults, log })).saved).toEqual({
      revision: 1,
      decisions,
    });
  });

  it("writes a file whole when two writers write it at once, and leaves nothing behind", async () => {
    const dir = await tempDir("store");
    const path = join(dir, "instructions.md");
    const texts = ["a".repeat(200_000), "b".repeat(200_000), "c".repeat(200_000)];
    for (let round = 0; round < 5; round += 1) {
      await Promise.all(texts.map((text) => writeWhole(path, text)));
      expect(texts).toContain(await readFile(path, "utf8"));
    }
    expect(await readdir(dir)).toEqual(["instructions.md"]);
  });

  it("has nothing saved in a new folder, and what was committed after reopening", async () => {
    const dir = await tempDir("store");
    const store = await openStore({ dir, now, secret, defaults, log });
    expect(store.saved).toBeNull();

    const decisions = [show(0, 10), cut("a", 2, 4)];
    await store.commit({ revision: 1, decisions, ops: [{ op: "put", decision: cut("a", 2, 4) }] });
    await store.commit({ revision: 2, decisions, ops: [{ op: "put", decision: cut("a", 2, 4) }] });

    const reopened = await openStore({ dir, now, secret, defaults, log });
    expect(reopened.saved).toEqual({ revision: 2, decisions });
    expect((await readdir(dir)).sort()).toEqual(["decisions.json", "events.jsonl"]);
    const lines = (await readFile(join(dir, "events.jsonl"), "utf8")).trimEnd().split("\n");
    expect(lines.map((line) => JSON.parse(line).revision)).toEqual([0, 1, 2]);
  });

  it("refuses a revision that is not the next one", async () => {
    const dir = await tempDir("store");
    const store = await openStore({ dir, now, secret, defaults, log });
    const change = { decisions: [show(0, 10)], ops: [{ op: "remove" as const, id: "x" }] };
    await expect(store.commit({ revision: 2, ...change })).rejects.toThrow("assertion failed");
    await expect(store.commit({ revision: 0, ...change })).rejects.toThrow("assertion failed");
    expect(await readdir(dir)).toEqual([]);
  });

  it("refuses decisions it cannot read instead of starting over", async () => {
    for (const text of ["{ torn", "[]", '{"decisions":[]}', '{"revision":-1,"decisions":[]}']) {
      const dir = await tempDir("store");
      await writeFile(join(dir, "decisions.json"), text);
      await expect(openStore({ dir, now, secret, defaults, log }), text).rejects.toThrow(
        "decisions.json",
      );
      expect(await readFile(join(dir, "decisions.json"), "utf8")).toBe(text);
    }
  });

  it("refuses to serve saved decisions that do not fit the episode", async () => {
    const dir = await tempDir("store");
    await writeFile(join(dir, "decisions.json"), '{"revision":3,"decisions":[]}');
    await expect(startServer({ stateDir: dir })).rejects.toThrow(
      `the decisions saved in ${dir} do not fit the episode: 0 show decisions, not one`,
    );
  });

  // Node writes a long text to a file in pieces of 512 KiB, so two lines
  // written at once without a queue end up in pieces of each other.
  it("writes a change and two recorded lines that end at one moment as whole lines", async () => {
    const dir = await tempDir("whole-lines");
    const store = await openStore({ dir, now, secret, defaults, log });
    const long = (letter: string) => letter.repeat(1_200_000);
    const decision = { ...segment("seg-1", 30, "Long"), reason: long("c") };
    await Promise.all([
      store.record({ type: "enhanced", target: "still", before: long("a"), after: long("b") }),
      store.commit({ revision: 1, decisions: [decision], ops: [{ op: "put", decision }] }),
      store.record({ type: "enhanced", target: "video", before: long("d"), error: long("e") }),
    ]);
    const lines = (await readFile(join(dir, "events.jsonl"), "utf8")).trimEnd().split("\n");
    expect(lines).toHaveLength(4);
    // In the order they were asked for, each as it was given.
    expect(lines.map((line) => JSON.parse(line))).toMatchObject([
      { type: "enhanced", before: long("a"), after: long("b") },
      { type: "episode-started", revision: 0, decisions: defaults },
      { type: "change", revision: 1, ops: [{ op: "put", decision }] },
      { type: "enhanced", before: long("d"), error: long("e") },
    ]);
  });

  /** A log with the default show and a cut, and the state it gives. */
  async function withLog(): Promise<{ dir: string; events: string; text: string; saved: object }> {
    const dir = await tempDir("log");
    const store = await openStore({ dir, now, secret, defaults, log });
    const decisions = [show(0, 10), cut("a", 2, 4)];
    await store.commit({ revision: 1, decisions, ops: [{ op: "put", decision: cut("a", 2, 4) }] });
    const events = join(dir, "events.jsonl");
    return { dir, events, text: await readFile(events, "utf8"), saved: { revision: 1, decisions } };
  }

  it("replays the log, whatever decisions.json says or whether it is there", async () => {
    const { dir, events, text, saved } = await withLog();
    const path = join(dir, "decisions.json");
    const projected = await readFile(path, "utf8");
    for (const there of ["{ torn", '{"revision":9,"decisions":[]}', null]) {
      if (there === null) await rm(path);
      else await writeFile(path, there);
      // Different defaults: the log says what the first change was made to.
      const store = await openStore({ dir, now, secret, defaults: [], log });
      expect(store.saved).toEqual(saved);
      await store.adopt([show(0, 10), cut("a", 2, 4)]);
      expect(await readFile(path, "utf8")).toBe(projected);
    }
    expect(await readFile(events, "utf8")).toBe(text);
  });

  it("starts the log of an episode that had only decisions.json with what it held", async () => {
    const dir = await tempDir("no-log");
    const decisions = [show(0, 10), cut("a", 2, 4)];
    await writeFile(join(dir, "decisions.json"), JSON.stringify({ revision: 7, decisions }));
    const store = await openStore({ dir, now, secret, defaults: [], log });
    expect(store.saved).toEqual({ revision: 7, decisions });
    // Opening is reading: nothing is written before the decisions were found to fit.
    expect(await readdir(dir)).toEqual(["decisions.json"]);
    await store.adopt(decisions);
    await store.adopt(decisions);
    await store.commit({ revision: 8, decisions, ops: [{ op: "put", decision: cut("a", 2, 4) }] });
    await rm(join(dir, "decisions.json"));
    const again = await openStore({ dir, now, secret, defaults: [], log });
    expect(again.saved).toEqual({ revision: 8, decisions });
    expect(again.size).toEqual({
      events: 2,
      bytes: (await stat(join(dir, "events.jsonl"))).size,
      types: [
        ["change", 1],
        ["episode-started", 1],
      ],
    });
  });

  describe("of an older yarpod, whose log has no start", () => {
    const line = (revision: number, id: string) =>
      `${JSON.stringify({ type: "change", revision, ops: [{ op: "put", decision: cut(id, 2, 4) }] })}\n`;

    it.each([
      // Revision 2 was written and refused, and the server stopped.
      ["a change that was refused at the end", line(1, "a") + line(2, "refused"), 1],
      // It had decisions.json at revision 7 and no log, and then made a change.
      ["changes that begin in the middle", line(8, "a"), 8],
      ["no changes", `${JSON.stringify({ type: "enhanced" })}\n`, 5],
    ])("begins at the decisions it last confirmed: %s", async (_what, older, revision) => {
      const dir = await tempDir("older");
      const events = join(dir, "events.jsonl");
      const decisions = [show(0, 9), cut("a", 2, 4)];
      await writeFile(events, older);
      await writeFile(join(dir, "decisions.json"), JSON.stringify({ revision, decisions }));
      const store = await openStore({ dir, now, secret, defaults, log });
      expect(store.saved).toEqual({ revision, decisions });
      await store.adopt(decisions);
      const change = { op: "put", decision: cut("b", 5, 6) } as const;
      const after = [...decisions, change.decision];
      await store.commit({ revision: revision + 1, decisions: after, ops: [change] });
      // From here the log alone says it, and the older events are still in it.
      await rm(join(dir, "decisions.json"));
      const again = await openStore({ dir, now, secret, defaults: [], log });
      expect(again.saved).toEqual({ revision: revision + 1, decisions: after });
      expect((await readFile(events, "utf8")).startsWith(older)).toBe(true);
    });

    it("is replayed from the default decisions when decisions.json is gone", async () => {
      const dir = await tempDir("older");
      await writeFile(join(dir, "events.jsonl"), line(1, "a") + line(2, "b"));
      const store = await openStore({ dir, now, secret, defaults, log });
      const decisions = [show(0, 10), cut("a", 2, 4), cut("b", 2, 4)];
      expect(store.saved).toEqual({ revision: 2, decisions });
      await store.adopt(decisions);
      // The defaults it was made to are in the log now.
      const again = await openStore({ dir, now, secret, defaults: [], log });
      expect(again.saved).toEqual({ revision: 2, decisions });
    });
  });

  it("cuts off an event that was not written whole, says so, and writes the next one whole", async () => {
    const { dir, events, text, saved } = await withLog();
    // Cut inside the two bytes of the é: the piece does not even decode.
    const piece = Buffer.from('{"type":"enhanced","before":"caf\u00e9').subarray(0, -1);
    await appendFile(events, piece);
    const said: string[] = [];
    const store = await openStore({ dir, now, secret, defaults, log: (line) => said.push(line) });
    expect(store.saved).toEqual(saved);
    expect(await readFile(events, "utf8")).toBe(text);
    expect(said).toEqual([
      expect.stringContaining(`${events}: the last event was not written whole and was cut off`),
    ]);
    await store.record({ type: "lesson-accepted", lesson: 1 });
    expect((await openStore({ dir, now, secret, defaults, log })).size.events).toBe(3);
  });

  it("keeps an event that lacks only its line end", async () => {
    const { dir, events, text } = await withLog();
    await appendFile(events, '{"type":"lesson-accepted","lesson":1}');
    const said: string[] = [];
    const store = await openStore({ dir, now, secret, defaults, log: (line) => said.push(line) });
    expect(store.size.events).toBe(3);
    expect(await readFile(events, "utf8")).toBe(`${text}{"type":"lesson-accepted","lesson":1}\n`);
    expect(said).toEqual([expect.stringContaining("lacked its line end")]);
  });

  it("stops at a whole line that is not UTF-8, and cuts nothing off", async () => {
    const { dir, events } = await withLog();
    const bad = Buffer.concat([
      await readFile(events),
      Buffer.from('{"type":"enhanced","before":"'),
      Buffer.from([0xff]),
      Buffer.from('"}\n{"type":"enh'),
    ]);
    await writeFile(events, bad);
    await expect(openStore({ dir, now, secret, defaults, log })).rejects.toThrow("not UTF-8");
    expect((await readFile(events)).equals(bad)).toBe(true);
  });

  it("stops at any other line it cannot read, names it, and leaves the log alone", async () => {
    const { dir, events, text } = await withLog();
    const torn = `${text}{ torn\n${text.split("\n")[1]}\n`;
    await writeFile(events, torn);
    await expect(openStore({ dir, now, secret, defaults, log })).rejects.toThrow(
      `${events}: line 3 is not JSON`,
    );
    expect(await readFile(events, "utf8")).toBe(torn);
  });

  it("takes a write that failed part way out of the log, and the next change follows", async () => {
    const dir = await tempDir("full");
    const writer = join(import.meta.dirname, "store-writer.ts");
    // Files of this process may hold 64 blocks: the large change is cut off in the middle.
    const { stdout } = await promisify(execFile)(
      "bash",
      ["-c", 'ulimit -f 64 && exec "$0" "$1" "$2"', process.execPath, writer, dir],
      { timeout: 20_000 },
    );
    expect(stdout.trim().split("\n")).toEqual([
      "small: in the log",
      "large: EFBIG",
      "after: in the log",
    ]);
    const store = await openStore({ dir, now, secret, defaults: [], log });
    expect(store.saved).toMatchObject({
      revision: 2,
      decisions: [{ id: "show" }, { id: "small" }, { id: "after" }],
    });
    expect(store.size.events).toBe(3);
    const projected = JSON.parse(await readFile(join(dir, "decisions.json"), "utf8"));
    expect(projected).toEqual(store.saved);
  });

  it("has made a change whose event is written, also when decisions.json cannot be", async () => {
    const { dir } = await withLog();
    const path = join(dir, "decisions.json");
    await rm(path);
    // A folder where the projection goes: nothing can be renamed over it.
    await mkdir(join(path, "in-the-way"), { recursive: true });
    const said: string[] = [];
    const store = await openStore({ dir, now, secret, defaults, log: (line) => said.push(line) });
    const decisions = [show(0, 10)];
    await store.commit({ revision: 2, decisions, ops: [{ op: "remove", id: "a" }] });
    expect(said).toEqual([expect.stringContaining("revision 2 is in the log, but")]);
    expect((await openStore({ dir, now, secret, defaults, log })).saved).toEqual({
      revision: 2,
      decisions,
    });
  });

  it("goes on writing lines after one could not be written", async () => {
    const dir = await tempDir("line-failed");
    // An empty key cannot be struck out of anything: the first line is refused.
    const keys: (string | null)[] = ["", null];
    const store = await openStore({
      dir,
      now,
      secret: async () => keys.shift() ?? null,
      defaults,
      log,
    });
    const line = { type: "enhanced", target: "still", before: "a", after: "b" } as const;
    const refused = store.record(line);
    const written = store.record(line);
    await expect(refused).rejects.toThrow("too short");
    await written;
    const lines = (await readFile(join(dir, "events.jsonl"), "utf8")).trimEnd().split("\n");
    expect(lines).toHaveLength(1);
  });
});

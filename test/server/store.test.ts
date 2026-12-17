// Goal: the store keeps the state where the brief says, survives being
// reopened, and refuses what it cannot read instead of starting over.
// Method: the real file system under temporary folders.
import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openStore, stateDirOf, writeWhole } from "../../src/server/store.ts";
import { cut, segment, show, startServer, tempDir } from "./helpers.ts";

const now = () => new Date(Date.UTC(2026, 11, 16));
/** This machine has no Comfy key. */
const secret = async () => null;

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

      const store = await openStore({ dir, now, secret });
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
    const store = await openStore({ dir, now, secret });
    const decisions = [show(0, 10)];
    await store.commit({ revision: 1, decisions, ops: [{ op: "put", decision: show(0, 10) }] });
    expect(await readFile(victim, "utf8")).toBe("precious");
    expect((await openStore({ dir, now, secret })).saved).toEqual({ revision: 1, decisions });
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
    const store = await openStore({ dir, now, secret });
    expect(store.saved).toBeNull();

    const decisions = [show(0, 10), cut("a", 2, 4)];
    await store.commit({ revision: 1, decisions, ops: [{ op: "put", decision: cut("a", 2, 4) }] });
    await store.commit({ revision: 2, decisions, ops: [{ op: "put", decision: cut("a", 2, 4) }] });

    const reopened = await openStore({ dir, now, secret });
    expect(reopened.saved).toEqual({ revision: 2, decisions });
    expect((await readdir(dir)).sort()).toEqual(["decisions.json", "events.jsonl"]);
    const lines = (await readFile(join(dir, "events.jsonl"), "utf8")).trimEnd().split("\n");
    expect(lines.map((line) => JSON.parse(line).revision)).toEqual([1, 2]);
  });

  it("refuses a revision that is not the next one", async () => {
    const dir = await tempDir("store");
    const store = await openStore({ dir, now, secret });
    const change = { decisions: [show(0, 10)], ops: [{ op: "remove" as const, id: "x" }] };
    await expect(store.commit({ revision: 2, ...change })).rejects.toThrow("assertion failed");
    await expect(store.commit({ revision: 0, ...change })).rejects.toThrow("assertion failed");
    expect(await readdir(dir)).toEqual([]);
  });

  it("refuses decisions it cannot read instead of starting over", async () => {
    for (const text of ["{ torn", "[]", '{"decisions":[]}', '{"revision":-1,"decisions":[]}']) {
      const dir = await tempDir("store");
      await writeFile(join(dir, "decisions.json"), text);
      await expect(openStore({ dir, now, secret }), text).rejects.toThrow("decisions.json");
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
  it("writes a change and two recorded lines that end at one moment as three whole lines", async () => {
    const dir = await tempDir("whole-lines");
    const store = await openStore({ dir, now, secret });
    const long = (letter: string) => letter.repeat(1_200_000);
    const decision = { ...segment("seg-1", 30, "Long"), reason: long("c") };
    await Promise.all([
      store.record({ type: "enhanced", target: "still", before: long("a"), after: long("b") }),
      store.commit({ revision: 1, decisions: [decision], ops: [{ op: "put", decision }] }),
      store.record({ type: "enhanced", target: "video", before: long("d"), error: long("e") }),
    ]);
    const lines = (await readFile(join(dir, "events.jsonl"), "utf8")).trimEnd().split("\n");
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line.length).toBeGreaterThan(1_048_576);
    // In the order they were asked for, each as it was given.
    expect(lines.map((line) => JSON.parse(line))).toMatchObject([
      { type: "enhanced", before: long("a"), after: long("b") },
      { type: "change", revision: 1, ops: [{ op: "put", decision }] },
      { type: "enhanced", before: long("d"), error: long("e") },
    ]);
  });

  it("goes on writing lines after one could not be written", async () => {
    const dir = await tempDir("line-failed");
    // An empty key cannot be struck out of anything: the first line is refused.
    const keys: (string | null)[] = ["", null];
    const store = await openStore({ dir, now, secret: async () => keys.shift() ?? null });
    const line = { type: "enhanced", target: "still", before: "a", after: "b" } as const;
    const refused = store.record(line);
    const written = store.record(line);
    await expect(refused).rejects.toThrow("too short");
    await written;
    const lines = (await readFile(join(dir, "events.jsonl"), "utf8")).trimEnd().split("\n");
    expect(lines).toHaveLength(1);
  });
});

// Goal: the CLI saves numbered proposals without touching an earlier run, even on a read-only source.
// Method: scratch directories, a stand-in loadEpisode and a PATH executable.
import { chmod, mkdtempDisposable, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { main, saveProposal } from "../../src/assist/main.ts";
import { episode } from "./episode.ts";
import { program } from "./program.ts";

it("runs the selected model with the note and writes a second proposal next to the first", async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-cli-"));
  const source = episode();
  const part = source.parts[0]!;
  const josh = { ...part.takes.josh, words: [{ text: "Hi", start: 5, end: 6, confidence: 1 }] };
  const loadEpisode = async (path: string) => {
    expect(path).toBe(dir.path);
    return { ...source, dir: path, parts: [{ ...part, takes: { ...part.takes, josh } }] };
  };
  const draft = {
    show: { start: 5, end: 50, reason: "Greeting", turns: [1] },
    coldOpen: [],
    cuts: [],
    segments: [],
  };
  const args = await program(
    "codex",
    `fs.writeFileSync(args[args.indexOf('-o')+1], ${JSON.stringify(JSON.stringify(draft))})`,
  );
  const first = await main(["propose", dir.path, "--note", "Keep this", "--runner", "codex"], {
    loadEpisode,
  });
  expect(first).toContain("00:05:00");
  expect(first).toContain("Greeting");
  expect((await args.last()).input).toContain("Keep this");
  expect((await args()).join(" ")).not.toContain("Keep this");
  const path = join(dir.path, "yarpod", "proposals", "1.json");
  const proposal = JSON.parse(await readFile(path, "utf8"));
  expect(proposal.log.runner).toBe("codex");
  expect(proposal.decisions).toMatchObject([{ kind: "show" }]);
  expect(await saveProposal(dir.path, proposal)).toBe(
    join(dir.path, "yarpod", "proposals", "2.json"),
  );
  expect(JSON.parse(await readFile(path, "utf8"))).toEqual(proposal);
});

it("saves under the XDG state home if the folder is read-only", async () => {
  await using state = await mkdtempDisposable(join(tmpdir(), "yarpod-state-"));
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-read-only-"));
  vi.stubEnv("XDG_STATE_HOME", state.path);
  await chmod(dir.path, 0o500);
  try {
    const proposal = {
      decisions: [],
      log: {
        runner: "claude" as const,
        model: "m",
        prompt: { system: "a", user: "b" },
        raw: "{}",
        elapsedMs: 1,
        dropped: [],
        clamped: [],
        edges: null,
      },
    };
    const path = await saveProposal(dir.path, proposal);
    expect(path).toBe(
      join(state.path, "yarpod", dir.path.split("/").at(-1)!, "proposals", "1.json"),
    );
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(proposal);
  } finally {
    await chmod(dir.path, 0o700);
    vi.unstubAllEnvs();
  }
});

it("rejects an invalid runner before loading an episode", async () => {
  await expect(main(["propose", "episode", "--runner", "other"])).rejects.toThrow(/runner/);
});

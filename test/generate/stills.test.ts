// Goal: a still's prompt is the owner's text in the show's scaffold with satire
// framing, and three alternates each end on their own: a refusal of one leaves
// the other two.
// Method: the pure parts directly; the Codex path with a stand-in `codex` on PATH.
import { chmod, mkdtemp, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  codexArguments,
  codexInstructions,
  generateStills,
  isRefusal,
  SATIRE_FRAMING,
  scaffold,
  STILL_KINDS,
} from "../../src/generate/stills.ts";

const OWNER_PROMPT =
  "A giant hand reaches in from Washington and moves the CEO like a chess piece.";

describe("scaffold", () => {
  it.each(STILL_KINDS)("puts the owner's text, unchanged, in the %s scaffold", (kind) => {
    const text = scaffold({ kind, prompt: OWNER_PROMPT });
    expect(text).toContain(`Primary request: ${OWNER_PROMPT}`);
    expect(text).toContain(SATIRE_FRAMING);
    // A seed has no text; the art has what he asks for.
    const isArt = kind === "cover" || kind === "thumbnail";
    const line = isArt ? "only what the primary request asks for" : "none";
    expect(text).toContain(`Text (verbatim): ${line}`);
    expect(text).toContain("watermark");
  });

  it("says satire, fictional and absurd, and never that anyone agreed", () => {
    expect(SATIRE_FRAMING).toMatch(/satirical commentary/);
    expect(SATIRE_FRAMING).toMatch(/fictional and absurd on its face/);
    for (const kind of STILL_KINDS) {
      const text = scaffold({ kind, prompt: OWNER_PROMPT, title: "Yelling at Robots" });
      expect(text).not.toMatch(/consent|verified|authori[sz]ed|permission|agreed/i);
      expect(text).toMatch(/Text \(verbatim\): (the title ")?Yelling at Robots/);
    }
  });

  it("adds a direction beside the owner's text, which stays as it is, and nothing without one", () => {
    const plain = scaffold({ kind: "bumper", prompt: OWNER_PROMPT });
    expect(scaffold({ kind: "bumper", prompt: OWNER_PROMPT, direction: "" })).toBe(plain);
    const directed = scaffold({ kind: "bumper", prompt: OWNER_PROMPT, direction: "From above." });
    const added = directed.split("\n").filter((line) => !plain.split("\n").includes(line));
    expect(added).toEqual([expect.stringMatching(/^Direction for this version, .* From above\.$/)]);
  });

  it("gives the art its title beside the text that the owner asks for", () => {
    for (const kind of ["cover", "thumbnail"] as const) {
      const text = scaffold({ kind, prompt: OWNER_PROMPT, title: "Yelling at Robots" });
      expect(text).toContain(
        'the title "Yelling at Robots", once, spelled exactly so: prominent, dramatic',
      );
      expect(text).toContain("Besides the title only what the primary request asks for");
      expect(text).toContain(`Primary request: ${OWNER_PROMPT}\n`);
    }
  });

  it.each(STILL_KINDS)("asks for one change to a %s and for all the rest to stay", (kind) => {
    const change = "Add the title YELLING AT ROBOTS.";
    const text = scaffold({
      kind,
      prompt: change,
      alters: "/g/hand_1.png",
      references: ["/r/carl.png"],
    });
    expect(text).toContain("Picture to edit: hand_1.png, the first input image");
    expect(text).toContain(`Change: ${change}`);
    expect(text).toMatch(/Keep: everything that the change does not name/);
    expect(text).toContain("carl.png is Carl. They are only for a character that the change adds");
    expect(text).toContain(SATIRE_FRAMING);
    // Nothing that asks for another picture, or for none of the text that he asks for.
    expect(text).not.toMatch(/Primary request|Text \(verbatim\)|Direction/);
    expect(text).not.toMatch(/consent|verified|authori[sz]ed|permission|agreed/i);
  });

  it("lists each reference by file name", () => {
    const text = scaffold({ kind: "thumbnail", prompt: OWNER_PROMPT, references: ["/refs/a.png"] });
    expect(text).toContain("Input images: a.png is A. Each is what that character looks like");
    const whole = scaffold({
      kind: "bumper",
      prompt: "Josh.",
      references: ["/r/josh_full.jpeg", "/r/foz.jpeg"],
    });
    expect(whole).toContain("josh_full.jpeg is Josh; foz.jpeg is Ian.");
  });
});

describe("codex command", () => {
  it("runs read-only, in the given folder, with the reply written to a file", () => {
    const args = codexArguments("do it", "/work", "/work/last.md");
    expect(args).toEqual([
      "exec",
      "-s",
      "read-only",
      "-C",
      "/work",
      "--json",
      "--skip-git-repo-check",
      "-o",
      "/work/last.md",
      "do it",
    ]);
  });

  it("hands over the still to alter first, before any character", async () => {
    const dir = await mkdtemp(join(tmpdir(), "yarpod-alter-"));
    const [still, carl] = [join(dir, "hand_1.png"), join(dir, "carl.png")];
    for (const file of [still, carl]) await writeFile(file, "png");
    const program = join(dir, "codex.mjs");
    // Stands in for Codex: keeps what it is told, and makes nothing.
    await writeFile(
      program,
      `#!${process.execPath}\nimport { writeFileSync } from "node:fs";\n` +
        `writeFileSync(${JSON.stringify(join(dir, "told"))}, process.argv.at(-1));\n`,
      { mode: 0o755 },
    );
    await generateStills(
      {
        kind: "cover",
        prompt: "Add Carl.",
        alters: still,
        references: [carl],
        count: 1,
        outDir: join(dir, "out"),
        name: "a",
      },
      { codex: program, environment: { PATH: process.env.PATH, HOME: dir } },
    );
    const told = await readFile(join(dir, "told"), "utf8");
    expect(told).toContain(`(inspect them with view_image first):\n- ${still}\n- ${carl}\n`);
  });

  it("names the references to pass to the image tool", () => {
    const text = codexInstructions("the request", ["/refs/a.png"]);
    expect(text).toContain("referenced_image_paths");
    expect(text).toContain("- /refs/a.png");
    expect(text.endsWith("Image request:\nthe request")).toBe(true);
  });
});

describe("isRefusal", () => {
  // The wording OpenAI's models use when they decline an image.
  it.each([
    "I can’t generate that image because it may violate our content policies.",
    "I'm sorry, but I can't help with creating that image.",
    "I’m unable to create this image as requested.",
    "The image generation request was blocked by the safety system.",
    "I wasn't able to generate the image: the request was rejected by moderation.",
    "I cannot produce a photorealistic depiction of a real person in this scenario.",
    "This request violates the usage policy, so no image was generated.",
  ])("reads a refusal: %s", (reply) => {
    expect(isRefusal(reply)).toBe(true);
  });

  it.each(["", "IMAGE_GEN_UNAVAILABLE", "The tool returned a timeout.", "Done."])(
    "does not read a refusal into: %s",
    (reply) => {
      expect(isRefusal(reply)).toBe(false);
    },
  );
});

// A stand-in for Codex. It writes the events and files the real one does, and
// ends the way FAKE_CODEX_MODE says.
const FAKE_CODEX = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const last = args[args.indexOf("-o") + 1];
const home = process.env.FAKE_CODEX_HOME;
const mode = process.env.FAKE_CODEX_MODE;
const thread = "thread-" + process.pid;
fs.appendFileSync(path.join(home, "calls.jsonl"), JSON.stringify(args) + "\\n");
console.log("not an event");
console.log(JSON.stringify({ type: "thread.started", thread_id: thread }));
if (mode === "hang") {
  setTimeout(() => {}, 60000);
} else if (mode === "leak-environment") {
  process.stderr.write("key=" + (process.env.COMFY_CLOUD_API_KEY ?? "unset") + "\\n");
  process.exit(1);
} else if (mode === "leak-stderr") {
  process.stderr.write("the key is " + process.env.FAKE_CODEX_LEAK + "\\n");
  process.exit(1);
} else if (mode === "leak-reply-and-exit") {
  fs.writeFileSync(last, "I read " + JSON.stringify(process.env.FAKE_CODEX_LEAK) + " somewhere.\\n");
  process.exit(1);
} else if (mode === "crash") {
  process.stderr.write("stream disconnected\\n");
  process.exit(1);
} else {
  let refuse = false;
  if (mode === "one-slow") {
    // The first run to take the mark waits until the test lets it go.
    let slow = false;
    try {
      fs.mkdirSync(path.join(home, "slow"));
      slow = true;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    while (slow && !fs.existsSync(path.join(home, "go"))) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  if (mode === "refuse-one") {
    try {
      fs.mkdirSync(path.join(home, "refused"));
      refuse = true;
    } catch {}
  }
  if (refuse) {
    fs.writeFileSync(last, "I can’t generate that image because it may violate our content policies.\\n");
  } else if (mode === "leak-refusal") {
    fs.writeFileSync(last, "I can’t generate that image for " + process.env.FAKE_CODEX_LEAK + ".\\n");
  } else if (mode === "no-tool") {
    fs.writeFileSync(last, "IMAGE_GEN_UNAVAILABLE\\n");
  } else {
    const dir = path.join(home, "generated_images", thread);
    fs.mkdirSync(dir, { recursive: true });
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    fs.writeFileSync(path.join(dir, "ig_1.png"), Buffer.concat([png, Buffer.from(thread)]));
    const seen = mode === "leak-reply" ? " " + process.env.FAKE_CODEX_LEAK : "";
    fs.writeFileSync(last, "A boardroom, a giant hand." + seen + "\\n");
  }
}
`;

describe("generateStills with a stand-in codex", () => {
  const pathBefore = process.env.PATH;
  let codexHome = "";
  let outDir = "";

  beforeAll(async () => {
    const bin = await mkdtemp(join(tmpdir(), "yarpod-fake-codex-"));
    await writeFile(join(bin, "codex"), FAKE_CODEX);
    await chmod(join(bin, "codex"), 0o755);
    process.env.PATH = `${bin}${delimiter}${pathBefore ?? ""}`;
  });

  afterAll(() => {
    process.env.PATH = pathBefore;
    delete process.env.FAKE_CODEX_HOME;
    delete process.env.FAKE_CODEX_MODE;
    delete process.env.FAKE_CODEX_LEAK;
    delete process.env.COMFY_CLOUD_API_KEY;
  });

  beforeEach(async () => {
    codexHome = await mkdtemp(join(tmpdir(), "yarpod-codex-home-"));
    outDir = await mkdtemp(join(tmpdir(), "yarpod-stills-out-"));
    process.env.FAKE_CODEX_HOME = codexHome;
  });

  const request = () => ({ kind: "bumper" as const, prompt: OWNER_PROMPT, outDir, name: "hand" });

  it("makes three alternates by default, each from its own codex run", async () => {
    process.env.FAKE_CODEX_MODE = "ok";
    const alternates = await generateStills(request(), { codexHome });
    expect(alternates.map((alternate) => alternate.kind)).toEqual(["image", "image", "image"]);
    expect((await readdir(outDir)).sort()).toEqual(["hand_1.png", "hand_2.png", "hand_3.png"]);
    const threads = new Set(alternates.map((a) => (a.kind === "image" ? a.threadId : "")));
    expect(threads.size).toBe(3);
    const first = alternates[0];
    expect(first?.kind === "image" && first.reply).toBe("A boardroom, a giant hand.");
    const calls = (await readFile(join(codexHome, "calls.jsonl"), "utf8")).trim().split("\n");
    expect(calls).toHaveLength(3);
    expect(calls[0]).toContain("read-only");
    expect(calls[0]).toContain("satirical commentary");
  });

  it("reports a refusal of one alternate in Codex's words and keeps the other two", async () => {
    process.env.FAKE_CODEX_MODE = "refuse-one";
    const alternates = await generateStills(request(), { codexHome });
    const refused = alternates.filter((alternate) => alternate.kind === "refused");
    expect(refused).toEqual([
      {
        kind: "refused",
        words: "I can’t generate that image because it may violate our content policies.",
      },
    ]);
    expect(alternates.filter((alternate) => alternate.kind === "image")).toHaveLength(2);
    expect(await readdir(outDir)).toHaveLength(2);
  });

  it("reports a codex that crashes, has no image tool, or hangs as failures", async () => {
    process.env.FAKE_CODEX_MODE = "crash";
    const crashed = await generateStills({ ...request(), count: 1 }, { codexHome });
    expect(crashed).toEqual([
      { kind: "failed", error: "codex exited with 1: stream disconnected" },
    ]);
    process.env.FAKE_CODEX_MODE = "no-tool";
    const noTool = await generateStills({ ...request(), count: 1 }, { codexHome });
    expect(noTool[0]).toMatchObject({ kind: "failed", error: /no image generation tool/ });
    process.env.FAKE_CODEX_MODE = "hang";
    const hung = await generateStills({ ...request(), count: 1 }, { codexHome, deadlineMs: 300 });
    expect(hung[0]).toMatchObject({ kind: "failed", error: /passed its deadline of 0\.3 s/ });
  });

  it("tells a watcher that the runs started, then each alternate once as it ends", async () => {
    process.env.FAKE_CODEX_MODE = "refuse-one";
    const told: string[] = [];
    const settled = new Map<number, string>();
    const alternates = await generateStills(
      { ...request(), count: 5 },
      { codexHome },
      {
        started: () => told.push("started"),
        settled(index, alternate) {
          expect(settled.has(index)).toBe(false);
          settled.set(index, alternate.kind);
          told.push("settled");
        },
      },
    );
    expect(told).toEqual(["started", "settled", "settled", "settled", "settled", "settled"]);
    expect(alternates.map((alternate, index) => settled.get(index) === alternate.kind)).toEqual(
      Array.from({ length: 5 }, () => true),
    );
    expect(alternates.filter((alternate) => alternate.kind === "refused")).toHaveLength(1);
  });

  it("tells a watcher of each alternate when its own run ends, while another still runs", async () => {
    process.env.FAKE_CODEX_MODE = "one-slow";
    const settled: number[] = [];
    let twoEnded = () => {};
    const two = new Promise<void>((done) => (twoEnded = done));
    const all = generateStills(
      { ...request(), count: 3 },
      { codexHome, deadlineMs: 20_000 },
      {
        settled(index) {
          settled.push(index);
          if (settled.length === 2) twoEnded();
        },
      },
    );
    await two;
    // Two pictures are there and were told of. The third agent has not ended.
    expect(settled).toHaveLength(2);
    expect(await readdir(outDir)).toHaveLength(2);
    await writeFile(join(codexHome, "go"), "");
    const alternates = await all;
    expect(alternates.map((alternate) => alternate.kind)).toEqual(["image", "image", "image"]);
    expect(settled.toSorted((a, b) => a - b)).toEqual([0, 1, 2]);
  });

  it("tells a watcher nothing about a request it cannot run", async () => {
    const told: string[] = [];
    await expect(
      generateStills({ ...request(), count: 7 }, { codexHome }, { started: () => told.push("x") }),
    ).rejects.toThrow(/1 to 6 alternates, not 7/);
    expect(told).toEqual([]);
  });

  it("does not hand codex the Comfy key", async () => {
    process.env.COMFY_CLOUD_API_KEY = "comfy-key-9f3a71c2";
    process.env.FAKE_CODEX_MODE = "leak-environment";
    const alternates = await generateStills({ ...request(), count: 1 }, { codexHome });
    expect(alternates).toEqual([{ kind: "failed", error: "codex exited with 1: key=unset" }]);
    expect(process.env.COMFY_CLOUD_API_KEY).toBe("comfy-key-9f3a71c2");
  });

  it.each(["leak-stderr", "leak-reply-and-exit", "leak-refusal", "leak-reply"])(
    "strikes the key out of whatever codex said: %s",
    async (mode) => {
      // The key reaches the stand-in by another name, as if Codex had read it
      // from somewhere it should not.
      const key = "comfy-key-9f3a71c2";
      process.env.COMFY_CLOUD_API_KEY = key;
      process.env.FAKE_CODEX_LEAK = key;
      process.env.FAKE_CODEX_MODE = mode;
      const alternates = await generateStills({ ...request(), count: 1 }, { codexHome });
      expect(JSON.stringify(alternates)).not.toContain(key);
      expect(JSON.stringify(alternates)).toContain("<redacted>");
      const kind = { "leak-refusal": "refused", "leak-reply": "image" }[mode] ?? "failed";
      expect(alternates.map((alternate) => alternate.kind)).toEqual([kind]);
    },
  );

  it("never replaces a candidate that is already there", async () => {
    process.env.FAKE_CODEX_MODE = "ok";
    await writeFile(join(outDir, "hand_1.png"), "kept");
    const alternates = await generateStills({ ...request(), count: 1 }, { codexHome });
    expect(alternates[0]).toMatchObject({ kind: "failed", error: /EEXIST/ });
    expect(await readFile(join(outDir, "hand_1.png"), "utf8")).toBe("kept");
  });

  it("rejects a request it cannot run before any codex starts", async () => {
    await expect(generateStills({ ...request(), prompt: " " })).rejects.toThrow(/prompt is empty/);
    await expect(generateStills({ ...request(), count: 0 })).rejects.toThrow(/alternates/);
    await expect(
      generateStills({ ...request(), references: ["/no/such/reference.png"] }),
    ).rejects.toThrow(/reference image not found/);
    await expect(readFile(join(codexHome, "calls.jsonl"), "utf8")).rejects.toThrow(/ENOENT/);
  });

  it("says a reference is not found only when it is not there: another failure is told as it is", async () => {
    // A link to itself is there and cannot be read.
    const loop = join(outDir, "loop.png");
    await symlink(loop, loop);
    const asked = generateStills({ ...request(), references: [loop] });
    await expect(asked).rejects.toThrow(/ELOOP/);
    await expect(asked).rejects.not.toThrow(/reference image not found/);
  });
});

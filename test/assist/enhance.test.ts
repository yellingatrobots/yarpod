// Goal: preserve the owner's words and supply only the applicable context. Inspect real runner argv.
import { existsSync } from "node:fs";
import { mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { enhance } from "../../src/assist/index.ts";
import { main } from "../../src/assist/main.ts";
import { program } from "./program.ts";

const original = `  --Jensen, "NVIDIA" and $(no)\n\nWashington's move.  `;
const directions = "Frame the action wide.";
const codex = `fs.writeFileSync(args[args.indexOf('-o')+1], '${JSON.stringify({ text: directions })}')`;

it.each(["still", "video"] as const)(
  "loads the %s brief; Claude sees the text, not a filename",
  async (target) => {
    const args = await program(
      "claude",
      `console.log(JSON.stringify({structured_output:{text:'${directions}'}}))`,
    );
    const result = await enhance(original, target, {
      runner: "claude",
      still: "/private/still.jpg",
    });
    const system = await readFile(`src/assist/instructions/enhance-${target}.md`, "utf8");
    const { args: argv, system: sent, input } = await args.last();
    expect(sent).toBe(system);
    expect(input.endsWith(original)).toBe(true);
    expect(argv.join(" ")).not.toContain(original);
    expect(argv.join(" ")).not.toContain("/private/still.jpg");
    expect(result.text).toBe(`${original}\n\n${directions}`);
    expect(result.log).toMatchObject({ runner: "claude", prompt: { system, user: input } });
  },
);

it("attaches a starting frame as one argument to Codex for video only", async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-still-"));
  const still = join(dir.path, "a still $(no).png");
  await writeFile(still, "stand-in image");
  const args = await program("codex", codex);
  const result = await enhance(original, "video", { still, runner: "codex" });
  const argv = await args();
  const system = await readFile("src/assist/instructions/enhance-video.md", "utf8");
  expect(argv).toContain("--image");
  expect(argv[argv.indexOf("--image") + 1]).toBe(still);
  const { input } = await args.last();
  expect(input).toContain(system);
  expect(input.endsWith(original)).toBe(true);
  expect(argv.join(" ")).not.toContain(original);
  expect(result.text).toContain(directions);
  // The beats are timed over the length he chose.
  await enhance(original, "video", { still, runner: "codex", seconds: 10 });
  expect((await args.last()).input).toContain("The video lasts 10 seconds.");
  await enhance(original, "still", { still, runner: "codex" });
  expect(await args()).not.toContain("--image");
});

it("fails on a missing still or invalid vision answer without a text-only retry", async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-still-"));
  const still = join(dir.path, "frame.png");
  const args = await program(
    "codex",
    `if (args.includes('--image')) fs.writeFileSync(args[args.indexOf('-o')+1], '{"text":false}');
     else ${codex}`,
  );
  await expect(enhance(original, "video", { still })).rejects.toThrow(/ENOENT/);
  await writeFile(still, "stand-in image");
  await expect(enhance(original, "video", { still })).rejects.toThrow(/schema.*text/);
  const argv = await args();
  expect(existsSync(argv[argv.indexOf("-o") + 1]!)).toBe(false);
  expect(existsSync(argv[argv.indexOf("--output-schema") + 1]!)).toBe(false);
});

it("removes controls from model directions and refuses oversized directions", async () => {
  await program(
    "claude",
    `console.log(JSON.stringify({structured_output:{text:'Wide.\\x1b[2K\\x07'}}))`,
  );
  expect((await enhance(original, "video", { runner: "claude" })).text).toBe(
    `${original}\n\nWide.`,
  );
  await program(
    "claude",
    `console.log(JSON.stringify({structured_output:{text:'a'.repeat(5000)}}))`,
  );
  await expect(enhance(original, "video", { runner: "claude" })).rejects.toThrow(/too long/i);
});

it("rejects blank input and blank model directions", async () => {
  await program("claude", `console.log(JSON.stringify({structured_output:{text:' '}}))`);
  await expect(enhance("  ", "video", { runner: "claude" })).rejects.toThrow(/empty.*prompt/i);
  await expect(enhance(original, "still", { runner: "claude" })).rejects.toThrow(/empty.*answer/i);
});

it("the CLI needs no episode and prints just the enhanced prompt", async () => {
  const args = await program("codex", codex);
  expect(await main(["enhance", "video", original, "--runner", "codex"])).toBe(
    `${original}\n\n${directions}`,
  );
  expect(await args()).not.toContain("--image");
  await expect(main(["enhance", "other", original])).rejects.toThrow(/still\|video/);
});

// Goal: each runner executes once, enforces the schema and deadline, and keeps useful output on failure.
// Method: PATH executables record their real argv and speak each program's wire format.
import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { claude, codex, pi } from "../../src/assist/runners.ts";
import { program } from "./program.ts";

const schema = {
  type: "object",
  properties: { ok: { type: "boolean" } },
  required: ["ok"],
  additionalProperties: false,
} as const;
const request = { system: "Edit.", prompt: "$(echo no) 'one'\ntwo", schema, deadlineMs: 3000 };
const model = "provider/id:high";

it("uses Claude's structured output rather than the result text", async () => {
  const args = await program(
    "claude",
    `console.log(JSON.stringify({ result: 'ignore', structured_output: {ok: true}, modelUsage: {'actual-model': {}} }));`,
  );
  const result = await claude({ ...request, model: "fable", effort: "high" });
  expect(result.answer).toEqual({ ok: true });
  expect(result.model).toBe("actual-model");
  expect(result.elapsedMs).toBeGreaterThan(0);
  expect(await args()).toEqual([
    "-p",
    "--model",
    "fable",
    "--effort",
    "high",
    "--tools",
    "",
    "--no-session-persistence",
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(schema),
    "--system-prompt-file",
    expect.any(String),
  ]);
  expect(await args.last()).toMatchObject({ system: request.system, input: request.prompt });
  expect(existsSync((await args()).at(-1)!)).toBe(false);
});

it("passes Codex a schema file and consumes only its final answer, then removes both files", async () => {
  const args = await program(
    "codex",
    `const schema = JSON.parse(fs.readFileSync(args[args.indexOf('--output-schema')+1]));
if (schema.properties.ok.type !== 'boolean') process.exit(1);
console.error('model: example');
console.log('progress');
fs.writeFileSync(args[args.indexOf('-o')+1], '{"ok":true}');`,
  );
  const result = await codex({ ...request, model: "example" });
  expect(result.answer).toEqual({ ok: true });
  expect(result.raw).toBe('{"ok":true}');
  const argv = await args();
  expect(argv).toEqual([
    "exec",
    "-m",
    "example",
    "-s",
    "read-only",
    "--skip-git-repo-check",
    "--ephemeral",
    "--output-schema",
    expect.any(String),
    "-o",
    expect.any(String),
    "-",
  ]);
  expect((await args.last()).input).toBe(`${request.system}\n\n${request.prompt}`);
  expect(existsSync(argv[8]!)).toBe(false);
  expect(existsSync(argv[10]!)).toBe(false);
});

it("allows Codex's configured model and omits an absent schema", async () => {
  const args = await program(
    "codex",
    `console.error('model: actual'); fs.writeFileSync(args[args.indexOf('-o')+1], '42');`,
  );
  expect(await codex({ ...request, schema: undefined })).toMatchObject({
    model: "actual",
    answer: 42,
  });
  expect(await args()).not.toContain("-m");
  expect(await args()).not.toContain("--output-schema");
});

it("runs pi without tools or context and supplies its schema in the system prompt", async () => {
  const args = await program("pi", `console.log('{"ok":false}')`);
  expect((await pi({ ...request, model })).answer).toEqual({ ok: false });
  expect(await args()).toEqual([
    "--print",
    "--no-session",
    "--no-extensions",
    "--no-skills",
    "--no-prompt-templates",
    "--no-context-files",
    "--no-tools",
    "--model",
    model,
    "--system-prompt",
    expect.any(String),
  ]);
  expect(await args.last()).toMatchObject({
    input: request.prompt,
    system: `${request.system}\nReturn only JSON matching ${JSON.stringify(schema)}`,
  });
  expect(existsSync((await args()).at(-1)!)).toBe(false);
});

it("streams a transcript too large for argv without changing it", async () => {
  const calls = await program("pi", `console.log('{"ok":true}')`);
  const prompt = "off-air dialogue\n".repeat(40000);
  await pi({ ...request, model, prompt });
  const call = await calls.last();
  expect(call.args.join(" ")).not.toContain("off-air");
  expect(call.input).toBe(prompt);
});

it("bounds and strips terminal controls from model identifiers and failure output", async () => {
  await program(
    "claude",
    `console.log(JSON.stringify({structured_output:{ok:true},modelUsage:{['\\x1b[2Km'+'x'.repeat(1000)]:{}}}))`,
  );
  const result = await claude({ ...request, model, effort: "high" });
  expect(result.model).toMatch(/^mx+…$/u);
  expect(result.model.length).toBeLessThanOrEqual(512);
  await program("pi", `console.error('\\x1b[1A\\x1b[2Kno\\x07'); process.exitCode = 1;`);
  await expect(pi({ ...request, model })).rejects.toThrow(/^pi: exit 1\s+no\s*$/);
});

it("checks enum values before stripping controls, independent of the field name", async () => {
  await program("pi", `console.log(JSON.stringify('cer\\x00tain'))`);
  const choice = { type: "string", enum: ["certain", "judgment"] } as const;
  await expect(pi({ ...request, model, schema: choice })).rejects.toThrow(/schema/);
});

it("cleans prose even in a field that another schema uses as an enum", async () => {
  await program("pi", `console.log(JSON.stringify({certainty:'No\\x07'}))`);
  const result = await pi({ ...request, model, schema: undefined });
  expect(result.answer).toEqual({ certainty: "No" });
  expect(JSON.parse(result.raw)).toEqual(result.answer);
});

it("rejects wrong field types with the answer in the error", async () => {
  await program("pi", `console.log('{"ok":"not a boolean"}')`);
  await expect(pi({ ...request, model })).rejects.toThrow(/schema.*ok[\s\S]*not a boolean/);
});

it("rejects extra fields even from a schema-capable provider", async () => {
  await program(
    "codex",
    `console.log('final output'); fs.writeFileSync(args[args.indexOf('-o')+1], '{"ok":true,"extra":42}');`,
  );
  await expect(codex(request)).rejects.toThrow(/schema[\s\S]*"extra":42[\s\S]*final output/);
});

it("bounds Codex's answer file independently of its progress stream", async () => {
  await program(
    "codex",
    `fs.writeFileSync(args[args.indexOf('-o')+1], '{"ok":true}' + ' '.repeat(4 * 1024 * 1024));`,
  );
  await expect(codex(request).then((result) => result.raw.length)).rejects.toThrow(
    /answer exceeds/,
  );
});

it("never substitutes result text when Claude omits the structured answer", async () => {
  await program("claude", `console.log(JSON.stringify({ result: '{"ok":true}' }));`);
  await expect(claude({ ...request, model, effort: "high" })).rejects.toThrow(
    /missing[\s\S]*result/,
  );
});

it("rejects unsupported schema constraints before executing a program", async () => {
  await program("pi", `console.log('4')`);
  await expect(pi({ ...request, model, schema: { type: "integer", minimum: 5 } })).rejects.toThrow(
    /Unsupported schema keyword: minimum/,
  );
});

it("reports invalid JSON and stderr", async () => {
  await program("pi", `console.log('bad JSON'); console.error('last line')`);
  await expect(pi({ ...request, model })).rejects.toThrow(/bad JSON[\s\S]*last line/);
});

it("reports a nonzero exit with the last output", async () => {
  await program("claude", `console.error('out of quota'); process.exitCode = 9;`);
  await expect(claude({ ...request, model, effort: "high" })).rejects.toThrow(
    /9[\s\S]*out of quota/,
  );
});

it("stops a stuck program at its deadline with the last output", async () => {
  await program("pi", `console.error('still thinking'); setTimeout(() => {}, 10000)`);
  await expect(pi({ ...request, model, deadlineMs: 500 })).rejects.toThrow(
    /deadline[\s\S]*still thinking/,
  );
});

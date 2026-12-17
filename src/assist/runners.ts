import { execFile } from "node:child_process";
import { lstat, mkdtempDisposable, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkAnswer, checkSchema, isObject, type Schema } from "./schema.ts";
import { line, modelField, plainText } from "./text.ts";

export interface ModelRequest {
  system: string;
  prompt: string;
  schema?: Schema;
  deadlineMs: number;
}

interface Command {
  program: "claude" | "codex" | "pi";
  args: string[];
  cwd: string;
  model: string;
  output?: string;
}

// Bound progress output as well as the final answer; Codex echoes the transcript.
const maxBytes = 4 * 1024 * 1024;

function tails(...outputs: string[]): string {
  return [...new Set(outputs)].map((text) => plainText(text.slice(-2000))).join("\n");
}

function execute({ program, args, cwd }: Command, { deadlineMs, system, prompt }: ModelRequest) {
  if (!Number.isInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 2 ** 31 - 1) {
    throw new Error(`Invalid deadline: ${deadlineMs} ms`);
  }
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    let inputError: Error | undefined;
    const child = execFile(
      program,
      args,
      {
        cwd,
        timeout: deadlineMs,
        killSignal: "SIGKILL",
        maxBuffer: maxBytes,
        encoding: "utf8",
        shell: false,
      },
      (error, stdout, stderr) => {
        if (!error) {
          if (inputError) return reject(inputError);
          return resolve({ stdout, stderr });
        }
        const status = error.killed
          ? `deadline of ${deadlineMs} ms exceeded`
          : `exit ${error.code ?? error.signal}`;
        reject(new Error(`${program}: ${status}\n${tails(stdout, stderr)}`));
      },
    );
    // A program can exit before it reads the whole transcript. Report its exit
    // status and diagnostics in preference to the resulting broken pipe.
    child.stdin?.on("error", (error) => {
      inputError = error;
    });
    child.stdin?.end(program === "codex" ? `${system}\n\n${prompt}` : prompt);
  });
}

async function run<R extends ModelRequest>(command: Command, request: R) {
  if (request.schema) checkSchema(request.schema);
  const start = performance.now();
  const { stdout, stderr } = await execute(command, request);
  let raw = stdout;
  let model = command.model;
  try {
    if (command.output) {
      const file = await lstat(command.output);
      if (!file.isFile()) throw new Error("Expected a regular answer file");
      if (file.size > maxBytes) throw new Error(`Codex answer exceeds ${maxBytes} bytes`);
      raw = await readFile(command.output, "utf8");
      model = /^model:\s*(\S+)/m.exec(stderr)?.[1] ?? model;
    } else if (command.program === "claude") {
      const result: unknown = JSON.parse(stdout);
      if (!isObject(result) || result.is_error) throw new Error("Claude did not return a result");
      if (isObject(result.modelUsage)) model = Object.keys(result.modelUsage)[0] ?? model;
      const answer = request.schema ? result.structured_output : result.result;
      if (answer === undefined) throw new Error("Claude answer missing");
      raw = !request.schema && typeof answer === "string" ? answer : JSON.stringify(answer);
    }
    // Cleaning must neither repair a bad enum nor invalidate a good answer.
    const received: unknown = JSON.parse(raw);
    checkAnswer(received, request.schema);
    const cleaned = JSON.stringify(received, modelField);
    const answer: unknown = JSON.parse(cleaned);
    checkAnswer<R["schema"]>(answer, request.schema);
    return {
      answer,
      model: line(model),
      raw: cleaned,
      elapsedMs: Math.round(performance.now() - start),
    };
  } catch (error) {
    // Parser errors can quote arbitrary model text, including in an error's cause.
    throw new Error(`${command.program}: ${line(String(error))}\n${tails(raw, stdout, stderr)}`);
  }
}

async function systemFile(dir: string, system: string): Promise<string> {
  const path = join(dir, "system.md");
  await writeFile(path, system, { mode: 0o600, flag: "wx" });
  return path;
}

export async function claude<const R extends ModelRequest & { model: string; effort: string }>(
  request: R,
) {
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-claude-"));
  const args = [
    "-p",
    "--model",
    request.model,
    "--effort",
    request.effort,
    "--tools",
    "",
    "--no-session-persistence",
    "--output-format",
    "json",
  ];
  if (request.schema) args.push("--json-schema", JSON.stringify(request.schema));
  args.push("--system-prompt-file", await systemFile(dir.path, request.system));
  return await run({ program: "claude", args, cwd: dir.path, model: request.model }, request);
}

export async function codex<const R extends ModelRequest & { model?: string }>(
  request: R,
  still?: string,
) {
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-codex-"));
  const output = join(dir.path, "answer.json");
  const args = ["exec"];
  if (request.model) args.push("-m", request.model);
  args.push("-s", "read-only", "--skip-git-repo-check", "--ephemeral");
  if (still !== undefined) {
    const image = resolve(still);
    if (!(await stat(image)).isFile()) throw new Error(`Not a still file: ${image}`);
    args.push("--image", image);
  }
  if (request.schema) {
    const path = join(dir.path, "schema.json");
    await writeFile(path, JSON.stringify(request.schema));
    args.push("--output-schema", path);
  }
  args.push("-o", output, "-");
  return await run(
    { program: "codex", args, cwd: dir.path, output, model: request.model ?? "codex-default" },
    request,
  );
}

export async function pi<const R extends ModelRequest & { model: string }>(request: R) {
  await using dir = await mkdtempDisposable(join(tmpdir(), "yarpod-pi-"));
  const system = request.schema
    ? `${request.system}\nReturn only JSON matching ${JSON.stringify(request.schema)}`
    : request.system;
  const args = [
    "--print",
    "--no-session",
    "--no-extensions",
    "--no-skills",
    "--no-prompt-templates",
    "--no-context-files",
    "--no-tools",
    "--model",
    request.model,
    "--system-prompt",
    await systemFile(dir.path, system),
  ];
  return await run({ program: "pi", args, cwd: dir.path, model: request.model }, request);
}

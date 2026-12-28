/**
 * The Comfy Cloud client: upload a still, submit a graph, ask how the job is
 * doing, fetch its output, cancel it. Every request has a deadline. The key
 * is never printed, logged or written. It is struck out of everything that
 * leaves this file: a response's text before it is cut or quoted, its values
 * after they are decoded, and the message of every error.
 */
import { readFile, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { assert } from "../core/assert.ts";
import type { Graph } from "./catalogue.ts";
import { messageOf, redactorOf, redactValue } from "./redact.ts";

const BASE_URL = "https://cloud.comfy.org";
/** The name the key goes by in the environment and in the secrets file. */
export const KEY_NAME = "COMFY_CLOUD_API_KEY";

const IMAGE_TYPES: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

/**
 * Comfy answered with a clear no. From `submit` it means that nothing was
 * taken, nothing ran and nothing was billed.
 */
export class ComfyRejection extends Error {
  readonly status: number;
  readonly body: string;
  constructor(status: number, body: string) {
    super(`Comfy Cloud HTTP ${status}: ${body.slice(0, 500)}`);
    this.status = status;
    this.body = body;
  }
}

/** A file a job produced, as Comfy names it. */
export interface ComfyFile {
  readonly filename: string;
  readonly subfolder: string;
  readonly type: string;
}

export type ComfyJobState = "running" | "succeeded" | "failed";

/** What video generation needs of Comfy; a stand-in in tests. */
export interface ComfyClient {
  /** Upload a still; returns the name a graph refers to it by. */
  upload(file: string): Promise<string>;
  /**
   * Submit a graph; returns the job's id. A ComfyRejection when Comfy clearly
   * turned it down. Any other error leaves open whether a job was started.
   */
  submit(graph: Graph): Promise<string>;
  status(jobId: string): Promise<{ state: ComfyJobState; message: string }>;
  /** Why a failed job failed, in the provider's words; null when Comfy has none. */
  errorOf(jobId: string): Promise<string | null>;
  /** The files a finished job's save node produced. */
  outputsOf(jobId: string, saveNode: string): Promise<ComfyFile[]>;
  /** Write an output to `target`, which must not exist. */
  download(file: ComfyFile, target: string): Promise<void>;
  /** Tell a job to stop. Resolves only when Comfy said it took the request. */
  cancel(jobId: string): Promise<void>;
  /** What the account can still spend, in US cents: of its plan and of what was bought. */
  balanceCents(): Promise<number>;
}

/** The key's value in dotenv text, or null when the text does not set it. */
export function keyFromDotenv(text: string): string | null {
  for (const raw of text.split("\n")) {
    let line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trimStart();
    const at = line.indexOf("=");
    if (at < 0 || line.slice(0, at).trim() !== KEY_NAME) continue;
    let value = line.slice(at + 1).trim();
    const quote = value[0];
    if (value.length >= 2 && (quote === '"' || quote === "'") && value.at(-1) === quote) {
      value = value.slice(1, -1);
    }
    if (value !== "") return value;
  }
  return null;
}

/**
 * The key when this machine has one, for striking it out of text that never
 * went near Comfy; null when there is none. A key that cannot be read here
 * cannot be read by a child of this process either, so there is nothing to
 * strike.
 */
export async function apiKeyIfAny(
  environment: NodeJS.ProcessEnv = process.env,
): Promise<string | null> {
  try {
    return await loadApiKey(environment);
  } catch {
    return null;
  }
}

/** The key from the environment, or from the secrets file sops-nix writes. */
export async function loadApiKey(environment: NodeJS.ProcessEnv = process.env): Promise<string> {
  const direct = environment[KEY_NAME];
  if (direct !== undefined && direct !== "") return direct;
  const config = environment.XDG_CONFIG_HOME;
  if (config === undefined || config === "") {
    throw new Error(`${KEY_NAME} is not set and XDG_CONFIG_HOME is unavailable`);
  }
  const path = join(config, "sops-nix", "secrets", "comfy.env");
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new Error(`${KEY_NAME} is not set and ${path} cannot be read: ${why}`, { cause: error });
  }
  const key = keyFromDotenv(text);
  if (key === null) throw new Error(`${KEY_NAME} is missing from ${path}`);
  return key;
}

/**
 * The answers to a submission that say the request itself was turned down.
 * Any other status, 408 and 409 among them, can come from something between
 * here and Comfy, or after the job was taken.
 */
const SUBMIT_REFUSALS = new Set([400, 401, 402, 403, 404, 405, 413, 415, 422, 429]);
/** How much of a response an error quotes. */
const QUOTE_CHARS = 500;

const STATES_SUCCEEDED = new Set(["success", "completed"]);
const STATES_FAILED = new Set(["error", "failed", "non_retryable_error", "lost", "cancelled"]);

type Fields = Readonly<Record<string, unknown>>;

function fieldsOf(value: unknown): Fields {
  return typeof value === "object" && value !== null ? (value as Fields) : {};
}

interface RequestOptions {
  readonly body?: BodyInit;
  readonly headers?: Readonly<Record<string, string>>;
  readonly deadlineMs?: number;
}

/** A client for the account this key belongs to. `fetcher` is the network; a stand-in in tests. */
export function makeComfyClient(apiKey: string, fetcher: typeof fetch = fetch): ComfyClient {
  assert(apiKey !== "", "the Comfy key is not empty");
  const redact = redactorOf(apiKey);

  /**
   * Every method runs inside this, so no error leaves with the key in it,
   * whoever wrote its message. The error thrown on is a new one: the first
   * and its cause are not passed along.
   */
  async function guarded<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof ComfyRejection) {
        throw new ComfyRejection(error.status, redact(error.body));
      }
      throw new Error(redact(messageOf(error)));
    }
  }

  // Redirects are never followed with the key attached: it would be sent on
  // to the storage host.
  async function request(method: string, path: string, options: RequestOptions = {}) {
    const deadlineMs = options.deadlineMs ?? 60_000;
    try {
      return await fetcher(`${BASE_URL}${path}`, {
        method,
        body: options.body,
        headers: { "X-API-Key": apiKey, ...options.headers },
        redirect: "manual",
        signal: AbortSignal.timeout(deadlineMs),
      });
    } catch (error) {
      const why = redact(messageOf(error));
      throw new Error(
        `${method} ${path} got no answer within ${deadlineMs / 1000} s or failed: ${why}`,
      );
    }
  }

  /**
   * The answer as decoded JSON. The key is struck out of the text before any
   * of it is quoted, and out of the values after they are decoded, where an
   * escape in the text has become the key again.
   */
  async function json(method: string, path: string, options?: RequestOptions): Promise<Fields> {
    const response = await request(method, path, options);
    const text = await response.text();
    const quote = redact(text).slice(0, QUOTE_CHARS);
    if (response.status >= 400 && response.status < 500) {
      throw new ComfyRejection(response.status, redact(text));
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`${method} ${path} answered HTTP ${response.status}: ${quote}`);
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(text);
    } catch {
      throw new Error(
        `${method} ${path} answered HTTP ${response.status} with a body that is not JSON: ${quote}`,
      );
    }
    return fieldsOf(redactValue(decoded, redact));
  }

  const post = (path: string, payload: unknown) =>
    json("POST", path, {
      body: JSON.stringify(payload),
      headers: { "Content-Type": "application/json" },
    });

  const jobOf = (jobId: string) => json("GET", `/api/jobs/${encodeURIComponent(jobId)}`);

  async function submit(graph: Graph): Promise<string> {
    let answer: Fields;
    try {
      answer = await post("/api/prompt", {
        prompt: graph,
        extra_data: { api_key_comfy_org: apiKey },
      });
    } catch (error) {
      if (!(error instanceof ComfyRejection) || SUBMIT_REFUSALS.has(error.status)) throw error;
      throw new Error(
        `POST /api/prompt answered HTTP ${error.status}, which does not say that nothing ` +
          `was submitted: ${error.body.slice(0, QUOTE_CHARS)}`,
      );
    }
    if (typeof answer.prompt_id !== "string" || answer.prompt_id === "") {
      throw new Error(
        "POST /api/prompt was answered as a success but with no prompt_id: " +
          JSON.stringify(answer).slice(0, QUOTE_CHARS),
      );
    }
    return answer.prompt_id;
  }

  return {
    upload: (file) =>
      guarded(async () => {
        const type = IMAGE_TYPES[extname(file).toLowerCase()];
        if (type === undefined) throw new Error(`a still is a png, jpg or webp: ${file}`);
        const form = new FormData();
        form.set("image", new Blob([await readFile(file)], { type }), basename(file));
        form.set("type", "input");
        form.set("overwrite", "true");
        const answer = await json("POST", "/api/upload/image", { body: form, deadlineMs: 120_000 });
        if (typeof answer.name !== "string" || answer.name === "") {
          throw new Error("the upload's answer has no file name");
        }
        return answer.name;
      }),

    submit: (graph) => guarded(() => submit(graph)),

    status: (jobId) =>
      guarded(async () => {
        const answer = await json("GET", `/api/job/${encodeURIComponent(jobId)}/status`);
        const status = String(answer.status);
        const message = typeof answer.error_message === "string" ? answer.error_message : status;
        if (STATES_SUCCEEDED.has(status)) return { state: "succeeded", message };
        if (STATES_FAILED.has(status)) return { state: "failed", message };
        return { state: "running", message };
      }),

    errorOf: (jobId) =>
      guarded(async () => {
        const message = fieldsOf((await jobOf(jobId)).execution_error).exception_message;
        return typeof message === "string" && message !== "" ? message : null;
      }),

    outputsOf: (jobId, saveNode) =>
      guarded(async () => {
        const outputs = fieldsOf(fieldsOf((await jobOf(jobId)).outputs)[saveNode]);
        const files: ComfyFile[] = [];
        for (const entry of Object.values(outputs).flat()) {
          const file = fieldsOf(entry);
          if (typeof file.filename !== "string") continue;
          files.push({
            filename: file.filename,
            subfolder: typeof file.subfolder === "string" ? file.subfolder : "",
            type: typeof file.type === "string" ? file.type : "output",
          });
        }
        return files;
      }),

    download: (file, target) =>
      guarded(async () => {
        const query = new URLSearchParams({ ...file });
        const redirect = await request("GET", `/api/view?${query.toString()}`);
        const signed = redirect.headers.get("location");
        if (![301, 302, 303, 307, 308].includes(redirect.status) || signed === null) {
          throw new Error(`expected a redirect to the output, got HTTP ${redirect.status}`);
        }
        const response = await fetcher(signed, { signal: AbortSignal.timeout(300_000) });
        if (!response.ok) {
          throw new Error(`downloading the output failed with HTTP ${response.status}`);
        }
        // A clip of 8 or 12 seconds is a few megabytes: it fits in memory.
        await writeFile(target, Buffer.from(await response.arrayBuffer()), { flag: "wx" });
      }),

    cancel: (jobId) =>
      guarded(async () => {
        await post("/api/queue", { delete: [jobId] });
      }),

    // Not in Comfy's published API: it is what its own pages read (seen on 2026-12-28).
    balanceCents: () =>
      guarded(async () => {
        const answer = await json("GET", "/api/billing/balance", { deadlineMs: 15_000 });
        const { effective_balance_cents: cents, currency } = answer;
        if (typeof cents !== "number" || !Number.isFinite(cents) || currency !== "usd") {
          throw new Error("Comfy's answer does not say what the balance is in US cents");
        }
        return cents;
      }),
  };
}

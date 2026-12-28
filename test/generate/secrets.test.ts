// Goal: the Comfy key never leaves the module, however a response carries it:
// plain, escaped as JSON, escaped twice inside a nested document, in any field,
// with any status, or in the network's own error.
// Method: generated keys and generated embeddings, served by a stand-in
// network to every method of the real client. What comes back or is thrown is
// decoded the way a reader of JSON would, level by level, and searched for
// the key; the search knows nothing of how the client strikes it out.
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { beforeAll, describe, expect, it } from "vitest";
import { ComfyRejection, makeComfyClient } from "../../src/generate/comfy.ts";
import type { ComfyClient } from "../../src/generate/comfy.ts";

const KEY_CHARS = 'abcdefXYZ0123456789-_.+/=:"\\ é'.split("");
const key = fc.string({ unit: fc.constantFrom(...KEY_CHARS), minLength: 12, maxLength: 40 });

/** How one character of the key is written inside a JSON string. */
type Form = "plain" | "unicode" | "UNICODE";

function written(char: string, form: Form): string {
  if (form === "plain") return JSON.stringify(char).slice(1, -1);
  const hex = char.charCodeAt(0).toString(16).padStart(4, "0");
  return `\\u${form === "unicode" ? hex : hex.toUpperCase()}`;
}

interface Embedding {
  /** One per character of the key, used in turn and again from the start. */
  readonly forms: readonly Form[];
  /** How many more times the text is escaped: a JSON document inside a string. */
  readonly depth: number;
  readonly status: number;
  /** Whether the body is JSON with the key in every field, or bare text. */
  readonly shape: "json" | "text";
}

const embedding: fc.Arbitrary<Embedding> = fc.record({
  forms: fc.array(fc.constantFrom<Form>("plain", "unicode", "UNICODE"), { minLength: 1 }),
  depth: fc.integer({ min: 0, max: 2 }),
  status: fc.constantFrom(200, 202, 302, 400, 401, 409, 500, 502),
  shape: fc.constantFrom<"json" | "text">("json", "text"),
});

/** The key as the content of a JSON string, escaped as the embedding says. */
function embedded(secret: string, how: Embedding): string {
  // One UTF-16 unit at a time, as JSON escapes them.
  let text = Array.from({ length: secret.length }, (_, at) =>
    written(secret.charAt(at), how.forms[at % how.forms.length] ?? "plain"),
  ).join("");
  for (let level = 0; level < how.depth; level += 1) text = JSON.stringify(text).slice(1, -1);
  return text;
}

function bodyOf(secret: string, how: Embedding): string {
  const text = embedded(secret, how);
  if (how.shape === "text") return `upstream said: token ${text} is invalid`;
  const said = `"invalid token ${text}"`;
  return (
    `{"name":${said},"prompt_id":${said},"status":${said},"error_message":${said},` +
    `"error":{"message":${said},"${text}":1},"execution_error":{"exception_message":${said}},` +
    `"outputs":{"9":{"images":[{"filename":${said},"subfolder":${said},"type":${said}}]}}}`
  );
}

/** One level of JSON string decoding, wherever an escape appears. */
function decodedOnce(text: string): string {
  return text.replaceAll(/\\(u[0-9a-fA-F]{4}|["\\/])/g, (_all, escape: string) =>
    escape.length === 1 ? escape : String.fromCharCode(Number.parseInt(escape.slice(1), 16)),
  );
}

function carries(text: string, secret: string): boolean {
  let level = text;
  for (let depth = 0; depth < 5; depth += 1) {
    if (level.includes(secret)) return true;
    level = decodedOnce(level);
  }
  return false;
}

/** Every string reachable from a value: its own, its keys, an error's fields and cause. */
function stringsOf(value: unknown, seen = new Set<unknown>()): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null || seen.has(value)) return [];
  seen.add(value);
  const strings: string[] = [];
  for (const name of Object.getOwnPropertyNames(value)) {
    strings.push(name, ...stringsOf((value as Record<string, unknown>)[name], seen));
  }
  return strings;
}

let still = "";
let scratch = "";

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "yarpod-secrets-"));
  still = join(scratch, "still.png");
  await writeFile(still, "png");
});

/** Everything every method of the client lets out, returned or thrown. */
async function allThatLeaves(client: ComfyClient): Promise<string[]> {
  const file = { filename: "a.mp4", subfolder: "video", type: "output" };
  const calls: (() => Promise<unknown>)[] = [
    () => client.upload(still),
    () => client.submit({}),
    () => client.status("job-1"),
    () => client.errorOf("job-1"),
    () => client.outputsOf("job-1", "9"),
    () => client.download(file, join(scratch, "never-written.mp4")),
    () => client.cancel("job-1"),
    () => client.balanceCents(),
  ];
  const left: string[] = [];
  for (const call of calls) {
    left.push(...stringsOf(await call().catch((error: unknown) => error)));
  }
  return left;
}

describe("the Comfy key", () => {
  it("is found by this test's search when nothing strikes it out", () => {
    const how: Embedding = { forms: ["unicode"], depth: 2, status: 200, shape: "json" };
    expect(carries(bodyOf("abc-123/x", how), "abc-123/x")).toBe(true);
    expect(carries(JSON.stringify("abc\\u002d123"), "abc-123")).toBe(true);
    expect(carries("abc-<redacted>", "abc-123")).toBe(false);
  });

  it("does not survive as an escape that decoding restores", async () => {
    // The review's case: redacting the text, then decoding it.
    const network: typeof fetch = async () =>
      new Response('{"execution_error":{"exception_message":"invalid token abc\\u002d123"}}');
    const words = await makeComfyClient("abc-123", network).errorOf("job-1");
    expect(words).toBe("invalid token <redacted>");
  });

  test.prop([key, embedding], { numRuns: 300 })(
    "is in nothing a response lets out of the client, however it is embedded",
    async (secret, how) => {
      const network: typeof fetch = async () =>
        new Response(how.status === 302 ? null : bodyOf(secret, how), {
          status: how.status,
          headers: how.status === 302 ? { location: `https://storage/${secret}` } : {},
        });
      const left = await allThatLeaves(makeComfyClient(secret, network));
      expect(left.length).toBeGreaterThan(0);
      for (const text of left) expect(carries(text, secret), text).toBe(false);
    },
  );

  test.prop([key, embedding])(
    "is in nothing the network's own failure lets out",
    async (secret, how) => {
      const network: typeof fetch = async () => {
        throw new Error(`connect failed: ${bodyOf(secret, how)}`, {
          cause: new Error(`header X-API-Key: ${secret}`),
        });
      };
      const left = await allThatLeaves(makeComfyClient(secret, network));
      for (const text of left) expect(carries(text, secret), text).toBe(false);
    },
  );

  it("is still a ComfyRejection when it was struck out of a refusal", async () => {
    const network: typeof fetch = async () =>
      new Response('{"error":"bad key k\\u0065y-1234"}', { status: 401 });
    const error: unknown = await makeComfyClient("key-1234", network)
      .submit({})
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ComfyRejection);
    expect(error instanceof ComfyRejection && error.body).toBe('{"error":"bad key <redacted>"}');
  });

  it("is struck out before a long answer is cut, so no part of it is quoted", async () => {
    // An error quotes 500 characters; the key starts at the 495th.
    const secret = "key-0123456789abcdef";
    const network: typeof fetch = async () =>
      new Response(`${"x".repeat(494)}${secret} is not valid`, { status: 503 });
    const error: unknown = await makeComfyClient(secret, network)
      .status("job-1")
      .catch((caught: unknown) => caught);
    expect(error instanceof Error && error.message).toMatch(/x{494}<redac$/);
  });

  it("refuses a key that the mark left in its place would spell out", () => {
    expect(() => makeComfyClient("redacted")).toThrow(/too short/);
  });
});

describe("what is left in the account", () => {
  const answering = (body: object, status = 200) =>
    makeComfyClient("abc-1234", (async (url: string, options: RequestInit) => {
      expect([String(url), options.method]).toEqual([
        "https://cloud.comfy.org/api/billing/balance",
        "GET",
      ]);
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch).balanceCents();

  it("is what can be spent, of the plan and of what was bought", async () => {
    const body = {
      effective_balance_cents: 1037.95,
      prepaid_balance_cents: 918.1,
      currency: "usd",
    };
    expect(await answering(body)).toBe(1037.95);
  });

  it("is an error when Comfy does not say it, and never a guess", async () => {
    await expect(answering({ currency: "usd" })).rejects.toThrow(/does not say/);
    await expect(answering({ effective_balance_cents: 5, currency: "eur" })).rejects.toThrow(
      /does not say/,
    );
    await expect(answering({ error: "no" }, 401)).rejects.toThrow(/HTTP 401/);
  });
});

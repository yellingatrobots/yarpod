// The old editor ignores Range. Compare whole-body streaming and time to
// first byte against it, and compare selected bytes to the same sparse file.
import { deepStrictEqual, ok } from "node:assert/strict";
import { once } from "node:events";
import { open, readFile, readdir, readlink } from "node:fs/promises";
import { Agent, get, type IncomingMessage } from "node:http";
import { connect } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { segment } from "../../test/server/helpers.ts";
import { pair, startEditor } from "./server-pair.ts";

const size = 2 ** 31;
const block = 131075;
const offsets = [0, size / 2 - 7, size - block];
const marks = offsets.map((_, n) =>
  Buffer.from(Array.from({ length: block }, (_, b) => 1 + ((b + 17 * n) % 255))),
);
const { dirs, env } = await pair();
const apps: Awaited<ReturnType<typeof startEditor>>[] = [];
const paths = dirs.map((d) => join(d, "yarpod", "two GiB.mp4"));
const agent = new Agent({ keepAlive: true, maxSockets: 1 });
const clients = new Set<IncomingMessage>();
function request(
  i: number,
  range?: string,
  reuse = false,
  route = `api/file?path=${encodeURIComponent(paths[i]!)}`,
) {
  return new Promise<IncomingMessage>((resolve, reject) => {
    get(
      apps[i]!.url + route,
      {
        headers: range ? { Range: range } : {},
        agent: reuse ? agent : undefined,
        signal: AbortSignal.timeout(60000),
      },
      (res) => {
        clients.add(res);
        res.once("close", () => clients.delete(res));
        resolve(res);
      },
    ).on("error", reject);
  });
}
async function read(res: IncomingMessage) {
  const parts: Buffer[] = [];
  for await (const part of res) parts.push(part);
  return Buffer.concat(parts);
}
async function until(label: string, f: () => Promise<boolean>) {
  const end = Date.now() + 3000;
  do {
    if (await f()) return;
    await delay(10);
  } while (Date.now() < end);
  throw Error(`timeout: ${label}`);
}
async function first(res: IncomingMessage) {
  res.pause();
  if (!res.readableLength) await once(res, "readable", { signal: AbortSignal.timeout(3000) });
  const bytes = res.read(1);
  ok(bytes && bytes.length === 1);
  return bytes[0];
}
async function fileCount(pid: number) {
  const fd = `/proc/${pid}/fd`;
  const files = await Promise.all(
    (await readdir(fd)).map(async (name) => {
      try {
        return await readlink(join(fd, name));
      } catch (e) {
        if (e instanceof Error && "code" in e && e.code === "ENOENT") return null;
        throw e;
      }
    }),
  );
  return files.filter((p) => p === paths[1]).length;
}
async function pipeline() {
  const url = new URL(apps[1]!.url);
  const socket = connect(Number(url.port), url.hostname);
  socket.setTimeout(3000, () => socket.destroy(Error("pipelined requests stalled")));
  const route = `GET /api/file?path=${encodeURIComponent(paths[1]!)} HTTP/1.1\r\nHost: ${url.host}\r\n`;
  socket.write(
    `${route}Range: bytes=0-2\r\n\r\n${route}Range: bytes=-2\r\nConnection: close\r\n\r\n`,
  );
  const parts: Buffer[] = [];
  for await (const p of socket) parts.push(p);
  let body = Buffer.concat(parts);
  for (const [i, expected] of [marks[0]!.subarray(0, 3), marks[2]!.subarray(-2)].entries()) {
    const at = body.indexOf("\r\n\r\n");
    ok(at > 0);
    const header = body.toString("ascii", 0, at);
    ok(header.startsWith("HTTP/1.1 206 "));
    deepStrictEqual(/connection: close/i.test(header), i === 1);
    deepStrictEqual(body.subarray(at + 4, at + 4 + expected.length), expected);
    body = body.subarray(at + 4 + expected.length);
  }
  deepStrictEqual(body.length, 0);
}
try {
  for (const i of [0, 1]) {
    apps.push(await startEditor(i, dirs[i]!, env));
    const f = await open(paths[i]!, "wx");
    try {
      await f.truncate(size);
      for (const [n, off] of offsets.entries()) await f.write(marks[n]!, 0, block, off);
    } finally {
      await f.close();
    }
  }
  const app = apps[1]!;
  const times: number[][] = [[], []];
  for (let n = 0; n < 11; n++)
    for (const i of [0, 1]) {
      const start = performance.now();
      const res = await request(i);
      const b = await first(res);
      times[i]!.push(performance.now() - start);
      deepStrictEqual(res.statusCode, 200);
      deepStrictEqual(res.headers["content-length"], String(size));
      deepStrictEqual(b, marks[0]![0]);
      res.destroy();
    }
  const med = times.map((ts) => ts.sort((a, b) => a - b)[5]!);
  console.log(
    "first body byte ms, median of 11 alternating GETs: Node",
    med[0]!.toFixed(3),
    "Blood",
    med[1]!.toFixed(3),
  );
  ok(med[1]! <= med[0]!, "Blood first byte slower than Node");
  let port: number | undefined;
  for (const [n, start] of offsets.entries()) {
    const end = start + block - 1;
    for (const range of n === 2
      ? [`bytes=${start}-`, `bytes=-${block}`, `bytes=${start}-${size + 15}`]
      : [`bytes=${start}-${end}`]) {
      const res = await request(1, range, true);
      deepStrictEqual(res.statusCode, 206);
      port ??= res.socket.localPort;
      deepStrictEqual(res.socket.localPort, port);
      deepStrictEqual(res.headers["content-length"], String(block));
      deepStrictEqual(res.headers["content-range"], `bytes ${start}-${end}/${size}`);
      deepStrictEqual(res.headers["accept-ranges"], "bytes");
      deepStrictEqual(await read(res), marks[n]);
    }
  }
  const invalid = await request(1, `bytes=${size}-`, true);
  deepStrictEqual(invalid.statusCode, 416);
  deepStrictEqual(invalid.headers["content-range"], `bytes */${size}`);
  deepStrictEqual((await read(invalid)).length, 0);
  const state = await request(1, undefined, true, "api/state");
  deepStrictEqual(state.socket.localPort, port);
  deepStrictEqual(JSON.parse((await read(state)).toString()).revision, 0);
  await pipeline();
  const streams = await Promise.all(
    Array.from({ length: 20 }, async () => {
      const stream = await request(1, undefined, false, "api/events");
      deepStrictEqual(stream.statusCode, 200);
      let buffer = "";
      stream.on("data", (part) => {
        buffer += part.toString().replaceAll("\r", "");
      });
      return async (revision: number) => {
        await until(`event ${revision}`, async () => buffer.includes("\n\n"));
        const end = buffer.indexOf("\n\n");
        deepStrictEqual(JSON.parse(buffer.slice(0, end).replace(/^data: */, "")), {
          type: "state",
          revision,
        });
        buffer = buffer.slice(end + 2);
      };
    }),
  );
  await Promise.all(streams.map((s) => s(0)));
  const readers = await Promise.all(
    Array.from({ length: 20 }, async (_, n) => {
      const res = await request(1, n % 2 ? `bytes=${offsets[1]}-` : undefined);
      deepStrictEqual(await first(res), marks[n % 2]![0]);
      return res;
    }),
  );
  deepStrictEqual(await fileCount(app.pid), 20);
  const gone = readers.pop()!;
  for (let n = 0; n < 128; n++) {
    if (!gone.readableLength) await once(gone, "readable", { signal: AbortSignal.timeout(3000) });
    ok(gone.read() !== null);
  }
  gone.destroy();
  await until("abandoned reader", async () => (await fileCount(app.pid)) === 19);
  await app.api("decisions", {
    revision: 0,
    ops: [{ op: "put", decision: segment("live", 50, "Live") }],
  });
  await Promise.all(streams.map((s) => s(1)));
  // Drain a complete 2 GiB body with the other readers still paused. Check
  // every byte, including the holes, without putting the file in the judge.
  let at = 1;
  const zero = Buffer.alloc(1048576);
  for await (const chunk of readers.shift()!) {
    const end = at + chunk.length;
    ok(end <= size);
    let pos = at;
    while (pos < end) {
      const n = offsets.findIndex((o) => o + block > pos);
      const start = offsets[n]!;
      const count = Math.min(
        end - pos,
        pos < start ? Math.min(start - pos, zero.length) : start + block - pos,
      );
      const expected =
        pos < start
          ? zero.subarray(0, count)
          : marks[n]!.subarray(pos - start, pos - start + count);
      ok(chunk.subarray(pos - at, pos - at + count).equals(expected), `stream mismatch at ${pos}`);
      pos += count;
    }
    at = end;
  }
  deepStrictEqual(at, size);
  for (const r of readers) r.destroy();
  await until("media descriptors released", async () => (await fileCount(app.pid)) === 0);
  deepStrictEqual((await app.api("state")).revision, 1);
  const status = await readFile(`/proc/${app.pid}/status`, "utf8");
  const bytes = Number(/^VmHWM:\s+(\d+) kB/m.exec(status)?.[1]) * 1024;
  ok(bytes > 0 && bytes < 200_000_000, `peak RSS ${bytes} bytes`);
  console.log(
    `server-large: 2 GiB, ranges, keep-alive, pipeline, 20 readers + 20 SSE, disconnect passed; peak RSS ${(bytes / 1e6).toFixed(2)} MB`,
  );
} finally {
  for (const c of clients) c.destroy();
  agent.destroy();
  await Promise.all(apps.map((a) => a.close()));
}

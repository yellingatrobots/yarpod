// A preview must not occupy the whole server while the browser is paused.
// A sparse tail altered after the first bytes distinguish streaming from a
// read of the whole file. Replacing the path must not switch an open stream.
import { deepStrictEqual, ok } from "node:assert/strict";
import { open, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pair, startEditor } from "./server-pair.ts";

const { dirs, env } = await pair();
const length = 32 * 1024 * 1024 + 17;
const tail = Buffer.from("the very last frame");
const first = Buffer.from("first frame");
const expected = Buffer.alloc(length);
first.copy(expected);
tail.copy(expected, length - tail.length);

async function exercise(i: number) {
  const dir = dirs[i]!;
  const app = await startEditor(i, dir, env);
  try {
    const path = join(dir, "yarpod", "a long preview.mp4");
    const url = `${app.url}api/file?path=${encodeURIComponent(path)}`;
    const fetchFile = () => fetch(url, { signal: AbortSignal.timeout(15000) });
    const first32 = async (size: number, bytes: Buffer) => {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(15000),
        headers: { Range: "bytes=0-31" },
      });
      // Range used to be ignored. Still check Node's complete body as well
      // as every byte in the selected response, including short files.
      deepStrictEqual(res.status, i === 0 ? 200 : size ? 206 : 416);
      deepStrictEqual(
        res.headers.get("content-range"),
        i === 0 ? null : size ? `bytes 0-${Math.min(size, 32) - 1}/${size}` : "bytes */0",
      );
      deepStrictEqual(
        Buffer.from(await res.arrayBuffer()),
        i === 0 ? bytes : bytes.subarray(0, 32),
      );
    };
    const file = await open(path, "wx");
    const replies = [];
    try {
      await file.write(first);
      await file.truncate(length);
      for (let n = 0; n < 3; n++) {
        const abandoned = await fetchFile();
        deepStrictEqual(abandoned.status, 200);
        await abandoned.body!.cancel();
      }
      const response = await fetchFile();
      const reader = response.body!.getReader();
      const beginning = await reader.read();
      ok(!beginning.done && beginning.value.length > 0);
      replies.push([
        response.status,
        ...["content-type", "cache-control", "content-length", "content-range"].map((name) =>
          response.headers.get(name),
        ),
      ]);
      deepStrictEqual(response.headers.get("content-length"), String(length));
      // A slow reader and another client can coexist. Neither a rename nor
      // a short, newly created file at the old name changes this response.
      deepStrictEqual((await app.api("state")).revision, 0);
      await rename(path, path + ".open");
      await writeFile(path, "new file");
      const replacement = await fetchFile();
      deepStrictEqual(await replacement.text(), "new file");
      await file.write(tail, 0, tail.length, length - tail.length);
      const chunks = [beginning.value];
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        chunks.push(part.value);
      }
      const body = Buffer.concat(chunks);
      deepStrictEqual(body.length, length);
      deepStrictEqual(
        body.subarray(-tail.length),
        tail,
        "read the tail before the browser requested it",
      );
      ok(body.equals(expected), "stream lost, repeated or changed bytes");
      await rename(path + ".open", path);
      await first32(length, expected);
    } finally {
      await file.close();
    }
    for (const size of [0, 1, 65535, 65536, 65537, 131072]) {
      const bytes = Buffer.from(Array.from({ length: size }, (_, j) => j % 251));
      await writeFile(path, bytes);
      await first32(size, bytes);
      const response = await fetchFile();
      deepStrictEqual(Buffer.from(await response.arrayBuffer()), bytes);
      replies.push([response.status, response.headers.get("content-length")]);
    }
    return replies;
  } finally {
    await app.close();
  }
}
const reference = await exercise(0);
deepStrictEqual(await exercise(1), reference);
console.log(
  "server-media: 32 MiB slow stream, concurrent state, replaced path, three disconnects and six file boundaries passed",
);

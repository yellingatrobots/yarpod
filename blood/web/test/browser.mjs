// The demo in a real browser: node test/browser.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const types = { js: "text/javascript", html: "text/html", wasm: "application/wasm" };
const server = createServer((q, r) => {
  try {
    const p = q.url === "/" ? "/demo/index.html" : q.url;
    r.setHeader("content-type", types[p.split(".").pop()] ?? "text/plain");
    r.end(readFileSync(join(import.meta.dirname, "..", p)));
  } catch {
    r.statusCode = 404;
    r.end();
  }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const chrome = spawn(
  process.env.CHROME_BIN ?? "chromium",
  [
    "--headless=new",
    "--no-sandbox",
    "--remote-debugging-port=0",
    `--user-data-dir=${mkdtempSync(join(tmpdir(), "bw-"))}`,
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe"] },
);
const ws = await new Promise((r) => {
  let s = "";
  chrome.stderr.on("data", (d) => {
    s += d;
    const m = /ws:\/\/\S+/.exec(s);
    if (m) r(m[0]);
  });
});
const port = new URL(ws).port;
const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(
  (t) => t.type === "page",
);
const c = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (c.onopen = r));
let n = 0;
const waiting = new Map();
const errors = [];
c.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) waiting.get(m.id)(m);
  if (m.method === "Runtime.exceptionThrown")
    errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
};
const call = (method, params = {}) =>
  new Promise((r) => {
    waiting.set(++n, r);
    c.send(JSON.stringify({ id: n, method, params }));
  });
const js = async (expression) => {
  const { result } = await call("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
  return result.result.value;
};
const until = async (e) => {
  for (let i = 0; i < 100; i++) {
    if (await js(e)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`never: ${e}\n${errors.join("\n")}\n${await js("document.body.innerHTML")}`);
};
try {
  await call("Runtime.enable");
  await call("Page.enable");
  await call("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  await until("document.body.dataset.ready === 'yes'");
  assert.equal(await js("document.querySelector('h1').textContent"), "Hello Ana 🦊, 0");
  await js("document.getElementById('add').click(); document.getElementById('add').click()");
  assert.equal(await js("document.querySelector('h1').textContent"), "Hello Ana 🦊, 2");
  await js(
    "window.kept = document.querySelector('li:last-child'); document.getElementById('swap').click()",
  );
  assert.equal(
    await js("[...document.querySelectorAll('li')].map((x) => x.textContent).join()"),
    "three,two,one",
  );
  assert.equal(
    await js("window.kept === document.querySelector('li')"),
    true,
    "a row that moves is the same node",
  );
  await js("document.getElementById('name').focus()");
  await call("Input.insertText", { text: " Zoë" });
  assert.equal(await js("document.querySelector('h1').textContent"), "Hello Ana 🦊 Zoë, 2");
  assert.equal(await js("document.activeElement.id"), "name");
  await js("document.getElementById('ask').click()");
  await until("document.getElementById('told').textContent === '\"hello Ana 🦊 Zoë\"'");
  const ms = await js(
    "(() => { const t = performance.now(); for (let i = 0; i < 1000; i++) document.getElementById('add').click(); return performance.now() - t; })()",
  );
  assert.deepEqual(errors, []);
  console.log(
    `PASS: clicks, typing with emoji, moved rows, a question to the page. 1000 clicks drawn in ${ms.toFixed(0)} ms`,
  );
} finally {
  chrome.kill();
  server.close();
  c.close();
}

// Compare the release data to the pinned checkout, not merely to itself.
// YARPOD_BIN names the installed wrapper; without it inspect the local build.
import { deepStrictEqual, ok } from "node:assert/strict";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";

const source = resolve(realpathSync("out"), "..");
const bin = process.env.YARPOD_BIN;
const root = bin ? resolve(realpathSync(bin), "../../share/yarpod") : source;
let files = 0;
function compare(path: string, original: string) {
  deepStrictEqual(readFileSync(join(root, path)), readFileSync(original), path);
  files++;
}
for (const [asset, original] of [
  ["fonts", "render/fonts"],
  ["instructions", "assist/instructions"],
]) {
  const archive = resolve("../src", original);
  const names = readdirSync(archive).sort();
  deepStrictEqual(readdirSync(join(root, "assets", asset)).sort(), names);
  for (const name of names) compare(`assets/${asset}/${name}`, join(archive, name));
}
compare("assets/catalogue.json", "../src/generate/catalogue.json");
for (const name of ["watch.css", "tools.css"]) compare(`ui/${name}`, `../src/ui/${name}`);
const html = readFileSync("../src/ui/index.html", "utf8");
ok(html.includes("/ui/app.ts"));
deepStrictEqual(
  readFileSync(join(root, "ui/index.html"), "utf8"),
  html.replace("/ui/app.ts", "/blood/host.js"),
);
for (const path of ["web/js/page.js", "ui/host.js"]) compare(path, join(source, path));
const wasm = new WebAssembly.Module(readFileSync(join(root, "out/ui.wasm")));
deepStrictEqual(WebAssembly.Module.imports(wasm), [
  { module: "env", name: "web_answer", kind: "function" },
]);
for (const name of ["page_start", "page_event"])
  ok(WebAssembly.Module.exports(wasm).some((e) => e.kind === "function" && e.name === name));
if (bin) {
  const scripts = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((s) =>
    /\.[cm]?[jt]s$/.test(s),
  );
  deepStrictEqual(scripts.sort(), ["ui/host.js", "web/js/page.js"]);
}
console.log(
  `assets: ${files} identical files, HTML module URL, Wasm imports and entry points passed`,
);

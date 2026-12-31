import { deepStrictEqual } from "node:assert/strict";
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve, basename } from "node:path";
import {
  buildGraph,
  parseCatalogue,
  modelOf,
  priceOf,
  deadlineSecondsOf,
  SEED_MAX,
} from "../../src/generate/catalogue.ts";
import { Ledger, readEntries, type LedgerEntry } from "../../src/generate/ledger.ts";
import { fileVideo, fileStill, nextFreeStem } from "../../src/generate/filing.ts";
import { redactValue, redactorOf } from "../../src/generate/redact.ts";
import { compare, report, random, invoke } from "./run.ts";

const pick = random(11394);
const source = JSON.parse(
  await readFile(new URL("../../src/generate/catalogue.json", import.meta.url), "utf8"),
);
const catalogue = parseCatalogue(source);
function parse(data: unknown) {
  compare({ op: "generateCatalogue", data }, () => parseCatalogue(data));
}
parse(source);
for (const v of [
  null,
  [],
  {},
  false,
  { models: [] },
  { ...source, models: [source.models[0], source.models[0]] },
])
  parse(v);
for (const m of source.models) {
  for (const k of [
    "id",
    "name",
    "durations",
    "price",
    "gate",
    "graph",
    "save_node",
    "prompt_template",
  ]) {
    parse({ ...source, models: [{ ...m, [k]: [null, {}, [], 0, ""][pick(5)] }] });
  }
  for (const k of Object.keys(m.price))
    parse({ ...source, models: [{ ...m, price: { ...m.price, [k]: null } }] });
}
for (const model of catalogue.models) {
  for (const seconds of model.seconds) {
    for (const now of ["2026-12-01", "2026-12-23", "2027-01-05", "2027-01-06"]) {
      const inputs = {
        image: "a 😁.png",
        seconds,
        prompt: `${pick(99)} $& {duration} $SEED`,
        seed: pick(SEED_MAX) + 1,
      };
      compare({ op: "generateModel", id: model.id, inputs, now: new Date(now) }, () => ({
        cost: priceOf(catalogue, model, seconds, new Date(now)),
        deadline: deadlineSecondsOf(model, seconds),
        graph: buildGraph(model, inputs),
      }));
    }
  }
}
compare({ op: "generateModel", id: "lost" }, () => modelOf(catalogue, "lost"));
for (let i = 0; i < 80; i++) {
  const key = ["a./+\\#b", "secret", "x😄y", 'b\"e', "\nZ\t", "aA+é=_", "密鑰"][pick(7)]!;
  const quoted = key
    .split("")
    .map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)
    .join("");
  const value = {
    [key]: [
      key,
      quoted,
      JSON.stringify(quoted),
      "no match",
      null,
      `with: ${JSON.stringify(key)} yes ${key}`,
    ],
  };
  compare({ op: "generateRedact", key, value }, () => redactValue(value, redactorOf(key)));
}
for (const key of ["", "red", "<redacted>"])
  compare({ op: "generateRedact", key, value: "" }, () => redactorOf(key));
const dir = await mkdtemp(resolve("out/generate-"));
const ledgerFile = join(dir, "ledger");
for (const line of [
  "{",
  "null",
  "{}",
  '{"op":"x","id":"x"}',
  '{"id":"id","op":"reserve"}',
  '{"id":"id","op":"release"}',
]) {
  await writeFile(ledgerFile, `\n${line}\n`);
  compare({ op: "generateEntries", path: ledgerFile }, () => readEntries(ledgerFile));
}
for (let i = 0; i < 80; i++) {
  const entries: LedgerEntry[] = [{ op: "reserve", id: "6:old", credits: 0.1 }];
  const ceiling = 1 + pick(500);
  const commands = Array.from({ length: pick(12) + 1 }, (_, j) =>
    j === 1 ? { id: "6:old" } : { credits: (pick(60000) + 1) / 1000 },
  );
  compare({ op: "generateLedger", entries, ceiling, commands }, () => {
    const records: LedgerEntry[] = [];
    const l = new Ledger(ceiling, entries, (e) => records.push(e));
    for (const c of commands) {
      if (c.id) l.release(c.id, "unused");
      else l.reserve("model", c.credits!);
    }
    return { records, total: l.totalCredits, remaining: l.remainingCredits };
  });
}
for (let i = 0; i < 60; i++) {
  const files = Array.from({ length: pick(50) }, (_, j) =>
    j === 0 ? "pic.webp" : `pic_${j + 1}.${pick(50)}`,
  );
  compare({ op: "generateStem", files, stem: "pic", from: i + 1 }, () =>
    nextFreeStem(files, "pic", i + 1),
  );
}
const file = join(dir, "sample.JpG");
await writeFile(file, Buffer.from([1, 0, 254]));
for (const video of [false, true]) {
  const sub = video ? "BUMPERS" : "GFX";
  for (let i = 0; i < 5; i++) {
    const name = "a-name";
    const old = await (video ? fileVideo : fileStill)({
      source: file,
      folder: join(dir, "old"),
      name,
    });
    const got = invoke<string>({
      op: "generateFile",
      source: file,
      folder: join(dir, "new"),
      name,
      video,
    });
    deepStrictEqual(got, join(dir, "new", sub, basename(old)));
    deepStrictEqual(await readFile(got), await readFile(old));
  }
  deepStrictEqual(await readdir(join(dir, "old", sub)), await readdir(join(dir, "new", sub)));
}
report("catalogue, graphs, prices, redaction, ledger and filing + 10 exclusive copies");

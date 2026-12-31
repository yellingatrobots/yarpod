import { calledName, characterName, charactersIn } from "../../src/core/characters.ts";
import { compare, random, report } from "./run.ts";

const pick = random(180);
function check(prompt: string, names: string[]) {
  const characters = names.map((name, index) => ({ name, index }));
  compare({ op: "characters", prompt, characters }, () => ({
    found: charactersIn(prompt, characters),
    name: characterName(prompt),
    called: names.map(calledName),
  }));
}
const names = [
  "josh",
  "red",
  "σος",
  "σοσ",
  "aς",
  "aσ",
  "i̇s",
  "ﬁlm",
  "ßeta",
  "éloïse",
  "小明",
  "ian",
  "κόσμος",
  "ﬃ",
  "ﬂowers",
];
for (const prompt of [
  "ΟΣ",
  "İs",
  "Josh\u05b0 and 🎞️",
  "ΣΟΣ τελικός ΚΌΣΜΟΣ",
  "AΣ",
  "AΣʰB",
  "AΣ\u0301",
  "AΣ\u0301B",
  "A.Σ'B",
  "ﬁlm",
  "İstanbul",
])
  check(prompt, names);
const near = [
  "\u0345",
  "\u093e",
  "\u2160",
  "\u05b0",
  "\u202f",
  "\u200d",
  "\u0301",
  "\u24b6",
  "💻",
  "٥",
  "'",
  "’",
  "-",
  "_",
  "K",
  "Σ",
  "ß",
  "İ",
  "A",
  "а",
  "雪",
  "\uFEFF",
  "\u00b7",
];
for (let run = 0; run < 100; run++) {
  const around = () => Array.from({ length: pick(5) }, () => near[pick(near.length)]).join("");
  check(
    `${around()}Josh${around()} ΣΟΣ${around()} ${around()}Σ${around()} ${around()}Red${around()}`,
    names,
  );
}
// Exercise every cased scalar, including uppercasing that expands a single
// code unit, and initial surrogate pairs that charAt(0) leaves unchanged.
const cased = [];
for (let c = 0; c <= 0x10ffff; c++) {
  const letter = String.fromCodePoint(c);
  if (/\p{Cased}/u.test(letter)) cased.push(letter);
}
for (let i = 0; i < cased.length; i += 128) {
  const group = cased.slice(i, i + 128);
  check(group.join("~"), group);
}
// Greedy trailing separators sometimes have to leave a delimiter for the
// next word. An empty stem can also arise from a file named _full.
for (const prompt of ["", "Josh", "Josh  Ian", "Josh-_Ian", "Josh_ Ian", "Josh- -Ian", "--Ian"])
  for (const cast of [
    ["josh_", "josh", "ian"],
    ["josh_", "_ian"],
    ["_", "ian"],
    ["_full", "josh"],
  ])
    check(prompt, cast);
report("names");

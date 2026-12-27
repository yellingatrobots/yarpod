/**
 * The name of the episode on the sign at the end of the coding credits, in light of the
 * colour and glow that the Weyland-Yutani hologram on it had, as in episode 9. The font is
 * the one of that episode (Orbitron Medium, under the licence beside it).
 */
import { join } from "node:path";
import { SIGN_FADE_FRAMES, SIGN_LEAD } from "../core/rules.ts";
import { FRAME_RATE, overlaps, range, type Frame } from "../core/time.ts";
import type { SignText } from "../core/types.ts";

interface Graph {
  filter(expression: string): string;
}

/** The dark face of the sign in the picture, measured in the file at frame 528. */
const face = { x: 264, y: 234, width: 778, height: 292 };
const textWidth = 698;
/** Episode 9 has 50; a longer name is made to fit. */
const sizeMax = 50;
/** From line to line, in sizes of the font. */
const pitch = 1.36;
const capHeight = 0.72;

const fontFile = join(import.meta.dirname, "fonts/OrbitronMedium.otf");
/** Widths from the font's own table, for the characters 32 to 126, in thousandths of the size. */
// prettier-ignore
const widths = [
  290, 220, 372, 797, 788, 966, 938, 224, 277, 278, 491, 433, 193, 517, 214, 521, 834, 391, 830,
  826, 730, 830, 820, 660, 834, 828, 214, 193, 473, 638, 475, 678, 831, 836, 832, 822, 834, 766,
  723, 830, 851, 220, 780, 797, 779, 928, 832, 828, 791, 884, 825, 822, 759, 828, 1003, 1179, 812,
  806, 821, 275, 520, 276, 500, 828, 213, 694, 667, 695, 667, 692, 407, 683, 668, 208, 239, 646,
  302, 978, 696, 692, 664, 664, 512, 686, 410, 695, 790, 1060, 692, 685, 698, 289, 214, 289, 404,
];
/** For any other character: none of the font's letters that are not capitals is wider. */
const otherWidth = 1060;

/** How wide a line is, in sizes of the font. */
function widthOf(line: string): number {
  let units = 0;
  for (const char of line) units += widths[char.codePointAt(0)! - 32] ?? otherWidth;
  return units / 1000;
}

const sizeFor = (lines: readonly string[]): number =>
  Math.min(sizeMax, Math.floor(textWidth / Math.max(...lines.map(widthOf))));

/** The lines on the sign and their size: the name on one line, or on two where it is larger so. */
export function signLines(title: string): { lines: readonly string[]; size: number } {
  const words = title.split(/\s+/).filter((word) => word !== "");
  const splits = words.map((_, index) =>
    [words.slice(0, index), words.slice(index)]
      .filter((line) => line.length > 0)
      .map((line) => line.join(" ")),
  );
  const layouts = splits.map((name) => {
    const lines = [SIGN_LEAD, ...name];
    return { lines, size: sizeFor(lines) };
  });
  // The first is the name on one line, which stays unless another is larger.
  return layouts.reduce((best, next) => (next.size > best.size ? next : best));
}

/** A value of a filter's option: it is unescaped once as an option, and before that as a graph. */
export function escaped(value: string): string {
  return value.replace(/[\\':]/g, "\\$&").replace(/[\\'[\],;]/g, "\\$&");
}

/** `picture`, whose first frame is frame `start` of the clip, with the text where it shows. */
export function drawSign(
  graph: Graph,
  picture: string,
  sign: SignText,
  start: Frame,
  frames: Frame,
): string {
  if (!overlaps(range(start, start + frames), sign.range)) return picture;
  const { lines, size } = signLines(sign.text);
  const top = face.height / 2 - (((lines.length - 1) * pitch + capHeight) * size) / 2;
  const at = `(n+${start})`;
  const alpha =
    `gte(${at},${sign.range.start})*` +
    `max(0,min(1,(${sign.range.end}-${at})/${SIGN_FADE_FRAMES}))`;
  const text = lines.map((line, index) =>
    [
      `drawtext=fontfile=${escaped(fontFile)}`,
      "expansion=none",
      `text=${escaped(line)}`,
      `fontsize=${size}`,
      "fontcolor=0xA8ECF2",
      `alpha=${escaped(alpha)}`,
      "x=(w-text_w)/2",
      "y_align=baseline",
      `y=${Math.round(top + (index * pitch + capHeight) * size)}`,
    ].join(":"),
  );
  // The plane has the light's colour where it is transparent, so blurring it darkens no edge.
  const split = graph.filter(
    `color=0x18B4C8@0:s=${face.width}x${face.height}:r=${FRAME_RATE},format=rgba,` +
      `trim=end_frame=${frames},${text.join(",")},split=3[sharp][near]`,
  );
  const wide = graph.filter(
    `${split}gblur=sigma=24:steps=2,colorchannelmixer=rr=0:rb=0.1:gg=0:gb=0.7:bb=0.8:aa=1.5`,
  );
  const near = graph.filter(
    `[near]gblur=sigma=5:steps=2,colorchannelmixer=rr=0:rb=0.06:gg=0:gb=0.75:bb=0.85:aa=1.6`,
  );
  const glow = graph.filter(`${wide}${near}overlay=format=auto`);
  const light = graph.filter(`${glow}[sharp]overlay=format=auto`);
  return graph.filter(`${picture}${light}overlay=${face.x}:${face.y}:shortest=1`);
}

import { assert } from "../core/assert.ts";
import { OUTPUT_HEIGHT, OUTPUT_WIDTH } from "../core/rules.ts";
import { placeShare, shareArea } from "../core/share.ts";
import {
  HOSTS,
  type Layout,
  type Media,
  type Part,
  type ShareLayout,
  type ShareView,
} from "../core/types.ts";

interface PictureGraph {
  read(media: Media): string;
  filter(expression: string): string;
}

const size = `${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}`;
const matte = "0x101014";

function cover(rect: string): string {
  return `scale=${rect}:force_original_aspect_ratio=increase:force_divisible_by=2:reset_sar=1,crop=${rect}`;
}

function fit(rect: { width: number; height: number; x: number; y: number }): string {
  const { width, height, x, y } = rect;
  return (
    `scale=${width}:${height}:flags=lanczos:force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1,` +
    `pad=${size}:${x}+(${width}-iw)/2:${y}+(${height}-ih)/2:color=${matte}`
  );
}

export const fillFrame = cover(size);

const even = (value: number) => 2 * Math.round(value / 2);

/** One axis of a share: what of the recording is read, and where in the frame it is put. */
function visible(at: number, length: number, recorded: number, area: { at: number; end: number }) {
  const from = Math.max(area.at, even(Math.max(at, area.at)));
  const to = Math.min(area.end, Math.max(from + 2, even(Math.min(at + length, area.end))));
  const scale = recorded / length;
  const crop = Math.min(2 * Math.floor(recorded / 2), Math.max(2, even((to - from) * scale)));
  const start = Math.min(recorded - crop, Math.max(0, even((from - at) * scale)));
  return { from, pixels: to - from, crop, start };
}

/** A share with a view of its own: only what is seen of it is scaled, however far in it is. */
export function viewedShare(share: Media, layout: ShareLayout, view: ShareView): string {
  const area = shareArea(layout.preset);
  const whole = placeShare(share, layout.preset, view);
  const across = visible(whole.x, whole.width, share.width, {
    at: area.x,
    end: area.x + area.width,
  });
  const down = visible(whole.y, whole.height, share.height, {
    at: area.y,
    end: area.y + area.height,
  });
  return (
    `crop=${across.crop}:${down.crop}:${across.start}:${down.start},` +
    `scale=${across.pixels}:${down.pixels}:flags=lanczos,setsar=1,` +
    `pad=${size}:${across.from}:${down.from}:color=${matte}`
  );
}

function native(camera: Media) {
  return camera.width === OUTPUT_WIDTH && camera.height === OUTPUT_HEIGHT;
}

function half(camera: Media): string {
  return native(camera) ? "crop=640:720:320:0" : cover("640:720");
}

function shareTiles(layout: Extract<Layout, { kind: "share" }>, solo: boolean) {
  switch (layout.preset) {
    case "rail":
      return {
        screen: solo
          ? fit({ width: 982, height: 720, x: 0, y: 0 })
          : fit({ width: 1044, height: 528, x: 0, y: 96 }),
        crop: solo ? "crop=642:720:318:0" : "crop=644:720:318:0",
        tile: solo ? "298:334" : "236:264",
        positions: solo ? ["982:192"] : ["1044:96", "1044:360"],
      };
    case "shelf":
      return {
        screen: solo
          ? fit({ width: 982, height: 720, x: 298, y: 0 })
          : fit({ width: 1188, height: 600, x: 46, y: 0 }),
        crop: "crop=800:600:240:40",
        tile: solo ? "298:224" : "160:120",
        positions: solo ? ["0:248"] : ["480:600", "640:600"],
      };
    // Loupe uses overlay until a layout can name the detail to magnify.
    case "loupe":
    case "overlay": {
      const width = solo ? 160 : 320;
      const x = layout.corner.endsWith("Left") ? 24 : OUTPUT_WIDTH - 24 - width;
      const y = layout.corner.startsWith("top") ? 24 : OUTPUT_HEIGHT - 24 - 180;
      return {
        screen: fillFrame,
        border: `,drawbox=x=${x - 2}:y=${y - 2}:w=${width + 4}:h=184:color=${matte}:t=2`,
        crop: null,
        tile: "160:180",
        positions: [`${x}:${y}`, `${x + 160}:${y}`],
      };
    }
  }
}

export function layoutVideo(graph: PictureGraph, part: Part, layout: Layout): string {
  if (layout.kind === "single") {
    return graph.filter(`${graph.read(part.takes[layout.host].media)}${fillFrame}`);
  }
  if (layout.kind === "twoUp") {
    const pair = HOSTS.map((host) => {
      const camera = part.takes[host].media;
      return graph.filter(`${graph.read(camera)}${half(camera)},setsar=1`);
    });
    return graph.filter(`${pair.join("")}hstack=shortest=1`);
  }

  const share = part.shares.find((item) => item.id === layout.share);
  assert(share, `missing share ${layout.share} in ${part.id}`);
  const cameras = HOSTS.flatMap((host) => {
    const media = part.takes[host]?.media;
    return media?.hasVideo ? [media] : [];
  });
  assert(cameras.length > 0, `no camera in ${part.id}`);
  const tiles = shareTiles(layout, cameras.length === 1);
  const screen = layout.view ? viewedShare(share.media, layout, layout.view) : tiles.screen;
  let picture = graph.filter(`${graph.read(share.media)}${screen}${tiles.border ?? ""}`);
  for (const [i, camera] of cameras.entries()) {
    const resize = native(camera) ? "" : `${fillFrame},`;
    const crop = tiles.crop === null ? half(camera) : resize + tiles.crop;
    const inset = graph.filter(
      `${graph.read(camera)}${crop},scale=${tiles.tile}:flags=lanczos,setsar=1`,
    );
    picture = graph.filter(`${picture}${inset}overlay=${tiles.positions[i]}:shortest=1`);
  }
  return picture;
}

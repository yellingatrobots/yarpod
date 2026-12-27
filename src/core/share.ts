/**
 * Where a screen share lies in the frame. The renderer and the page both place it with
 * this, so what the page shows while the owner drags is what is rendered.
 */
import { assert } from "./assert.ts";
import { OUTPUT_HEIGHT, OUTPUT_WIDTH, SHARE_ZOOM_MAX, SHARE_ZOOM_MIN } from "./rules.ts";
import type { Media, ShareLayout, SharePreset, ShareView } from "./types.ts";

/** A rectangle in pixels of the finished picture. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

type Size = Pick<Media, "width" | "height">;

/** A share as its preset has it. */
export const PLAIN_VIEW: ShareView = { zoom: 1, x: 0.5, y: 0.5 };

export const isPlainView = ({ zoom, x, y }: ShareView): boolean =>
  zoom === PLAIN_VIEW.zoom && x === PLAIN_VIEW.x && y === PLAIN_VIEW.y;

export const viewOfShare = (layout: ShareLayout): ShareView => layout.view ?? PLAIN_VIEW;

/** How a share is laid out until the owner says otherwise. */
export function plainShare(share: string): ShareLayout {
  return { kind: "share", share, preset: "overlay", corner: "bottomRight" };
}

/** A layout with this view, which is left out when it changes nothing. */
export function withView(layout: ShareLayout, view: ShareView): ShareLayout {
  const { kind, share, preset, corner } = layout;
  return { kind, share, preset, corner, ...(isPlainView(view) ? {} : { view }) };
}

/** What a preset leaves for the share, and whether it fills that or is whole in it at zoom 1. */
const AREAS: Readonly<Record<SharePreset, { readonly area: Rect; readonly fills: boolean }>> = {
  overlay: { area: { x: 0, y: 0, width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT }, fills: true },
  loupe: { area: { x: 0, y: 0, width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT }, fills: true },
  rail: { area: { x: 0, y: 96, width: 1044, height: 528 }, fills: false },
  shelf: { area: { x: 46, y: 0, width: 1188, height: 600 }, fills: false },
};

export const shareArea = (preset: SharePreset): Rect => AREAS[preset].area;

/** The part of the frame that the hosts' pictures cover, with their border. */
export function hostsArea({ preset, corner }: ShareLayout): Rect {
  if (preset === "rail") return { x: 1044, y: 96, width: 236, height: 528 };
  if (preset === "shelf") return { x: 480, y: 600, width: 320, height: 120 };
  return {
    x: corner.endsWith("Left") ? 22 : OUTPUT_WIDTH - 346,
    y: corner.startsWith("top") ? 22 : OUTPUT_HEIGHT - 206,
    width: 324,
    height: 184,
  };
}

/** The zooms at which a share is whole in its area, and at which it fills it. */
export function zoomsOf(size: Size, preset: SharePreset): { whole: number; fills: number } {
  assert(size.width > 0 && size.height > 0, "a share has a size");
  const { area, fills } = AREAS[preset];
  const [across, down] = [area.width / size.width, area.height / size.height];
  const ratio = Math.min(across, down) / Math.max(across, down);
  return fills ? { whole: ratio, fills: 1 } : { whole: 1, fills: 1 / ratio };
}

/**
 * Where all of the share lies: past the edges of its area where that crops it. One that a
 * view would make smaller than whole is whole: its recording had another shape before.
 */
export function placeShare(size: Size, preset: SharePreset, view: ShareView): Rect {
  const { area, fills } = AREAS[preset];
  const [across, down] = [area.width / size.width, area.height / size.height];
  const zoom = Math.max(view.zoom, zoomsOf(size, preset).whole);
  const scale = (fills ? Math.max(across, down) : Math.min(across, down)) * zoom;
  const [width, height] = [size.width * scale, size.height * scale];
  return {
    x: area.x + (area.width - width) * view.x,
    y: area.y + (area.height - height) * view.y,
    width,
    height,
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** Finer than a pixel at any zoom, and short in the event log. */
const rounded = (value: number) => Math.round(value * 1e5) / 1e5;

/** The position on one axis that puts the share's edge at `edge`; as it was where it cannot move. */
function positionAt(edge: number, start: number, room: number, was: number): number {
  return Math.abs(room) < 0.5 ? was : rounded(clamp((edge - start) / room, 0, 1));
}

/** The view after the share was moved by this many pixels of the frame, as far as it goes. */
export function movedView(
  size: Size,
  preset: SharePreset,
  view: ShareView,
  by: { readonly x: number; readonly y: number },
): ShareView {
  const area = shareArea(preset);
  const at = placeShare(size, preset, view);
  return {
    zoom: view.zoom,
    x: positionAt(at.x + by.x, area.x, area.width - at.width, view.x),
    y: positionAt(at.y + by.y, area.y, area.height - at.height, view.y),
  };
}

/**
 * The view at another zoom, with what is at `point` of the frame kept there as far as it
 * goes. It stops where the whole share shows: smaller has nothing more to show.
 */
export function zoomedView(
  size: Size,
  preset: SharePreset,
  view: ShareView,
  zoom: number,
  point?: { readonly x: number; readonly y: number },
): ShareView {
  const area = shareArea(preset);
  const { whole } = zoomsOf(size, preset);
  const next = rounded(clamp(zoom, Math.max(whole, SHARE_ZOOM_MIN), SHARE_ZOOM_MAX));
  const { x, y } = point ?? { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const was = placeShare(size, preset, view);
  const is = placeShare(size, preset, { ...view, zoom: next });
  const ratio = is.width / was.width;
  // Where it has room to spare the point has no say: it stays as he put it there, and is
  // centred when it did not have that room before.
  const along = (edge: number, start: number, room: number, roomWas: number, at: number) => {
    if (room < 0) return positionAt(edge, start, room, at);
    return roomWas >= 0 ? at : PLAIN_VIEW.x;
  };
  return {
    zoom: next,
    x: along(
      x - (x - was.x) * ratio,
      area.x,
      area.width - is.width,
      area.width - was.width,
      view.x,
    ),
    y: along(
      y - (y - was.y) * ratio,
      area.y,
      area.height - is.height,
      area.height - was.height,
      view.y,
    ),
  };
}

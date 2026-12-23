// A position that is typed into its box, on whichever clock the box shows.
import { FRAME_RATE, timecode, type Frame } from "../core/time.ts";
import { signedFrames } from "./view.ts";

/** `clock`: minutes, seconds and frames. `frames`: a count, earlier or later than the cut. */
export type Unit = "clock" | "frames";

export const TYPED_HELP: Readonly<Record<Unit, string>> = {
  clock: "Type a time such as 12:18:04, or +10 or -10 frames",
  frames: "Type a number of frames, such as 12 or -5",
};

export const shownAs = (unit: Unit, value: number): string =>
  unit === "clock" ? timecode(value) : signedFrames(value);

/** Minutes, seconds and frames, the digits alone, or minutes and seconds. */
const TIME = /^(?:(\d+)[:;.](\d{1,2})[:;.](\d{1,2})|(\d{1,4})(\d\d)(\d\d)|(\d+)[:;.](\d{1,2}))$/;

/** What was typed, as the box holds it; null when it is none. `now` is what a step such as +10 is from. */
export function typedValue(unit: Unit, text: string, now: number): number | null {
  const plain = text.trim().replace(/^−/, "-");
  if (/^[+-]?\d{1,7}$/.test(plain) && (unit === "frames" || /^[+-]/.test(plain))) {
    const count = Number(plain);
    // JSON has no minus zero.
    return (unit === "frames" ? count : now + count) || 0;
  }
  const match = unit === "clock" ? TIME.exec(plain) : null;
  if (match === null) return null;
  const [minutes, seconds, frames] = [
    match[1] ?? match[4] ?? match[7],
    match[2] ?? match[5] ?? match[8],
    match[3] ?? match[6] ?? "0",
  ].map(Number) as [number, number, number];
  if (seconds >= 60 || frames >= FRAME_RATE) return null;
  const frame: Frame = (minutes * 60 + seconds) * FRAME_RATE + frames;
  return Number.isSafeInteger(frame) ? frame : null;
}

/** The box of a position. A click on it goes there; what is typed is where it is to be. */
export function positionBox(name: string, label: string, unit: Unit, value: number): string {
  return `<input class="tc" name="time-${name}" data-unit="${unit}" value="${shownAs(unit, value)}" data-shown="${shownAs(unit, value)}" aria-label="${label}" title="${TYPED_HELP[unit]}" autocomplete="off" spellcheck="false">`;
}

const unitOf = (input: HTMLInputElement): Unit =>
  input.dataset.unit === "frames" ? "frames" : "clock";

/** Show a value in its box, but not over what is being typed there. */
export function showPosition(input: HTMLInputElement, value: number): void {
  const shown = shownAs(unitOf(input), value);
  input.dataset.shown = shown;
  if (input !== document.activeElement) input.value = shown;
}

/** Drop what was typed. */
export function forgetTyped(input: HTMLInputElement): void {
  input.value = input.dataset.shown ?? input.value;
}

/** What was typed in a box, or null after saying what can be, with the box as it was. */
export function takeTyped(
  input: HTMLInputElement,
  now: number,
  notify: (message: string) => void,
): number | null {
  const unit = unitOf(input);
  const value = typedValue(unit, input.value, now);
  const usable = value !== null && (unit === "frames" || value >= 0);
  if (!usable) notify(`${TYPED_HELP[unit]}.`);
  input.value = shownAs(unit, usable ? value : now);
  return usable ? value : null;
}

// The player's pass and loop, on a stand-in browser: where playback starts,
// where it stops or comes round, and what a seek or a reverse leaves of them.
import { afterEach, expect, it, vi } from "vitest";
import { range } from "../../src/core/time.ts";
import { stage } from "./stage.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const span = range(40, 90);

it("plays a span once and on past its end when it is not a pass", async () => {
  const { preview, settle, reach } = await stage();
  preview.audition(span, false);
  await settle();
  expect(preview.frame()).toBe(40);
  expect(preview.looping).toBe(false);
  await reach(95);
  expect(preview.rate).toBe(1);
  expect(preview.frame()).toBe(95);
});
it("stops a pass on its last frame, and plays it again from the start", async () => {
  const { preview, settle, reach } = await stage();
  preview.audition(span, false, true);
  await settle();
  await reach(89);
  expect(preview.rate).toBe(1);
  await reach(90);
  expect(preview.rate).toBe(0);
  expect(preview.frame()).toBe(89);
  preview.toggle();
  await settle();
  expect(preview.frame()).toBe(40);
  expect(preview.rate).toBe(1);
});
it("comes round at the end of a loop until told to stop repeating, then stops at the end", async () => {
  const { preview, settle, reach } = await stage();
  preview.audition(span, true);
  await settle();
  for (let round = 0; round < 3; round++) {
    await reach(90);
    expect(preview.frame()).toBe(40);
    expect(preview.rate).toBe(1);
  }
  preview.stopRepeating();
  expect(preview.looping).toBe(false);
  await reach(90);
  expect(preview.rate).toBe(0);
  expect(preview.frame()).toBe(89);
});
it("drops the loop on reverse and on a seek, and keeps the span a seek is given", async () => {
  const { preview, settle, reach } = await stage();
  preview.audition(span, true);
  await settle();
  preview.play(-1);
  expect(preview.looping).toBe(false);
  preview.pause();

  preview.audition(span, true);
  preview.seek(60, span);
  expect(preview.looping).toBe(false);
  preview.toggle();
  await settle();
  expect(preview.frame()).toBe(60);
  await reach(90);
  expect(preview.rate).toBe(0);

  preview.seek(60);
  preview.toggle();
  await settle();
  await reach(120);
  expect(preview.rate).toBe(1);
});
it("starts again from the top at the end of the show", async () => {
  const { preview, settle } = await stage();
  preview.seek(249);
  await settle();
  preview.toggle();
  await settle();
  expect(preview.frame()).toBe(0);
  expect(preview.rate).toBe(1);
});

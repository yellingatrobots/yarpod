// Exercise the real render button, job updates and refusal box against HTTP responses.
import { afterEach, expect, it, vi } from "vitest";
import { jobs } from "../../src/ui/jobs.ts";
import { dismissOverlay } from "../../src/ui/view.ts";

const reason = 'Finalize the voice-over in "News <live>" before rendering.';
afterEach(() => vi.unstubAllGlobals());

function desk() {
  const render = { disabled: false, onclick: async () => {} };
  const save = { disabled: false, textContent: "", onclick: async () => {} };
  const refusal = { hidden: true };
  const text = { textContent: "" };
  const close = { onclick() {} };
  const tray = { id: "tray", hidden: true };
  const menu = { open: false };
  const summary = { focus: vi.fn() };
  const nodes: Record<string, object> = {
    "#track-menu": menu,
    "#track-menu summary": summary,
    "#tray": tray,
    "#render": render,
    "#save": save,
    "#render-error": refusal,
    "#render-error span": text,
    "#render-error button": close,
    "#propose": {},
    "#jobs": {},
    "#jobs .count": { classList: { toggle() {} } },
    "#starting": { classList: { toggle() {} } },
    "#starting span": {},
    "#job-list": {},
    "#ledger": {},
  };
  vi.stubGlobal("document", {
    querySelector: (selector: string) => nodes[selector],
    querySelectorAll: (selector: string) => (selector === ".panel" ? [tray] : []),
  });
  let accept = false;
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (url === "/api/ledger")
      return Response.json({ reservedCredits: 0, creditsPerUsd: 200, ceilingCredits: 6000 });
    if (url === "/api/save") return Response.json({ job: "saved" });
    if (url !== "/api/render" || options.method !== "POST") throw Error(`Unexpected ${url}`);
    expect(options.body).toBe(JSON.stringify({ master: true }));
    return accept
      ? Response.json({ job: "new" })
      : Response.json({ error: reason }, { status: 409 });
  });
  const notify = vi.fn();
  const work = jobs(
    notify,
    () => {},
    () => {},
  );
  return {
    render,
    save,
    refusal,
    text,
    close,
    tray,
    work,
    notify,
    menu,
    summary,
    allow: () => (accept = true),
  };
}

it("keeps the server's words until dismissal or a successful retry", async () => {
  const { render, refusal, text, close, tray, notify, allow } = desk();
  await render.onclick();
  expect(text.textContent).toBe(reason);
  expect(refusal.hidden).toBe(false);
  expect(render.disabled).toBe(false);
  expect(tray.hidden).toBe(true);
  close.onclick();
  expect(refusal.hidden).toBe(true);
  await render.onclick();
  expect(refusal.hidden).toBe(false);
  allow();
  await render.onclick();
  expect(tray.hidden).toBe(false);
  expect(render.disabled).toBe(true);
  expect(refusal.hidden).toBe(true);
  expect(notify).not.toHaveBeenCalled();
});

it("clears a refusal even if the render finishes before its POST returns", async () => {
  const { render, refusal, work, allow } = desk();
  await render.onclick();
  allow();
  const retry = render.onclick();
  work.receive({
    type: "job",
    job: "new",
    kind: "render",
    state: "done",
    result: { revision: 2, mov: "/show.mov" },
  });
  await retry;
  expect(render.disabled).toBe(false);
  expect(refusal.hidden).toBe(true);
});

it("Escape closes Tracks first, then the refusal, before reaching the editor", async () => {
  const { render, refusal, menu, summary } = desk();
  await render.onclick();
  menu.open = true;
  expect(dismissOverlay()).toBe(true);
  expect(menu.open).toBe(false);
  expect(summary.focus).toHaveBeenCalledOnce();
  expect(refusal.hidden).toBe(false);
  expect(dismissOverlay()).toBe(true);
  expect(refusal.hidden).toBe(true);
  expect(dismissOverlay()).toBe(false);
});

it("clears the refusal on a live render start, not on unrelated jobs", async () => {
  const { render, refusal, work } = desk();
  await render.onclick();
  work.receive({ type: "job", job: "1", kind: "finalize", state: "running" });
  expect(refusal.hidden).toBe(false);
  work.receive({ type: "job", job: "2", kind: "render", state: "running" });
  expect(refusal.hidden).toBe(true);
});

it("Save says what it did, and neither Save nor a render starts while the other runs", async () => {
  const { render, save, work, notify, tray } = desk();
  await save.onclick();
  expect(tray.hidden).toBe(false);
  expect([save.disabled, render.disabled]).toEqual([true, true]);
  work.receive({
    type: "job",
    job: "saved",
    kind: "save",
    state: "done",
    result: {
      revision: 3,
      files: [
        { kind: "bumper", file: "/l/a.mp4", was: "copied" },
        { kind: "cover", file: "/l/c.png", was: "there" },
      ],
      archived: [],
      note: "There is no master yet.",
    },
  });
  expect(notify).toHaveBeenLastCalledWith(
    "1 file copied, 1 there already. There is no master yet.",
  );
  expect([save.disabled, render.disabled]).toEqual([false, false]);
  work.receive({ type: "job", job: "r", kind: "render", state: "running" });
  expect(save.disabled).toBe(true);
});

// Exercise the picker through its DOM handlers with a stand-in server and recorder.
import { afterEach, expect, it, vi } from "vitest";
import { trimFocus } from "../../src/ui/keys.ts";
import { voiceOver } from "../../src/ui/voice.ts";
import { closing } from "../core/scenario.ts";
import { show } from "./stage.ts";

afterEach(() => vi.unstubAllGlobals());

async function picker(
  settings = Response.json({ microphone: "Studio" }),
  save = async (body: unknown) => Response.json(body),
  devices = [
    { id: "2", name: "Webcam" },
    { id: "5", name: "Studio" },
  ],
) {
  const notices: string[] = [];
  const writes: unknown[] = [];
  const starts: object[] = [];
  const storage = vi.fn(() => "Webcam");
  vi.stubGlobal("localStorage", { getItem: storage, setItem: storage, removeItem: storage });
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (url === "/api/devices") return Response.json(devices);
    if (url !== "/api/settings") throw Error(`Unexpected request: ${url}`);
    if (!options.method || options.method === "GET") return settings;
    if (options.method !== "PUT") throw Error(`Unexpected method: ${options.method}`);
    if (typeof options.body !== "string") throw Error("Expected a JSON body");
    const body: unknown = JSON.parse(options.body);
    writes.push(body);
    return save(body);
  });
  const root = { innerHTML: "" };
  const select: { value: string; selectedOptions: { text: string }[]; onchange?: () => void } = {
    value: "",
    selectedOptions: [{ text: "Default microphone" }],
  };
  const record: { onclick?: () => Promise<void> } = {};
  const nodes: Record<string, object> = {
    "#voice": root,
    "#voice select": select,
    "#retry-mics": {},
    "#record": record,
    "#stop-take": {},
    "#voice time": {},
    '.editor [data-act="remove"]': {},
  };
  vi.stubGlobal("document", {
    addEventListener() {},
    body: { matches: () => false },
    querySelector: (selector: string) => nodes[selector],
  });
  vi.stubGlobal("window", { addEventListener() {} });
  const voice = voiceOver(
    {
      async start(_kind, _url, body) {
        starts.push(body);
        return "voice-over-1";
      },
      subscribe() {},
    },
    {
      focus: trimFocus(),
      selected: () => closing(),
      notify: (message) => notices.push(message),
      state: () => show,
      frame: () => 0,
      save: async () => undefined,
      apply() {},
      pause() {},
      seek() {},
    },
  );
  voice.draw();
  await vi.waitFor(() => expect(select.onchange).toBeDefined());
  function pick(name: string) {
    select.value = name;
    select.onchange!();
  }
  return { voice, root, record, devices, pick, storage, notices, writes, starts };
}

it("selects the saved name and writes a new name then null in order, never using browser storage", async () => {
  let finish!: () => void;
  const waiting = new Promise<void>((done) => {
    finish = done;
  });
  const { root, pick, writes, storage } = await picker(undefined, async (body) => {
    await waiting;
    return Response.json(body);
  });
  expect(root.innerHTML).toContain('value="Studio" selected');
  pick("Webcam");
  pick("");
  await vi.waitFor(() => expect(writes).toEqual([{ microphone: "Webcam" }]));
  finish();
  await vi.waitFor(() => expect(writes).toEqual([{ microphone: "Webcam" }, { microphone: null }]));
  expect(storage).not.toHaveBeenCalled();
});

it("reports a failed save but keeps the new pick on redraw and records from it by name", async () => {
  const failed = async () => Response.json({ error: "Disk full" }, { status: 500 });
  const { voice, root, pick, notices, devices, record, starts } = await picker(undefined, failed);
  pick("Webcam");
  await vi.waitFor(() =>
    expect(notices).toEqual([expect.stringMatching(/microphone.*Disk full/i)]),
  );
  voice.draw();
  expect(root.innerHTML).toContain('value="Webcam" selected');
  devices[0]!.id = "9";
  await record.onclick!();
  expect(starts).toEqual([{ device: "Webcam" }]);
});

it("reports unreadable settings and leaves the default available without overwriting the file", async () => {
  const error = Response.json({ error: "Bad settings.json" }, { status: 500 });
  const { notices, record, starts, writes } = await picker(error);
  expect(notices).toEqual([expect.stringMatching(/microphone.*Bad settings.json/i)]);
  await record.onclick!();
  expect(starts).toEqual([{}]);
  expect(writes).toEqual([]);
});

it.each([true, false])(
  "can clear an unavailable name, other devices present: %s",
  async (other) => {
    const settings = Response.json({ microphone: "USB & XLR" });
    const { root, pick, writes, devices, voice, record, starts } = await picker(
      settings,
      undefined,
      other ? undefined : [],
    );
    expect(root.innerHTML).toContain('value="USB &amp; XLR" selected');
    expect(root.innerHTML).toContain('value="">Default microphone</option>');
    expect(root.innerHTML).toMatch(/unavailable/i);
    if (!other) {
      expect(root.innerHTML).toContain('id="retry-mics"');
      expect(root.innerHTML).toMatch(/id="record"[^>]*disabled/);
    }
    pick("");
    await vi.waitFor(() => expect(writes).toEqual([{ microphone: null }]));
    voice.draw();
    expect(root.innerHTML).not.toContain("USB &amp; XLR");
    if (other) {
      devices.push({ name: "USB & XLR", id: "8" });
      await record.onclick!();
      expect(starts).toEqual([{}]);
    }
  },
);

it("says when the saved name is absent, records from no other microphone and keeps the name", async () => {
  const { notices, record, starts, writes } = await picker(Response.json({ microphone: "USB" }));
  expect(notices).toEqual([expect.stringMatching(/USB is not connected/)]);
  await record.onclick!();
  expect(starts).toEqual([]);
  expect(notices.at(-1)).toMatch(/Nothing was recorded: USB is not connected/);
  expect(writes).toEqual([]);
});

import { PREFERENCES_DEFAULT } from "../../src/core/editor.ts";
import type { Decision } from "../../src/core/types.ts";
import type { State } from "../../src/ui/timeline.ts";
import type { Jobs } from "../../src/ui/jobs.ts";
import type { StillSets } from "../../src/ui/stills.ts";
import type { VideoLists } from "../../src/ui/videos.ts";
import { show } from "../../test/ui/stage.ts";
import { browser } from "../ui/host.js";
import { desk, project } from "./ui-desk.ts";

interface Actions {
  state(): State;
  selected(): Decision;
  notify(message: string): void;
  put(d: Decision): Promise<Decision | undefined>;
  stills: StillSets;
  videos: VideoLists;
}
// Adapt the editor's normal effects to the inspector's injected stand-ins.
// A put returns just a decision; its caller exposes the new state separately.
export function slots(jobs: Jobs, actions: Actions) {
  const run = desk(),
    host = browser(new EventTarget());
  const { stills, videos } = actions;
  const state = () => ({ ...show, ...actions.state() });
  function send(
    key: string,
    event: { msg: string; ok?: boolean; value?: string } = { msg: "" },
    data = {},
    count?: number,
  ) {
    const current = actions.selected().id;
    const result = run("slots", key, {
      event,
      state: state(),
      place: {
        preferences: {
          ...PREFERENCES_DEFAULT,
          stillsCount: stills.count,
          stillsVariety: stills.variety,
        },
      },
      json: JSON.stringify({
        current,
        data,
        sets: stills.all,
        videos: videos.of(current),
        ledger: jobs.ledger,
      }),
    });
    if (result.note !== null) actions.notify(result.note);
    for (const ask of result.asks) if ("Reflect" in ask) project(ask);
    for (const ask of result.asks) {
      if (!("Host" in ask)) continue;
      const { name, body, then } = ask.Host;
      const request = JSON.parse(body);
      function reply(value: unknown) {
        send("reply", { msg: then, value: JSON.stringify(value) });
      }
      if (name === "number") {
        reply(count ?? null);
        continue;
      }
      if (name === "interval") continue; // the test lists own their clocks
      if (name === "calendar") {
        reply(host.calendar(request));
        continue;
      }
      if (name !== "fetch") throw Error("Unexpected slot effect " + name);
      async function perform() {
        if (then === "saved") {
          for (const op of JSON.parse(request.body).ops) {
            if (op.op !== "put") throw Error("Unexpected decision op " + op.op);
            await actions.put(op.decision);
          }
          return state();
        }
        if (then === "stills") {
          await stills.refresh();
          return stills.all;
        }
        if (then === "videos") {
          await videos.refresh();
          return videos.of(current);
        }
        const kind = request.url.split("/").at(-1);
        if (then.startsWith("submission:") && (kind === "stills" || kind === "video"))
          return { job: await jobs.start(kind, request.url, JSON.parse(request.body)) };
        return host.fetch(request);
      }
      void perform().then(reply, (error: Error) =>
        send("reply", { msg: then, value: error.message, ok: false }),
      );
    }
  }
  send("open");
  return {
    action(button: HTMLButtonElement, _decision: Decision, count?: number) {
      send("click", { msg: "click" }, button.dataset, count);
    },
  };
}

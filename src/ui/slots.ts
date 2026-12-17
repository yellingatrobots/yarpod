import type { Decision, Slot } from "../core/types.ts";
import {
  get,
  post,
  type BakeResult,
  type Candidate,
  type Job,
  type Model,
  type Setup,
} from "./api.ts";
import type { History } from "./inspector.ts";
import { dollars, type Jobs } from "./jobs.ts";
import {
  compareVideos,
  failure,
  fileUrl,
  lengths,
  modelLabel,
  picker,
  price,
  type Seconds,
} from "./models.ts";
import type { State } from "./timeline.ts";
import { el, errorText, esc, icon, nameOf } from "./view.ts";

type Slotted = Extract<Decision, { slot: Slot }>;
type Prompt = "stillPrompt" | "motionPrompt";
type Generation = "stills" | "video" | "bakeoff";
interface Work {
  seconds: Seconds;
  model?: Model;
  still?: string;
  candidates?: Candidate[];
  results?: BakeResult[];
  pending: Set<Prompt | Generation>;
  messages: Partial<Record<Generation, string>>;
}
interface Actions {
  state: () => State;
  selected: () => Decision;
  put: (d: Decision) => Promise<Decision | undefined>;
  history: History;
  notify: (text: string) => void;
}

/** Only what was said determines the setup. Saving a prompt must not request another model call. */
export function contextOf(state: State, d: Slotted) {
  const segments = state.decisions
    .filter((item) => item.kind === "segment")
    .sort((a, b) => a.at - b.at);
  const segment = d.kind === "closing" ? segments.at(-1) : d;
  if (!segment) return;
  const end =
    segments.find((s) => s.at > segment.at)?.at ??
    state.decisions.find((s) => s.kind === "show")!.range.end;
  const cuts = state.decisions
    .filter((s) => s.kind === "cut")
    .map((s) => s.range)
    .filter((r) => r.end > segment.at && r.start < end);
  return { id: segment.id, key: JSON.stringify([segment.id, segment.at, end, cuts]) };
}

function candidates(work: Work) {
  return (
    work.candidates
      ?.map((result, index) => {
        if (!("file" in result)) return `<span>${failure(result)}</span>`;
        const selected = result.file === work.still;
        return `<button data-candidate="${index}" aria-pressed="${selected}" title="${esc(result.reply)}">
      <img src="${fileUrl(result.file)}" alt="Still ${index + 1}"><b>${selected ? "Selected" : `Pick ${index + 1}`}</b></button>`;
      })
      .join("") ?? ""
  );
}

export function slots(jobs: Jobs, actions: Actions) {
  const drafts = new Map<string, Work>();
  const setups = new Map<string, Setup | "loading" | { error: string }>();
  const shown = new WeakMap<HTMLElement, Candidate[]>();
  let models: Model[] = [];
  let catalogueError = "";
  function workFor(d: Slotted) {
    let work = drafts.get(d.id);
    if (!work) {
      work = { seconds: d.kind === "closing" ? 12 : 8, pending: new Set(), messages: {} };
      drafts.set(d.id, work);
    }
    const { seconds } = work;
    work.model ??= models.find((m) => price(m, seconds) !== null);
    return work;
  }
  function latest(id: string) {
    const found = actions.state().decisions.find((d) => d.id === id);
    if (!found || !("slot" in found)) throw Error("The slot no longer exists.");
    return found;
  }
  function setupView(d: Slotted) {
    const context = contextOf(actions.state(), d);
    if (!context) return "<small>No segment to summarize.</small>";
    const setup = setups.get(context.key);
    if (setup === "loading") return "Reading segment…";
    const label = d.kind === "closing" ? "Last segment setup" : "Segment setup";
    if (!setup || "error" in setup)
      return `<button class="soft" data-slot="setup">${icon("script")}Get ${label.toLowerCase()}</button>${setup ? `<p>${esc(setup.error)}</p>` : ""}`;
    return `<details open><summary>${label}</summary><b>${esc(setup.topic)}</b><ul>${setup.bullets.map((line) => `<li>${esc(line)}</li>`).join("")}</ul></details>`;
  }
  function draw() {
    const d = actions.selected();
    if (!("slot" in d)) return;
    const work = workFor(d);
    const button = (action: string) => el<HTMLButtonElement>(`[data-slot="${action}"]`);
    const setup = el("#setup");
    const collapsed = setup.querySelector("details")?.open === false;
    setup.innerHTML = setupView(d);
    if (collapsed) setup.querySelector("details")?.removeAttribute("open");
    for (const name of ["stillPrompt", "motionPrompt"] as const) {
      const busy = work.pending.has(name);
      el<HTMLTextAreaElement>(`#${name}`).readOnly = busy;
      button(name).innerHTML = `${icon("magic")}${busy ? "Enhancing…" : "Enhance"}`;
      button(name).disabled = busy || (name === "motionPrompt" && !work.still);
      el<HTMLButtonElement>(`[data-undo="${name}"]`).disabled = busy;
    }
    button("stills").disabled = work.pending.has("stills") || work.pending.has("stillPrompt");
    button("stills").textContent = work.pending.has("stills")
      ? "Generating stills…"
      : "Generate 3 stills";
    const gallery = el("#candidates");
    if (work.candidates && shown.get(gallery) !== work.candidates) {
      gallery.innerHTML = candidates(work);
      shown.set(gallery, work.candidates);
    }
    el("#seconds").innerHTML = lengths(work.seconds);
    const { model } = work;
    const credits = model && price(model, work.seconds);
    button("models").innerHTML = model
      ? `${modelLabel(model)}${icon("down")}`
      : esc(catalogueError || "Loading models…");
    const available =
      !!work.still &&
      !!model &&
      !work.pending.has("motionPrompt") &&
      !work.pending.has("video") &&
      !work.pending.has("bakeoff");
    button("bakeoff").disabled = !available;
    button("video").disabled = !available || credits == null || !jobs.ledger;
    const cost = credits != null && jobs.ledger ? ` · ${dollars(credits, jobs.ledger)}` : "";
    button("video").textContent = work.pending.has("video")
      ? "Generating video…"
      : `Generate video${cost}`;
    button("bakeoff").textContent = work.pending.has("bakeoff") ? "Running…" : "Bake-off…";
    el("#outcome").innerHTML =
      (work.results
        ? `<button data-slot="compare" ${work.pending.has("video") ? "disabled" : ""}>Compare bake-off results ${icon("right")}</button>`
        : "") +
      (d.slot.video
        ? `<small title="${esc(d.slot.video.path)}">Video in slot · ${esc(d.slot.video.path.split("/").at(-1)!)}</small>`
        : "") +
      (credits === null ? `<small>Choose a model that supports ${work.seconds}s.</small>` : "") +
      (!work.still ? "<small>Pick a still for motion and video.</small>" : "") +
      Object.values(work.messages)
        .map((text) => `<p>${esc(text)}</p>`)
        .join("");
  }
  async function loadModels() {
    try {
      models = await get<Model[]>("/api/models");
      if (!models.length) throw Error("No video models available");
    } catch (error) {
      catalogueError = `${errorText(error)} · Retry`;
    }
    draw();
  }
  void loadModels();
  async function setup(d: Slotted) {
    const context = contextOf(actions.state(), d);
    if (!context || setups.get(context.key) === "loading") return;
    setups.set(context.key, "loading");
    draw();
    try {
      setups.set(context.key, await get<Setup>(`/api/setup/${encodeURIComponent(context.id)}`));
    } catch (error) {
      setups.set(context.key, { error: errorText(error) });
    }
    draw();
  }
  async function enhance(d: Slotted, work: Work, name: Prompt) {
    const text = d.slot[name];
    if (!text.trim()) return actions.notify("Write a prompt first.");
    if (work.pending.has(name)) return;
    const still = name === "motionPrompt" ? work.still : undefined;
    if (name === "motionPrompt" && !still) return actions.notify("Pick a still first.");
    work.pending.add(name);
    draw();
    try {
      const result = await post<{ text: string }>("/api/enhance", {
        text,
        target: still ? "video" : "still",
        still,
      });
      const current = latest(d.id);
      if (current.slot[name] !== text || (still && still !== work.still))
        throw Error("Prompt or still changed while enhancing. Kept the newer edit.");
      if (await actions.put({ ...current, slot: { ...current.slot, [name]: result.text } }))
        actions.history.set(d.id, { ...actions.history.get(d.id), [name]: text });
    } finally {
      work.pending.delete(name);
      draw();
    }
  }
  function finished(work: Work, kind: Generation, job: Job) {
    work.pending.delete(kind);
    if (job.state === "failed") work.messages[kind] = job.message ?? "Job failed";
    if (job.state === "done") {
      if (job.kind === "stills") {
        work.candidates = job.result.candidates;
        work.still = undefined;
      } else if (job.kind === "video" && "refused" in job.result)
        work.messages.video = `Refused: ${job.result.refused}`;
      else if (job.kind === "bakeoff") work.results = job.result;
    }
    draw();
  }
  async function generate(d: Slotted, work: Work, kind: Generation, choices?: Model[]) {
    if (work.pending.has(kind)) return;
    const prompt = kind === "stills" ? d.slot.stillPrompt : d.slot.motionPrompt;
    if (!prompt.trim()) return actions.notify("Write a prompt first.");
    if (kind !== "stills" && (!work.still || !work.model || !jobs.ledger))
      return actions.notify("A still, model and current price are required.");
    if (kind === "video" && work.model && price(work.model, work.seconds) === null)
      return actions.notify("Choose a model that supports this length.");
    const url =
      kind === "bakeoff" ? "/api/bakeoff" : `/api/slots/${encodeURIComponent(d.id)}/${kind}`;
    const body =
      kind === "stills"
        ? { prompt, count: 3 }
        : {
            prompt,
            still: work.still,
            seconds: work.seconds,
            ...(choices ? { models: choices.map((m) => m.id) } : { model: work.model?.id }),
          };
    delete work.messages[kind];
    work.pending.add(kind);
    draw();
    try {
      await jobs.start(kind, url, body, {
        owner: { id: d.id, label: nameOf(d) },
        finish: (job) => finished(work, kind, job),
      });
    } catch (error) {
      work.pending.delete(kind);
      work.messages[kind] = errorText(error);
      draw();
    }
  }
  async function action(button: HTMLButtonElement, d: Slotted) {
    if (actions.selected().id !== d.id) return;
    const work = workFor(d);
    const { slot, candidate, seconds } = button.dataset;
    if (seconds) work.seconds = seconds === "12" ? 12 : 8;
    if (candidate) {
      const result = work.candidates?.[Number(candidate)];
      if (result && "file" in result) {
        work.still = result.file;
        for (const item of document.querySelectorAll<HTMLButtonElement>("#candidates button")) {
          const selected = item.dataset.candidate === candidate;
          item.setAttribute("aria-pressed", String(selected));
          item.querySelector("b")!.textContent = selected
            ? "Selected"
            : `Pick ${Number(item.dataset.candidate) + 1}`;
        }
      }
    }
    if (slot === "setup") return setup(d);
    if (slot === "stillPrompt" || slot === "motionPrompt") return enhance(d, work, slot);
    if (slot === "stills" || slot === "video") return generate(d, work, slot);
    if (slot === "compare" && work.results) {
      return compareVideos(
        work.results,
        models,
        async (video) => {
          const current = latest(d.id);
          return !!(await actions.put({ ...current, slot: { ...current.slot, video } }));
        },
        actions.notify,
      );
    }
    if (slot === "models" || slot === "bakeoff") {
      if (slot === "bakeoff" && !d.slot.motionPrompt.trim())
        return actions.notify("Write a motion prompt first.");
      if (!work.model) return loadModels();
      if (!jobs.ledger) {
        await jobs.balance();
        if (!jobs.ledger) return;
      }
      const still = work.still;
      picker({
        models,
        ledger: jobs.ledger,
        seconds: work.seconds,
        model: work.model,
        select(model, seconds) {
          work.model = model;
          work.seconds = seconds;
          draw();
        },
        bake:
          slot === "bakeoff"
            ? (choices, seconds) => {
                const current = actions.selected();
                if (
                  current.id !== d.id ||
                  !("slot" in current) ||
                  current.slot.motionPrompt !== d.slot.motionPrompt ||
                  work.still !== still
                )
                  return actions.notify(
                    "Slot inputs changed. Check them before starting the bake-off.",
                  );
                work.seconds = seconds;
                void generate(d, work, "bakeoff", choices);
              }
            : undefined,
      });
    }
    draw();
  }
  return {
    draw,
    action: (button: HTMLButtonElement, d: Slotted) => {
      action(button, d).catch((error) => actions.notify(errorText(error)));
    },
  };
}

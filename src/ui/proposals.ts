import { CODING_OPENING_PICTURE_FRAMES, OPENING_PICTURE_FRAMES } from "../core/rules.ts";
import { overlaps, timecode } from "../core/time.ts";
import type { Decision } from "../core/types.ts";
import { get, post, type Proposal, type ProposalSummary } from "./api.ts";
import type { Jobs } from "./jobs.ts";
import type { State } from "./timeline.ts";
import { clock, el, errorText, esc, listed, nameOf, panel } from "./view.ts";

function position(d: Decision) {
  if (d.kind === "opening" || d.kind === "closing" || d.kind === "art") return "";
  if (d.kind === "segment") return timecode(d.at);
  return `${timecode(d.range.start)}–${timecode(d.range.end)}`;
}
function equivalent(a: Decision, b: Decision) {
  if (a.kind !== b.kind) return false;
  if (a.kind === "segment" && b.kind === "segment") return a.at === b.at || a.title === b.title;
  if (a.kind === "cut" || a.kind === "picture") return "range" in b && overlaps(a.range, b.range);
  return true;
}
function filled(d: Decision) {
  return "slot" in d && (d.slot.video !== null || d.slot.voiceOver !== null);
}
function content(d: Decision, carry: boolean) {
  switch (d.kind) {
    case "cut":
      return [d.certainty, d.cover];
    case "picture":
      return d.layout;
    case "segment":
      return [d.title, carry ? null : d.slot];
    case "closing":
      return carry ? null : d.slot;
    default:
      return null;
  }
}

/**
 * A rerun names segments and cuts after their start frames. Only pair unambiguous moves.
 * The art decision is no part of the comparison: Apply keeps it and no proposal holds one.
 * Nor is the opening.
 */
export function changes(current: readonly Decision[], proposed: readonly Decision[]) {
  const compared = listed(current).filter(({ kind }) => kind !== "opening");
  const removed = new Set(compared);
  const added = new Set(listed(proposed));
  const moved: { before: Decision; after: Decision }[] = [];
  const updated: Decision[] = [];
  function pair(before: Decision, after: Decision) {
    removed.delete(before);
    added.delete(after);
    if (position(before) !== position(after)) {
      moved.push({ before, after });
      return;
    }
    // A filled slot at the exact same point is its own nearest match on Apply.
    const carry = filled(before);
    if (JSON.stringify(content(before, carry)) !== JSON.stringify(content(after, carry)))
      updated.push(after);
  }
  for (const before of compared) {
    const match = proposed.find((d) => d.kind === before.kind && d.id === before.id);
    if (match) pair(before, match);
  }
  for (const before of removed) {
    const matches = [...added].filter((after) => equivalent(before, after));
    const match = matches[0];
    if (
      matches.length === 1 &&
      match &&
      [...removed].filter((d) => equivalent(d, match)).length === 1
    )
      pair(before, match);
  }
  const dropped = [...removed].filter((d) => !filled(d) || proposed.some((p) => p.kind === d.kind));
  return { added: [...added], removed: dropped, moved, updated };
}

/** The proposer creates empty slots. Apply keeps all existing bumpers; closing length is fixed. */
export function runningTime(current: readonly Decision[], proposal: Proposal) {
  // Its timeline has the show's own credits: Apply keeps the opening that is chosen.
  const isCoding = current.some((d) => d.kind === "opening" && d.credits === "coding");
  const longer = isCoding ? CODING_OPENING_PICTURE_FRAMES - OPENING_PICTURE_FRAMES : 0;
  const own = proposal.timeline.frames + longer;
  if (proposal.decisions.some((d) => d.kind === "segment" && d.slot.video))
    return { frames: own, note: " · before slot carry-over" };
  const bumpers = current.reduce(
    (sum, d) => sum + (d.kind === "segment" ? (d.slot.video?.frames ?? 0) : 0),
    0,
  );
  return {
    frames: own + bumpers,
    note: bumpers ? " · includes retained bumpers" : "",
  };
}
function comparison(state: State, proposal: Proposal) {
  const { added, removed, moved, updated } = changes(state.decisions, proposal.decisions);
  const { frames, note } = runningTime(state.decisions, proposal);
  const delta = frames - state.timeline.frames;
  const sign = delta < 0 ? "−" : delta > 0 ? "+" : "";
  const item = (d: Decision, timing = position(d)) =>
    `<li title="${esc(d.reason)}">${esc(nameOf(d))}<small>${timing}</small></li>`;
  const group = (name: string, lines: string[]) =>
    lines.length ? `<b>${name} · ${lines.length}</b><ul>${lines.join("")}</ul>` : "";
  const rows =
    group(
      "Added",
      added.map((d) => item(d)),
    ) +
    group(
      "Removed",
      removed.map((d) => item(d)),
    ) +
    group(
      "Moved",
      moved.map(({ before, after }) => item(after, `${position(before)} → ${position(after)}`)),
    ) +
    group(
      "Updated",
      updated.map((d) => item(d)),
    );
  return `<div class="row"><b>Proposal ${proposal.n} vs revision ${state.revision}</b><strong>${sign}${timecode(Math.abs(delta))}</strong></div>
    <small>Running time ${timecode(state.timeline.frames)} → ${timecode(frames)}${note}</small>
    ${rows ? `<p>Decision times in source · mm:ss:ff</p>${rows}` : "<p>No edit changes.</p>"}
    <small>Replaces current decisions. What is in a slot carries over: its prompts, stills, videos and voice-over.</small>
    <button class="primary" id="apply">Apply proposal ${proposal.n}</button>`;
}

export function startingPoint(
  jobs: Jobs,
  state: () => State,
  apply: (next: State) => void,
  notify: (text: string) => void,
) {
  const root = el("#proposals");
  const runs = el("#runs");
  const detail = el("#comparison");
  const propose = el<HTMLButtonElement>("#propose");
  let selected: Proposal | undefined;
  let number: number | undefined;
  let query = 0;
  function compare() {
    if (!selected) return;
    const { n } = selected;
    const before = state();
    detail.innerHTML = comparison(before, selected);
    const button = el<HTMLButtonElement>("#apply");
    button.onclick = async () => {
      button.disabled = true;
      try {
        const next = await post<State>(`/api/proposals/${n}/apply`, { revision: before.revision });
        apply(next);
        panel();
        notify(`Applied proposal ${n} · revision ${next.revision}`);
      } catch (error) {
        notify(errorText(error));
        button.disabled = false;
      }
    };
  }
  async function pick(n: number) {
    selected = undefined;
    number = n;
    for (const button of runs.querySelectorAll("button"))
      button.setAttribute("aria-pressed", String(Number(button.dataset.n) === n));
    detail.textContent = "Comparing…";
    try {
      const proposal = await get<Proposal>(`/api/proposals/${n}`);
      if (number !== n) return;
      selected = proposal;
      compare();
    } catch (error) {
      if (number === n) detail.textContent = errorText(error);
    }
  }
  async function list() {
    if (root.hidden) return;
    const ticket = ++query;
    try {
      const summaries = await get<ProposalSummary[]>("/api/proposals");
      if (ticket !== query) return;
      runs.innerHTML =
        summaries
          .reverse()
          .map(
            (p) => `<button data-n="${p.n}" aria-pressed="${p.n === number}">
        <b>#${p.n} · ${esc(p.runner)}</b> ${clock(p.frames)} · ${p.cuts} cuts · ${p.segments} segments
        <small>${esc(new Date(p.createdAt).toLocaleString())}${p.note ? ` · ${esc(p.note)}` : ""}</small></button>`,
          )
          .join("") || "No proposals yet.";
      for (const button of runs.querySelectorAll("button"))
        button.onclick = () => pick(Number(button.dataset.n));
    } catch (error) {
      if (ticket === query) runs.textContent = errorText(error);
    }
  }
  el("#starting").onclick = () => {
    panel(root.hidden ? "proposals" : undefined);
    void list();
  };
  propose.onclick = async () => {
    const note = el<HTMLTextAreaElement>("#note");
    propose.disabled = true;
    try {
      await jobs.start("starting-point", "/api/starting-point", { note: note.value.trim() });
    } catch (error) {
      propose.disabled = false;
      notify(errorText(error));
    }
  };
  return { list, compare };
}

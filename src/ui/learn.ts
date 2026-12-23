import { get, post, type Job, type Lesson } from "./api.ts";
import type { Jobs } from "./jobs.ts";
import { el, errorText, esc, panel } from "./view.ts";

function diffLine(line: string, index: number) {
  let kind = "context";
  if (index < 2 && /^(---|\+\+\+) /.test(line)) kind = "file";
  else if (line.startsWith("@@")) kind = "hunk";
  else if (line.startsWith("-")) kind = "removed";
  else if (line.startsWith("+")) kind = "added";
  return `<span class="${kind}">${esc(line)}</span>`;
}

export function lessonBody({ corrections, reasons, diff, replay }: Lesson) {
  const list = (items: string[]) =>
    items.length ? `<ul>${items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>` : "";
  const score = (title: string, text: string) =>
    `<div><b>${title}</b><pre>${esc(text)}</pre></div>`;
  return `${corrections.length ? `<h3>What you changed</h3>${list(corrections)}` : ""}
    ${diff ? `<h3>Proposed instructions</h3><pre class="diff">${diff.replace(/\n$/, "").split("\n").map(diffLine).join("")}</pre>` : "<h3>Nothing to learn.</h3>"}
    ${reasons.length ? `<h3>Why</h3>${list(reasons)}` : ""}
    ${replay ? `<h3>Replay</h3><div class="scores">${score("Before", replay.before)}${score("After", replay.after)}</div>${list(replay.changes)}` : ""}`;
}

/** Closing the panel keeps the draft for review. Only Dismiss or a successful Accept clears it. */
export function learn(jobs: Jobs, notify: (message: string) => void, recording: () => boolean) {
  const button = el<HTMLButtonElement>("#learn");
  const root = el("#lesson");
  const body = el("#lesson-body");
  const status = el("#lesson-status");
  const accept = el<HTMLButtonElement>("#accept-lesson");
  const dismiss = el<HTMLButtonElement>("#dismiss-lesson");
  let result: Lesson | undefined;
  /** The Learn job whose lesson is shown. */
  let shown: string | undefined;
  /** Which question for the waiting lesson counts: none that was asked before something changed. */
  let asked = 0;
  function busy() {
    asked += 1;
    button.disabled = true;
    button.classList.add("busy");
    button.textContent = "Learning…";
  }

  function idle() {
    asked += 1;
    result = undefined;
    button.disabled = false;
    button.classList.remove("busy");
    button.textContent = "Learn";
    if (!root.hidden) panel();
  }
  function finished(job: Job, show = true) {
    if (job.state === "failed") return idle();
    if (job.state !== "done" || job.kind !== "learn") throw Error("Expected a finished Learn job");
    result = job.result;
    shown = job.job;
    button.disabled = false;
    button.classList.remove("busy");
    button.textContent = "Review lesson";
    el("#draft").textContent = result.lesson ? `Draft ${result.lesson}` : "";
    body.innerHTML = lessonBody(result);
    accept.hidden = !result.lesson || !result.diff;
    status.textContent = accept.hidden
      ? "No changes proposed."
      : "Accept updates the proposer’s instructions.";
    if (!show) return;
    if (recording() || document.querySelector(".panel:not([hidden]), dialog[open]"))
      notify("Learn finished · Review lesson");
    else panel("lesson");
    body.scrollTop = 0;
  }
  button.onclick = async () => {
    if (result) return panel(root.hidden ? "lesson" : undefined);
    busy();
    try {
      const finish = (job: Job) => finished(job);
      await jobs.start("learn", "/api/learn", { replay: true }, { finish });
    } catch (error) {
      idle();
      notify(errorText(error));
    }
  };
  dismiss.onclick = async () => {
    try {
      const { job } = await post<{ job: Job | null }>("/api/learn/dismiss", { job: shown });
      idle();
      // Another page can have learned since: that lesson still waits.
      if (job !== null) finished(job, false);
    } catch (error) {
      notify(errorText(error));
    }
  };
  accept.onclick = async () => {
    if (!result?.lesson || !result.diff) throw Error("No lesson to accept");
    dismiss.disabled = accept.disabled = true;
    status.textContent = "Updating instructions…";
    try {
      const response = await post<{ accepted: boolean }>("/api/learn/accept", {
        lesson: result.lesson,
      });
      if (!response.accepted) throw Error("Lesson was not accepted.");
      idle();
      notify("Proposer’s instructions updated.");
    } catch (error) {
      status.textContent = errorText(error);
      if (root.hidden) notify(errorText(error));
    } finally {
      dismiss.disabled = accept.disabled = false;
    }
  };
  return {
    /** A page that was loaded again has the lesson that waits, or the Learn that runs. */
    async adopt(list: readonly Job[], open = false) {
      if (result) return;
      const running = list.findLast(({ kind, state }) => kind === "learn" && state === "running");
      if (running) {
        if (button.disabled) return;
        busy();
        return jobs.subscribe(running.job, (job) => finished(job));
      }
      const mine = ++asked;
      try {
        const { job } = await get<{ job: Job | null }>("/api/learn");
        if (mine !== asked || result || job === null) return;
        finished(job, false);
        if (open && !document.querySelector(".panel:not([hidden])")) panel("lesson");
      } catch (error) {
        notify(errorText(error));
      }
    },
  };
}

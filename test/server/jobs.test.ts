// Goal: a job's name is not used again by the next run of the server. A page
// that stays open across a restart keeps the jobs it saw end, and takes a
// running job under a name it knows as ended for a late echo.
// Method: two job lists as two runs would make them, and the page's own
// record of jobs fed with both runs' events.
import { expect, it } from "vitest";
import type { JobEvent } from "../../src/server/api.ts";
import { createJobs } from "../../src/server/jobs.ts";
import { jobBook } from "../../src/ui/jobs.ts";

function run(name: string | undefined, told: JobEvent[]) {
  return createJobs({
    tell: (event) => told.push(event),
    log: () => {},
    ...(name === undefined ? {} : { run: name }),
  });
}

async function settled(told: JobEvent[], job: string): Promise<void> {
  for (let turn = 0; turn < 100; turn++) {
    if (told.some((event) => event.job === job && event.state !== "running")) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`${job} did not end`);
}

it("names a job by its kind, its run and its number", () => {
  const told: JobEvent[] = [];
  expect(run("r1", told).start("voice-over", async () => null)).toBe("voice-over-r1-1");
  expect(run(undefined, told).start("voice-over", async () => null)).toBe("voice-over-1");
});

it("lets a page that saw one run's job end follow the next run's", async () => {
  const told: JobEvent[] = [];
  const book = jobBook();
  const first = run("r1", told).start("voice-over", async () => null);
  await settled(told, first);
  for (const event of told) book.receive(event as never);

  const later: JobEvent[] = [];
  const second = run("r2", later).start("voice-over", () => new Promise(() => {}));
  expect(second).not.toBe(first);
  expect(book.receive(later[0] as never)).toBe(true);
  expect(book.latest.get(second)?.state).toBe("running");
});

it("tells how far a job is and what it is doing in one event, and never goes back", async () => {
  const told: JobEvent[] = [];
  const job = run(undefined, told).start(
    "stills",
    async (report) => {
      report.update(0.5, "1 of 2 agents finished");
      report.update(0.25, "still 1 of 2");
      report.update(1, "2 of 2 agents finished");
      return null;
    },
    { measured: true },
  );
  await settled(told, job);
  expect(told.map((event) => [event.state, event.progress, event.message])).toEqual([
    ["running", 0, undefined],
    ["running", 0.5, "1 of 2 agents finished"],
    ["running", 0.5, "still 1 of 2"],
    ["running", 1, "2 of 2 agents finished"],
    ["done", 1, undefined],
  ]);
});

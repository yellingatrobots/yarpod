import { deepStrictEqual } from "node:assert/strict";
import { Jobs, type JobEnd, type Job } from "../../src/generate/jobs.ts";
import { random, invoke } from "./run.ts";
const pick = random(1932);
for (let run = 0; run < 50; run++) {
  const limits = { stills: 1 + pick(3), video: 1 + pick(6) };
  const jobs = new Jobs(limits);
  const record: Job[] = [];
  jobs.subscribe((j) => record.push(j));
  const gates = [];
  const commands = [];
  for (let i = 0; i < 30; i++) {
    const kind = pick(2) ? "stills" : "video";
    const gate = Promise.withResolvers<JobEnd>();
    gates.push(gate);
    jobs.add(kind, String(i), () => gate.promise);
    commands.push({ kind, label: String(i) });
  }
  for (let i = 0; i < 30; i++) {
    const active = jobs.list().filter((job) => job.state === "running");
    const job = active[pick(active.length)]!;
    const gate = gates[Number(job.label)]!;
    const how = pick(3);
    if (how === 0) gate.reject(Error("broken"));
    else gate.resolve({ refusedWith: how === 1 ? "no" : null, result: job.label });
    commands.push({ id: job.id, how });
    await jobs.settled(job.id);
  }
  deepStrictEqual(invoke({ op: "generateJobs", limits, commands }), { record, jobs: jobs.list() });
}
console.log("jobs: 50 random schedules, 4500 transitions passed");

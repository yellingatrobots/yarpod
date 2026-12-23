// Run by store.test.ts in a process whose files may not grow past a limit:
// commits one small change, one that does not fit, and one small one again.
import type { Decision } from "../../src/core/types.ts";
import { openStore } from "../../src/server/store.ts";
import { cut, show } from "./helpers.ts";

const dir = process.argv[2]!;
const store = await openStore({
  dir,
  now: () => new Date(0),
  secret: async () => null,
  defaults: [show(0, 10)],
  log: (message) => console.log(message),
});
let accepted: Decision[] = [show(0, 10)];
async function commit(revision: number, id: string, reason: string): Promise<void> {
  const decision = { ...cut(id, 2, 4), reason };
  const decisions = [...accepted, decision];
  try {
    await store.commit({ revision, decisions, ops: [{ op: "put", decision }] });
    accepted = decisions;
    console.log(`${id}: in the log`);
  } catch (error) {
    console.log(`${id}: ${(error as { code?: string }).code}`);
  }
}
await commit(1, "small", "");
await commit(2, "large", "x".repeat(200_000));
await commit(2, "after", "");

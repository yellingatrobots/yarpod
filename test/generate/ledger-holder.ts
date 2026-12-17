// One holder of a ledger file, as its own process: opens the ledger, waits for
// the moment every holder was given, then tries `attempts` times to reserve
// one credit and prints how many reservations it made. Run by ledger.test.ts,
// several at once on one file.
import { CeilingError, openLedger } from "../../src/generate/ledger.ts";

const [path, ceilingUsd, attempts, startAt] = process.argv.slice(2);
if (
  path === undefined ||
  ceilingUsd === undefined ||
  attempts === undefined ||
  startAt === undefined
) {
  throw new Error("usage: ledger-holder.ts <ledger file> <ceiling in USD> <attempts> <start, ms>");
}
const ledger = openLedger(path, { ceilingUsd: Number(ceilingUsd) });
const wait = Number(startAt) - Date.now();
if (wait > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
let made = 0;
for (let attempt = 0; attempt < Number(attempts); attempt += 1) {
  try {
    ledger.reserve(`holder-${process.pid}`, 1);
    made += 1;
  } catch (error) {
    if (!(error instanceof CeilingError)) throw error;
  }
}
process.stdout.write(`${made}\n`);

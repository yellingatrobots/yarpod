/**
 * The episode's credit ledger as events (ADR 0006): what was reserved and
 * released is in the event log, and the ceiling is held against it. An entry
 * is in the log before anything it pays for is sent.
 *
 * Reservations are counted the moment they are asked for, so two asked for at
 * once cannot both take what is left. One server has the episode at a time.
 */
import { projectCredits } from "../core/generation.ts";
import {
  CEILING_USD_DEFAULT,
  CREDITS_PER_USD,
  Ledger,
  readEntries,
  type CreditLedger,
  type LedgerEntry,
} from "../generate/ledger.ts";
import type { Store } from "./store.ts";

export interface EpisodeCredits extends CreditLedger {
  /**
   * Give back what stands reserved under a label: for work that is known never
   * to have been sent, before it is asked for again or given up on.
   */
  releaseUnsent(label: string): Promise<void>;
}

/**
 * Open the ledger. Entries in the `ledger.jsonl` of an older yarpod are
 * copied to the log, once; the file is left as it is.
 */
export async function openCredits(
  store: Pick<Store, "events" | "record">,
  olderPath: string,
  ceilingUsd = CEILING_USD_DEFAULT,
): Promise<EpisodeCredits> {
  if (!store.events().some(({ type }) => type === "credits-imported")) {
    const entries = readEntries(olderPath);
    if (entries.length > 0) await store.record({ type: "credits-imported", entries });
  }
  let made: LedgerEntry | null = null;
  const ledger = new Ledger(
    ceilingUsd * CREDITS_PER_USD,
    projectCredits(store.events()),
    (entry) => (made = entry),
  );
  /** The entry that a change of the ledger just made. */
  function entryOf(change: () => unknown): LedgerEntry {
    made = null;
    change();
    if (made === null) throw new Error("assertion failed: a change of the ledger is an entry");
    return made;
  }
  async function release(id: string, reason: string): Promise<void> {
    // Written first: credits that a restart would count again are not given out.
    await store.record({ type: "credits-released", id, reason });
    ledger.release(id, reason);
  }
  return {
    get ceilingCredits() {
      return ledger.ceilingCredits;
    },
    get totalCredits() {
      return ledger.totalCredits;
    },
    async reserve(label, credits) {
      const entry = entryOf(() => ledger.reserve(label, credits));
      if (entry.op !== "reserve") throw new Error("assertion failed: a reservation was made");
      try {
        await store.record({ type: "credits-reserved", id: entry.id, credits: entry.credits });
      } catch (error) {
        // Not in the log, so not made: nothing is sent for it.
        ledger.release(entry.id, "it could not be written down");
        throw error;
      }
      return entry.id;
    },
    release,
    async releaseUnsent(label) {
      const standing = new Set<string>();
      for (const entry of projectCredits(store.events())) {
        if (entry.op === "release") standing.delete(entry.id);
        else if (entry.id.endsWith(`:${label}`)) standing.add(entry.id);
      }
      for (const id of standing) await release(id, "nothing was sent before the server stopped");
    },
  };
}

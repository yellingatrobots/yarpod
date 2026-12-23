/**
 * A change to the decisions, from untrusted JSON to a new list. Pure: the
 * server decides what to do with the result.
 */
import * as events from "../core/events.ts";
import type { ChangeRequest, Op } from "./api.ts";

/** What is wrong with a request. The server answers with `status` and the message. */
export class RequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The most ops one request may carry. A proposer's whole edit is a few hundred. */
export const OPS_PER_REQUEST_MAX = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Run a part of core on a request: what it finds wrong is the request's fault, with this status. */
function asked<Result>(status: number, work: () => Result): Result {
  try {
    return work();
  } catch (error) {
    if (error instanceof events.EventError) throw new RequestError(status, error.message);
    throw error;
  }
}

/** The body of `POST /api/decisions`, or a RequestError (400) naming what is wrong. */
export function parseChangeRequest(value: unknown): ChangeRequest {
  if (!isRecord(value)) throw new RequestError(400, "the body is not an object");
  const revision = value.revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) {
    throw new RequestError(400, "revision is not a whole number");
  }
  const ops = value.ops;
  if (!Array.isArray(ops)) throw new RequestError(400, "ops is not a list");
  if (ops.length === 0) throw new RequestError(400, "ops is empty: nothing to change");
  if (ops.length > OPS_PER_REQUEST_MAX) {
    throw new RequestError(400, `more than ${OPS_PER_REQUEST_MAX} ops in one request`);
  }
  return {
    revision,
    ops: ops.map((op: unknown, index) => asked(400, () => events.parseOp(op, `ops[${index}]`))),
  };
}

/** The ops of a request applied as core applies them. Removing what is not there is a 422. */
export function applyOps(decisions: readonly events.RawDecision[], ops: readonly Op[]) {
  return asked(422, () => events.applyOps(decisions, ops));
}

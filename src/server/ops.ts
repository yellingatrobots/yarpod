/**
 * A change to the decisions, from untrusted JSON to a new list. Pure: the
 * server decides what to do with the result.
 */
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

function parseOp(value: unknown, index: number): Op {
  if (!isRecord(value)) throw new RequestError(400, `ops[${index}] is not an object`);
  if (value.op === "put") {
    const decision = value.decision;
    if (!isRecord(decision)) {
      throw new RequestError(400, `ops[${index}].decision is not an object`);
    }
    const id = decision.id;
    if (typeof id !== "string" || id === "") {
      throw new RequestError(400, `ops[${index}].decision.id is not a non-empty string`);
    }
    return { op: "put", decision: { ...decision, id } };
  }
  if (value.op === "remove") {
    const id = value.id;
    if (typeof id !== "string" || id === "") {
      throw new RequestError(400, `ops[${index}].id is not a non-empty string`);
    }
    return { op: "remove", id };
  }
  throw new RequestError(400, `ops[${index}].op is neither "put" nor "remove"`);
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
  return { revision, ops: ops.map((op: unknown, index) => parseOp(op, index)) };
}

/**
 * The ops applied in order to a copy. `put` replaces the decision with the
 * same id where it stands, or adds it at the end. Removing a decision that is
 * not there is an error (422), so a change never does less than it says.
 */
export function applyOps(decisions: readonly { readonly id: string }[], ops: readonly Op[]) {
  const result: { readonly id: string }[] = [...decisions];
  for (const op of ops) {
    const id = op.op === "put" ? op.decision.id : op.id;
    const index = result.findIndex((decision) => decision.id === id);
    if (op.op === "put") {
      if (index === -1) result.push(op.decision);
      else result[index] = op.decision;
    } else {
      if (index === -1) throw new RequestError(422, `no decision with id ${JSON.stringify(id)}`);
      result.splice(index, 1);
    }
  }
  return result;
}

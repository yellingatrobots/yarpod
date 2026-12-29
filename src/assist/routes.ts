import { claude, codex, type ModelRequest } from "./runners.ts";

const shortForm = {
  // One segment or a few lines of direction, not a whole edit.
  deadlineMs: 2 * 60 * 1000,
  choices: {
    claude: <R extends ModelRequest>(request: R) =>
      claude({ ...request, model: "fable", effort: "medium" }),
    codex: <R extends ModelRequest>(request: R) => codex(request),
  },
} as const;

export const routes = {
  setup: { ...shortForm, default: "claude" },
  enhance: {
    ...shortForm,
    default: "codex",
    withStill: { codex, claude: undefined },
  },
  proposer: {
    default: "claude",
    // One full transcript and a structured answer at high effort. An episode of 90 minutes
    // takes about 4 minutes, and one run in eight took more than 5.
    deadlineMs: 10 * 60 * 1000,
    choices: {
      claude: <R extends ModelRequest>(request: R) =>
        claude({ ...request, model: "fable", effort: "high" }),
      codex: <R extends ModelRequest>(request: R) => codex(request),
    },
  },
  edges: {
    // What is said around a handful of cuts in, two numbers for each out.
    deadlineMs: 5 * 60 * 1000,
    choices: {
      claude: <R extends ModelRequest>(request: R) =>
        claude({ ...request, model: "fable", effort: "high" }),
      codex: <R extends ModelRequest>(request: R) => codex(request),
    },
  },
  notes: {
    default: "claude",
    // The whole transcript in, a paragraph or two and a list out.
    deadlineMs: 5 * 60 * 1000,
    choices: shortForm.choices,
  },
  learn: {
    default: "claude",
    // A page of instructions and a list of corrections in, the whole page out.
    deadlineMs: 5 * 60 * 1000,
    choices: {
      claude: <R extends ModelRequest>(request: R) =>
        claude({ ...request, model: "fable", effort: "high" }),
      codex: <R extends ModelRequest>(request: R) => codex(request),
    },
  },
} as const;

export type RunnerChoice = keyof typeof routes.proposer.choices;

export function isRunnerChoice(name: string): name is RunnerChoice {
  return Object.hasOwn(routes.proposer.choices, name);
}

/** The bodies of the routes that start work, from untrusted JSON to typed values. */
import type { RunnerChoice } from "../assist/index.ts";
import { PROMPTS, type PromptName } from "../core/editor.ts";
import {
  STILLS_COUNT_MAX,
  VIDEO_SECONDS,
  videoSecondsOf,
  type VideoSeconds,
} from "../core/rules.ts";
import { varietyOf, type Variety } from "../core/variety.ts";
import { RequestError } from "./ops.ts";

export const RUNNERS = ["claude", "codex"] as const satisfies readonly RunnerChoice[];

/** A prompt is a paragraph or two; this is far more than any real one. */
const TEXT_CHARS_MAX = 20_000;
/** A bake-off of every model in the catalogue is a mistake, not a wish. */
const BAKEOFF_MODELS_MAX = 12;

type Fields = Readonly<Record<string, unknown>>;

export function fieldsOf(value: unknown): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new RequestError(400, "the body is not an object");
  }
  return value as Fields;
}

function textOf(fields: Fields, name: string): string {
  const value = fields[name];
  if (typeof value !== "string" || value.trim() === "") {
    throw new RequestError(400, `${name} is not a non-empty string`);
  }
  if (value.length > TEXT_CHARS_MAX) {
    throw new RequestError(400, `${name} is longer than ${TEXT_CHARS_MAX} characters`);
  }
  return value;
}

function optionalTextOf(fields: Fields, name: string): string | undefined {
  return fields[name] === undefined ? undefined : textOf(fields, name);
}

function secondsOf(fields: Fields): VideoSeconds {
  const seconds = videoSecondsOf(fields.seconds);
  if (seconds === undefined) {
    throw new RequestError(400, `seconds is none of ${VIDEO_SECONDS.join(", ")}`);
  }
  return seconds;
}

export function revisionOf(value: unknown): number {
  const revision = fieldsOf(value).revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) {
    throw new RequestError(400, "revision is not a whole number");
  }
  return revision;
}

function runnerOf(fields: Fields): RunnerChoice | undefined {
  const runner = fields.runner;
  if (runner !== undefined && runner !== "claude" && runner !== "codex") {
    throw new RequestError(400, `runner is not one of ${RUNNERS.join(", ")}`);
  }
  return runner;
}

export function parseStartingPoint(value: unknown): { note?: string; runner?: RunnerChoice } {
  const fields = fieldsOf(value);
  const runner = runnerOf(fields);
  const note = fields.note === undefined || fields.note === "" ? undefined : textOf(fields, "note");
  return { ...(note === undefined ? {} : { note }), ...(runner === undefined ? {} : { runner }) };
}

export function parseEnhance(value: unknown): {
  text: string;
  target: "still" | "video";
  still?: string;
  /** How long the video is to be. */
  seconds?: VideoSeconds;
  /** The prompt's box, when the server is to put the answer in it. */
  box?: { decision: string; prompt: PromptName };
} {
  const fields = fieldsOf(value);
  const target = fields.target;
  if (target !== "still" && target !== "video") {
    throw new RequestError(400, 'target is neither "still" nor "video"');
  }
  const still = optionalTextOf(fields, "still");
  const decision = optionalTextOf(fields, "decision");
  const prompt = PROMPTS.find((name) => name === fields.prompt);
  if ((decision === undefined) !== (fields.prompt === undefined)) {
    throw new RequestError(400, "a prompt's box is a decision and a prompt, or neither");
  }
  if (decision !== undefined && prompt === undefined) {
    throw new RequestError(400, "there is no such prompt");
  }
  return {
    text: textOf(fields, "text"),
    target,
    ...(still === undefined ? {} : { still }),
    ...(fields.seconds === undefined ? {} : { seconds: secondsOf(fields) }),
    ...(decision === undefined || prompt === undefined ? {} : { box: { decision, prompt } }),
  };
}

export interface StillsAsked {
  readonly prompt: string;
  readonly count?: number;
  readonly variety?: Variety;
  /** A still to alter: the prompt is what to change in it. */
  readonly from?: string;
  /** Whether the show's title is to be in the picture. */
  readonly title?: boolean;
}

export function parseStills(value: unknown): StillsAsked {
  const fields = fieldsOf(value);
  const count = fields.count;
  if (
    count !== undefined &&
    (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > STILLS_COUNT_MAX)
  ) {
    throw new RequestError(400, `count is not a whole number from 1 to ${STILLS_COUNT_MAX}`);
  }
  const variety = varietyOf(fields.variety);
  if (fields.variety !== undefined && variety === undefined) {
    throw new RequestError(
      400,
      "variety does not say off, random or an entry of its list for each part",
    );
  }
  const from = optionalTextOf(fields, "from");
  const { title } = fields;
  if (title !== undefined && typeof title !== "boolean") {
    throw new RequestError(400, "title is not true or false");
  }
  return {
    prompt: textOf(fields, "prompt"),
    ...(title === undefined ? {} : { title }),
    ...(from === undefined ? {} : { from }),
    ...(count === undefined ? {} : { count }),
    ...(variety === undefined ? {} : { variety }),
  };
}

export function parsePick(value: unknown): { still: string } {
  return { still: textOf(fieldsOf(value), "still") };
}

export function parseVideo(value: unknown): {
  still: string;
  prompt: string;
  model: string;
  seconds: VideoSeconds;
} {
  const fields = fieldsOf(value);
  return {
    still: textOf(fields, "still"),
    prompt: textOf(fields, "prompt"),
    model: textOf(fields, "model"),
    seconds: secondsOf(fields),
  };
}

export function parseBakeoff(value: unknown): {
  slot: string;
  still: string;
  prompt: string;
  seconds: VideoSeconds;
  models: string[];
} {
  const fields = fieldsOf(value);
  const models = fields.models;
  if (!Array.isArray(models) || models.length === 0) {
    throw new RequestError(400, "models is not a list of at least one model");
  }
  if (models.length > BAKEOFF_MODELS_MAX) {
    throw new RequestError(400, `a bake-off runs at most ${BAKEOFF_MODELS_MAX} models`);
  }
  const ids = models.map((model: unknown) => {
    if (typeof model !== "string" || model === "") {
      throw new RequestError(400, "models holds something that is not a model's id");
    }
    return model;
  });
  if (new Set(ids).size !== ids.length) throw new RequestError(400, "models lists a model twice");
  return {
    slot: textOf(fields, "slot"),
    still: textOf(fields, "still"),
    prompt: textOf(fields, "prompt"),
    seconds: secondsOf(fields),
    models: ids,
  };
}

export function parseRender(value: unknown): { master: boolean } {
  const master = fieldsOf(value).master;
  if (master !== undefined && typeof master !== "boolean") {
    throw new RequestError(400, "master is not true or false");
  }
  return { master: master === true };
}

export function parseVoiceStart(value: unknown): { device?: string } {
  const device = optionalTextOf(fieldsOf(value), "device");
  // podio would read it as an option of its own.
  if (device?.startsWith("-")) throw new RequestError(400, "device starts with a dash");
  // No program can be given an argument that holds one.
  if (device?.includes("\0")) throw new RequestError(400, "device holds a NUL character");
  return device === undefined ? {} : { device };
}

export function parseLearn(value: unknown): { runner?: RunnerChoice; replay: boolean } {
  const fields = fieldsOf(value);
  const runner = runnerOf(fields);
  const replay = fields.replay;
  if (replay !== undefined && typeof replay !== "boolean") {
    throw new RequestError(400, "replay is not true or false");
  }
  return { ...(runner === undefined ? {} : { runner }), replay: replay === true };
}

/** The video a `POST /api/slots/:id/pick` names: by its job, and in a bake-off by its model as well. */
export function pickOf(value: unknown): { readonly job: string; readonly model: string | null } {
  const { job, model } = fieldsOf(value);
  if (typeof job !== "string") throw new RequestError(400, "job is not a string");
  if (model !== undefined && typeof model !== "string") {
    throw new RequestError(400, "model is not a string");
  }
  return { job, model: model ?? null };
}

/** The Learn job a `POST /api/learn/dismiss` names. */
export function learnJobOf(value: unknown): string {
  const { job } = fieldsOf(value);
  if (typeof job !== "string") throw new RequestError(400, "job is not a string");
  return job;
}

/** The draft a `POST /api/learn/accept` names. */
export function lessonOf(value: unknown): string {
  const lesson = fieldsOf(value).lesson;
  if (typeof lesson !== "string") throw new RequestError(400, "lesson is not a string");
  return lesson;
}

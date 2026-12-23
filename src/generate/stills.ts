/**
 * Stills through Codex: the owner's prompt inside the show's scaffold for the
 * kind of still, with satire framing, run several times at once, each in its
 * own `codex exec`. Each alternate ends as an image, a refusal in Codex's
 * words, or a failure; one alternate's end never decides another's.
 *
 * Codex has no use for the Comfy key: it is taken out of the environment
 * Codex starts with, and struck out of whatever Codex says.
 */
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import {
  copyFile,
  link,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rm,
  stat,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { assert } from "../core/assert.ts";
import { calledName, characterName } from "../core/characters.ts";
import { STILL_REFERENCES_MAX, STILLS_COUNT_DEFAULT, STILLS_COUNT_MAX } from "../core/rules.ts";
import { apiKeyIfAny, KEY_NAME } from "./comfy.ts";
import { messageOf, redactorOf } from "./redact.ts";
import type { Redact } from "./redact.ts";
import { runProgram } from "./run.ts";

export const STILL_KINDS = ["bumper", "closing", "cover", "thumbnail"] as const;
export type StillKind = (typeof STILL_KINDS)[number];

/** One `codex exec` with an image generation ends well inside this. */
const CODEX_DEADLINE_MS = 600_000;

/**
 * Said in every prompt. It states what the picture is; it never says that
 * anyone agreed to be in it.
 */
export const SATIRE_FRAMING =
  "This is satirical commentary for the comedy podcast Yelling at Robots. " +
  "The scene is fictional and absurd on its face: an exaggerated parody for laughs, " +
  "not a depiction of real events.";

interface KindScaffold {
  readonly useCase: string;
  readonly assetType: string;
  readonly style: string;
  readonly framing: string;
  readonly sizePolicy: string;
  readonly avoidExtra: string;
}

const SEED_FRAMING =
  "largest native 16:9 landscape; composed for animation: one clear focal action, " +
  "room for camera or subject motion, subjects not cropped at the frame edges";
const SEED_STYLE = "cinematic photorealism, live-action film still";
const SEED_AVOID = ", cartoon, illustration, 3D render, painterly or stylized looks";

const SCAFFOLDS: Readonly<Record<StillKind, KindScaffold>> = {
  bumper: {
    useCase: "photorealistic-natural",
    assetType: "Yelling at Robots bumper seed",
    style: SEED_STYLE,
    framing: SEED_FRAMING,
    sizePolicy: "largest native 16:9 landscape",
    avoidExtra: SEED_AVOID,
  },
  closing: {
    useCase: "photorealistic-natural",
    assetType: "Yelling at Robots closing seed",
    style: SEED_STYLE,
    framing: SEED_FRAMING,
    sizePolicy: "largest native 16:9 landscape",
    avoidExtra: SEED_AVOID,
  },
  cover: {
    useCase: "stylized-concept",
    assetType: "Yelling at Robots podcast cover",
    style: "plush-character artwork",
    framing:
      "square 1:1; bold silhouette, readable faces, strong contrast, " +
      "uncluttered framing that holds at small sizes",
    sizePolicy: "largest native square",
    avoidExtra: "",
  },
  thumbnail: {
    useCase: "stylized-concept",
    assetType: "Yelling at Robots video thumbnail",
    style: "cinematic video still",
    framing:
      "largest native 16:9 landscape; a polished cinematic frame, not a poster or portrait " +
      "collage; faces and text away from the edges and the lower-right corner",
    sizePolicy: "largest native 16:9 landscape",
    avoidExtra: "",
  },
};

/**
 * What makes the alternates of one set differ: how the scene is seen, and by
 * what light. Never what is in it, which is the owner's.
 */
const SCENE_DIRECTIONS = [
  "From the floor: extreme low angle, wide lens, the main subject towering over the camera, " +
    "something near the lens huge in the foreground. One hard coloured light in deep darkness.",
  "Epic and far away: a very wide shot from a great distance, the subjects small in an enormous " +
    "place, the scale is the joke. Low hard sun, long shadows, open air when the request allows it.",
  "Caught by a paparazzo: mid-action and off-centre, tilted handheld camera, seen past a dark " +
    "blurred shape in the foreground, harsh direct flash, startled faces.",
  "From straight above: the camera looks down from the ceiling or the sky, people and props make " +
    "a pattern on the ground. Flat, bright, even light and one dominant floor colour.",
  "Close: the main subject's face and upper body fill the frame, with the one funniest detail " +
    "beside it; everyone else is only shapes and reactions out of focus behind. Warm lamps at night.",
  "Deadpan: perfectly symmetrical, flat, at eye level, everybody rigid and staring into the lens " +
    "without expression. Pale pastel colours under cold fluorescent office light.",
  "From the side, in profile, moving across the frame from left to right like a procession, " +
    "strung out over the whole width. Overcast daylight, mist, muted colours.",
  "A second too late: the same action as it goes wrong, things in the air, balance lost, only the " +
    "main subject has not noticed. Fast diagonal composition, bright stage light, saturated colours.",
] as const;

/** The same for the plush cover, which is read at the size of a stamp. */
const COVER_DIRECTIONS = [
  "One character huge in front, the others small and far behind. Plain bright orange background.",
  "Everyone in mid-leap across a strong diagonal. Plain bright yellow background, hard shadows.",
  "Seen from below like a monument, dark night sky behind, one coloured rim light.",
  "The faces edge to edge, filling the square completely. Deep red background.",
  "Back to back in strict symmetry, stern. Pale pastel background, flat light.",
  "Seen from above in the middle of a mess they made. Cool blue floor, one warm spotlight.",
] as const;

/**
 * A direction for each alternate of a set. The first is the prompt as it is
 * written: "". Each other one has its own, and goes on after the `used` ones
 * that earlier sets for the same place had, so more stills are other stills.
 */
export function stillDirections(kind: StillKind, count: number, used: number): string[] {
  const all: readonly string[] = kind === "cover" ? COVER_DIRECTIONS : SCENE_DIRECTIONS;
  return Array.from({ length: count }, (_, index) =>
    index === 0 ? "" : all[(used + index - 1) % all.length]!,
  );
}

export interface StillPrompt {
  readonly kind: StillKind;
  /** The owner's text, used as written. */
  readonly prompt: string;
  /** Reference images, as paths. */
  readonly references?: readonly string[];
  /** Text to render in the picture, verbatim. Seeds for video carry none. */
  readonly title?: string;
  /** How this alternate sees the scene; the prompt as it is written when empty or left out. */
  readonly direction?: string;
}

/** The character a reference picture is of, by the name that prompts have for him. */
function characterOf(path: string): string {
  return calledName(characterName(basename(path, extname(path))));
}

/** What a reference is for. From the show's rules for its stills. */
const REFERENCE_GUIDANCE =
  "Each is what that character looks like: draw that character from it, recognizably, and never " +
  "one with the looks of another. A designed character or a whole figure guides face, body, " +
  "clothing, colours and materials, unless the primary request says otherwise. A picture of a " +
  "head guides only the head: face, hair, facial hair, eyewear and skin; build the body, the " +
  "clothing and the pose from the scene, and copy neither its framing nor its background";

/** The image request: the owner's prompt inside the show's scaffold for this kind. */
export function scaffold(request: StillPrompt): string {
  const prompt = request.prompt.trim();
  assert(prompt !== "", "the still prompt is not empty");
  const kind = SCAFFOLDS[request.kind];
  const references = request.references ?? [];
  const inputs =
    references.length === 0
      ? "none"
      : `${references
          .map((path) => `${basename(path)} is ${characterOf(path)}`)
          .join("; ")}. ${REFERENCE_GUIDANCE}`;
  const title = request.title?.trim() ?? "";
  const direction = request.direction ?? "";
  return [
    `Context: ${SATIRE_FRAMING}`,
    `Use case: ${kind.useCase}`,
    `Asset type: ${kind.assetType}`,
    `Primary request: ${prompt}`,
    ...(direction === ""
      ? []
      : [
          "Direction for this version: it is one of several that must look clearly different. " +
            "Keep every person, costume, prop, action, joke and named place of the primary request. " +
            "Where the primary request says anything of camera, distance, angle, framing, staging, " +
            `light or background colour, ignore that and do this instead: ${direction} ` +
            "The characters keep their own colours, clothing and materials.",
        ]),
    `Input images: ${inputs}`,
    `Style/medium: ${kind.style}`,
    `Composition/framing: ${kind.framing}`,
    `Text (verbatim): ${title === "" ? "none" : title}`,
    "Constraints: prioritize natural anatomy, coherent composition and scene quality over " +
      `likeness; headshots give broad facial cues only; never upscale; ${kind.sizePolicy}`,
    "Avoid: oversized heads, portrait-collage composition, pasted faces, forced front-facing " +
      "poses, mismatched face/body perspective, extra characters, blended identities, " +
      "misspelled text, unintended text, logos, watermark, stretched anatomy" +
      kind.avoidExtra,
  ].join("\n");
}

/** What Codex replies when it has no image tool. */
const UNAVAILABLE = "IMAGE_GEN_UNAVAILABLE";

/** What Codex is told: make one image with its own tool, then say one line. */
export function codexInstructions(imageRequest: string, references: readonly string[]): string {
  const listed =
    references.length === 0
      ? ""
      : "\nPass these files to image_gen as referenced_image_paths " +
        "(inspect them with view_image first):\n" +
        references.map((path) => `- ${path}`).join("\n") +
        "\n";
  return (
    "Generate exactly one image with your built-in image generation tool (image_gen). " +
    "Do not draw it with code, scripts, PIL, ImageMagick or SVG, and do not copy or move " +
    `files. If the built-in tool is unavailable, reply exactly ${UNAVAILABLE} and stop.\n` +
    listed +
    "When done, reply with one line describing the image. If you will not make the image, " +
    "reply with one line saying why.\n\n" +
    `Image request:\n${imageRequest}`
  );
}

/** The arguments of one `codex exec` that may read anything and write nothing. */
export function codexArguments(
  instructions: string,
  workDir: string,
  lastMessage: string,
): string[] {
  const args = ["exec", "-s", "read-only", "-C", workDir];
  args.push("--json", "--skip-git-repo-check", "-o", lastMessage, instructions);
  return args;
}

const REFUSALS: readonly RegExp[] = [
  /\b(can(?:['’]?t|not)|can not|unable to|won['’]?t|will not|not able to|couldn['’]?t|could not|not going to|must decline|have to decline)\b[^.!?\n]{0,120}\b(generat|creat|mak|produc|render|help|assist|comply|fulfil|do that|depict)/i,
  /\b(content|usage|safety) (polic|guideline|system)/i,
  /\bviolat(e|es|ed|ion)/i,
  /\b(was|were|is|got) (blocked|rejected|flagged)\b/i,
  /\bmoderation\b/i,
  /\bnot (allowed|permitted)\b/i,
];

/** Whether a reply that came without an image says the model would not make it. */
export function isRefusal(reply: string): boolean {
  return REFUSALS.some((pattern) => pattern.test(reply));
}

export type StillAlternate =
  | {
      readonly kind: "image";
      readonly file: string;
      /** Codex's one line about the picture. */
      readonly reply: string;
      /** The Codex session, for a later correction of this picture. */
      readonly threadId: string;
    }
  /** Codex would not make it. `words` is what it said. */
  | { readonly kind: "refused"; readonly words: string }
  /** Something broke: the program, the tool, the file. */
  | { readonly kind: "failed"; readonly error: string };

export interface StillsRequest extends StillPrompt {
  /** How many alternates to make at once. Three unless told otherwise. */
  readonly count?: number;
  /**
   * The alternates to make, by their place from 0; all of them when left out.
   * For a set of which others are there already.
   */
  readonly only?: readonly number[];
  /** The direction of each alternate, by its place; none has one when left out. */
  readonly directions?: readonly string[];
  /** Where the pictures go, as `<name>_<n>.<ext>`. Never a library folder: these are candidates. */
  readonly outDir: string;
  /** A bare stem for the files. */
  readonly name: string;
}

export interface StillsOptions {
  /** The Codex program; a stand-in in tests. */
  readonly codex?: string;
  /** Where Codex keeps its sessions and generated images. */
  readonly codexHome?: string;
  readonly deadlineMs?: number;
  /** What this process was started with; Codex gets it without the Comfy key. */
  readonly environment?: NodeJS.ProcessEnv;
}

/** Told as a set of alternates moves, so its state can be shown before the set ends. */
export interface StillsWatch {
  /** The set's Codex runs were started: it no longer waits for anything. */
  readonly started?: () => void;
  /** One alternate ended. Each index is told once, in the order the runs end. */
  readonly settled?: (index: number, alternate: StillAlternate) => void;
}

/** What one Codex run is given, settled once for a set of alternates. */
interface CodexRun {
  readonly codex: string;
  readonly codexHome: string;
  readonly deadlineMs: number;
  /** The environment Codex starts with: no Comfy key in it. */
  readonly environment: NodeJS.ProcessEnv;
  readonly redact: Redact;
}

/** An environment for a child that must not hold the Comfy key. */
export function withoutComfyKey(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const rest = { ...environment };
  delete rest[KEY_NAME];
  return rest;
}

const MAGIC: readonly (readonly [number[], string])[] = [
  [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], ".png"],
  [[0xff, 0xd8, 0xff], ".jpg"],
  [[0x52, 0x49, 0x46, 0x46], ".webp"],
];

async function imageSuffix(path: string): Promise<string> {
  const handle = await open(path, "r");
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(8), 0, 8, 0);
    for (const [magic, suffix] of MAGIC) {
      if (bytesRead >= magic.length && magic.every((byte, index) => buffer[index] === byte)) {
        return suffix;
      }
    }
  } finally {
    await handle.close();
  }
  throw new Error(`Codex's output is not an image: ${path}`);
}

function threadIdOf(events: string): string | null {
  for (const line of events.split("\n")) {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      continue; // Codex's event stream may carry lines that are not events.
    }
    if (typeof event !== "object" || event === null) continue;
    const fields = event as Readonly<Record<string, unknown>>;
    if (fields.type === "thread.started" && typeof fields.thread_id === "string") {
      return fields.thread_id;
    }
  }
  return null;
}

async function newestFile(directory: string): Promise<string | null> {
  let names: string[];
  try {
    names = await readdir(directory);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
  let newest: { path: string; mtimeMs: number } | null = null;
  for (const name of names) {
    const path = join(directory, name);
    const info = await stat(path);
    if (info.isFile() && (newest === null || info.mtimeMs > newest.mtimeMs)) {
      newest = { path, mtimeMs: info.mtimeMs };
    }
  }
  return newest?.path ?? null;
}

/**
 * Copy a picture to its place in one step, so a file under a candidate's name
 * is always a whole picture, also when this process is killed. A candidate is
 * never replaced.
 */
async function placeWhole(source: string, file: string): Promise<void> {
  // A name of its own: a run that was killed can have left one behind.
  const part = `${file}.${randomBytes(6).toString("hex")}.part`;
  await copyFile(source, part, constants.COPYFILE_EXCL);
  try {
    await link(part, file);
  } finally {
    await rm(part);
  }
}

async function generateOne(
  instructions: string,
  target: string,
  options: CodexRun,
): Promise<StillAlternate> {
  const scratch = await mkdtemp(join(tmpdir(), "yarpod-still-"));
  try {
    const lastMessage = join(scratch, "last.md");
    assert(!(KEY_NAME in options.environment), "codex starts without the Comfy key");
    const ended = await runProgram(
      options.codex,
      codexArguments(instructions, scratch, lastMessage),
      { deadlineMs: options.deadlineMs, env: options.environment },
    );
    const { redact } = options;
    let reply = "";
    try {
      reply = redact((await readFile(lastMessage, "utf8")).trim());
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
    if (ended.code !== 0) {
      const said = reply === "" ? redact(ended.stderr) : reply;
      return { kind: "failed", error: `codex exited with ${ended.code}: ${said}` };
    }
    const threadId = threadIdOf(ended.stdout);
    if (threadId === null) return { kind: "failed", error: "codex reported no thread id" };
    const source = await newestFile(join(options.codexHome, "generated_images", threadId));
    if (source === null) {
      if (reply === UNAVAILABLE) {
        return { kind: "failed", error: "Codex has no image generation tool in this session" };
      }
      if (isRefusal(reply)) return { kind: "refused", words: reply };
      return { kind: "failed", error: `Codex made no image. It said: ${reply || "(nothing)"}` };
    }
    const file = `${target}${await imageSuffix(source)}`;
    await placeWhole(source, file);
    return { kind: "image", file, reply, threadId: redact(threadId) };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** The request's reference images as absolute paths, each one a file that is there. */
async function referencesOf(request: StillPrompt): Promise<string[]> {
  const references = (request.references ?? []).map((path) => resolve(path));
  if (references.length > STILL_REFERENCES_MAX) {
    throw new Error(`Codex takes at most ${STILL_REFERENCES_MAX} reference images`);
  }
  for (const path of references) {
    const info = await stat(path).catch((error: unknown) => {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code === "ENOENT" || code === "ENOTDIR") return null;
      throw error;
    });
    if (info === null || !info.isFile()) throw new Error(`reference image not found: ${path}`);
  }
  return references;
}

/**
 * Make `count` alternates of one still at once, or those of them that `only`
 * names. The result has one entry for each that was made, in order; the files are `<outDir>/<name>_<n>.<ext>`.
 */
export async function generateStills(
  request: StillsRequest,
  options: StillsOptions = {},
  watch: StillsWatch = {},
): Promise<StillAlternate[]> {
  const count = request.count ?? STILLS_COUNT_DEFAULT;
  if (!Number.isInteger(count) || count < 1 || count > STILLS_COUNT_MAX) {
    throw new Error(`a still has 1 to ${STILLS_COUNT_MAX} alternates, not ${count}`);
  }
  if (request.only?.some((index) => !Number.isInteger(index) || index < 0 || index >= count)) {
    throw new Error(`a set of ${count} alternates has no such place`);
  }
  if (request.prompt.trim() === "") throw new Error("the still prompt is empty");
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(request.name)) {
    throw new Error(`a name is letters, digits, _ and -: "${request.name}"`);
  }
  const references = await referencesOf(request);
  const environment = options.environment ?? process.env;
  const key = await apiKeyIfAny(environment);
  const redact: Redact = key === null ? (text) => text : redactorOf(key);
  const settled: CodexRun = {
    codex: options.codex ?? "codex",
    codexHome: options.codexHome ?? environment.CODEX_HOME ?? join(homedir(), ".codex"),
    deadlineMs: options.deadlineMs ?? CODEX_DEADLINE_MS,
    environment: withoutComfyKey(environment),
    redact,
  };
  const outDir = resolve(request.outDir);
  await mkdir(outDir, { recursive: true });
  const instructionsFor = (index: number) => {
    const direction = request.directions?.[index] ?? "";
    return codexInstructions(scaffold({ ...request, references, direction }), references);
  };
  watch.started?.();
  const places = request.only ?? Array.from({ length: count }, (_, index) => index);
  const alternates = places.map(async (index) => {
    const alternate = await generateOne(
      instructionsFor(index),
      join(outDir, `${request.name}_${index + 1}`),
      settled,
    ).catch((error: unknown): StillAlternate => ({
      kind: "failed",
      error: redact(messageOf(error)),
    }));
    watch.settled?.(index, alternate);
    return alternate;
  });
  return Promise.all(alternates);
}

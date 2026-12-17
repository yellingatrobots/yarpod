/**
 * The ways a still can be made, in the order they are tried. Codex is first,
 * always. The routes after it are image models on Comfy Cloud, listed so a
 * picker can show them with their gates; none is built yet.
 */
import type { Gate } from "./catalogue.ts";

export interface StillRoute {
  readonly id: string;
  readonly name: string;
  readonly via: "codex" | "comfy";
  readonly implemented: boolean;
  readonly gate: Gate;
}

const OPENAI_GATE: Gate = {
  kind: "anti-deception",
  quote:
    "use of someone’s likeness, including their photorealistic image or voice, without their consent in ways that could confuse authenticity",
  url: "https://openai.com/policies/usage-policies/",
};

function unread(url: string): Gate {
  return { kind: "unknown", quote: "The provider's terms have not been read for this route.", url };
}

export const STILL_ROUTES: readonly StillRoute[] = [
  {
    id: "codex",
    name: "GPT Image 2 through Codex",
    via: "codex",
    implemented: true,
    gate: OPENAI_GATE,
  },
  {
    id: "comfy-gpt-image-2",
    name: "GPT Image 2 on Comfy",
    via: "comfy",
    implemented: false,
    gate: OPENAI_GATE,
  },
  {
    id: "comfy-krea-2",
    name: "Krea 2",
    via: "comfy",
    implemented: false,
    gate: unread("https://docs.comfy.org/tutorials/partner-nodes/krea/krea-2-t2i.md"),
  },
  {
    id: "comfy-flux-2-pro",
    name: "FLUX.2 Pro",
    via: "comfy",
    implemented: false,
    gate: {
      kind: "needs-permission",
      quote:
        "realistically depict a real person in a sexual, intimate, degrading, defamatory, fraudulent, misleading, or otherwise abusive manner without their verified, documented, and informed consent.",
      url: "https://bfl.ai/legal/usage-policy",
    },
  },
  {
    id: "comfy-seedream-5-pro",
    name: "Seedream 5 Pro",
    via: "comfy",
    implemented: false,
    gate: {
      kind: "needs-permission",
      quote: "depict any person’s voice or likeness without appropriate consent or rights",
      url: "https://docs.byteplus.com/en/legal/docs/acceptable-use-policy",
    },
  },
  {
    id: "comfy-ideogram-v4",
    name: "Ideogram V4",
    via: "comfy",
    implemented: false,
    gate: unread("https://docs.comfy.org/tutorials/partner-nodes/ideogram/ideogram-v4.md"),
  },
];

/** The first route: where every still starts. */
export const STILL_ROUTE_FIRST = "codex";

/** The route with this id, when it can be used; otherwise an Error that says why not. */
export function stillRouteOf(id: string): StillRoute {
  const route = STILL_ROUTES.find((candidate) => candidate.id === id);
  if (route === undefined) {
    const known = STILL_ROUTES.map((candidate) => candidate.id).join(", ");
    throw new Error(`unknown still route "${id}". Known: ${known}`);
  }
  if (!route.implemented) {
    throw new Error(`the still route ${route.name} is listed but not built yet; use codex`);
  }
  return route;
}

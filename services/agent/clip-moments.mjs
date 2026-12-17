// Clip Studio's moment picking is plan.video's own: it lives in the private services/clips repository, and
// services/deploy.sh puts it in the agent's clips/ folder. Without it, /api/agent/moments and
// /api/agent/vod-moments aren't offered.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";

import * as handler from "./handler.mjs";

/** What the picking uses of the agent: its key, sign-in check and spend. */
export const kit = { ...handler, Anthropic };

/** The picking's request handler (or another the file exports), or null where it isn't installed. */
export async function loadMoments(url, name = "handleMoments") {
  if (!existsSync(fileURLToPath(url))) return null;
  const moments = await import(url.href);
  moments.useAgent(kit);
  return moments[name];
}

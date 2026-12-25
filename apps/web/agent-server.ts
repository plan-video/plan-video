/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { Plugin } from "vite";

import { handleCaptions } from "../../services/agent/captions.mjs";
import { kit, type HandleMoments } from "../../services/agent/clip-moments.mjs";
import { handleEditorAgent } from "../../services/agent/editor.mjs";
import { handleAgent, json, Refused } from "../../services/agent/handler.mjs";
import { clipsDir, importPrivate } from "./private-services";
import { scanSetup } from "./scan-dev";
import { serverEnv } from "./server-env";

type Moments = { handleMoments: HandleMoments; useAgent(agent: typeof kit): void };
type Sections = { handleSections: HandleMoments; useAgent(agent: typeof kit): void };

// ANTHROPIC_API_KEY stays in apps/web/server.env, out of the browser bundle.
export function agentDevPlugin(envDir: string, mode: string): Plugin {
  return {
    name: "plan-agent",
    async configureServer(server) {
      const moments = await importPrivate<Moments>(join(clipsDir(envDir), "agent/moments.mjs"), server);
      const picking = moments instanceof Error ? null : moments;
      picking?.useAgent(kit);
      const handleMoments = picking?.handleMoments ?? null;
      const sections = await importPrivate<Sections>(join(clipsDir(envDir), "agent/sections.mjs"), server);
      const finding = sections instanceof Error ? null : sections;
      finding?.useAgent(kit);
      const handleSections = finding?.handleSections ?? null;
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split("?")[0];
        const handle = path === "/api/agent" ? handleAgent : path === "/api/agent/editor" ? handleEditorAgent : path === "/api/agent/captions" ? handleCaptions : path === "/api/agent/moments" && handleMoments ? handleMoments : path === "/api/agent/vod-moments" && handleSections ? handleSections : null;
        if (!handle) {
          next();
          return;
        }
        const envFile = serverEnv(mode, envDir);
        const env = {
          anthropicKey: envFile.ANTHROPIC_API_KEY?.trim() ?? "",
          supabaseAnonKey: envFile.VITE_SUPABASE_ANON_KEY?.trim() ?? "",
          requireInvite: envFile.VITE_INVITE_ONLY === "true",
          ...scanSetup(envFile, req.headers.host),
        };
        if (!env.anthropicKey) {
          json(res as ServerResponse, 503, { error: "Add ANTHROPIC_API_KEY to apps/web/server.env, then try the agent again." });
          return;
        }
        void handle(req as IncomingMessage, res as ServerResponse, env).catch((error: unknown) => {
          if (error instanceof Refused) json(res as ServerResponse, error.status, { error: error.message });
          else json(res as ServerResponse, 500, { error: error instanceof Error ? error.message : "The agent failed" });
        });
      });
    },
  };
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { Plugin } from "vite";

import { clipsDir, importPrivate } from "./private-services";
import { devQueue, scanSetup } from "./scan-dev";
import { serverEnv } from "./server-env";

type Handle = (req: IncomingMessage, res: ServerResponse, env: Record<string, unknown>) => Promise<void>;
type Failure = new (...args: never[]) => Error & { status: number; body?: unknown };
type Clips = { [name: string]: unknown; json(res: ServerResponse, status: number, body: unknown): void; memoryQueue(): unknown; Refused: Failure; StreamError: Failure };

const ROUTES: Record<string, string> = {
  "/api/clips/scan": "handleScan",
  "/api/clips/video": "handleVideo",
  "/api/clips/channel": "handleChannel",
  "/api/clips/viewers": "handleViewers",
  "/api/clips/stream": "handleStream",
  "/api/clips/gif": "handleGif",
  "/api/clips/play": "handlePlay",
  "/api/clips/chat": "handleChat",
  "/api/clips/emote": "handleEmote",
  "/api/clips/music": "handleMusic",
};

function answer(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

// Clip Studio's stream reading and clip finding are plan.video's own: services/clips is a private repository.
// Asks this dev server's own /api/transcribe and /api/agent/moments, so it needs their keys in server.env.
export function clipsDevPlugin(envDir: string, mode: string): Plugin {
  return {
    name: "plan-clips",
    async configureServer(server) {
      const clips = await importPrivate<Clips>(join(clipsDir(envDir), "handler.mjs"), server);
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split("?")[0] ?? "";
        // VOD Studio's files go to R2, which no dev server reaches: those routes say it isn't set up here.
        const route = ROUTES[path] ?? (path.startsWith("/api/clips/vods/") ? "handleVods" : undefined);
        if (!route) {
          next();
          return;
        }
        if (!clips) {
          answer(res, 501, { error: "Finding clips in streams is part of plan.video's hosted service, not this copy." });
          return;
        }
        if (clips instanceof Error) {
          answer(res, 500, { error: `services/clips didn't load: ${clips.message}` });
          return;
        }
        const envFile = serverEnv(mode, envDir);
        const self = `http://${req.headers.host ?? "localhost:5173"}`;
        const env = {
          supabaseAnonKey: envFile.VITE_SUPABASE_ANON_KEY?.trim() ?? "",
          requireInvite: envFile.VITE_INVITE_ONLY === "true",
          ...scanSetup(envFile, req.headers.host),
          queue: devQueue(envFile, clips.memoryQueue),
          transcribeUrl: `${self}/api/transcribe`,
          agentUrl: `${self}/api/agent/moments`,
          sectionsUrl: `${self}/api/agent/vod-moments`,
          ffmpeg: envFile.FFMPEG?.trim() || "ffmpeg",
          ffprobe: envFile.FFPROBE?.trim() || "ffprobe",
          ytdlp: envFile.YTDLP?.trim() || "yt-dlp",
          ytdlpCookies: envFile.YTDLP_COOKIES?.trim() || "",
        };
        const handle = clips[route] as Handle;
        void handle(req, res, env).catch((error: unknown) => {
          if (error instanceof clips.Refused) clips.json(res, error.status, error.body);
          else if (error instanceof clips.StreamError) clips.json(res, error.status, { error: error.message });
          else clips.json(res, 500, { error: error instanceof Error ? error.message : "Finding clips failed" });
        });
      });
    },
  };
}

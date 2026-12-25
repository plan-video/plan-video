/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import type { Plugin, ViteDevServer } from "vite";

import { clipsDir, importPrivate } from "./private-services";
import { devQueue, scanSetup } from "./scan-dev";
import { serverEnv } from "./server-env";

type Handle = (req: IncomingMessage, res: ServerResponse, env: Record<string, unknown>) => Promise<void>;
type Failure = new (...args: never[]) => Error & { status: number; body?: unknown };
type Clips = { [name: string]: unknown; json(res: ServerResponse, status: number, body: unknown): void; memoryQueue(): unknown; Refused: Failure; StreamError: Failure };
type Bucket = { get(key: string): Promise<Response | null>; put(key: string, body: string | Uint8Array, type?: string): Promise<void>; remove(key: string): Promise<void> };
type VodDatabase = { hearing: unknown };
type Hearing = { look(): void; stop(): void };
type VodJobs = { vodDatabase(env: Record<string, unknown>): VodDatabase };
type VodHear = {
  startHearing(options: { db: unknown; holder: string; hear: (job: unknown, options: { hold: unknown }) => Promise<unknown> }): Hearing;
  hearStream(job: unknown, options: { env: Record<string, unknown>; bucket: Bucket; hold: unknown }): Promise<unknown>;
};
type VodWork = { db: VodDatabase; look(): void };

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
  "/api/clips/sound": "handleSound",
  "/api/clips/words": "handleWords",
  "/api/clips/frame": "handleFrame",
  "/api/clips/top": "handleTop",
  "/api/clips/categories": "handleCategories",
  "/api/clips/streamers": "handleStreamers",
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
      const vods = await startDevHearing(server, envDir, mode);
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split("?")[0] ?? "";
        // VOD Studio's files go to R2, which no dev server reaches: here they're kept in a folder, so only what this machine heard (HEAR_VODS) is found.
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
          uncounted: !envFile.SCAN_KEY?.trim(),
          transcribeUrl: `${self}/api/transcribe`,
          agentUrl: `${self}/api/agent/moments`,
          sectionsUrl: `${self}/api/agent/vod-moments`,
          ffmpeg: envFile.FFMPEG?.trim() || "ffmpeg",
          ffprobe: envFile.FFPROBE?.trim() || "ffprobe",
          ytdlp: envFile.YTDLP?.trim() || "yt-dlp",
          ytdlpCookies: envFile.YTDLP_COOKIES?.trim() || "",
          twitchLogins: envFile.TWITCH_LOGINS?.trim() || "",
          bucket: vods?.bucket ?? folderBucket(DEV_VODS),
          ...(vods && { vodWork: vods.work }),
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

const DEV_VODS = join(tmpdir(), "plan-video-vods");

// VOD Studio hears streams on the clips server, which takes them from the real database with SCAN_KEY. With
// HEAR_VODS=true too, this dev server hears them instead and keeps what it heard in a folder, not R2.
async function startDevHearing(server: ViteDevServer, envDir: string, mode: string): Promise<{ bucket: Bucket; work: VodWork } | null> {
  const envFile = serverEnv(mode, envDir);
  if (envFile.HEAR_VODS?.trim() !== "true") return null;
  const scanKey = envFile.SCAN_KEY?.trim();
  if (!scanKey) {
    server.config.logger.warn("VOD Studio: HEAR_VODS needs the clips server's SCAN_KEY in server.env.");
    return null;
  }
  const jobs = await importPrivate<VodJobs>(join(clipsDir(envDir), "vod-jobs.mjs"), server);
  const hear = await importPrivate<VodHear>(join(clipsDir(envDir), "vod-hear.mjs"), server);
  if (!jobs || jobs instanceof Error || !hear || hear instanceof Error) return null;

  const bucket = folderBucket(DEV_VODS);
  const env: Record<string, unknown> = {
    supabaseUrl: envFile.VITE_SUPABASE_URL?.trim() ?? "",
    supabaseAnonKey: envFile.VITE_SUPABASE_ANON_KEY?.trim() ?? "",
    scanKey,
    ffmpeg: envFile.FFMPEG?.trim() || "ffmpeg",
    twitchLogins: envFile.TWITCH_LOGINS?.trim() || "",
  };
  const db = jobs.vodDatabase(env);
  let hearing: Hearing | null = null;
  const start = () => {
    const port = (server.httpServer?.address() as AddressInfo | null)?.port ?? server.config.server.port ?? 5173;
    const self = `http://localhost:${port}`;
    Object.assign(env, { transcribeUrl: `${self}/api/transcribe`, sectionsUrl: `${self}/api/agent/vod-moments` });
    hearing = hear.startHearing({ db: db.hearing, holder: `dev-${process.pid}`, hear: (job, { hold }) => hear.hearStream(job, { env, bucket, hold }) });
    server.config.logger.info("VOD Studio: this dev server hears waiting streams (HEAR_VODS=true).");
  };
  if (server.httpServer?.listening) start();
  else server.httpServer?.once("listening", start);
  server.httpServer?.once("close", () => hearing?.stop());
  return { bucket, work: { db, look: () => hearing?.look() } };
}

/** R2's get, put and remove, on files under `root`. */
function folderBucket(root: string): Bucket {
  const at = (key: string) => {
    const path = resolve(root, key);
    if (!path.startsWith(root + sep)) throw new Error(`${key} isn't a file in the dev bucket`);
    return path;
  };
  return {
    async get(key) {
      const bytes = await readFile(at(key)).catch(() => null);
      return bytes && new Response(bytes);
    },
    async put(key, body) {
      await mkdir(dirname(at(key)), { recursive: true });
      await writeFile(at(key), body);
    },
    async remove(key) {
      await rm(at(key), { force: true });
    },
  };
}

import { createServer } from "node:http";
import { readFileSync } from "node:fs";

import { handleChannel, handleChat, handleEmote, handleGif, handlePlay, handleScan, handleStream, handleVideo, handleViewers, json, Refused } from "./handler.mjs";
import { StreamError } from "./hls.mjs";
import { keepThrowawayDomainsFresh } from "./throwaway.mjs";
import { watchYouTube } from "./youtube.mjs";

const PORT = 8800;

function loadEnv(path) {
  const env = {};
  let text = "";
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return env;
  }
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

const shared = loadEnv("/etc/plan-video/r2.env");
const clips = loadEnv(process.env.CLIPS_ENV || "/etc/plan-video/clips.env");

const env = {
  supabaseUrl: shared.SUPABASE_URL || "",
  supabaseAnonKey: shared.SUPABASE_ANON_KEY || "",
  requireInvite: shared.REQUIRE_INVITE !== "false",
  // The transcribe and agent services, asked under the person's own sign-in. On another server, not through the
  // public site: agent shares Free budgets by the last X-Forwarded-For hop, which would then be this server.
  transcribeUrl: clips.TRANSCRIBE_URL || process.env.TRANSCRIBE_URL || "http://127.0.0.1:8792/api/transcribe",
  agentUrl: clips.AGENT_URL || process.env.AGENT_URL || "http://127.0.0.1:8796/api/agent/moments",
  // The same SCAN_KEY as transcribe.env: it marks a stretch as a scan's, counted apart from captions.
  scanKey: clips.SCAN_KEY || "",
  ffmpeg: process.env.FFMPEG || "ffmpeg",
  ffprobe: process.env.FFPROBE || "ffprobe",
  ytdlp: process.env.YTDLP || "yt-dlp",
  // A Netscape cookies file, for when YouTube asks this server to sign in.
  ytdlpCookies: clips.YTDLP_COOKIES || "",
  // Clips wait here while they're sent. Not /tmp: on the server that's held in memory.
  tmpDir: "/var/tmp",
};

const youtube = watchYouTube(env);

const server = createServer((req, res) => {
  const path = (req.url || "").split("?")[0];
  if (path === "/api/clips/health") {
    json(res, 200, { youtube: youtube() });
    return;
  }
  const handle = path === "/api/clips/scan" ? handleScan : path === "/api/clips/video" ? handleVideo : path === "/api/clips/channel" ? handleChannel : path === "/api/clips/viewers" ? handleViewers : path === "/api/clips/stream" ? handleStream : path === "/api/clips/gif" ? handleGif : path === "/api/clips/play" ? handlePlay : path === "/api/clips/chat" ? handleChat : path === "/api/clips/emote" ? handleEmote : null;
  if (!handle) {
    json(res, 404, { error: "Unknown clips route." });
    return;
  }
  handle(req, res, env).catch((error) => {
    if (error instanceof Refused || error instanceof StreamError) json(res, error.status, error.body ?? { error: error.message });
    else {
      console.error("clips:", error);
      json(res, 500, { error: "Finding clips isn't available right now." });
    }
  });
});

// A long broadcast takes a few minutes to listen to and pick from.
server.requestTimeout = 900_000;
server.headersTimeout = 15_000;
const HOST = clips.HOST || "127.0.0.1";
keepThrowawayDomainsFresh();
server.listen(PORT, HOST, () => console.log(`clips listening on ${HOST}:${PORT}`));

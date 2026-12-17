/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

import { serverEnv } from "./server-env";

// Stream scans run on SCAN_KEY. Without it in server.env, the dev clips, transcribe and agent share a key made
// here and a stand-in database: the queue stays in this server's memory, and the calls the key unlocks are
// answered here, so nothing is counted against the plan and no "clips ready" email goes out.
// Every other call goes on to the real database.
const PATH = "/api/dev-database";
const key = randomBytes(32).toString("base64url");
let queue: unknown;

/** SCAN_KEY and the database for the dev services: the real ones with SCAN_KEY in server.env, else the stand-in. */
export function scanSetup(envFile: Record<string, string>, host: string | undefined) {
  const real = envFile.SCAN_KEY?.trim();
  if (real) return { scanKey: real, supabaseUrl: envFile.VITE_SUPABASE_URL?.trim() ?? "" };
  return { scanKey: key, supabaseUrl: `http://${host ?? "localhost:5173"}${PATH}` };
}

/** The scan queue in memory without SCAN_KEY, made by the private clips code's `make`; with the key, clips keeps the queue in the database. */
export const devQueue = (envFile: Record<string, string>, make: () => unknown) => (envFile.SCAN_KEY?.trim() ? undefined : (queue ??= make()));

export function scanDatabaseDevPlugin(envDir: string, mode: string): Plugin {
  return {
    name: "plan-scan-database",
    configureServer(server) {
      if (!serverEnv(mode, envDir).SCAN_KEY?.trim()) server.config.logger.info("Stream scans: no SCAN_KEY in server.env, so the queue stays in memory and scans aren't counted or emailed.");
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith(`${PATH}/`)) {
          next();
          return;
        }
        void answer(req, res, serverEnv(mode, envDir)).catch((error: unknown) => {
          res.writeHead(502, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ message: error instanceof Error ? error.message : "The database couldn't be reached" }));
        });
      });
    },
  };
}

async function answer(req: IncomingMessage, res: ServerResponse, envFile: Record<string, string>) {
  const rest = req.url!.slice(PATH.length);
  const real = envFile.VITE_SUPABASE_URL?.trim() ?? "";
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const body = Buffer.concat(chunks);
  const sent = (() => {
    try {
      return JSON.parse(body.toString("utf8")) as Record<string, unknown>;
    } catch {
      return null;
    }
  })();
  const reply = (status: number, value: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  };

  if (sent?.key === key) {
    const rpc = rest.match(/^\/rest\/v1\/rpc\/(\w+)/)?.[1];
    if (rpc === "scan_person") return reply(200, await person(real, envFile, String(sent.person ?? "")));
    if (rpc === "scan_seconds_used") return reply(200, 0);
    if (rpc === "claim_free_scan_network") return reply(200, true);
    if (rpc === "count_clip_scan" || rpc === "count_trial_scan" || rpc === "add_scan_seconds_for" || rpc === "note_clips_ready_for") return reply(200, null);
    return reply(404, { message: `${rpc ?? rest} isn't in the dev stand-in` });
  }

  const headers: Record<string, string> = {};
  for (const name of ["apikey", "authorization", "content-type", "accept", "prefer", "range"]) {
    const value = req.headers[name];
    if (typeof value === "string") headers[name] = value;
  }
  const out = await fetch(`${real}${rest}`, { method: req.method, headers, body: req.method === "GET" || req.method === "HEAD" ? undefined : body });
  const kept: Record<string, string> = {};
  for (const name of ["content-type", "content-range"]) {
    const value = out.headers.get(name);
    if (value) kept[name] = value;
  }
  res.writeHead(out.status, kept);
  res.end(Buffer.from(await out.arrayBuffer()));
}

/** What scan_person tells transcribe and the agent, read with the service key when server.env has one. */
async function person(real: string, envFile: Record<string, string>, id: string) {
  const known = { access_level: 1, trial_until: null, bonus_scans: 0, has_access: true };
  const service = envFile.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!service || !/^[0-9a-f-]{36}$/i.test(id)) return known;
  const res = await fetch(`${real}/rest/v1/user_data?select=access_level,trial_until,bonus_scans&id=eq.${id}`, { headers: { apikey: service, Authorization: `Bearer ${service}` } }).catch(() => null);
  const [row] = res?.ok ? ((await res.json().catch(() => [])) as Record<string, unknown>[]) : [];
  return { ...known, ...row };
}

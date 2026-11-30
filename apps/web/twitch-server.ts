/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

import { handleTwitch, json, Refused } from "../../services/twitch/handler.mjs";
import { createStore, postgrest } from "../../services/twitch/store.mjs";
import { serverEnv } from "./server-env";

// Connecting and listing only: the chat bot itself never runs from a dev server, so testing here can't
// answer anyone's real chat. Without the keys in server.env, Stream Clipper doesn't offer it.
export function twitchDevPlugin(envDir: string, mode: string): Plugin {
  return {
    name: "plan-twitch",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split("?")[0];
        if (!path?.startsWith("/api/twitch/")) {
          next();
          return;
        }
        const envFile = serverEnv(mode, envDir);
        const env = {
          publicUrl: `http://${req.headers.host ?? "127.0.0.1:5173"}`,
          clientId: envFile.TWITCH_CLIENT_ID?.trim() ?? "",
          clientSecret: envFile.TWITCH_CLIENT_SECRET?.trim() ?? "",
          supabaseUrl: envFile.VITE_SUPABASE_URL?.trim() ?? "",
          supabaseAnonKey: envFile.VITE_SUPABASE_ANON_KEY?.trim() ?? "",
          requireInvite: envFile.VITE_INVITE_ONLY === "true",
        };
        const serviceKey = envFile.SUPABASE_SERVICE_ROLE_KEY?.trim();
        const key = envFile.TWITCH_TOKEN_KEY?.trim();
        const store = serviceKey && key ? createStore({ rest: postgrest({ url: env.supabaseUrl, serviceKey }), key }) : null;
        void handleTwitch(req as IncomingMessage, res as ServerResponse, path, { env, store, live: null }).catch((error: unknown) => {
          const status = (error as { status?: unknown })?.status;
          if (error instanceof Refused || typeof status === "number") json(res as ServerResponse, Number(status) || 500, { error: (error as Error).message });
          else json(res as ServerResponse, 500, { error: "Twitch isn't available right now." });
        });
      });
    },
  };
}

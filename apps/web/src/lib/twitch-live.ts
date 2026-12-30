/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Stream Clipper's live chat bot (services/twitch): the streamer connects their Twitch channel, and when
// someone types a chat command while they're live, plan.video clips it and replies in chat. Twitch's
// tokens stay on the server; the browser only ever sees the channel's name.

import { createSignal } from "solid-js";

import { keepForLogin, takeFromLogin } from "@/lib/login-handoff";
import { ClipsRefused, refusal, token, type ChannelClip } from "@/lib/stream-clips";
import { t } from "@/lib/i18n";

/** Who can clip, how often, how long, and whether the bot answers; services/twitch store.mjs keeps the same. */
export type TwitchBotSettings = { who: "everyone" | "members" | "mods"; cooldown: 15 | 30 | 60 | 120; clipSeconds: 15 | 30 | 60; replies: boolean; paused: boolean; reply: string };
/** What the bot says after a clip unless the streamer wrote their own; services/twitch store.mjs has the same. */
export const DEFAULT_REPLY = "Clipped! {link}";
export const MOST_REPLY_LETTERS = 200;
/** `bot` is the bot account's name ("" when unknown); `moderator`, whether its last reply there carried a mod or VIP badge. */
export type TwitchChannel = { login: string; name: string; picture: string | null; commands: string[]; settings: TwitchBotSettings; listening: boolean; bot: string; moderator: boolean };
/** A clip chat made, as Stream Clipper opens it; `chatter` typed `command`. */
export type LiveClip = ChannelClip & { chatter: string; command: string };
export type EmoteSource = "twitch" | "7tv" | "bttv";
export type TwitchEmote = { from: EmoteSource; id: string; name: string; moving: boolean };
/** `channel` is null when Twitch has none with that name; `away`, who didn't answer. */
export type ChannelEmotes = { channel: { login: string; name: string; picture: string | null } | null; emotes: TwitchEmote[]; away: EmoteSource[] };

const STATE_KEY = "plan.video.twitch-state";
const RETURN_KEY = "plan.video.twitch-return";
const FROM_KEY = "plan.video.twitch-from";

/** The server has no Twitch app set up, so there's nothing to offer. */
export class TwitchUnavailable extends Error {}

const call = async <T>(path: string, body?: unknown) => (await (await ask(path, body)).json()) as T;

async function ask(path: string, body?: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api/twitch/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${await token()}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ClipsRefused(t("Couldn't reach plan.video. Try again in a moment."));
  }
  if (response.status === 503 || response.status === 404) throw new TwitchUnavailable();
  if (!response.ok) throw await refusal(response);
  return response;
}

const redirectUri = () => `${window.location.origin}/twitch/callback`;

export const fetchTwitchChannel = async () => (await call<{ channel: TwitchChannel | null }>("channel")).channel;
export const fetchLiveClips = async () => (await call<{ clips: LiveClip[] }>("clips")).clips;
/** Any channel's emotes, its own on Twitch first; it doesn't have to be connected. */
export const fetchChannelEmotes = (login: string) => call<ChannelEmotes>(`emotes?${new URLSearchParams({ channel: login })}`);
/** A BTTV emote's picture, which only the server can read. */
export const fetchBttvPicture = async (id: string, moving: boolean) => (await ask(`bttv?${new URLSearchParams({ id, moving: String(moving) })}`)).blob();
/** Saves any of the commands and settings; the channel as saved. */
export const saveTwitchSettings = async (changes: Partial<TwitchBotSettings> & { commands?: string[] }) => (await call<{ channel: TwitchChannel }>("settings", changes)).channel;
export const disconnectTwitch = () => call<{ revoked: boolean }>("disconnect", {});

/** Sends the browser to Twitch to allow the bot; it comes back to /twitch/callback. */
export async function startTwitchLogin() {
  const state = crypto.randomUUID().replace(/-/g, "");
  keepForLogin(STATE_KEY, state);
  keepForLogin(FROM_KEY, `${window.location.pathname}${window.location.search}`);
  const { url } = await call<{ url: string }>("authorize", { redirectUri: redirectUri(), state });
  window.location.assign(url);
}

/** The callback page keeps Twitch's answer and sends the browser back to the page that started the login. */
export function handOffTwitchLogin(search: string) {
  keepForLogin(RETURN_KEY, search);
  const from = takeFromLogin(FROM_KEY);
  return from?.startsWith("/dashboard?") ? from : "/dashboard?dashboard=clips";
}

/** Finishes a login Twitch just sent back, if there is one: the connected channel, or null when there's none. */
export async function finishTwitchLogin(commands: string[]): Promise<TwitchChannel | null> {
  const search = takeFromLogin(RETURN_KEY);
  if (search === null) return null;
  const query = new URLSearchParams(search);
  const expected = takeFromLogin(STATE_KEY);
  if (query.get("error")) throw new ClipsRefused(t("Twitch wasn't connected."));
  const code = query.get("code");
  if (!code || !expected || query.get("state") !== expected) throw new ClipsRefused(t("That Twitch login can't be used. Start again."));
  return (await call<{ channel: TwitchChannel }>("connect", { code, redirectUri: redirectUri(), commands })).channel;
}

const [channel, setChannel] = createSignal<TwitchChannel | null | undefined>(undefined);
const [available, setAvailable] = createSignal(true);
let loadedFor: string | undefined;
let loading: Promise<void> | undefined;

/** The connected channel: undefined while it isn't known yet, null when there's none. */
export const twitchChannel = channel;
/** False when this server has no Twitch app, so live clipping isn't offered. */
export const twitchAvailable = available;
export const setTwitchChannel = (value: TwitchChannel | null) => setChannel(value);

/** Whoever asks while it loads waits for the same answer. */
export function loadTwitch(userId: string | undefined): Promise<void> {
  if (!userId) return Promise.resolve();
  if (!loading || loadedFor !== userId) loading = readTwitch(userId);
  return loading;
}

async function readTwitch(userId: string) {
  loadedFor = userId;
  setChannel(undefined);
  try {
    setChannel(await fetchTwitchChannel());
    setAvailable(true);
  } catch (error) {
    if (error instanceof TwitchUnavailable) setAvailable(false);
    loadedFor = undefined;
  }
}

const seenKey = (userId: string) => `plan.video.live-clips-seen.${userId}`;

/** Clips chat made that this browser hasn't added to Clip Studio's chat page yet; they're marked as added. */
export function unseenLiveClips(userId: string, clips: LiveClip[]): LiveClip[] {
  let seen: string[] = [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(seenKey(userId)) ?? "[]");
    if (Array.isArray(parsed)) seen = parsed.filter((id): id is string => typeof id === "string");
  } catch {
    // Unreadable storage: every clip counts as new, which only adds what's already listed.
  }
  const known = new Set(seen);
  const fresh = clips.filter((clip) => !known.has(clip.id));
  if (fresh.length) {
    try {
      // The server lists the last 30 days, at most 100.
      localStorage.setItem(seenKey(userId), JSON.stringify([...fresh.map((clip) => clip.id), ...seen].slice(0, 200)));
    } catch {
      // Storage full or blocked: they may be offered again next visit.
    }
  }
  return fresh;
}

/** What the bot says as chat asks for a clip: it started ("clipping"), Twitch saved it ("clip"), or it couldn't ("failed"). */
export type LiveClipEvent =
  | { type: "clipping"; id: string; chatter: string; command: string; title: string; at: string }
  | { type: "clip"; id: string }
  | { type: "failed"; id: string };

const RETRY_MS = [1_000, 2_000, 5_000, 15_000, 60_000];

/**
 * Hears the bot the moment chat asks for a clip, until the returned stop is called. `onOpen` runs each time
 * the stream (re)opens, so clips made while it was down can be fetched. Stops by itself where no bot runs.
 */
export function watchLiveClips(onEvent: (event: LiveClipEvent) => void, onOpen: () => void): () => void {
  const stopping = new AbortController();
  let failures = 0;
  const run = async () => {
    while (!stopping.signal.aborted) {
      try {
        const response = await fetch("/api/twitch/events", { headers: { Authorization: `Bearer ${await token()}` }, signal: stopping.signal });
        // 204: no bot on this server; 401/403/404/503: nothing to hear here.
        if (response.status === 204 || [401, 403, 404, 503].includes(response.status)) return;
        if (!response.ok || !response.body) throw new Error(String(response.status));
        const opened = Date.now();
        failures = 0;
        onOpen();
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) {
            // Ended at once: something between here and the server won't hold it open, so wait like a failure.
            if (Date.now() - opened < 5_000) failures++;
            break;
          }
          buffer += value;
          let end: number;
          while ((end = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = block
              .split("\n")
              .filter((line) => line.startsWith("data: "))
              .map((line) => line.slice(6))
              .join("\n");
            if (!data) continue;
            try {
              onEvent(JSON.parse(data) as LiveClipEvent);
            } catch {
              // Not one of ours: skip it.
            }
          }
        }
      } catch {
        if (stopping.signal.aborted) return;
        failures++;
      }
      if (stopping.signal.aborted) return;
      // A stream the server ended on purpose reopens at once; one that failed waits longer each time.
      if (failures) await new Promise((resolve) => setTimeout(resolve, RETRY_MS[Math.min(failures - 1, RETRY_MS.length - 1)]));
    }
  };
  void run();
  return () => stopping.abort();
}

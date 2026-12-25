/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { StreamSource } from "@/lib/stream-clips";

export const SOURCE_NAMES: Record<StreamSource, string> = { twitch: "Twitch", kick: "Kick", youtube: "YouTube" };

/** The platform a pasted link points at, by its host. */
export function linkSource(link: string): StreamSource | undefined {
  const host = /^(?:https?:\/\/)?(?:[\w-]+\.)*?([\w-]+\.\w+)(?:[/:?#]|$)/i.exec(link.trim())?.[1]?.toLowerCase();
  if (host === "twitch.tv") return "twitch";
  if (host === "kick.com") return "kick";
  if (host === "youtube.com" || host === "youtu.be") return "youtube";
  return undefined;
}

/** Where to watch a broadcast, or a viewer's clip, on its own platform; Kick's clips live under the channel. */
export function sourceUrl(id: string, source: StreamSource | undefined, login = ""): string {
  if (id.startsWith("twclip:")) return `https://clips.twitch.tv/${id.slice(7)}`;
  if (id.startsWith("kickclip:")) return `https://kick.com/${login}/clips/${id.slice(9)}`;
  if (source === "kick") {
    const [, channel, video] = /^kick:(.+)-([0-9a-f-]{36})$/.exec(id) ?? [];
    return channel ? `https://kick.com/${channel}/videos/${video}` : `https://kick.com/${login}`;
  }
  if (source === "youtube") return `https://www.youtube.com/watch?v=${id.replace(/^yt:/, "")}`;
  return `https://www.twitch.tv/videos/${id}`;
}

/** The broadcast a link names, as its id here, so a stream already found opens without finding it again. */
export function vodOf(link: string): string | null {
  const text = link.trim();
  if (/^\d{6,12}$/.test(text)) return text;
  const twitch = /twitch\.tv\/(?:[^/]+\/(?:v|video)\/|videos\/)(\d{6,12})/i.exec(text)?.[1];
  if (twitch) return twitch;
  const [, channel, kick] = /kick\.com\/([\w-]+)\/videos\/([0-9a-f-]{36})/i.exec(text) ?? [];
  if (kick) return `kick:${channel}-${kick}`.toLowerCase();
  const youtube = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i.exec(text)?.[1];
  return youtube ? `yt:${youtube}` : null;
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// VOD Studio's rules with nothing of the browser's in them, so services/mcp's bundle can use them too.

import type { StreamFacts, TwitchBroadcast } from "./vod-studio";

/** Games found in the picture are neither looked for nor shown until finding them is reliable; services/clips/vod-hear.mjs has the same. */
export const FIND_GAMES = false;

/** Seconds a stream has gone on past where it was heard before the rest is worth hearing. */
export const WORTH_HEARING_ON = 5 * 60;
/** The fewest seconds more the queue takes a heard stream again for (vod_hear_on.sql). */
export const LEAST_HEARD_ON = 60;

/** YouTube takes videos up to 12 hours long; services/clips/vods.mjs splits at the same. */
export const LONGEST_PART = 12 * 3600 - 60;

/** Longer videos go only to a channel YouTube has verified by phone (services/youtube/handler.mjs). */
export const UNVERIFIED_LONGEST = 15 * 60;
export const YOUTUBE_VERIFY_URL = "https://www.youtube.com/verify";
/** "unknown" when YouTube doesn't say, which never stops a part: the publisher asks again before uploading. */
export type LongUploads = "allowed" | "eligible" | "disallowed" | "unknown";

/** What a stream's parts keep of it. One still live has no length or picture yet: both are only as of now, and its parts outlive them. */
export const factsOfBroadcast = (stream: TwitchBroadcast): StreamFacts => ({
  title: stream.title,
  createdAt: stream.createdAt,
  expiresAt: stream.expiresAt,
  game: stream.game,
  ...(stream.live ? {} : { seconds: stream.seconds, thumb: stream.thumb }),
});

/** "1:02:03" or "12:03". */
export function clockOf(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** "1:02:03", "62:03" or "3723" as seconds; null when it isn't a time. */
export function secondsOf(text: string): number | null {
  const parts = text.trim().split(":");
  if (!parts.length || parts.length > 3 || parts.some((part) => !/^\d{1,4}$/.test(part))) return null;
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}

export type TitleFacts = { title: string; game: string; date: string; part: string; channel: string };

/** The channel's title or description with {title}, {game}, {date}, {part} and {channel} filled in. */
export function fillTemplate(template: string, facts: TitleFacts): string {
  return template
    .replace(/\{(title|game|date|part|channel)\}/g, (_whole, name: keyof TitleFacts) => facts[name] ?? "")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*[-–—|·]\s*$/u, "")
    .replace(/^\s*[-–—|·]\s*/u, "")
    .trim();
}

/** YouTube refuses titles over 100 characters and with < or >. */
export function youtubeTitle(text: string): string {
  return text.replace(/[<>]/g, "").trim().slice(0, 100);
}

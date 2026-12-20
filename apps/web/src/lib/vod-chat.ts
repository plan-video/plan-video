/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A Twitch broadcast's chat replay, read by the person's own browser a page at a time, as Twitch's player does.

import type { StreamChatMessage } from "@/lib/stream-chat";
import { videoMessageOf, type VideoMessage } from "@/lib/vod-chat-draw";

/** `video` is the message as Twitch sent it, for drawing it on the video (lib/vod-chat-draw.ts). */
export type ReplayMessage = StreamChatMessage & { id: string; video: VideoMessage };

const GQL = "https://gql.twitch.tv/gql";
// Twitch's own web client, which its chat replay is read with; the clips service uses the same.
const CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const COMMENTS_QUERY = "b70a3591ff0f4e0313d126c6a1502d79a1c02baebb288227c582044aa76adf6a";
/** Where an empty page leaves off: a quiet stretch, or Twitch answering a busy moment with nothing. */
const EMPTY_SKIP = 20;

type Fragment = { text?: string; emote?: { emoteID?: string } | null };
type CommentNode = {
  id?: string;
  contentOffsetSeconds?: number;
  commenter?: { displayName?: string; login?: string } | null;
  message?: { fragments?: Fragment[]; userColor?: string | null; userBadges?: { setID?: string; version?: string }[] | null } | null;
};

/** The messages of one answer to VideoCommentsByOffsetOrCursor, in order; anything unreadable is left out. */
export function commentsOf(payload: unknown): ReplayMessage[] {
  const edges = (payload as [{ data?: { video?: { comments?: { edges?: { node?: CommentNode }[] } } } }] | null)?.[0]?.data?.video?.comments?.edges;
  if (!Array.isArray(edges)) return [];
  return edges.flatMap(({ node }) => {
    const video = videoMessageOf(node);
    if (!node?.id || !video) return [];
    const fragments = node.message?.fragments ?? [];
    const emotes = Object.fromEntries(fragments.flatMap((part) => (part.emote?.emoteID ? [[String(part.text ?? "").trim(), `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(part.emote.emoteID)}/static/dark/3.0`]] : [])));
    return [
      {
        id: node.id,
        t: Number(node.contentOffsetSeconds),
        text: fragments.map((part) => part.text ?? "").join("").slice(0, 300),
        name: String(node.commenter?.displayName || node.commenter?.login || ""),
        color: String(node.message?.userColor ?? ""),
        badges: [],
        ...(Object.keys(emotes).length ? { emotes } : {}),
        video,
      },
    ];
  });
}

/** Where to read after a page asked for at `at`: from its last message on, or past it when it didn't move. */
export function nextChatAt(page: Pick<ReplayMessage, "t">[], at: number): number {
  if (!page.length) return at + EMPTY_SKIP;
  const last = Math.floor(page[page.length - 1]!.t);
  return last > at ? last : at + 1;
}

/** The page of chat from about `second` on. */
export async function chatPageAt(vod: string, second: number, signal?: AbortSignal): Promise<ReplayMessage[]> {
  const response = await fetch(GQL, {
    method: "POST",
    headers: { "Client-ID": CLIENT_ID, "Content-Type": "application/json" },
    body: JSON.stringify([{ operationName: "VideoCommentsByOffsetOrCursor", variables: { videoID: vod, contentOffsetSeconds: Math.max(0, Math.floor(second)) }, extensions: { persistedQuery: { version: 1, sha256Hash: COMMENTS_QUERY } } }]),
    signal,
  });
  if (!response.ok) throw new Error(`Twitch answered ${response.status}`);
  return commentsOf(await response.json());
}


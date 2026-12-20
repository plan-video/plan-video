/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// VOD Studio's tools at /mcp: the agent_*vod* functions read and write as the connector's person, and services/clips
// reads Twitch, asks for moments and copies a library picture to be a thumbnail, with the same token.

import { DapiError } from "@plan.video/dapi";

import { createVodTools, type VodBackend, type VodStudioChannel } from "@/dapi/vods";

import type { AgentContext } from "./posts";
import type { LongUploads } from "@/lib/vod-rules";
import type { HeardWord, QueuedPost, SaidAt, StreamFacts, TwitchBroadcast, VodMoment, VodPart, VodStream } from "@/lib/vod-studio";

/** agent_vod_studio's answer: a channel's settings carry only whether it has a thumbnail template. */
export type AgentVodStudio = {
  channels: VodStudioChannel[];
  parts: VodPart[];
  streams: VodStream[];
  moments: VodMoment[];
  allowance: number;
  counted: string[];
  ever: boolean;
};

export interface VodStore {
  vodStudio(workspace: string): Promise<AgentVodStudio>;
  vodBroadcasts(login: string): Promise<TwitchBroadcast[]>;
  hearVod(workspace: string, channel: string, vod: string, stream: StreamFacts, seconds: number): Promise<void>;
  askVod(stream: string, question: string): Promise<VodMoment[]>;
  /** services/clips' words route: `{ find }`, or `{ from, to }`. */
  vodWords(stream: string, query: { find: string } | { from: number; to: number }): Promise<{ matches?: SaidAt[]; more?: boolean; words?: HeardWord[] }>;
  saveVodPart(workspace: string, channel: string, vod: string, stream: StreamFacts, part: { id?: string; start: number; end: number; label: string }): Promise<string>;
  queueVodPart(workspace: string, part: string, post: QueuedPost): Promise<void>;
  network<T>(scope: AgentContext, route: string, body: object): Promise<T>;
  /** Copies a picture of the workspace's media library to be the part's thumbnail. */
  vodThumbnail(workspace: string, part: string, media: string): Promise<void>;
}

/** YouTube's own limit for a thumbnail. */
const THUMBNAIL_BYTES = 2 * 1024 ** 2;

function dayOf(iso: string | null | undefined, zone: string): string {
  const at = Date.parse(iso ?? "");
  return Number.isFinite(at) ? new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: zone }).format(at) : "";
}

export function vodBackend(store: VodStore, scope: AgentContext, now: number, site: string): VodBackend {
  if (scope.role !== "owner") throw new DapiError("unsupported", "VOD Studio works in your own workspaces. Switch to one of yours in plan.video, then try again.");
  const workspace = scope.workspace;
  return {
    async studio() {
      const found = await store.vodStudio(workspace);
      return {
        timeZone: scope.timeZone,
        youtube: scope.connections.filter((account) => account.platform === "youtube").map((account) => ({ id: account.id, handle: account.handle, ready: account.ready })),
        channels: found.channels,
        parts: found.parts,
        streams: found.streams,
        moments: found.moments,
        allowance: found.allowance,
        counted: found.counted,
        ever: found.ever,
      };
    },
    broadcasts: (login) => store.vodBroadcasts(login),
    hear: (channel, vod, stream, seconds) => store.hearVod(workspace, channel, vod, stream, Math.round(seconds)),
    ask: (stream, question) => store.askVod(stream, question),
    findWords: async (stream, find) => {
      const found = await store.vodWords(stream, { find });
      return { matches: found.matches ?? [], more: !!found.more };
    },
    wordsIn: async (stream, from, to) => (await store.vodWords(stream, { from, to })).words ?? [],
    savePart: (channel, vod, stream, part) => store.saveVodPart(workspace, channel, vod, stream, part),
    queuePart: (part, post) => store.queueVodPart(workspace, part, post),
    longUploads: async (account) => (await store.network<{ longUploads: LongUploads }>(scope, "youtube/long-uploads", { connectionId: account })).longUploads,
    async thumbnail(part, _channel, choice) {
      if (choice.kind === "template") return false;
      const item = scope.library.find((found) => found.id === choice.id);
      if (!item) throw new DapiError("not-found", "That picture isn't in the media library. Find one with list_media.");
      if (item.kind !== "image" || !/^image\/(jpeg|png)$/.test(item.type)) throw new DapiError("invalid-input", "YouTube takes JPEG or PNG thumbnails.");
      if (item.size > THUMBNAIL_BYTES) throw new DapiError("invalid-input", "YouTube takes thumbnails up to 2 MB. Pick a smaller picture.");
      await store.vodThumbnail(workspace, part.id, item.id);
      return true;
    },
    facts(part, channel, parts) {
      const siblings = parts.filter((other) => other.vod === part.vod && other.channel_id === part.channel_id && other.state !== "dismissed").sort((a, b) => a.start_s - b.start_s);
      const index = siblings.findIndex((other) => other.id === part.id);
      return {
        title: part.stream.title?.trim() || "Stream",
        game: part.label || part.stream.game || "",
        date: dayOf(part.stream.createdAt, scope.timeZone),
        part: siblings.length > 1 ? `Part ${(index < 0 ? siblings.length : index) + 1}` : "",
        channel: channel.twitch_name || channel.twitch_login,
      };
    },
    now: () => now,
    site,
  };
}

export const vodToolsFor = (store: VodStore, scope: AgentContext, now: number, site: string) => createVodTools(vodBackend(store, scope, now, site));

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// VOD Studio's tools for the dashboard Assistant, with the tab's sign-in: the same calls VOD Studio's page makes,
// and the channel's thumbnail template drawn here as New post draws it.

import { DapiError, type ToolArgs } from "@plan.video/dapi";

import { factsOf, sourcesOf } from "@/components/vods/vod-shared";
import { createVodTools, type VodBackend } from "@/dapi/vods";
import { isSoon } from "@/lib/agent-confirm";
import { connectionsFor } from "@/lib/social-connections";
import { momentOf, timeZone } from "@/lib/time-zone";
import {
  askMoment,
  findWords,
  wordsIn,
  hearStream,
  loadChannels,
  loadMoments,
  loadParts,
  loadStreams,
  monthOfStreams,
  publishPart,
  savePart,
  twitchChannelInfo,
  uploadThumbnail,
  youtubeLongUploads,
  type VodChannel,
  type VodPart,
} from "@/lib/vod-studio";
import { channelThumb, photosOf, thumbnailJpeg, turnOf } from "@/lib/vod-thumbnail";
import { activeWorkspaceId, isSharedId } from "@/lib/workspaces";

import type { ToolContext } from "@/dapi/handler";

function backend(ctx: ToolContext): VodBackend {
  const person = ctx.app.requireUser("Sign in to use VOD Studio.").id;
  const workspace = activeWorkspaceId();
  if (isSharedId(workspace)) throw new DapiError("unsupported", "VOD Studio works in your own workspaces. Switch to one of yours, then try again.");
  // Full channels, for drawing a template; the tools see them through studio().
  const channels = new Map<string, VodChannel>();
  let parts: VodPart[] = [];
  return {
    async studio() {
      const found = await loadChannels(workspace);
      for (const channel of found) channels.set(channel.id, channel);
      const ids = found.map((channel) => channel.id);
      const [loadedParts, streams, month] = await Promise.all([loadParts(ids), loadStreams(ids), monthOfStreams(person)]);
      parts = loadedParts;
      const moments = await loadMoments(streams.map((stream) => stream.id));
      return {
        timeZone: timeZone(),
        youtube: connectionsFor("youtube").map((account) => ({ id: account.id, handle: account.handle, ready: !!account.youtube })),
        channels: found,
        parts: loadedParts,
        streams,
        moments,
        ...month,
      };
    },
    broadcasts: async (login) => (await twitchChannelInfo(login)).streams,
    hear: (channel, vod, stream, seconds) => hearStream(channel, vod, stream, seconds),
    ask: (stream, question) => askMoment(stream, question),
    findWords: (stream, find) => findWords(stream, find),
    wordsIn: (stream, from, to) => wordsIn(stream, from, to),
    savePart: (channel, vod, stream, part) => savePart(channel, vod, stream, part),
    queuePart: (part, post) => publishPart(part, post),
    longUploads: (account) => youtubeLongUploads(account),
    async confirm({ post, youtube, stretch, stream }) {
      if (!ctx.confirm) return true;
      const at = post.at ? momentOf(post.at.day, post.at.start, post.at.timeZone) : null;
      return ctx.confirm({
        tool: "publish_vod_part",
        caption: post.description,
        day: post.at?.day ?? null,
        time: post.at?.start ?? null,
        channels: [{ platform: "youtube", handle: youtube }],
        soon: isSoon(at),
        tiktok: null,
        details: {
          link: "",
          files: [[stream, stretch].filter(Boolean).join(" · ")],
          filesElsewhere: 0,
          repeat: null,
          youtube: { title: post.title, privacy: post.privacy, madeForKids: post.madeForKids ?? false, tags: post.tags ?? [] },
          tiktok: null,
          captions: [],
          thread: [],
        },
      });
    },
    async thumbnail(part, studioChannel, choice) {
      if (choice.kind === "media") {
        const file = await ctx.media?.(`media:${choice.id}`);
        if (!file) throw new DapiError("not-found", "That picture isn't in the media library.");
        if (!/^image\/(jpeg|png)$/.test(file.type)) throw new DapiError("invalid-input", "YouTube takes JPEG or PNG thumbnails.");
        if (file.size > 2 * 1024 ** 2) throw new DapiError("invalid-input", "YouTube takes thumbnails up to 2 MB. Pick a smaller picture.");
        await uploadThumbnail(part.id, file);
        return true;
      }
      const channel = channels.get(studioChannel.id);
      if (!channel) return false;
      const design = channelThumb(channel.settings);
      if (!design) return false;
      const jpeg = await thumbnailJpeg(design, {
        facts: factsOf(part, channel, parts),
        sources: sourcesOf(part.vod, part.start_s, part.end_s),
        photos: photosOf(channel.settings.pictures).map((one) => one.id),
        turn: turnOf(part, parts),
      });
      await uploadThumbnail(part.id, jpeg);
      return true;
    },
    facts: (part, channel, all) => factsOf(part, channels.get(channel.id) ?? null, all),
    now: () => Date.now(),
    site: location.origin,
  };
}

export const vodStreams = (args: ToolArgs<"vod_streams">, ctx: ToolContext) => createVodTools(backend(ctx)).streams(args);
export const vodMoments = (args: ToolArgs<"vod_moments">, ctx: ToolContext) => createVodTools(backend(ctx)).moments(args);
export const vodWords = (args: ToolArgs<"vod_words">, ctx: ToolContext) => createVodTools(backend(ctx)).words(args);
export const saveVodPart = (args: ToolArgs<"save_vod_part">, ctx: ToolContext) => createVodTools(backend(ctx)).savePart(args);
export const publishVodPart = (args: ToolArgs<"publish_vod_part">, ctx: ToolContext) => createVodTools(backend(ctx)).publishPart(args);

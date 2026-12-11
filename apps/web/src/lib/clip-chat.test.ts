/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { CHAT_ID, HOTKEY, chatRuns, chatStream, clipOfChat, foldChatStreams, listedClipIds, videoOf, withChatClips } from "./clip-chat";
import { addedClip, viewerClipStream, type ClipStream } from "./clip-studio";

import type { LiveClip } from "./twitch-live";

const live = (slug: string, createdAt: string): LiveClip => ({
  id: `twclip:${slug}`,
  source: "twitch",
  title: slug,
  seconds: 30,
  createdAt,
  thumb: null,
  game: "Valorant",
  views: 0,
  channel: "Streamer",
  login: "streamer",
  chatter: "viewer",
  command: "!clip",
});

/** How chat's clips were saved before the chat page: a one-clip stream each. */
const oldChatStream = (clip: LiveClip): ClipStream => {
  const stream = viewerClipStream(clip, "Clip");
  return { ...stream, clips: stream.clips.map((edit) => ({ ...edit, typed: 1, command: clip.command })) };
};

const vod = (id: string): ClipStream => {
  const video = { id, title: "Stream", seconds: 3600, channel: "Streamer", login: "streamer", game: "" };
  return { video, clips: [addedClip(60, 30, video, "Found")], createdAt: 0, updatedAt: 0 };
};

describe("clips from chat", () => {
  it("reads each clip from its own Twitch clip, not from the page it's listed on", () => {
    const clip = clipOfChat(live("a", "2026-12-01T10:00:00Z"), "Clip");
    expect(videoOf(chatStream(), clip).id).toBe("twclip:a");
    expect(clip.command).toBe("!clip");
    expect(clip.typed).toBe(1);
    const pressed = clipOfChat({ ...live("h", "2026-12-01T11:00:00Z"), chatter: "", command: HOTKEY }, "Clip");
    expect([pressed.typed, pressed.by, pressed.command]).toEqual([undefined, undefined, HOTKEY]);
    const found = vod("123");
    expect(videoOf(found, found.clips[0]!).id).toBe("123");
  });

  it("moves chat's one-clip streams onto the chat page, newest first, and leaves everything else", () => {
    const saved = withChatClips(chatStream(), [clipOfChat(live("b", "2026-12-01T12:00:00Z"), "Clip")]);
    const viewer = viewerClipStream(live("viewer", "2026-11-30T09:00:00Z"), "Clip");
    const { streams, chat, folded } = foldChatStreams([oldChatStream(live("a", "2026-12-01T10:00:00Z")), vod("123"), saved, viewer, oldChatStream(live("c", "2026-12-01T14:00:00Z"))]);

    expect(folded.sort()).toEqual(["twclip:a", "twclip:c"]);
    expect(chat!.clips.map((clip) => clip.video?.id)).toEqual(["twclip:c", "twclip:b", "twclip:a"]);
    expect(streams.map((stream) => stream.video.id)).toEqual([CHAT_ID, "123", "twclip:viewer"]);
    expect(chat!.video.createdAt).toBe("2026-12-01T14:00:00Z");
  });

  it("changes nothing when chat never made a clip", () => {
    const list = [vod("123"), viewerClipStream(live("viewer", "2026-11-30T09:00:00Z"), "Clip")];
    expect(foldChatStreams(list)).toEqual({ streams: list, chat: null, folded: [] });
  });

  it("credits the chatter and marks the clip new until it's opened", () => {
    const clip = clipOfChat(live("a", "2026-12-01T10:00:00Z"), "Clip");
    expect([clip.by, clip.fresh]).toEqual(["viewer", true]);
    const saved = withChatClips(chatStream(), []);
    const { chat } = foldChatStreams([saved, oldChatStream(live("b", "2026-11-30T10:00:00Z"))]);
    expect(chat!.clips[0]!.fresh).toBeUndefined();
  });

  it("groups clips by stream: a long pause starts a new group, a stream past midnight stays one", () => {
    const made = ["2026-12-02T01:10:00Z", "2026-12-01T23:30:00Z", "2026-12-01T21:00:00Z", "2026-11-29T20:00:00Z", "2026-11-29T19:00:00Z"];
    const clips = made.map((at, index) => clipOfChat(live(String(index), at), "Clip"));
    const runs = chatRuns(clips);
    expect(runs.map((run) => run.clips.length)).toEqual([3, 2]);
    expect(runs.map((run) => new Date(run.at).toISOString())).toEqual(["2026-12-01T21:00:00.000Z", "2026-11-29T19:00:00.000Z"]);
  });

  it("knows a clip chat made once it's on the chat page, so it isn't added again", () => {
    const chat = withChatClips(chatStream(), [clipOfChat(live("a", "2026-12-01T10:00:00Z"), "Clip")]);
    const listed = listedClipIds([chat, vod("123")]);
    expect(listed.has("twclip:a")).toBe(true);
    expect(listed.has("twclip:b")).toBe(false);
  });
});

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Clips chat made live with a chat command: listed together as one "stream", each read from its own Twitch clip.

import { isViewerClip, viewerClipStream, type ClipEdit, type ClipStream } from "@/lib/clip-studio";

import type { StreamVideo } from "@/lib/stream-clips";
import type { LiveClip } from "@/lib/twitch-live";

export const CHAT_ID = "chat";
/** The `command` of a clip the streamer made with their hotkey; services/twitch live.mjs has the same. */
export const HOTKEY = "hotkey";
export const isChat = (id: string | undefined) => id === CHAT_ID;

/** Where a clip is read from: its own clip when it has one, else the stream it's listed in. */
export const videoOf = (stream: ClipStream, clip: ClipEdit): StreamVideo => clip.video ?? stream.video;

export function chatStream(): ClipStream {
  const video: StreamVideo = { id: CHAT_ID, source: "twitch", title: "", seconds: 0, channel: "", login: "", game: "", storyboard: null };
  const now = Date.now();
  return { video, clips: [], createdAt: now, updatedAt: now };
}

export function clipOfChat(clip: LiveClip, fallbackTitle: string): ClipEdit {
  const own = viewerClipStream(clip, fallbackTitle);
  // A hotkey clip wasn't typed in chat, so it carries no chat mark.
  const asked = clip.command === HOTKEY ? { command: HOTKEY } : { typed: 1, command: clip.command };
  return { ...own.clips[0]!, video: own.video, ...asked, ...(clip.chatter ? { by: clip.chatter } : {}), fresh: true };
}

/** Before the chat page, each clip chat made was saved as a one-clip stream of its own. */
const madeByChat = (stream: ClipStream) => isViewerClip(stream.video.id) && stream.clips.some((clip) => clip.typed);

const madeAt = (clip: ClipEdit) => Date.parse(clip.video?.createdAt ?? "") || 0;

/** `chat` with `added` in it, newest first, named after the channel of the newest. */
export function withChatClips(chat: ClipStream, added: ClipEdit[]): ClipStream {
  const clips = [...added, ...chat.clips].sort((a, b) => madeAt(b) - madeAt(a));
  const newest = clips.find((clip) => clip.video)?.video;
  const video = newest ? { ...chat.video, channel: newest.channel, login: newest.login, createdAt: newest.createdAt } : chat.video;
  return { ...chat, video, clips, updatedAt: Date.now() };
}

/** Moves chat's older one-clip streams into the chat page; `folded` names the streams it replaced. */
export function foldChatStreams(streams: ClipStream[]): { streams: ClipStream[]; chat: ClipStream | null; folded: string[] } {
  const old = streams.filter(madeByChat);
  if (!old.length) return { streams, chat: null, folded: [] };
  const saved = streams.find((stream) => isChat(stream.video.id));
  const moved = old.flatMap((stream) => stream.clips.map((clip) => ({ ...clip, video: clip.video ?? stream.video })));
  const chat = withChatClips(saved ?? chatStream(), moved);
  const folded = new Set(old.map((stream) => stream.video.id));
  return { streams: [chat, ...streams.filter((stream) => !folded.has(stream.video.id) && !isChat(stream.video.id))], chat, folded: [...folded] };
}

/** A pause this long between clips means the next ones came from another stream. */
export const BETWEEN_STREAMS_MS = 3 * 3_600_000;

/** Clips (newest first) in runs that each came from one stream, newest run first; `at` is when its first clip was made. */
export function chatRuns(clips: ClipEdit[]): { at: number; clips: ClipEdit[] }[] {
  const runs: { at: number; clips: ClipEdit[] }[] = [];
  for (const clip of clips) {
    const run = runs.at(-1);
    const at = madeAt(clip);
    if (run && run.at - at < BETWEEN_STREAMS_MS) {
      run.clips.push(clip);
      run.at = at;
    } else runs.push({ at, clips: [clip] });
  }
  return runs;
}

/** Every clip id already listed, so a clip chat made isn't added twice. */
export const listedClipIds = (streams: ClipStream[]) => new Set(streams.flatMap((stream) => [stream.video.id, ...stream.clips.flatMap((clip) => (clip.video ? [clip.video.id] : []))]));

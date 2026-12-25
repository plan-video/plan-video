/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Clip Studio's pages, as the dashboard around them needs to know them.

import { createSignal } from "solid-js";

import { deleteStream, isUntouched, loadStreams, saveStream, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { CHAT_ID, isChat } from "@/lib/clip-chat";
import { UPLOADS_ID, isUploads, uploadsStream } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";
import { streamChannels } from "@/lib/stream-channels";

/** The `from` in the address: every stream found, or else "chat" or a channel's id. */
export const ALL_STREAMS = "streams";

/** What a list is called over its page. */
export const studioListName = (list: string | undefined) => (list === CHAT_ID ? t("From chat") : (streamChannels().find((channel) => channel.id === list)?.name ?? t("Streams")));

/** A stream, a scan or a clip fills the page, with no room for the sidebar. */
export const [pageFilled, setPageFilled] = createSignal(false);

const [saved, setSaved] = createSignal<{ user: string | undefined; streams: ClipStream[] }>();

export const savedStreams = (user: string | undefined): ClipStream[] => (saved()?.user === user ? (saved()?.streams ?? []) : []);
/** What Streams lists: broadcasts and viewers' clips, not projects, clips from chat or a stream only looked at. */
export const listedStreams = (user: string | undefined) => savedStreams(user).filter((stream) => !isChat(stream.video.id) && !isUploads(stream.video.id) && !isUntouched(stream));
export const keepSavedStreams = (user: string | undefined, streams: ClipStream[]) => setSaved({ user, streams });

export async function readSavedStreams(user: string | undefined): Promise<void> {
  const streams = await loadStreams(user);
  setSaved({ user, streams });
}

/** Projects started from a video, which stay clips until they're opened in the editor. */
export const savedUploads = (user: string | undefined) => savedStreams(user).find((stream) => isUploads(stream.video.id))?.clips ?? [];

export async function changeSavedUploads(user: string | undefined, change: (clips: ClipEdit[]) => ClipEdit[]): Promise<void> {
  // Read again: Clip Studio may have saved since.
  const streams = await loadStreams(user);
  const uploads = streams.find((stream) => isUploads(stream.video.id)) ?? uploadsStream();
  const next = { ...uploads, clips: change(uploads.clips), updatedAt: Date.now() };
  if (next.clips.length) await saveStream(user, next);
  else await deleteStream(user, UPLOADS_ID);
  setSaved({ user, streams: [...(next.clips.length ? [next] : []), ...streams.filter((stream) => !isUploads(stream.video.id))] });
}

export const putBackUpload = (user: string | undefined, clip: ClipEdit) => changeSavedUploads(user, (clips) => [clip, ...clips.filter((entry) => entry.id !== clip.id)]);

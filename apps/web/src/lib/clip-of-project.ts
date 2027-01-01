/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The clip a project was made from, for the editor: the clips are kept by Clip Studio, on this device.

import { videoOf } from "@/lib/clip-chat";
import { loadStreams, saveStream, type ClipEdit, type ClipStream } from "@/lib/clip-studio";

import type { StreamVideo } from "@/lib/stream-clips";

const find = (streams: ClipStream[], key: string) => {
  for (const stream of streams) {
    const clip = stream.clips.find((entry) => entry.project?.key === key);
    if (clip) return { stream, clip };
  }
  return null;
};

export async function clipOfProject(userId: string | undefined, key: string): Promise<ClipEdit | null> {
  return find(await loadStreams(userId), key)?.clip ?? null;
}

/** The stream or upload the project's clip is from; null for a project that never was a clip. */
export async function sourceOfProject(userId: string | undefined, key: string): Promise<StreamVideo | null> {
  const found = find(await loadStreams(userId), key);
  return found && videoOf(found.stream, found.clip);
}

let changing: Promise<unknown> = Promise.resolve();

/** One change at a time, each on what the last one saved. */
export function changeClipOfProject(userId: string | undefined, key: string, change: (clip: ClipEdit) => void): Promise<ClipEdit | null> {
  const changed = changing.then(async () => {
    const found = find(await loadStreams(userId), key);
    if (!found) return null;
    change(found.clip);
    await saveStream(userId, { ...found.stream, updatedAt: Date.now() });
    return found.clip;
  });
  changing = changed.catch(() => {});
  return changed;
}

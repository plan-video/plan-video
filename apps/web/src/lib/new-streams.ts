/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The streams Clip Studio offers next: what the person's channels put out lately and nobody has looked for clips in yet.

import type { StreamChannel } from "@/lib/stream-channels";
import type { ChannelStream } from "@/lib/stream-clips";

const NEW_MS = 14 * 24 * 60 * 60_000;

export type NewStream = { stream: ChannelStream; channel: StreamChannel };

/** Newest first, at most `count`. Every channel gets its latest in before any gets a second, so a daily streamer doesn't fill the row. */
export function newStreams(listings: readonly { channel: StreamChannel; streams: readonly ChannelStream[] }[], skip: (stream: ChannelStream) => boolean, count: number, now = Date.now()): NewStream[] {
  const time = (entry: NewStream) => Date.parse(entry.stream.createdAt ?? "");
  const newest = (a: NewStream, b: NewStream) => time(b) - time(a);
  // One still live has no end to read to, and finding clips in it would use up a stream on half of it.
  const fresh = listings.map(({ channel, streams }) =>
    streams
      .map((stream) => ({ stream, channel }))
      .filter((entry) => time(entry) > now - NEW_MS && !entry.stream.live && !skip(entry.stream))
      .sort(newest),
  );
  const picked: NewStream[] = [];
  for (let turn = 0; picked.length < count && fresh.some((list) => list.length > turn); turn++) {
    picked.push(...fresh.flatMap((list) => list[turn] ?? []).sort(newest).slice(0, count - picked.length));
  }
  return picked.sort(newest);
}

const REMOVED_KEY = "plan.clips-removed-streams";

/** Streams removed on this device, which would otherwise come straight back as new. */
export function removedStreams(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(REMOVED_KEY) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function rememberRemoved(ids: Iterable<string>) {
  try {
    localStorage.setItem(REMOVED_KEY, JSON.stringify([...new Set([...ids, ...removedStreams()])].slice(0, 200)));
  } catch {
    // Without storage a removed stream is offered again.
  }
}

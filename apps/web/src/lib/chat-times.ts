/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// When chat shows against a broadcast. Kept free of the app's other modules: services/clips bundles it with
// lib/vod-chat-draw.ts to time the chat it draws into a VOD part.

/**
 * Seconds between a moment on stream and chat typing about it: the stream reaching viewers, then them reacting.
 * Each message shows this much earlier than it was typed, so chat's reaction lands on the moment.
 */
export const CHAT_DELAY = 6;

/** When each message shows, in broadcast seconds: `CHAT_DELAY` before it was typed, those typed in the same second spread across it. */
export function chatTimes(messages: { t: number }[]): number[] {
  const bySecond = new Map<number, number[]>();
  messages.forEach((message, index) => {
    const second = Math.floor(message.t);
    bySecond.set(second, [...(bySecond.get(second) ?? []), index]);
  });
  const times = messages.map((message) => message.t - CHAT_DELAY);
  for (const [second, indexes] of bySecond) {
    if (indexes.length < 2 || indexes.some((index) => messages[index]!.t !== second)) continue;
    indexes.forEach((index, i) => (times[index] = Math.round((second - CHAT_DELAY + i / indexes.length) * 100) / 100));
  }
  return times;
}

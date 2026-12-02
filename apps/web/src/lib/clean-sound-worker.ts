/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The cleaning is heavy number work; here it never holds up the page or the preview playing on it.

import { cleanSound, type CleanSettings } from "./clean-sound";

export type CleanRequest = { id: number; channels: Float32Array[]; sampleRate: number; settings: CleanSettings };
export type CleanAnswer = { id: number; channels?: Float32Array[]; error?: string };

self.onmessage = (event: MessageEvent<CleanRequest>) => {
  const { id, channels, sampleRate, settings } = event.data;
  try {
    const cleaned = cleanSound(channels, sampleRate, settings);
    self.postMessage({ id, channels: cleaned } satisfies CleanAnswer, { transfer: cleaned.map((channel) => channel.buffer) });
  } catch (error) {
    self.postMessage({ id, error: (error as Error).message } satisfies CleanAnswer);
  }
};

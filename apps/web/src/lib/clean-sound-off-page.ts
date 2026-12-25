/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { t } from "@/lib/i18n";

import type { CleanSettings } from "./clean-sound";
import type { CleanAnswer, CleanRequest } from "./clean-sound-worker";

let worker: Worker | null = null;
let nextId = 0;
const waiting = new Map<number, { resolve(channels: Float32Array[]): void; reject(error: Error): void }>();

export function cleanOffPage(channels: Float32Array[], sampleRate: number, settings: CleanSettings): Promise<Float32Array[]> {
  if (!worker) {
    worker = new Worker(new URL("./clean-sound-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<CleanAnswer>) => {
      const pending = waiting.get(event.data.id);
      waiting.delete(event.data.id);
      if (event.data.channels) pending?.resolve(event.data.channels);
      else pending?.reject(new Error(event.data.error ?? t("The clip's sound couldn't be cleaned up.")));
    };
    worker.onerror = (event) => {
      for (const pending of waiting.values()) pending.reject(new Error(event.message || t("The clip's sound couldn't be cleaned up.")));
      waiting.clear();
      worker?.terminate();
      worker = null;
    };
  }
  const id = nextId++;
  const request: CleanRequest = { id, channels, sampleRate, settings };
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker!.postMessage(request, { transfer: channels.map((channel) => channel.buffer) });
  });
}

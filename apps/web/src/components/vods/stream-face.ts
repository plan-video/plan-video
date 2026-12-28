/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createEffect, createSignal, on } from "solid-js";

import { cutoutModelReady, hasWebGpu } from "@/lib/background-removal";
import { inGuestMode } from "@/lib/guest";
import { isPhone } from "@/lib/phone";
import { lookedAt, type StreamFace } from "@/lib/vod-faces";
import { saveFace, type VodChannel } from "@/lib/vod-studio";

import { settingsOf } from "./vod-shared";

/** Cutting someone out takes a download of about 95 MB the first time, and without a graphics card, minutes: not on a phone, on saved data or for the first time without one. */
const able = () => {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  return !inGuestMode() && !isPhone() && !connection?.saveData && (hasWebGpu() || cutoutModelReady());
};

/** Streams looked at since the page opened, so one that failed isn't tried again and again. */
const asked = new Set<string>();
const [looking, setLooking] = createSignal<ReadonlySet<string>>(new Set());
export const lookingFor = (vod: string | undefined) => !!vod && looking().has(vod);

type Wanted = { channel: VodChannel; stream: { vod: string; start: number; end: number }; category(): Promise<string> };

/** Has the streamer's face found in the stream `wanted` names, once, and kept with their channel; `onKept` hears of every face that channel keeps. */
export function useStreamFace(wanted: () => Wanted | null, onKept: (faces: StreamFace[], channel: string) => unknown): void {
  createEffect(
    on(
      () => {
        const one = wanted();
        return one && !lookedAt(settingsOf(one.channel).faces, one.stream.vod) ? one.stream.vod : null;
      },
      (vod) => {
        const one = vod ? wanted() : null;
        if (!one || !vod || asked.has(vod) || !able()) return;
        asked.add(vod);
        const mark = (on: boolean) => setLooking((before) => new Set(on ? [...before, vod] : [...before].filter((other) => other !== vod)));
        mark(true);
        void (async () => {
          const { findStreamFace } = await import("@/lib/stream-face");
          const face = await findStreamFace(vod, one.stream, await one.category().catch(() => ""));
          await onKept(await saveFace(one.channel.id, vod, face), one.channel.id);
        })()
          // The game's character stays on the thumbnail.
          .catch((error) => console.warn("No face for the thumbnail:", error))
          .finally(() => mark(false));
      },
    ),
  );
}

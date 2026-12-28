/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** The streamer cut out of one stream, as a picture id; null when no moment of it was good enough. */
export type StreamFace = { vod: string; id: string | null };

/** Streams whose face a channel keeps. */
const KEPT = 12;

/** The face for a video of stream `vod`: its own, else the latest there is. */
export const faceFor = (faces: readonly StreamFace[] | undefined, vod: string | null | undefined): string | null =>
  faces?.find((one) => one.vod === vod)?.id ?? faces?.findLast((one) => one.id)?.id ?? null;

export const lookedAt = (faces: readonly StreamFace[] | undefined, vod: string) => !!faces?.some((one) => one.vod === vod);

/** `faces` with `face` as its stream's, and the pictures nothing uses any more. The last good face is never dropped for streams that had none. */
export function withFace(faces: readonly StreamFace[] | undefined, face: StreamFace): { faces: StreamFace[]; dropped: string[] } {
  const all = [...(faces ?? []).filter((one) => one.vod !== face.vod), face];
  const last = all.findLast((one) => one.id);
  const kept = all.filter((one, index) => index >= all.length - KEPT || one === last);
  const used = new Set(kept.map((one) => one.id));
  return { faces: kept, dropped: (faces ?? []).flatMap((one) => (one.id && !used.has(one.id) ? [one.id] : [])) };
}

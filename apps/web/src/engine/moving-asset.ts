/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// GIFs and stickers from the library as files the timeline plays. Most last a second or two, so they're
// written playing over a few times.

import { DEFAULT_SEQUENCE_FPS, GENERATED_DIR, isPartialAsset, type Asset, type AssetLibrary } from "@plan.video/assets";

import { gifSequence } from "@/components/clips/moving-pictures";
import { t } from "@/lib/i18n";

const LEAST_SECONDS = 5;

/** Whole passes, so it ends where it would start over. */
export const passes = (seconds: number) => Math.max(1, Math.ceil(LEAST_SECONDS / Math.max(seconds, 0.05) - 0.01));

/** A short MP4 played over, its picture copied as it is rather than encoded again. */
export async function loopedVideo(blob: Blob, name: string): Promise<File> {
  const { ALL_FORMATS, BlobSource, BufferTarget, EncodedPacketSink, EncodedVideoPacketSource, Input, Mp4OutputFormat, Output } = await import("mediabunny");
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  try {
    const track = await input.getPrimaryVideoTrack();
    const config = await track?.getDecoderConfig();
    if (!track?.codec || !config) throw new Error(t("That GIF couldn't be read. Try another."));
    const first = await track.getFirstTimestamp();
    const pass = (await track.computeDuration()) - first;
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const source = new EncodedVideoPacketSource(track.codec);
    output.addVideoTrack(source);
    await output.start();
    const sink = new EncodedPacketSink(track);
    for (let n = 0; n < passes(pass); n++) {
      for await (const packet of sink.packets()) {
        await source.add(packet.clone({ timestamp: packet.timestamp - first + n * pass }), { decoderConfig: config });
      }
    }
    await output.finalize();
    return new File([output.target.buffer!], `${name}.mp4`, { type: "video/mp4" });
  } finally {
    input.dispose();
  }
}

/** A moving picture with see-through parts, as an image sequence. Null when it doesn't move or can't be taken apart here. */
export function keptSequence(library: AssetLibrary, key: string, options: { id: string; name: string; width: number; height: number }, file: () => Promise<Blob>): Promise<Asset | null> {
  return keptFrames(library, key, options, async () => {
    const made = await gifSequence(await file(), { width: options.width, height: options.height }, { seconds: (pass) => passes(pass) * pass, rate: DEFAULT_SEQUENCE_FPS });
    return made?.frames ?? null;
  });
}

/** Numbered frames, `DEFAULT_SEQUENCE_FPS` a second, as an image sequence. Made twice, it's one in the project. */
export async function keptFrames(library: AssetLibrary, key: string, options: { id: string; name: string; landed?: { from: number; to: number } }, make: () => Promise<File[] | null>): Promise<Asset | null> {
  const known = library.generated(key);
  if (known && !isPartialAsset(known)) return known;
  const frames = await make();
  if (!frames) return null;
  const folder = `assets/${GENERATED_DIR}/${options.id}`;
  await Promise.all(frames.map((frame) => library.fs.write(`${folder}/${frame.name}`, frame)));
  const { assets, failed } = await library.import([folder], { folder: GENERATED_DIR, name: options.name, generation: { key, ...(options.landed ? { landed: options.landed } : {}) } });
  if (!assets[0]) throw failed[0]?.error ?? new Error(t("That GIF couldn't be read. Try another."));
  return assets[0];
}

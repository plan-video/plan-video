/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The clip's own sound, cleaned up or mixed from its tracks once for its trim: the preview plays it and the post is made with it.

import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";

import { encodeWav, readStretch } from "@/lib/clip-audio";
import { cleaningOf, clipPostOptions, type ClipEdit } from "@/lib/clip-studio";
import { t } from "@/lib/i18n";

import type { CleanSettings } from "@/lib/clean-sound";
import type { CleanAnswer, CleanRequest } from "@/lib/clean-sound-worker";
import type { ClipMedia } from "./clip-media";

/** `from`: the file's time at the first sample. */
export type CleanedSound = { channels: Float32Array[]; sampleRate: number; from: number };

let worker: Worker | null = null;
let nextId = 0;
const waiting = new Map<number, { resolve(channels: Float32Array[]): void; reject(error: Error): void }>();

function cleanOffPage(channels: Float32Array[], sampleRate: number, settings: CleanSettings): Promise<Float32Array[]> {
  if (!worker) {
    worker = new Worker(new URL("../../lib/clean-sound-worker.ts", import.meta.url), { type: "module" });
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

const files = new WeakMap<Blob, number>();
let nextFile = 0;
const fileId = (file: Blob) => files.get(file) ?? (files.set(file, ++nextFile), nextFile);
/** The open clip's and the last one's, so going back and forth doesn't clean twice. */
const KEEP = 2;
const cleaned = new Map<string, Promise<CleanedSound | null>>();

/** The clip's trim of `media` with its sound cleaned up; null when the file has no sound to clean. */
export function cleanedSound(media: ClipMedia, start: number, end: number, settings: CleanSettings & { tracks?: number[] }): Promise<CleanedSound | null> {
  const from = media.at(start);
  const seconds = end - start;
  const { noise, loudness, tracks } = settings;
  const key = `${fileId(media.file)}:${from}:${seconds}:${noise}:${loudness}:${tracks?.join(",") ?? ""}`;
  const kept = cleaned.get(key);
  if (kept) return kept;
  const pending = readStretch(media.file, from, seconds, tracks).then(async (read) =>
    read ? { channels: noise || loudness ? await cleanOffPage(read.channels, read.sampleRate, { noise, loudness }) : read.channels, sampleRate: read.sampleRate, from } : null,
  );
  pending.catch(() => cleaned.delete(key));
  cleaned.set(key, pending);
  while (cleaned.size > KEEP) cleaned.delete(cleaned.keys().next().value!);
  return pending;
}

/** The pieces the post keeps, back to back on its clock, as a WAV; none when the clip's sound plays as it was. */
export async function cleanSoundFile(clip: ClipEdit, media: ClipMedia): Promise<File | undefined> {
  const settings = cleaningOf(clip);
  if (!settings) return undefined;
  const sound = await cleanedSound(media, clip.start, clip.end, settings);
  if (!sound) return undefined;
  const { channels, sampleRate } = sound;
  // The very numbers the post's videos are cut by, rounded as they are, so no cut drifts.
  const trims = clipPostOptions(clip, media.at(clip.start)).trims?.[0];
  const pieces = (Array.isArray(trims) ? trims : trims ? [trims] : []).filter((piece) => piece.duration > 0);
  const total = Math.round(pieces.reduce((sum, piece) => sum + piece.duration, 0) * sampleRate);
  const out = channels.map(() => new Float32Array(total));
  let posted = 0;
  for (const piece of pieces) {
    const from = Math.max(0, Math.round((piece.start - sound.from) * sampleRate));
    const into = Math.round(posted * sampleRate);
    const length = Math.min(Math.round(piece.duration * sampleRate), total - into);
    channels.forEach((channel, c) => out[c]!.set(channel.subarray(from, from + length), into));
    posted += piece.duration;
  }
  return new File([encodeWav(out, sampleRate)], "clip-sound.wav", { type: "audio/wav" });
}

/**
 * While the clip's sound is cleaned up, plays the cleaned copy in step with the preview's picture.
 * True once it does, for the preview to quiet the video's own sound.
 */
export function useCleanPreview(props: { clip(): ClipEdit; media(): ClipMedia | undefined; player(): HTMLVideoElement; time(): number; playing(): boolean; volume(): number }): () => boolean {
  const [sound, setSound] = createSignal<CleanedSound | null>(null);
  const wanted = createMemo(() => {
    const settings = cleaningOf(props.clip());
    return settings ? `${settings.noise}:${settings.loudness}:${settings.tracks?.join(",") ?? ""}:${props.clip().start}:${props.clip().end}` : "";
  });

  createEffect(
    on([wanted, props.media], ([key, media]) => {
      if (!key || !media) return void setSound(null);
      const { start, end } = props.clip();
      const settings = cleaningOf(props.clip())!;
      let gone = false;
      // A trim being dragged settles before it's cleaned again; until then the last clean copy plays.
      const timer = setTimeout(
        () =>
          void cleanedSound(media, start, end, settings)
            .then((next) => !gone && setSound(next))
            .catch(() => !gone && setSound(null)),
        sound() ? 400 : 0,
      );
      onCleanup(() => {
        gone = true;
        clearTimeout(timer);
      });
    }),
  );

  let context: AudioContext | null = null;
  let gain: GainNode | null = null;
  let buffer: AudioBuffer | null = null;
  let node: AudioBufferSourceNode | null = null;
  let began = { at: 0, offset: 0 };
  const stop = () => {
    node?.stop();
    node?.disconnect();
    node = null;
  };

  createEffect(
    on(sound, () => {
      stop();
      buffer = null;
    }),
  );

  createEffect(() => {
    props.time();
    const shown = sound();
    if (!shown || !props.playing()) return stop();
    context ??= new AudioContext();
    if (!gain) {
      gain = context.createGain();
      gain.connect(context.destination);
    }
    if (context.state !== "running") return void context.resume();
    if (!buffer) {
      buffer = context.createBuffer(shown.channels.length, shown.channels[0]!.length, shown.sampleRate);
      shown.channels.forEach((channel, c) => buffer!.copyToChannel(channel as Float32Array<ArrayBuffer>, c));
    }
    gain.gain.value = props.volume();
    const wantedAt = props.player().currentTime - shown.from;
    if (wantedAt < 0 || wantedAt >= buffer.duration) return stop();
    const playingAt = began.offset + (context.currentTime - began.at);
    // The picture leads; the sound only restarts when it's audibly off, as after a seek or a cut.
    if (node && Math.abs(playingAt - wantedAt) < 0.06) return;
    stop();
    node = context.createBufferSource();
    node.buffer = buffer;
    node.connect(gain);
    node.start(0, wantedAt);
    began = { at: context.currentTime, offset: wantedAt };
  });

  onCleanup(() => {
    stop();
    void context?.close();
  });

  return () => !!sound();
}

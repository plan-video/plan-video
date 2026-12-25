/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { ALL_FORMATS, AudioBufferSink, BlobSource, Input, type InputAudioTrack } from "mediabunny";
import { speechEnvelope, type SpeechEnvelope } from "./speech-timing";

/** How much audio before the trim to include, so the first word is not cut in half. */
const PREROLL_SECONDS = 0.25;

/** A gap larger than this is silence in the file, not a decoder overlap. */
const GAP_SECONDS = 0.05;

export interface SpeechWav {
  wav: Blob;
  /** Media time, in seconds, of the first sample in `wav`. */
  mediaStart: number;
  sampleRate: number;
  /** Loudness of `wav`, on the same clock as the words heard in it. */
  envelope: SpeechEnvelope;
}

/**
 * Sample 0 is `mediaStart` on the file's presentation clock, the clock the picture
 * seeks on. Null when the file has no audible audio track. `track` counts the file's audio tracks from 1;
 * unset, or past the last, is the file's main one.
 */
export async function extractSpeechWav(file: Blob, trimStart: number, trimEnd: number, track?: number): Promise<SpeechWav | null> {
  const audio = await readMono(file, trimStart, trimEnd, track);
  if (!audio || peak(audio.samples) < 1e-4) return null;
  const { samples, sampleRate, mediaStart } = audio;
  return { wav: encodeWavMono(samples, sampleRate), mediaStart, sampleRate, envelope: speechEnvelope(samples, sampleRate) };
}

/** Like `extractSpeechWav`, without the WAV: a silent track still reads, as quiet. */
export async function extractSpeechEnvelope(
  file: Blob,
  trimStart: number,
  trimEnd: number,
): Promise<{ envelope: SpeechEnvelope; mediaStart: number } | null> {
  const audio = await readMono(file, trimStart, trimEnd);
  return audio ? { envelope: speechEnvelope(audio.samples, audio.sampleRate), mediaStart: audio.mediaStart } : null;
}

/** How loud a stretch is, as its loudest sample per `1 / perSecond` s, for drawing a waveform; null with no audio. */
export async function audioPeaks(
  file: Blob,
  trimStart: number,
  trimEnd: number,
  perSecond = 100,
): Promise<{ peaks: Float32Array; mediaStart: number; perSecond: number } | null> {
  const audio = await readMono(file, trimStart, trimEnd);
  if (!audio) return null;
  const { samples, sampleRate, mediaStart } = audio;
  const size = sampleRate / perSecond;
  const peaks = new Float32Array(Math.ceil(samples.length / size));
  for (let i = 0; i < peaks.length; i++) {
    const end = Math.min(samples.length, Math.round((i + 1) * size));
    let loudest = 0;
    for (let j = Math.round(i * size); j < end; j++) loudest = Math.max(loudest, Math.abs(samples[j] ?? 0));
    peaks[i] = loudest;
  }
  return { peaks, mediaStart, perSecond };
}

/** One entry per audio track, in file order (OBS's Track 1, 2, 3…), with the name it was recorded under if any. */
export async function audioTrackNames(file: Blob): Promise<(string | null)[]> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const tracks = await input.getAudioTracks();
    return await Promise.all(tracks.map(async (track) => (await track.getName())?.trim() || null));
  } catch {
    return [];
  } finally {
    input.dispose();
  }
}

async function pickAudioTrack(input: Input, track: number | undefined): Promise<InputAudioTrack | null> {
  if (track !== undefined && track > 1) {
    const chosen = (await input.getAudioTracks())[track - 1];
    if (chosen) return chosen;
  }
  return input.getPrimaryAudioTrack();
}

/** A sound file's length in seconds; null when it has no audio this browser can play. */
export async function readSound(file: Blob): Promise<number | null> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;
    const seconds = await input.computeDuration();
    return seconds > 0 ? seconds : null;
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}

/** How much of each stretch is listened to: enough to tell quiet from loud, without decoding an hour-long mix. */
const SHAPE_SECONDS = 0.3;

/** How loud the sound is in each of `bars` equal stretches, 0–1 of its loudest; null when it can't be read. */
export async function soundShape(file: Blob, bars: number): Promise<number[] | null> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;
    const step = (await input.computeDuration()) / bars;
    const sink = new AudioBufferSink(track);
    const shape: number[] = [];
    for (let bar = 0; bar < bars; bar++) {
      let sum = 0;
      let count = 0;
      for await (const { buffer } of sink.buffers(bar * step, bar * step + Math.min(step, SHAPE_SECONDS))) {
        const samples = buffer.getChannelData(0);
        for (const sample of samples) sum += sample * sample;
        count += samples.length;
      }
      shape.push(count ? Math.sqrt(sum / count) : 0);
    }
    const most = Math.max(...shape) || 1;
    return shape.map((loudness) => Math.round((loudness / most) * 100) / 100);
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}

/**
 * `seconds` of the file from `from`, placed by their timestamps, in up to two channels: its main track, or the
 * 1-based `tracks` mixed together at the first one's rate. Null when none has audio this browser can play.
 */
export async function readStretch(file: Blob, from: number, seconds: number, tracks?: number[]): Promise<{ channels: Float32Array[]; sampleRate: number } | null> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const all = tracks?.length ? await input.getAudioTracks() : [];
    const picked = tracks?.length ? tracks.map((track) => all[track - 1]).filter((track): track is InputAudioTrack => !!track) : [await input.getPrimaryAudioTrack()].filter((track): track is InputAudioTrack => !!track);
    const playable: InputAudioTrack[] = [];
    for (const track of picked) if (await track.canDecode()) playable.push(track);
    if (!playable.length) return null;
    const sampleRate = playable[0]!.sampleRate;
    const count = Math.min(2, Math.max(...playable.map((track) => track.numberOfChannels))) || 1;
    const length = Math.round(seconds * sampleRate);
    const channels = Array.from({ length: count }, () => new Float32Array(length));
    for (const track of playable) {
      const step = track.sampleRate / sampleRate;
      for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(from, from + seconds)) {
        const offset = Math.round((timestamp - from) * sampleRate);
        const size = Math.floor(buffer.length / step);
        for (let channel = 0; channel < count; channel++) {
          const data = buffer.getChannelData(Math.min(channel, buffer.numberOfChannels - 1));
          const into = channels[channel]!;
          for (let i = Math.max(0, -offset); i < size && offset + i < length; i++) into[offset + i]! += data[step === 1 ? i : Math.round(i * step)] ?? 0;
        }
      }
    }
    return { channels, sampleRate };
  } finally {
    input.dispose();
  }
}

/**
 * `seconds` of the file from `from`, each moment as loud as `level` says (0–1), as a WAV. Null when it
 * has no audio this browser can play.
 */
export async function soundStretch(file: Blob, from: number, seconds: number, level: (at: number) => number): Promise<Blob | null> {
  const read = await readStretch(file, from, seconds);
  if (!read) return null;
  const { channels, sampleRate } = read;
  for (let i = 0; i < (channels[0]?.length ?? 0); i++) {
    const share = level(i / sampleRate);
    if (share !== 1) for (const channel of channels) channel[i]! *= share;
  }
  return encodeWav(channels, sampleRate);
}

async function readMono(
  file: Blob,
  trimStart: number,
  trimEnd: number,
  trackNumber?: number,
): Promise<{ samples: Float32Array; sampleRate: number; mediaStart: number } | null> {
  const windowStart = Math.max(0, trimStart - PREROLL_SECONDS);
  const windowEnd = Math.max(windowStart + GAP_SECONDS, trimEnd);
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });

  try {
    const track = await pickAudioTrack(input, trackNumber);
    if (!track) return null;

    const sink = new AudioBufferSink(track);
    const chunks: Float32Array[] = [];
    let sampleRate = 0;
    let mediaStart = windowStart;
    let cursor = 0;

    for await (const { buffer, timestamp } of sink.buffers(windowStart, windowEnd)) {
      const mono = downmix(buffer);
      if (mono.length === 0) continue;

      if (!sampleRate) {
        sampleRate = buffer.sampleRate;
        mediaStart = Math.max(0, timestamp);
      }

      const gap = timestamp - (mediaStart + cursor / sampleRate);
      // A jump this large is a bad timestamp, not a pause: give up so the scene mix is used.
      if (gap > 30) return null;
      if (gap > GAP_SECONDS) {
        const missing = Math.round(gap * sampleRate);
        chunks.push(new Float32Array(missing));
        cursor += missing;
      }

      chunks.push(mono);
      cursor += mono.length;
    }

    if (!sampleRate || cursor === 0) return null;

    const heardSeconds = cursor / sampleRate;
    const askedSeconds = windowEnd - windowStart;
    if (askedSeconds >= 2 && heardSeconds < askedSeconds * 0.5) return null;

    const mixed = new Float32Array(cursor);
    let offset = 0;
    for (const chunk of chunks) {
      mixed.set(chunk, offset);
      offset += chunk.length;
    }
    return { samples: mixed, sampleRate, mediaStart };
  } finally {
    input.dispose();
  }
}

function downmix(buffer: AudioBuffer): Float32Array {
  const frames = buffer.length;
  const channels = buffer.numberOfChannels;
  const mono = new Float32Array(frames);
  if (frames === 0 || channels === 0) return mono;

  for (let channel = 0; channel < channels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let frame = 0; frame < frames; frame++) mono[frame] += data[frame] ?? 0;
  }

  const scale = 1 / channels;
  for (let frame = 0; frame < frames; frame++) mono[frame] *= scale;
  return mono;
}

function peak(samples: Float32Array): number {
  let max = 0;
  for (let i = 0; i < samples.length; i++) {
    const value = Math.abs(samples[i] ?? 0);
    if (value > max) max = value;
  }
  return max;
}

function wavHeader(dataSize: number, sampleRate: number, channels = 1): ArrayBuffer {
  const buffer = new ArrayBuffer(44);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };

  write(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2 * channels, true);
  view.setUint16(32, 2 * channels, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, dataSize, true);
  return buffer;
}

function encodeWavMono(samples: Float32Array, sampleRate: number): Blob {
  return encodeWav([samples], sampleRate);
}

/** 16-bit PCM, the channels interleaved. */
export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  const frames = channels[0]?.length ?? 0;
  const data = new DataView(new ArrayBuffer(frames * channels.length * 2));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels.length; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c]![i] ?? 0));
      data.setInt16((i * channels.length + c) * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
  }
  return new Blob([wavHeader(data.byteLength, sampleRate, channels.length), data.buffer], { type: "audio/wav" });
}

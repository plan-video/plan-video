import { AudioSample, AudioSampleSource, BufferTarget, MkvOutputFormat, Mp4OutputFormat, Output } from "mediabunny";
import { beforeAll, describe, expect, it } from "vitest";

import { audioTrackNames, extractSpeechWav } from "./clip-audio";

const RATE = 16000;

/** Node has no Web Audio; mediabunny only builds buffers and reads their channels back. */
class FakeAudioBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  readonly duration: number;
  private readonly channels: Float32Array[];
  constructor({ numberOfChannels, length, sampleRate }: { numberOfChannels: number; length: number; sampleRate: number }) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(channel: number) {
    return this.channels[channel]!;
  }
  copyToChannel(source: Float32Array, channel: number) {
    this.channels[channel]!.set(source.subarray(0, this.length));
  }
}

beforeAll(() => {
  (globalThis as { AudioBuffer?: unknown }).AudioBuffer ??= FakeAudioBuffer;
});

/** Track 1 the game, silent here; track 2 the mic, a steady tone. As OBS records them. */
async function recording(format: "mkv" | "mp4"): Promise<Blob> {
  const output = new Output({ format: format === "mkv" ? new MkvOutputFormat() : new Mp4OutputFormat(), target: new BufferTarget() });
  const game = new AudioSampleSource({ codec: "pcm-s16" });
  const mic = new AudioSampleSource({ codec: "pcm-s16" });
  output.addAudioTrack(game, { name: "Game" });
  output.addAudioTrack(mic, { name: "Mic" });
  await output.start();

  const frames = RATE * 2;
  const tone = new Float32Array(frames).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / RATE));
  const sample = (data: Float32Array) => new AudioSample({ data, format: "f32", numberOfChannels: 1, sampleRate: RATE, timestamp: 0 });
  await game.add(sample(new Float32Array(frames)));
  await mic.add(sample(tone));
  await output.finalize();
  return new Blob([(output.target as BufferTarget).buffer!]);
}

describe.each(["mkv", "mp4"] as const)("a %s with two audio tracks", (format) => {
  it("lists them in order, by name", async () => {
    expect(await audioTrackNames(await recording(format))).toEqual(["Game", "Mic"]);
  });

  it("hears the main track unless another is picked", async () => {
    const file = await recording(format);
    expect(await extractSpeechWav(file, 0, 1)).toBeNull();
    expect(await extractSpeechWav(file, 0, 1, 1)).toBeNull();
    expect(await extractSpeechWav(file, 0, 1, 2)).not.toBeNull();
  });

  it("falls back to the main track when the picked one isn't there", async () => {
    expect(await extractSpeechWav(await recording(format), 0, 1, 3)).toBeNull();
  });
});

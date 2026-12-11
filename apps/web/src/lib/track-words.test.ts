import { describe, expect, it } from "vitest";

import { trackVoice, voiceTrack, withoutEchoes } from "./track-words";

const word = (text: string, start: number) => ({ text, start, end: start + 0.3 });

describe("words heard on several audio tracks", () => {
  it("leaves out what another track already heard at the same moment, however it's written", () => {
    const mic = [word("Nice", 1), word("shot", 1.3)];
    const chat = [word("nice!", 1.1), word("thanks", 2), word("shot", 4)];
    expect(withoutEchoes(mic, chat).map((entry) => entry.text)).toEqual(["thanks", "shot"]);
  });

  it("keeps everything when nothing was heard before", () => {
    expect(withoutEchoes([], [word("hi", 0)])).toHaveLength(1);
  });

  it("tells a track's voices apart and finds the track again", () => {
    expect(voiceTrack(trackVoice(3, "speaker_0"))).toBe(3);
    expect(voiceTrack(`0:${trackVoice(2, "speaker_1")}`)).toBe(2);
    expect(voiceTrack("speaker_0")).toBeUndefined();
  });
});

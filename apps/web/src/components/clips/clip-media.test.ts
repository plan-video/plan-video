import { afterEach, describe, expect, it, vi } from "vitest";

import type { ClipEdit } from "@/lib/clip-studio";
import type { StreamVideo } from "@/lib/stream-clips";

const asked: number[] = [];
const held = new Map<number, () => void>();
const signals = new Map<number, AbortSignal | undefined>();
const refused = new Map<number, number>();
const progress = new Map<number, (received: number, total: number) => void>();
const playable = new Map<number, (url: string, offset: number) => void>();
const readied: number[] = [];
let readyRefused: number | null = null;
vi.mock("@/lib/stream-clips", () => {
  class ClipsRefused extends Error {
    constructor(
      message: string,
      readonly out: null = null,
      readonly status?: number,
    ) {
      super(message);
    }
  }
  return {
    ClipsRefused,
    readyStretch: async (_video: unknown, start: number) => {
      readied.push(start);
      if (readyRefused) throw new ClipsRefused("Refused.", null, readyRefused);
    },
    fetchStretch: (
      _video: unknown,
      start: number,
      _end: number,
      { signal, onProgress, onPlay }: { signal?: AbortSignal; onProgress?(received: number, total: number): void; onPlay?(url: string, offset: number): void } = {},
    ) => {
      asked.push(start);
      signals.set(start, signal);
      if (onProgress) progress.set(start, onProgress);
      if (onPlay) playable.set(start, onPlay);
      const status = refused.get(start);
      if (status) return Promise.reject(new ClipsRefused("Refused.", null, status));
      return new Promise((resolve, reject) => {
        held.set(start, () => resolve({ file: new File(["x"], "clip.mp4"), offset: 0 }));
        if (signal?.aborted) reject(signal.reason);
        signal?.addEventListener("abort", () => reject(signal.reason));
      });
    },
  };
});

const upload = new File(["y"], "mine.mp4");
vi.mock("@/lib/clip-uploads", () => ({ uploadedFile: async () => upload, needsVideo: () => false }));

const kept = new Map<string, { file: File; offset: number }>();
let diskFull = false;
vi.mock("@/lib/clip-media-store", () => ({
  MOST_KEPT_BYTES: 2 * 1024 ** 3,
  isKept: async (key: string) => kept.has(key),
  keptMedia: async (key: string) => kept.get(key) ?? null,
  keepMedia: async (key: string, _vod: string, media: { file: File; offset: number }) => {
    if (diskFull) return false;
    kept.set(key, media);
    return true;
  },
}));

const { clipMedia, clipPlay, clipProxy, clipShare, saveAhead } = await import("./clip-media");

const video = { id: "v1" } as StreamVideo;
const clip = (start: number) => ({ range: { start, end: start + 30 } }) as ClipEdit;
const keyOf = (start: number) => `v1::${start}:${start + 30}`;
const save = (open: ClipEdit | null, next: ClipEdit[]) => saveAhead(() => video, open, next);
/** Lets the store reads and fetches between steps go through. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
};
const release = async (start: number) => {
  held.get(start)!();
  await settle();
};

afterEach(async () => {
  await save(null, []);
  for (const release of held.values()) release();
  await settle();
  asked.length = 0;
  held.clear();
  signals.clear();
  refused.clear();
  progress.clear();
  playable.clear();
  diskFull = false;
  readied.length = 0;
  readyRefused = null;
});

describe("saveAhead", () => {
  it("has the server cut the next clips once the open one plays, skipping ones on the device, eight at most", async () => {
    kept.set(keyOf(5200), { file: new File(["x"], "clip.mp4"), offset: 0 });
    const next = Array.from({ length: 12 }, (_, i) => clip(5100 + i * 100));
    const saved = save(clip(5000), next);
    await settle();
    expect(readied).toEqual([]);
    playable.get(5000)!("blob:open", 0);
    await settle();
    expect(readied).toEqual([5100, 5300, 5400, 5500, 5600, 5700, 5800, 5900]);
    await save(null, []);
    await saved;
  });

  it("stops having clips cut when the server refuses, such as for the hourly limit", async () => {
    readyRefused = 429;
    const saved = save(null, [clip(6100), clip(6200)]);
    await settle();
    expect(readied).toEqual([6100]);
    await save(null, []);
    await saved;
  });

  it("saves every clip after the open one to the device, one at a time, once the open one is in", async () => {
    const saved = save(clip(100), [clip(200), clip(300), clip(400)]);
    await settle();
    expect(asked).toEqual([100]);
    await release(100);
    expect(asked).toEqual([100, 200]);
    await release(200);
    expect(asked).toEqual([100, 200, 300]);
    await release(300);
    await release(400);
    await saved;
    expect([200, 300, 400].every((start) => kept.has(keyOf(start)))).toBe(true);

    await clipMedia(video, clip(300));
    expect(asked).toEqual([100, 200, 300, 400]);
  });

  it("skips clips already on the device", async () => {
    kept.set(keyOf(600), { file: new File(["x"], "clip.mp4"), offset: 0 });
    const saved = save(null, [clip(600), clip(700)]);
    await settle();
    expect(asked).toEqual([700]);
    await release(700);
    await saved;
  });

  it("stops saving for a clip being opened, and saves it again once the open one is in", async () => {
    const saved = save(null, [clip(1100), clip(1200)]);
    await settle();
    expect(asked).toEqual([1100]);
    const opened = clipMedia(video, clip(1500));
    await settle();
    expect(signals.get(1100)?.aborted).toBe(true);
    expect(asked).toEqual([1100, 1500]);
    await release(1500);
    await opened;
    expect(asked).toEqual([1100, 1500, 1100]);
    await release(1100);
    expect(asked).toEqual([1100, 1500, 1100, 1200]);
    await release(1200);
    await saved;
    expect(kept.has(keyOf(1100))).toBe(true);
  });

  it("lets a save that's mostly done finish while a clip opens, rather than start it over", async () => {
    const saved = save(null, [clip(1700), clip(1800)]);
    await settle();
    progress.get(1700)!(90, 100);
    const opened = clipMedia(video, clip(1900));
    await settle();
    expect(signals.get(1700)?.aborted).toBe(false);
    await release(1700);
    expect(kept.has(keyOf(1700))).toBe(true);
    expect(asked).toEqual([1700, 1900]);
    await release(1900);
    await opened;
    expect(asked).toEqual([1700, 1900, 1800]);
    await release(1800);
    await saved;
  });

  it("stops a save only partly done for a clip being opened", async () => {
    const saved = save(null, [clip(1950)]);
    await settle();
    progress.get(1950)!(60, 100);
    const opened = clipMedia(video, clip(1990));
    await settle();
    expect(signals.get(1950)?.aborted).toBe(true);
    await release(1990);
    await opened;
    await release(1950);
    await saved;
  });

  it("opens a clip being saved from that same download", async () => {
    const saved = save(null, [clip(2100)]);
    await settle();
    progress.get(2100)!(30, 100);
    expect(clipShare(video, clip(2100))).toBeUndefined();
    const opened = clipMedia(video, clip(2100));
    await settle();
    expect(signals.get(2100)?.aborted).toBe(false);
    expect(clipShare(video, clip(2100))).toBe(0.3);
    progress.get(2100)!(60, 100);
    expect(clipShare(video, clip(2100))).toBe(0.6);
    await release(2100);
    await opened;
    expect(clipShare(video, clip(2100))).toBeUndefined();
    await saved;
    expect(asked).toEqual([2100]);
  });

  it("keeps saving a clip that's up next in a newer list, and stops one that isn't", async () => {
    const first = save(null, [clip(3100), clip(3200)]);
    await settle();
    const second = save(null, [clip(3100), clip(3300)]);
    await settle();
    expect(signals.get(3100)?.aborted).toBe(false);
    await release(3100);
    expect(asked).toEqual([3100, 3300]);
    void save(null, []);
    await settle();
    expect(signals.get(3300)?.aborted).toBe(true);
    await Promise.all([first, second]);
  });

  it("skips a stretch that can't be read, but stops at a refusal such as the hourly limit", async () => {
    refused.set(4100, 416);
    refused.set(4300, 429);
    const saved = save(null, [clip(4100), clip(4200), clip(4300), clip(4400)]);
    await settle();
    expect(asked).toEqual([4100, 4200]);
    await release(4200);
    await saved;
    expect(asked).toEqual([4100, 4200, 4300]);
  });

  it("stops when the device can't keep what it saves", async () => {
    diskFull = true;
    const saved = save(null, [clip(5100), clip(5200)]);
    await settle();
    await release(5100);
    await saved;
    expect(asked).toEqual([5100]);
  });
});

describe("clips opened one after another", () => {
  it("stops downloading a clip clicked past, unless something else still waits on it", async () => {
    const left = new AbortController();
    const passed = clipMedia(video, clip(10000), left.signal);
    const kept = new AbortController();
    const needed = clipMedia(video, clip(10100), kept.signal);
    clipMedia(video, clip(10100)).catch(() => {});
    await settle();
    left.abort();
    kept.abort();
    await settle();
    expect(signals.get(10000)?.aborted).toBe(true);
    expect(signals.get(10100)?.aborted).toBe(false);
    await expect(passed).rejects.toThrow();
    await release(10100);
    await needed;
  });

  it("lets a save the open clip joined give way again once that clip is left", async () => {
    const saved = save(null, [clip(11000)]);
    await settle();
    const left = new AbortController();
    const opened = clipMedia(video, clip(11000), left.signal);
    await settle();
    left.abort();
    await expect(opened).rejects.toThrow();
    const next = clipMedia(video, clip(11500));
    await settle();
    expect(signals.get(11000)?.aborted).toBe(true);
    await release(11500);
    await next;
    expect(asked.filter((start) => start === 11000)).toHaveLength(2);
    await release(11000);
    await saved;
  });

  it("stops downloading one dropped from memory before it arrived, and fetches it afresh when opened again", async () => {
    const opened = [clipMedia(video, clip(6000))];
    await settle();
    opened.push(...[6100, 6200, 6300].map((start) => clipMedia(video, clip(start))));
    await settle();
    expect(signals.get(6000)?.aborted).toBe(true);
    expect(signals.get(6100)?.aborted).toBe(false);
    await expect(opened[0]).rejects.toThrow();
    expect(clipShare(video, clip(6000))).toBeUndefined();
    const again = clipMedia(video, clip(6000));
    await settle();
    expect(asked.filter((start) => start === 6000)).toHaveLength(2);
    progress.get(6000)!(456, 1000);
    expect(clipShare(video, clip(6000))).toBe(0.45);
    for (const release of held.values()) release();
    await again;
    await Promise.allSettled(opened);
  });
});

describe("an uploaded clip", () => {
  it("reads its own file, on the clip's clock, without fetching", async () => {
    const mine = { file: "f1", range: { start: 0, end: 300 }, start: 40, end: 90 } as ClipEdit;
    const loaded = await clipMedia(video, mine);
    expect(loaded.file).toBe(upload);
    expect(loaded.at(42)).toBe(42);
    await expect(clipProxy(video, mine)).rejects.toThrow();
    expect(asked).toEqual([]);
  });
});

describe("a stream clip's video", () => {
  it("is kept on the device after its first fetch, so a reload opens it without fetching", async () => {
    const first = clipMedia(video, clip(7000));
    await settle();
    await release(7000);
    const fetched = await first;
    expect(kept.get(keyOf(7000))?.file).toBe(fetched.file);

    const kept7000 = kept.get(keyOf(7000))!;
    kept.clear();
    kept.set(keyOf(8000), kept7000);
    asked.length = 0;
    const again = await clipMedia(video, clip(8000));
    expect(again.file).toBe(kept7000.file);
    expect(asked).toEqual([]);
  });

  it("keeps its scrub copy apart from the full picture", async () => {
    kept.clear();
    const low = clipProxy(video, clip(9000));
    await settle();
    await release(9000);
    await low;
    expect([...kept.keys()]).toEqual([`${keyOf(9000)}:low`]);
  });
});

describe("playing a clip before its file is in", () => {
  it("plays from the server's cut as soon as it's cut, on the file's own clock, from the one download", async () => {
    const play = clipPlay(video, clip(12000));
    const media = clipMedia(video, clip(12000));
    await settle();
    playable.get(12000)!("https://plan.video/api/clips/play?id=a", 2.5);
    const early = await play;
    expect(early.url).toBe("https://plan.video/api/clips/play?id=a");
    expect(early.at(12010)).toBe(12.5);
    await release(12000);
    expect((await media).file).toBeInstanceOf(File);
    expect(asked).toEqual([12000]);
  });

  it("plays a clip kept on the device straight from its file", async () => {
    kept.set(keyOf(13000), { file: new File(["x"], "clip.mp4"), offset: 1 });
    const play = await clipPlay(video, clip(13000));
    expect(play.url).toBe((await clipMedia(video, clip(13000))).url);
    expect(asked).toEqual([]);
  });

  it("never asks the server to keep a scrub copy or a save ahead", async () => {
    const low = clipProxy(video, clip(14000));
    const saved = save(null, [clip(14100)]);
    await settle();
    expect(playable.has(14000)).toBe(false);
    expect(playable.has(14100)).toBe(false);
    await release(14000);
    await low;
    await release(14100);
    await saved;
  });

  it("fails with the download when the cut can't be made", async () => {
    refused.set(15000, 502);
    await expect(clipPlay(video, clip(15000))).rejects.toThrow("Refused.");
  });
});

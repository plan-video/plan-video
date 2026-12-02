import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ClipEdit } from "@/lib/clip-studio";
import type { StreamVideo } from "@/lib/stream-clips";

const asked: number[] = [];
const held = new Map<number, () => void>();
vi.mock("@/lib/stream-clips", () => ({
  fetchStretch: (_video: unknown, start: number) => {
    asked.push(start);
    return new Promise((resolve) => held.set(start, () => resolve({ file: new File(["x"], "clip.mp4"), offset: 0 })));
  },
}));

const upload = new File(["y"], "mine.mp4");
vi.mock("@/lib/clip-uploads", () => ({ uploadedFile: async () => upload }));

const kept = new Map<string, { file: File; offset: number }>();
vi.mock("@/lib/clip-media-store", () => ({
  keptMedia: async (key: string) => kept.get(key) ?? null,
  keepMedia: async (key: string, _vod: string, media: { file: File; offset: number }) => void kept.set(key, media),
}));

const { clipMedia, clipProxy, fetchAhead } = await import("./clip-media");

const video = { id: "v1" } as StreamVideo;
const clip = (start: number) => ({ range: { start, end: start + 30 } }) as ClipEdit;
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("fetchAhead", () => {
  beforeEach(() => {
    asked.length = 0;
    held.clear();
  });

  it("waits for the open clip, then fetches the next ones one at a time", async () => {
    const done = fetchAhead(() => video, clip(100), [clip(200), clip(300)]);
    await settle();
    expect(asked).toEqual([100]);
    held.get(100)!();
    await settle();
    expect(asked).toEqual([100, 200]);
    held.get(200)!();
    await settle();
    expect(asked).toEqual([100, 200, 300]);
    held.get(300)!();
    await done;
  });

  it("fetches only the next two, as each is the full picture", async () => {
    const done = fetchAhead(() => video, clip(500), [clip(600), clip(700), clip(800), clip(900)]);
    for (const start of [500, 600, 700]) {
      await settle();
      held.get(start)!();
    }
    await settle();
    expect(asked).toEqual([500, 600, 700]);
    for (const release of held.values()) release();
    await done;
  });

  it("stops when another clip is opened", async () => {
    const first = fetchAhead(() => video, clip(1000), [clip(1100), clip(1200)]);
    await settle();
    const second = fetchAhead(() => video, clip(2000), [clip(2100)]);
    held.get(1000)!();
    await settle();
    expect(asked).toEqual([1000, 2000]);
    held.get(2000)!();
    await settle();
    held.get(2100)!();
    await Promise.all([first, second]);
    expect(asked).toEqual([1000, 2000, 2100]);
  });
});

describe("an uploaded clip", () => {
  it("reads its own file, on the clip's clock, without fetching", async () => {
    asked.length = 0;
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
    asked.length = 0;
    const first = clipMedia(video, clip(5000));
    await settle();
    held.get(5000)!();
    const fetched = await first;
    expect(kept.get("v1::5000:5030")?.file).toBe(fetched.file);

    const kept5000 = kept.get("v1::5000:5030")!;
    kept.clear();
    kept.set("v1::7000:7030", kept5000);
    asked.length = 0;
    const again = await clipMedia(video, clip(7000));
    expect(again.file).toBe(kept5000.file);
    expect(asked).toEqual([]);
  });

  it("keeps its scrub copy apart from the full picture", async () => {
    kept.clear();
    asked.length = 0;
    const low = clipProxy(video, clip(8000));
    await settle();
    held.get(8000)!();
    await low;
    expect([...kept.keys()]).toEqual(["v1::8000:8030:low"]);
  });
});

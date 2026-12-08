import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: "u" } } } }) } },
}));

// Chrome fails a video's write with "Error preparing Blob/File data" on a full disk, then aborts the rest.
const failed = (name: string) => Object.assign(new Error(name), { name });
vi.mock("idb", () => ({
  openDB: async () => ({
    transaction: () => {
      let first = true;
      const done = Promise.reject(failed("UnknownError"));
      done.catch(() => {});
      return {
        objectStore: () => ({
          put: () => {
            const error = failed(first ? "UnknownError" : "AbortError");
            first = false;
            return Promise.reject(error);
          },
        }),
        done,
      };
    },
  }),
}));

const { keepMedia, overflow } = await import("./clip-media-store");

const row = (key: string, bytes: number, usedAt: number) => ({ key, vod: "v", bytes, usedAt });

describe("overflow", () => {
  it("drops the least recently opened videos until the rest fit", () => {
    expect(overflow([row("new", 40, 3), row("old", 40, 1), row("mid", 40, 2)], 100)).toEqual(["old"]);
    expect(overflow([row("new", 40, 3), row("old", 40, 1), row("mid", 40, 2)], 50)).toEqual(["old", "mid"]);
  });

  it("keeps everything that fits", () => {
    expect(overflow([row("a", 50, 1), row("b", 50, 2)], 100)).toEqual([]);
  });
});

describe("keepMedia", () => {
  it("goes without when the disk refuses the video, leaving no error unhandled", async () => {
    const unhandled: unknown[] = [];
    const listen = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listen);
    try {
      await keepMedia("k", "v", { file: new File(["x"], "clip.mp4"), offset: 0 });
      await new Promise((resolve) => setImmediate(resolve));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listen);
    }
  });
});

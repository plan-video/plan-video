import { describe, expect, it } from "vitest";

import { faceFor, lookedAt, withFace } from "./vod-faces";

describe("a channel's faces", () => {
  it("gives a stream its own face, and one without a good moment the latest there is", () => {
    const faces = [{ vod: "1", id: "a" }, { vod: "2", id: "b" }, { vod: "3", id: null }];
    expect([faceFor(faces, "1"), faceFor(faces, "3"), faceFor(faces, "4"), faceFor([{ vod: "3", id: null }], "3"), faceFor(undefined, "1")]).toEqual(["a", "b", "b", null, null]);
    expect([lookedAt(faces, "3"), lookedAt(faces, "4")]).toEqual([true, false]);
  });

  it("replaces a stream's face, naming the picture nothing uses now", () => {
    expect(withFace([{ vod: "1", id: "a" }], { vod: "1", id: "b" })).toEqual({ faces: [{ vod: "1", id: "b" }], dropped: ["a"] });
  });

  it("keeps the latest streams, and the last good face however many without one follow", () => {
    const many = Array.from({ length: 12 }, (_, n) => ({ vod: `n${n}`, id: null }));
    const { faces, dropped } = withFace([{ vod: "old", id: "old" }, { vod: "good", id: "good" }, ...many], { vod: "new", id: null });
    expect(faceFor(faces, "new")).toBe("good");
    expect(faces).toHaveLength(13);
    expect(dropped).toEqual(["old"]);
  });
});

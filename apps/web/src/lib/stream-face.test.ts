import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: null }));
vi.mock("@/lib/guest", () => ({ inGuestMode: () => false, askForAccount: () => {} }));

import { aroundFace, isPerson, momentsOf, scoreOf, type Expression } from "./stream-face";

const calm: Expression = { jaw: 0, smile: 0, brow: 0, blink: 0, down: 0, yaw: 0, pitch: 0 };

describe("momentsOf", () => {
  it("looks at 48 different moments inside the stretch, the first few already across all of it", () => {
    const moments = momentsOf(1000, 11_000);
    expect(new Set(moments).size).toBe(48);
    expect([Math.min(...moments), Math.max(...moments)]).toEqual([1600, 10_217]);
    const first = moments.slice(0, 6).sort((a, b) => a - b);
    expect(Math.max(...first.slice(1).map((at, index) => at - first[index]))).toBeLessThan(2500);
  });
});

describe("scoreOf", () => {
  it("puts a smile at the viewer over a still face, and closed or turned away eyes under it", () => {
    const smiling = scoreOf({ ...calm, smile: 0.8, jaw: 0.3 });
    expect(smiling).toBeGreaterThan(scoreOf(calm));
    for (const worse of [{ blink: 0.9 }, { down: 0.9 }, { yaw: 40 }, { pitch: -40 }]) expect(scoreOf({ ...calm, ...worse })).toBeLessThan(scoreOf(calm));
    expect(scoreOf({ ...calm, yaw: -10, pitch: 10 })).toBe(scoreOf(calm));
  });
});

describe("aroundFace", () => {
  const camera = { x: 100, y: 700, w: 600, h: 380 };
  it("leaves out what sits beside the person in a camera's box, and never leaves the camera", () => {
    const around = aroundFace({ x: 200, y: 780, w: 70, h: 90 }, camera);
    expect(around.x).toBe(100);
    expect(around.x + around.w).toBeLessThan(camera.x + camera.w);
    expect(around.y + around.h).toBe(camera.y + camera.h);
    expect(aroundFace({ x: 300, y: 720, w: 260, h: 300 }, camera)).toEqual(camera);
  });
});

describe("isPerson", () => {
  const picture = (filled: (x: number, y: number) => boolean) => {
    const [width, height] = [100, 80];
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[(y * width + x) * 4 + 3] = filled(x, y) ? 255 : 0;
    return { data, width, height } as ImageData;
  };
  const face = { x: 50, y: 25 };
  it("takes someone standing on the bottom edge, and refuses one cut short, a sliver, or a cut-out without the face", () => {
    expect(isPerson(picture((x, y) => x > 25 && x < 75 && y > 10), face)).toBe(true);
    expect(isPerson(picture((x, y) => x > 25 && x < 75 && y > 10 && y < 65), face)).toBe(false);
    expect(isPerson(picture((x, y) => x > 47 && x < 53 && y > 10), face)).toBe(false);
    expect(isPerson(picture((x, y) => x > 60 && y > 10), face)).toBe(false);
    expect(isPerson(picture((x, y) => x > 25 && x < 75 && y > 24), face)).toBe(true);
    expect(isPerson(picture((x, y) => x > 10 && y > 45), { x: 50, y: 50 })).toBe(false);
  });
});

import { describe, expect, it } from "vitest";

import { pulled, snapOf } from "./thumb-drag";

describe("snapOf", () => {
  const snap = (start: number, size = 200) => snapOf(start, size, 1280, 48, 6);

  it("catches an edge near the thumbnail's own or its margin, and the middle near the middle", () => {
    expect(snap(4)).toEqual({ by: -4, at: 0 });
    expect(snap(45)).toEqual({ by: 3, at: 48 });
    expect(snap(538)).toEqual({ by: 2, at: 640 });
    expect(snap(1035)).toEqual({ by: -3, at: 1232 });
    expect(snap(1078)).toEqual({ by: 2, at: 1280 });
  });

  it("lets edges pass the middle, and the middle pass the edges", () => {
    expect([snap(640), snap(440), snap(-100), snap(300)]).toEqual([null, null, null, null]);
  });
});

describe("pulled", () => {
  const box = { x: 0, y: 0, w: 400, h: 300 };

  it("follows the pointer along the diagonal from any corner, and grows by either direction alone", () => {
    expect(pulled(box, "se", 400, 300)).toBe(2);
    expect(pulled(box, "nw", -400, -300)).toBe(2);
    expect(pulled(box, "ne", -200, 150)).toBe(0.5);
    expect(pulled(box, "se", 0, 300)).toBeGreaterThan(1.3);
    expect(pulled(box, "se", 400, 0)).toBeGreaterThan(1.3);
  });
});

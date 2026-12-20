import { describe, expect, it } from "vitest";

import { deviceLink, lookUp, lookupTable } from "./icc-link";

/** A device link whose grid turns every colour into its opposite, after `aCurve` (a "para" gamma) when given. */
function invertingLink(gamma?: number): Uint8Array {
  const curve = (g?: number) => (g === undefined ? [..."curv"].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0, 0, 0, 0, 0]) : [..."para"].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0, 0, 0, 0, 0], u32(g * 65536)));
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const curves = (g?: number) => [curve(g), curve(g), curve(g)].flatMap((one) => one.concat(Array((4 - (one.length % 4)) % 4).fill(0)));
  const grid: number[] = [2, 2, 2, ...Array(13).fill(0), 1, 0, 0, 0];
  for (let r = 0; r < 2; r++) for (let g = 0; g < 2; g++) for (let b = 0; b < 2; b++) grid.push((1 - r) * 255, (1 - g) * 255, (1 - b) * 255);
  const b = curves();
  const a = curves(gamma);
  const bAt = 32;
  const gridAt = bAt + b.length;
  const aAt = gridAt + grid.length + ((4 - (grid.length % 4)) % 4);
  const tag = [..."mAB "].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0, 3, 3, 0, 0], u32(bAt), u32(0), u32(0), u32(gridAt), u32(gamma === undefined ? 0 : aAt));
  const body = tag.concat(b, grid, Array(aAt - gridAt - grid.length).fill(0), gamma === undefined ? [] : a);
  const header = Array(128).fill(0).concat(u32(1), [..."A2B0"].map((c) => c.charCodeAt(0)), u32(144), u32(body.length));
  return Uint8Array.from(header.concat(body));
}

describe("deviceLink", () => {
  it("runs a colour through the link's grid", () => {
    const link = deviceLink(invertingLink())!;
    link([0.2, 0.4, 0.6]).forEach((value, index) => expect(value).toBeCloseTo([0.8, 0.6, 0.4][index], 5));
  });

  it("runs the A curves before the grid", () => {
    const link = deviceLink(invertingLink(2))!;
    link([0.5, 0.5, 0.5]).forEach((value) => expect(value).toBeCloseTo(0.75, 3));
  });

  it("reads nothing from a profile that isn't a link it knows", () => {
    expect(deviceLink(new Uint8Array(200))).toBeNull();
    expect(deviceLink(invertingLink().slice(0, 150))).toBeNull();
  });
});

describe("lookUp", () => {
  it("mixes the looked-up colour in by the layer's opacity and leaves alpha alone", () => {
    const pixels = Uint8ClampedArray.from([0, 255, 102, 200]);
    lookUp(pixels, lookupTable(deviceLink(invertingLink())!), 0.75);
    expect([...pixels]).toEqual([191, 64, 140, 200]);
  });
});

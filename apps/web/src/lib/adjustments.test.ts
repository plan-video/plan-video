import { describe, expect, it } from "vitest";

import { adjusterOf, curveThrough } from "./adjustments";
import { lookUp, lookupTable } from "./icc-link";

const rgb = (color: number[]) => color.map((one) => Math.round(one * 255));

describe("curveThrough", () => {
  it("meets its points, bends between them, and stays level beyond its ends", () => {
    const curve = curveThrough([[20, 0], [199, 136], [235, 223]]);
    expect([0, 20, 199, 235, 255].map((value) => Math.round(curve(value / 255) * 255))).toEqual([0, 0, 136, 223, 223]);
    expect(curve(110 / 255) * 255).toBeLessThan((136 * 90) / 179);
    const straight = curveThrough([[0, 0], [128, 128], [255, 255]]);
    expect(straight(60 / 255) * 255).toBeCloseTo(60, 5);
  });
});

describe("adjusterOf", () => {
  it("puts each channel through its own curve, then the one for all three", () => {
    const adjust = adjusterOf({ type: "curves", curves: [[[0, 0], [255, 127.5]], [[0, 255], [255, 0]], null, null] });
    expect(rgb(adjust([1, 1, 0]))).toEqual([0, 128, 0]);
  });

  it("takes colour out as Photoshop does, to the middle of the strongest and weakest channel", () => {
    const grey = adjusterOf({ type: "hue", hue: 0, saturation: -100, lightness: 0 });
    expect(rgb(grey([1, 0, 0]))).toEqual([128, 128, 128]);
    expect(rgb(grey([0.2, 0.4, 0.8]))).toEqual([128, 128, 128]);
  });

  it("turns, strengthens and lightens colours, and leaves greys grey", () => {
    expect(rgb(adjusterOf({ type: "hue", hue: 120, saturation: 0, lightness: 0 })([1, 0, 0]))).toEqual([0, 255, 0]);
    expect(rgb(adjusterOf({ type: "hue", hue: -60, saturation: 0, lightness: 0 })([1, 0, 0]))).toEqual([255, 0, 255]);
    const vivid = adjusterOf({ type: "hue", hue: 0, saturation: 100, lightness: 0 });
    expect(rgb(vivid([0.6, 0.5, 0.4]))).toEqual([255, 128, 0]);
    expect(rgb(vivid([0.5, 0.5, 0.5]))).toEqual([128, 128, 128]);
    expect(rgb(adjusterOf({ type: "hue", hue: 0, saturation: 0, lightness: -50 })([1, 0.5, 0]))).toEqual([128, 64, 0]);
  });
});

describe("lookUp", () => {
  it("changes only what a mask lets through", () => {
    const table = lookupTable(adjusterOf({ type: "hue", hue: 0, saturation: 0, lightness: -100 }));
    const pixels = Uint8ClampedArray.from([200, 100, 50, 255, 200, 100, 50, 255]);
    lookUp(pixels, table, 1, Uint8ClampedArray.from([0, 0, 0, 255, 0, 0, 0, 0]));
    expect([...pixels]).toEqual([0, 0, 0, 255, 200, 100, 50, 255]);
  });
});

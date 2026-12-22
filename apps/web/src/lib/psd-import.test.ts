import type { Psd } from "ag-psd";
import { afterEach, describe, expect, it, vi } from "vitest";

import { packed, templateOf } from "./psd-import";

/** A layer's pixels, or a mask's grey levels, all at `level`. */
const canvas = (width: number, height: number, level = 255) =>
  ({ width, height, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(width * height * 4).fill(level) }) }) }) as unknown as HTMLCanvasElement;

afterEach(() => vi.unstubAllGlobals());

describe("templateOf and packed", () => {
  it("points a layer's mask at where its grey levels went on the sheet", () => {
    const drawn = new Map<unknown, { sheet: number; x: number; y: number }>();
    const sheets: unknown[] = [];
    vi.stubGlobal("document", {
      createElement: () => {
        const sheet = sheets.length;
        const context = { drawImage: (source: unknown, ...at: number[]) => drawn.set(source, { sheet, x: at[4], y: at[5] }) };
        const made = { width: 0, height: 0, getContext: () => context };
        sheets.push(made);
        return made;
      },
    });
    const photo = canvas(1920, 1080);
    const player = canvas(1000, 800);
    const cutOut = canvas(600, 800, 0);
    const psd = {
      width: 1920,
      height: 1080,
      children: [
        { name: "Background", left: 0, top: 0, canvas: photo },
        { name: "Player", left: 0, top: 200, canvas: player, mask: { left: 100, top: 200, canvas: cutOut, defaultColor: 0 } },
      ],
    } as Psd;

    const template = templateOf(psd, "Thumbnail.psd");
    packed(template.pending);

    const mask = template.layers[1].mask!;
    expect({ sheet: mask.sheet, x: mask.sx, y: mask.sy }).toEqual(drawn.get(cutOut));
    expect(mask.outside).toBe(0);
  });
});

describe("templateOf's pictures", () => {
  it("lets a picture of plain pixels be replaced where it's seen, cut out when its mask cuts it, but not a shape", () => {
    const psd = {
      width: 1920,
      height: 1080,
      children: [
        { name: "Stream", left: -300, top: -60, right: 2400, bottom: 1300, canvas: canvas(2700, 1360) },
        { name: "Player", left: -390, top: 210, right: 1170, bottom: 1080, canvas: canvas(1560, 870), mask: { left: -300, top: 210, right: 720, bottom: 1080, canvas: canvas(1020, 870, 0), defaultColor: 0 } },
        { name: "Badge", left: 1420, top: 930, right: 1740, bottom: 1035, canvas: canvas(320, 105), vectorMask: { paths: [] }, vectorFill: { type: "color", color: { r: 255, g: 0, b: 0 } } },
      ],
    } as unknown as Psd;
    const [stream, player, badge] = templateOf(psd, "Thumbnail.psd").layers;
    expect(stream).toMatchObject({ place: { x: 0, y: 0, w: 1280, h: 720 } });
    expect(stream.cutout).toBeUndefined();
    expect(player).toMatchObject({ place: { x: 0, y: 140, w: 480, h: 580 }, cutout: true });
    expect(badge.place).toBeUndefined();
  });
});

describe("templateOf's effects", () => {
  // Checked against Photoshop's own render of a 1920 × 1080 file: a 90° gradient starts at the bottom, and a
  // reflected one at -60° reaches its ends 623 px either side of the middle.
  const gradient = (angle: number, type: "linear" | "reflected") => ({
    enabled: true,
    angle,
    type,
    opacity: 0.9,
    gradient: {
      type: "solid" as const,
      name: "",
      colorStops: [
        { location: 0, midpoint: 0.5, color: { r: 255, g: 255, b: 0 } },
        { location: 1, midpoint: 0.5, color: { r: 255, g: 255, b: 255 } },
      ],
      opacityStops: [
        { location: 0, midpoint: 0.5, opacity: 1 },
        { location: 0.5, midpoint: 0.5, opacity: 0 },
      ],
    },
  });
  const psd = {
    width: 1920,
    height: 1080,
    imageResources: { globalAngle: 90 },
    children: [
      {
        name: "Title",
        left: 300,
        top: 60,
        right: 900,
        bottom: 150,
        effects: {
          gradientOverlay: [gradient(90, "linear")],
          dropShadow: [{ enabled: true, useGlobalLight: true, angle: 0, distance: { value: 6, units: "Pixels" as const }, size: { value: 12, units: "Pixels" as const }, choke: { value: 25, units: "Pixels" as const }, color: { r: 0, g: 0, b: 0 } }],
          outerGlow: { enabled: true, blendMode: "multiply" as const, opacity: 0.4, size: { value: 50, units: "Pixels" as const }, choke: { value: 10, units: "Pixels" as const }, range: 0.38, color: { r: 0, g: 0, b: 0 } },
        },
      },
      { name: "Frame", left: 0, top: 0, right: 1920, bottom: 1080, effects: { gradientOverlay: [gradient(-60, "reflected")] } },
    ],
  } as Psd;
  const template = templateOf(psd, "Thumbnail.psd");
  const [title, frame] = template.layers;

  it("lays a gradient across the layer from where Photoshop starts it, with its see-through stops", () => {
    expect(title.gradients?.[0]).toMatchObject({ from: [400, 100], to: [400, 40], reflected: false, opacity: 0.9 });
    expect(title.gradients?.[0].stops).toEqual([
      [0, "rgb(255 255 0 / 1)"],
      [0.5, "rgb(255 255 128 / 0)"],
      [1, "rgb(255 255 255 / 0)"],
    ]);
    const [x, y] = [frame.gradients![0].to[0] - 640, frame.gradients![0].to[1] - 360];
    expect(Math.hypot(x, y) / (2 / 3)).toBeCloseTo(623.5, 0);
    expect(frame.gradients?.[0].reflected).toBe(true);
  });

  it("casts a shadow away from the file's light, thickened by its spread, and a glow with its range", () => {
    expect(title.shadows).toEqual([
      { color: "#000000", opacity: 1, blend: "source-over", x: 0, y: 4, blur: 6, spread: 2 },
      { color: "#000000", opacity: 0.4, blend: "multiply", x: 0, y: 0, blur: 30, spread: 3.33, range: 0.38 },
    ]);
    expect(template.missing).toEqual([]);
  });

  const px = (value: number) => ({ value, units: "Pixels" as const });
  const black = { r: 0, g: 0, b: 0 };
  const stroke = { enabled: true, position: "outside" as const, fillType: "color" as const, size: px(9), color: black };

  it("keeps effects the size Photoshop shows them, whatever the file's resolution, with an outline over the shadow", () => {
    const psd = { width: 1920, height: 1080, children: [{ name: "Title", effects: { scale: 300 / 72, dropShadow: [{ enabled: true, angle: 90, distance: px(21), size: px(0), choke: px(0), color: black }], stroke: [stroke] } }] } as Psd;
    const { layers, missing } = templateOf(psd, "Thumbnail.psd");
    expect(layers[0].shadows).toMatchObject([{ x: 0, y: 14, blur: 0 }, { x: 0, y: 0, blur: 0, spread: 6 }]);
    expect(missing).toEqual([]);
  });

  it("reads Curves and Hue/Saturation layers, and says which adjustments and outlines aren't drawn", () => {
    const none = { a: 0, b: 0, c: 0, d: 0, hue: 0, saturation: 0, lightness: 0 };
    const psd = {
      width: 1920,
      height: 1080,
      children: [
        { name: "Curves", adjustment: { type: "curves", channels: [[{ input: 0, output: 0 }, { input: 255, output: 223 }]] } },
        { name: "Grey", adjustment: { type: "hue/saturation", master: { hue: 0, saturation: -100, lightness: 0 }, reds: none } },
        { name: "Reds", adjustment: { type: "hue/saturation", master: { hue: 0, saturation: 0, lightness: 0 }, reds: { ...none, saturation: 40 } } },
        { name: "Inner", effects: { stroke: [{ ...stroke, position: "inside" }] } },
      ],
    } as Psd;
    const { layers, missing } = templateOf(psd, "Thumbnail.psd");
    expect(layers.map((one) => one.adjust)).toEqual([{ type: "curves", curves: [[[0, 0], [255, 223]]] }, { type: "hue", hue: 0, saturation: -100, lightness: 0 }, undefined]);
    expect(missing).toEqual([{ what: "hue/saturation", layer: "Reds" }, { what: "Stroke", layer: "Inner" }]);
  });

  it("reads each word's colour and the letters' own height, so new words look like the designer's", () => {
    const run = (length: number, r: number, g: number, b: number) => ({ length, style: { fillColor: { r, g, b } } });
    const text = { text: "Lorem Ipsum", transform: [2, 0, 0, 2, 960, 540], style: { fontSize: 100, verticalScale: 0.9 }, styleRuns: [run(6, 255, 255, 255), run(5, 255, 248, 58)] };
    const psd = { width: 1920, height: 1080, children: [{ name: "Title", left: 0, top: 0, right: 600, bottom: 100, text }] } as unknown as Psd;
    expect(templateOf(psd, "Thumbnail.psd").layers[0].text).toMatchObject({ colors: ["#ffffff", "#fff83a"], matrix: [1.3333, 0, 0, 1.2, 640, 360] });
  });
});

import { describe, expect, it } from "vitest";

import { extentOf, fontsWanted, freshPsd, isReplaceable, keepsMask, movedArea, ownFontFor, psdDesignOf, shifted, shiftsOf, slotsOf, type PsdLayer, type PsdTemplate } from "./psd-template";

const layer = (path: string, kind: PsdLayer["kind"], more: Partial<PsdLayer> = {}): PsdLayer => ({ path, name: path.split(" / ").at(-1)!, kind, hidden: false, opacity: 1, blend: "source-over", clip: false, ...more });
const text = (path: string, value: string, more: Partial<PsdLayer> = {}) =>
  layer(path, "text", { text: { value, font: "Mongoose-BoldItalic", size: 200, matrix: [1, 0, 0, 1, 0, 0], align: "center", color: "#fff", capitals: true, lineHeight: 240, width: 500 }, ...more });

// Bottom to top, like the ZYB match template.
const template: PsdTemplate = {
  id: "t",
  name: "ZYB VOD",
  width: 1280,
  height: 720,
  sheets: [{ id: "sheet", w: 2048, h: 2048 }],
  missing: [],
  layers: [
    layer("Fond", "group", {
      children: [layer("Fond / Calque 3", "pixels"), layer("Fond / Texture", "picture", { blend: "overlay" }), layer("Fond / Logo LFL", "picture"), text("Fond / VS", "VS"), text("Fond / Old title", "OLD", { hidden: true })],
    }),
    layer("Logo Adversaire", "group", { children: [layer("Logo Adversaire / Rectangle", "pixels"), layer("Logo Adversaire / Calque 7", "picture")] }),
    layer("EQUIPE", "group", { children: [layer("EQUIPE / Riip", "picture", { hidden: true }), layer("EQUIPE / Hiro", "picture"), layer("EQUIPE / Jezu", "picture")] }),
    layer("Nisqy", "group", { children: [layer("Nisqy / Nisqy 1", "picture"), layer("Nisqy / Nisqy 2", "picture", { hidden: true })] }),
    text("LFL WINTER - MATCH 2", "LFL WINTER - MATCH 2"),
  ],
};

describe("psdDesignOf", () => {
  it("reads nothing from a design that isn't a template's", () => {
    expect(psdDesignOf({ version: 2, big: "WIN" })).toBeNull();
    expect(psdDesignOf({ version: "psd", template: { layers: "no" } })).toBeNull();
    expect(psdDesignOf(null)).toBeNull();
  });

  it("keeps only changes of the right shape", () => {
    const design = psdDesignOf({
      version: "psd",
      template,
      shown: { "EQUIPE / Riip": true, "EQUIPE / Hiro": "yes" },
      pictures: { "Logo Adversaire / Calque 7": "p1", x: 3 },
      words: { "Fond / VS": "VS" },
      moves: { "EQUIPE / Hiro": [10, -4, 1.5], "EQUIPE / Jezu": [1, 2, 0], Nisqy: [1, 2], "Fond / VS": ["1", 2, 1] },
    });
    expect(design).toMatchObject({ shown: { "EQUIPE / Riip": true }, pictures: { "Logo Adversaire / Calque 7": "p1" }, words: { "Fond / VS": "VS" }, moves: { "EQUIPE / Hiro": [10, -4, 1.5] } });
    expect(Object.keys(design!.moves)).toEqual(["EQUIPE / Hiro"]);
  });
});

describe("freshPsd", () => {
  it("carries changes to the layers both templates have, of the same kind, and drops the rest", () => {
    const from = { ...freshPsd(template), shown: { "EQUIPE / Riip": true, "Gone / X": false }, pictures: { "Logo Adversaire / Calque 7": "opponent", "EQUIPE / Hiro": "new-hiro" }, words: { "LFL WINTER - MATCH 2": "MATCH 3" } };
    const other: PsdTemplate = { ...template, id: "u", layers: template.layers.filter((one) => one.path !== "LFL WINTER - MATCH 2").concat(layer("LFL WINTER - MATCH 2", "pixels")) };
    expect(freshPsd(other, from)).toMatchObject({ template: other, shown: { "EQUIPE / Riip": true }, pictures: { "Logo Adversaire / Calque 7": "opponent", "EQUIPE / Hiro": "new-hiro" }, words: {} });
  });

  it("carries a replaced layer of pixels, which drops its cut-out mask for the new picture's own edges", () => {
    const mask = { sheet: 0, sx: 0, sy: 0, x: 0, y: 0, w: 10, h: 10, outside: 0 };
    const pixels: PsdTemplate = { ...template, layers: [layer("Player", "pixels", { place: { x: 0, y: 0, w: 10, h: 10 }, mask, cutout: true }), layer("Glow", "pixels", { place: { x: 0, y: 0, w: 10, h: 10 }, mask })] };
    const design = freshPsd(pixels, { ...freshPsd(pixels), pictures: { Player: "new-player", Glow: "new-glow" } });
    expect(design.pictures).toEqual({ Player: "new-player", Glow: "new-glow" });
    const [player, glow] = pixels.layers;
    expect([isReplaceable(player), keepsMask(design, player), keepsMask(design, glow), keepsMask(freshPsd(pixels), player)]).toEqual([true, false, true, true]);
  });
});

describe("moving layers", () => {
  const piece = (x: number, y: number, w: number, h: number) => ({ sheet: 0, sx: 0, sy: 0, x, y, w, h });
  const logo: PsdTemplate = {
    ...template,
    layers: [
      layer("Logo", "group", {
        children: [layer("Logo / Tile", "pixels", { piece: piece(100, 100, 200, 200) }), layer("Logo / Shade", "pixels", { clip: true, piece: piece(100, 100, 200, 200) }), layer("Logo / Mark", "picture", { piece: piece(150, 150, 100, 100) })],
      }),
    ],
  };
  const at = (moves: Record<string, [number, number, number]>, path: string) => {
    const design = { ...freshPsd(logo), moves };
    let found: PsdLayer | null = null;
    const visit = (layers: readonly PsdLayer[]) => layers.forEach((one) => (one.path === path ? (found = one) : one.children && visit(one.children)));
    visit(logo.layers);
    return shifted(shiftsOf(design).get(path)!, extentOf({ ...design, moves: {} }, found!)!);
  };

  it("takes a group's layers along, and a clipped layer along with the one it's clipped to", () => {
    expect(at({ Logo: [20, 30, 1] }, "Logo / Mark")).toEqual({ x: 170, y: 180, w: 100, h: 100 });
    expect(at({ "Logo / Tile": [-50, 0, 1] }, "Logo / Shade")).toEqual({ x: 50, y: 100, w: 200, h: 200 });
    expect(at({ "Logo / Tile": [-50, 0, 1] }, "Logo / Mark")).toEqual({ x: 150, y: 150, w: 100, h: 100 });
  });

  it("makes a layer bigger about its middle, and a group about the middle of what's in it", () => {
    expect(at({ "Logo / Mark": [0, 0, 2] }, "Logo / Mark")).toEqual({ x: 100, y: 100, w: 200, h: 200 });
    expect(at({ Logo: [0, 0, 0.5] }, "Logo / Tile")).toEqual({ x: 150, y: 150, w: 100, h: 100 });
    expect(at({ Logo: [0, 0, 0.5], "Logo / Mark": [100, 0, 1] }, "Logo / Mark")).toEqual({ x: 237.5, y: 175, w: 50, h: 50 });
  });

  it("redraws just where a moved layer was and went, and all of it when more than where things sit changed", () => {
    const set = (moves: Record<string, [number, number, number]>, more: Partial<ReturnType<typeof freshPsd>> = {}) => ({ ...freshPsd(logo), moves, ...more });
    expect(movedArea(set({}), set({ "Logo / Mark": [50, 0, 1] }))).toEqual({ x: 150, y: 150, w: 150, h: 100 });
    expect(movedArea(set({ "Logo / Mark": [50, 0, 1] }), set({ "Logo / Mark": [60, 0, 1] }))).toEqual({ x: 200, y: 150, w: 110, h: 100 });
    expect(movedArea(set({}), set({ Logo: [20, 30, 1] }))).toEqual({ x: 100, y: 100, w: 220, h: 230 });
    expect(movedArea(set({}), set({ Logo: [20, 30, 1] }, { shown: { "Logo / Tile": false } }))).toBeNull();
    const words: PsdTemplate = { ...logo, layers: [layer("Logo", "group", { children: [text("Logo / Name", "ZYB", { piece: piece(100, 100, 200, 50) })] })] };
    const named = { ...freshPsd(words), words: { "Logo / Name": "A LONGER NAME" } };
    expect(movedArea(named, { ...named, moves: { Logo: [10, 0, 1] } })).toBeNull();
  });
});

describe("slotsOf", () => {
  it("lists shown words top first, and placed pictures by group, one-of-a-kind where the file shows just one", () => {
    const { words, sets } = slotsOf(template);
    expect(words.map((one) => one.path)).toEqual(["LFL WINTER - MATCH 2", "Fond / VS"]);
    expect(sets.map((set) => [set.name, set.items.map((one) => one.name), set.one])).toEqual([
      ["Nisqy", ["Nisqy 2", "Nisqy 1"], true],
      ["EQUIPE", ["Jezu", "Hiro", "Riip"], false],
      ["Logo Adversaire", ["Calque 7"], false],
      ["Logo LFL", ["Logo LFL"], false],
    ]);
  });
});

describe("slotsOf's names", () => {
  it("names a lone picture by its group when Photoshop named the layer itself, in any language", () => {
    for (const name of ["Calque 7", "Layer 12", "Ebene 3", "Calque 2 copie 2", "Layer 1 copy", "レイヤー 4"]) {
      const lone: PsdTemplate = { ...template, layers: [layer("Logo", "group", { children: [layer(`Logo / ${name}`, "picture")] })] };
      expect(slotsOf(lone).sets[0].name).toBe("Logo");
    }
  });
});

describe("fonts", () => {
  it("finds the person's own font under the PSD's PostScript name", () => {
    expect(ownFontFor("Mongoose-BoldItalic", ["Inter", "Mongoose Bold Italic"])).toBe("Mongoose Bold Italic");
    expect(ownFontFor("Mongoose-BoldItalic", ["Mongoose"])).toBeNull();
  });

  it("asks for a font only for words that were changed", () => {
    const design = { ...freshPsd(template), words: { "Fond / VS": "VS", "LFL WINTER - MATCH 2": "MATCH 3" } };
    expect(fontsWanted(design, [])).toEqual(["Mongoose-BoldItalic"]);
    expect(fontsWanted(design, ["Mongoose-BoldItalic"])).toEqual([]);
    expect(fontsWanted(freshPsd(template), [])).toEqual([]);
  });
});

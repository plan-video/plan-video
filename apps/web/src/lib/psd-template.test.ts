import { describe, expect, it } from "vitest";

import { boxUnder, extentOf, fillOf, fontsWanted, freshPsd, isReplaceable, keepsMask, keptInside, layersOf, ownFontFor, psdDesignOf, restacked, savedPsd, shifted, shiftsOf, slotsOf, unstacked, withCutout, withoutAdded, wordColors, type PsdDesign, type PsdLayer, type PsdTemplate } from "./psd-template";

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

  it("keeps added pictures that have a picture and a place", () => {
    const place = { x: 10, y: 20, w: 300, h: 200 };
    const design = psdDesignOf({
      version: "psd",
      template,
      pictures: { "+a": "p1", "+c": "p3" },
      added: [{ path: "+a", name: "me", place }, { path: "+b", name: "gone", place }, { path: "+c", name: "flat", place: { ...place, h: 0 } }, "no"],
    });
    expect(design!.added).toEqual([{ path: "+a", name: "me", place }]);
    expect(psdDesignOf({ version: "psd", template })!.added).toEqual([]);
  });

  it("keeps added words with a whole look, and no picture", () => {
    const place = { x: 10, y: 20, w: 300, h: 60 };
    const words = { value: "GG", font: "Anton", size: 90, matrix: [1, 0, 0, 1, 160, 80], align: "center", color: "#fff", capitals: false, lineHeight: 95, width: 300, outline: null, shadow: true };
    const design = psdDesignOf({ version: "psd", template, added: [{ path: "+a", name: "Text", place, text: words }, { path: "+b", name: "Text", place, text: { ...words, matrix: [1, 0] } }, { path: "+c", name: "Text", place, text: { ...words, size: 0 } }] })!;
    expect(design.added).toEqual([{ path: "+a", name: "Text", place, text: words }]);
    expect(layersOf(design).at(-1)).toMatchObject({ kind: "text", name: "GG", text: { font: "Anton" } });
    expect(extentOf(design, layersOf(design).at(-1)!)).toEqual(place);
  });

  it("remembers what a cut-out was made from once saved, and forgets cut-outs that are gone", () => {
    const design = { ...freshPsd(template), pictures: { "+a": "photo", "EQUIPE / Hiro": "hiro" }, originals: { gone: "old" } };
    const saved = psdDesignOf(JSON.parse(JSON.stringify(savedPsd(withCutout(design, "+a", "cut")))), [template])!;
    expect(saved.pictures).toEqual({ "+a": "cut", "EQUIPE / Hiro": "hiro" });
    expect(saved.originals).toEqual({ cut: "photo" });
    expect(psdDesignOf({ version: "psd", template })!.originals).toEqual({});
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

  it("moves an added picture over the file", () => {
    const added = { ...freshPsd(logo), pictures: { "+me": "p1" }, added: [{ path: "+me", name: "me", place: { x: 500, y: 300, w: 100, h: 50 } }] };
    const moved = { ...added, moves: { "+me": [20, 10, 2] as [number, number, number] } };
    expect(shifted(shiftsOf(moved).get("+me")!, extentOf(added, layersOf(added).at(-1)!)!)).toEqual({ x: 470, y: 285, w: 200, h: 100 });
  });
});

describe("rearranging layers", () => {
  const piece = (x: number, y: number, w: number, h: number) => ({ sheet: 0, sx: 0, sy: 0, x, y, w, h });
  const react: PsdTemplate = {
    ...template,
    layers: [
      layer("Back", "pixels", { piece: piece(0, 0, 1280, 720) }),
      layer("React", "group", { children: [layer("React / Box", "pixels", { piece: piece(40, 200, 800, 480) }), layer("React / Shade", "pixels", { clip: true, piece: piece(40, 200, 800, 480) }), text("React / Title", "TITLE")] }),
      layer("Photos", "group", { children: [layer("Photos / Me", "picture", { piece: piece(700, 0, 580, 720) })] }),
    ],
  };
  const start: PsdDesign = { ...freshPsd(react), pictures: { "+a": "p1" }, added: [{ path: "+a", name: "challenge", place: { x: 100, y: 100, w: 640, h: 360 } }] };
  /** The stack as `group[bottom … top]`. */
  const stack = (design: PsdDesign) => {
    const words = (layers: readonly PsdLayer[]): string => layers.map((one) => (one.children ? `${one.name}[${words(one.children)}]` : one.name)).join(" ");
    return words(layersOf(design));
  };
  const drawnAt = (design: PsdDesign) => {
    const shifts = shiftsOf(design);
    const boxes: Record<string, number[]> = {};
    const visit = (layers: readonly PsdLayer[]) =>
      layers.forEach((one) => {
        const box = !one.children && extentOf(design, one);
        if (box) boxes[one.path] = Object.values(shifted(shifts.get(one.path)!, box)).map((side) => Math.round(side * 100) / 100);
        if (one.children) visit(one.children);
      });
    visit(layersOf(design));
    return boxes;
  };

  it("puts a layer behind others, in a group or out of it, and saves it so", () => {
    expect(stack(start)).toBe("Back React[Box Shade Title] Photos[Me] challenge");
    const behind = restacked(start, "+a", { group: "", under: "React" });
    expect(stack(behind)).toBe("Back React[Box Shade Title] challenge Photos[Me]");
    const inGroup = restacked(behind, "+a", { group: "React", under: "React / Title" });
    expect(stack(inGroup)).toBe("Back React[Box Shade Title challenge] Photos[Me]");
    expect(stack(psdDesignOf(JSON.parse(JSON.stringify(savedPsd(inGroup))), [react])!)).toBe(stack(inGroup));
    expect(stack(restacked(start, "React", { group: "", under: null }))).toBe("React[Box Shade Title] Back Photos[Me] challenge");
  });

  it("never comes between a layer and what's clipped to it, which goes along with it", () => {
    expect(stack(restacked(start, "+a", { group: "React", under: "React / Box" }))).toBe("Back React[Box Shade challenge Title] Photos[Me]");
    expect(stack(restacked(start, "React / Box", { group: "Photos", under: "Photos / Me" }))).toBe("Back React[Title] Photos[Me Box Shade] challenge");
    expect(restacked(start, "React / Shade", { group: "", under: null })).toBe(start);
  });

  it("leaves the design alone when a layer is dropped where it is, or a group into itself", () => {
    expect(restacked(start, "React", { group: "", under: "Back" })).toBe(start);
    expect(restacked(start, "React", { group: "React", under: null })).toBe(start);
    const nested = restacked(start, "Photos", { group: "React", under: null });
    expect(stack(nested)).toBe("Back React[Photos[Me] Box Shade Title] challenge");
    expect(restacked(nested, "React", { group: "Photos", under: null })).toBe(nested);
  });

  it("keeps every layer where it's drawn when it changes groups, even resized ones", () => {
    const moved: PsdDesign = { ...start, moves: { React: [30, -20, 1.5], "React / Box": [5, 5, 0.8], Photos: [0, 10, 0.5], "+a": [12, 0, 2] } };
    const before = drawnAt(moved);
    for (const [path, spot] of [["+a", { group: "React", under: "React / Shade" }], ["React / Box", { group: "Photos", under: null }], ["Photos", { group: "React", under: null }], ["React / Title", { group: "", under: null }]] as const) {
      const after = restacked(moved, path, spot);
      expect(after).not.toBe(moved);
      expect(drawnAt(after)).toEqual(before);
      expect(drawnAt(unstacked(after))).toEqual(before);
    }
  });

  it("goes back to the file's order, and forgets an order that is the file's", () => {
    const behind = restacked(start, "+a", { group: "", under: "Back" });
    expect(unstacked(behind)).toMatchObject({ order: {} });
    expect(restacked(behind, "+a", { group: "", under: "Photos" }).order).toEqual({});
    expect(withoutAdded(behind, "+a")).toMatchObject({ order: {}, added: [], pictures: {} });
  });

  it("draws the file's order when a saved one would lose layers, and new layers on top", () => {
    expect(stack({ ...start, order: { React: ["Photos"], Photos: ["React"] } })).toBe(stack(start));
    expect(stack({ ...start, order: { "": ["Photos", "Gone", "Back", "Photos"] } })).toBe("Photos[Me] Back React[Box Shade Title] challenge");
  });

  it("keeps a picture inside the box under it, filling it, until it's taken out", () => {
    expect(boxUnder(start, "+a")).toBeNull();
    const over = restacked(start, "+a", { group: "React", under: "React / Box" });
    expect(boxUnder(over, "+a")?.path).toBe("React / Box");
    const inside = keptInside(over, "+a");
    expect(layersOf(inside)[1].children![2]).toMatchObject({ path: "+a", clip: true, inside: true });
    const [x, y, w, h] = drawnAt(inside)["+a"];
    expect([x <= 40, y <= 200, x + w >= 840, y + h >= 680, w / h]).toEqual([true, true, true, true, expect.closeTo(640 / 360, 2)]);
    const boxMoved = { ...inside, moves: { ...inside.moves, "React / Box": [50, 0, 1] as [number, number, number] } };
    expect(drawnAt(boxMoved)["+a"][0]).toBeCloseTo(x + 50, 1);
    const out = restacked(boxMoved, "+a", { group: "React", under: "React / Box" });
    expect(layersOf(out)[1].children![2]).toMatchObject({ path: "+a", clip: false });
    expect(drawnAt(out)).toEqual(drawnAt(boxMoved));
    expect(boxUnder(restacked(start, "+a", { group: "", under: "Back" }), "+a")).toBeNull();
  });

  it("tells a box's fill from its border, and leaves anything that isn't a flat box whole", () => {
    const [W, H] = [40, 24];
    const box = (paint: (x: number, y: number) => number[]) => Uint8ClampedArray.from(Array.from({ length: W * H }, (_, at) => paint(at % W, Math.floor(at / W))).flat());
    const edge = (x: number, y: number) => Math.min(x, y, W - 1 - x, H - 1 - y);
    const fill = fillOf(box((x, y) => (edge(x, y) === 0 ? [255, 255, 255, 255] : edge(x, y) === 1 ? [160, 160, 160, 255] : [65, 65, 65, 255])), W, H)!;
    expect([fill[0], fill[W * 12 + 20]]).toEqual([0, 255]);
    expect(fill[W + 1]).toBeCloseTo(128, -1);
    expect(fillOf(box(() => [65, 65, 65, 255]), W, H)).toBeNull();
    expect(fillOf(box((x, y) => [x * 6, y * 10, 90, 255]), W, H)).toBeNull();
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

describe("wordColors", () => {
  it("spreads the designer's colours over more words or fewer, the last keeping its own", () => {
    expect([1, 2, 3, 4].map((count) => wordColors(["w", "y"], count).join(""))).toEqual(["w", "wy", "wyy", "wwyy"]);
    expect(wordColors(["w", "w", "y"], 2).join("")).toBe("wy");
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

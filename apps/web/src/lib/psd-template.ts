/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A thumbnail template from a Photoshop file: its layers, scaled to the thumbnail and packed onto a few pictures
// ("sheets"), redrawn the way Photoshop composites them. Per video, words change, placed pictures are replaced, and
// layers are shown or hidden; everything else stays as the designer made it.

import { adjusterOf, type Adjustment } from "@/lib/adjustments";
import { deviceLink, lookUp, lookupTable } from "@/lib/icc-link";

export type Box = { x: number; y: number; w: number; h: number };
/** Part of a sheet (`sx`, `sy`) and where it lands on the thumbnail (`x`, `y`), `w` × `h` in both. */
export type PsdPiece = { sheet: number; sx: number; sy: number; x: number; y: number; w: number; h: number };
export type PsdText = {
  value: string;
  /** The font's PostScript name, such as "Mongoose-BoldItalic". */
  font: string;
  size: number;
  /** From the text's own space to the thumbnail's; its origin is the first line's baseline. */
  matrix: [number, number, number, number, number, number];
  align: "left" | "center" | "right";
  color: string;
  /** Each word's colour, when the designer's words aren't all one colour. */
  colors?: string[];
  capitals: boolean;
  lineHeight: number;
  /** How wide the designer's widest line came out, in the text's own space. */
  width: number;
};
export type PsdKind = "group" | "pixels" | "picture" | "text" | "lookup";
/** Photoshop's Gradient Overlay: `stops` from 0 at `from` to 1 at `to`; a reflected one runs out both ways from the middle. */
export type PsdGradient = { from: [number, number]; to: [number, number]; reflected: boolean; stops: [number, string][]; opacity: number; blend: GlobalCompositeOperation };
/** A drop shadow, an outer glow (one that isn't moved) or an outline (one that isn't blurred either), in thumbnail pixels. */
export type PsdShadow = {
  color: string;
  opacity: number;
  blend: GlobalCompositeOperation;
  x: number;
  y: number;
  /** Photoshop's size less its spread: how far the edge fades. */
  blur: number;
  /** How far the shape is thickened before it's blurred. */
  spread?: number;
  /** An outer glow's range: below 1, the glow stays solid further out and fades over that share of its size. */
  range?: number;
  /** Made bigger along with its layer. */
  grows?: boolean;
};
/** A bevel's light along the edges that face it: `x`, `y` point from the light, `size` in thumbnail pixels. */
export type PsdRim = { color: string; opacity: number; blend: GlobalCompositeOperation; x: number; y: number; size: number };
export type PsdLayer = {
  /** Unique in its template: the names of its groups and itself. */
  path: string;
  name: string;
  kind: PsdKind;
  hidden: boolean;
  opacity: number;
  blend: GlobalCompositeOperation;
  /** Drawn only where the layer under it is. */
  clip: boolean;
  /** Clipped to the fill of the box under it only, so the box's border still shows. */
  inside?: boolean;
  /** A shape with a border of its own, which shows over what's clipped to the shape. */
  framed?: boolean;
  piece?: PsdPiece;
  /** Grey levels of the mask; `outside` is the level beyond it, 0 to 255. */
  mask?: PsdPiece & { outside: number };
  /** Photoshop's Color Overlay. */
  fill?: { color: string; opacity: number };
  /** Bottom first. */
  gradients?: PsdGradient[];
  /** Drawn under the layer, bottom first. */
  shadows?: PsdShadow[];
  rim?: PsdRim;
  /** Where a picture is seen: a replacement is fitted into it. */
  place?: Box;
  /** The picture is a cut-out, so a replacement has its background removed too, and brings its own edges. */
  cutout?: boolean;
  text?: PsdText;
  /** A Color Lookup's ICC device link, base64. */
  lookup?: string;
  /** What another adjustment layer does; it's a "lookup" too. */
  adjust?: Adjustment;
  children?: PsdLayer[];
};
export type PsdTemplate = {
  id: string;
  name: string;
  width: number;
  height: number;
  sheets: { id: string; w: number; h: number }[];
  /** Bottom to top, as Photoshop draws them. */
  layers: PsdLayer[];
  /** What the file has that isn't drawn: an effect's English name, a blend mode or an adjustment, and its layer. */
  missing: { what: string; layer: string }[];
};
/** How far a layer was moved, in thumbnail pixels, and how many times bigger it was made, about its middle. */
export type PsdMove = [dx: number, dy: number, scale: number];
/** Words the person added, and their look; `outline` is its colour. */
export type PsdAddedText = PsdText & { outline: string | null; shadow: boolean };
/** What the person put over the file's own layers: words, or a picture, whose id is in `pictures` under `path` like a replaced one's. */
export type PsdAdded = { path: string; name: string; place: Box; text?: PsdAddedText; /** Kept inside the box under it. */ inside?: boolean };
/** A video's thumbnail from a template: the changes it makes, by layer path. */
export type PsdDesign = {
  version: "psd";
  template: PsdTemplate;
  shown: Record<string, boolean>;
  /** Picture ids standing in for placed pictures. */
  pictures: Record<string, string>;
  words: Record<string, string>;
  moves: Record<string, PsdMove>;
  /** Bottom first, over the whole file until `order` has them elsewhere. */
  added: PsdAdded[];
  /** The groups whose layers were rearranged, by path ("" for the thumbnail itself): the paths of what's in each now, bottom first. */
  order: Record<string, string[]>;
  /** The picture each cut-out was made from, by the cut-out's id, so its background can come back. */
  originals: Record<string, string>;
};
/** A design as a channel keeps it: its template by id, since the channel keeps its templates once. */
export type PsdSaved = Omit<PsdDesign, "template" | "added" | "order" | "originals"> & { template: string; added?: PsdAdded[]; order?: Record<string, string[]>; originals?: Record<string, string> };

/** Whether a picture of the person's own can stand in for `layer`: a placed picture, or a layer of plain pixels. */
export const isReplaceable = (layer: PsdLayer) => layer.kind === "picture" || (layer.kind === "pixels" && !!layer.place);

/** Whether `layer` is drawn with its mask: a cut-out pixel layer's mask is the old picture's edge, and a new one brings its own. */
export const keepsMask = (design: PsdDesign, layer: PsdLayer) => !!layer.mask && !(layer.kind === "pixels" && layer.cutout && design.pictures[layer.path]);

const isBox = (box: unknown): box is Box => {
  const one = box as Partial<Box> | null;
  return !!one && typeof one === "object" && [one.x, one.y, one.w, one.h].every(Number.isFinite) && one.w! > 0 && one.h! > 0;
};

const isAddedText = (text: unknown): text is PsdAddedText => {
  const one = text as Partial<PsdAddedText> | null | undefined;
  return (
    !!one &&
    typeof one === "object" &&
    [one.value, one.font, one.color].every((part) => typeof part === "string") &&
    ["left", "center", "right"].includes(one.align!) &&
    Array.isArray(one.matrix) &&
    one.matrix.length === 6 &&
    [...one.matrix, one.size, one.lineHeight, one.width].every(Number.isFinite) &&
    one.size! > 0 &&
    (one.outline === null || typeof one.outline === "string")
  );
};

export const isPsd = (design: unknown): design is PsdDesign | PsdSaved => !!design && typeof design === "object" && (design as { version?: unknown }).version === "psd";

const record = <T>(value: unknown, keep: (one: unknown) => one is T): Record<string, T> =>
  value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([, one]) => keep(one))) : {};

function templateOf(saved: unknown): PsdTemplate | null {
  const template = saved as Partial<PsdTemplate> | null | undefined;
  if (!template || typeof template !== "object" || typeof template.id !== "string" || !Array.isArray(template.layers) || !Array.isArray(template.sheets) || !(Number(template.width) > 0) || !(Number(template.height) > 0)) return null;
  return { ...(template as PsdTemplate), missing: Array.isArray(template.missing) ? template.missing.filter((one) => typeof one?.what === "string" && typeof one.layer === "string") : [] };
}

/** A channel's templates as saved, leaving out any that can't be drawn. */
export const templatesOf = (saved: unknown): PsdTemplate[] => (Array.isArray(saved) ? saved.map(templateOf).filter((one): one is PsdTemplate => !!one) : []);

/**
 * A saved template design, with its template found among `templates` when it's kept by id; null when `saved` isn't
 * one, or its template is gone.
 */
export function psdDesignOf(saved: unknown, templates: readonly PsdTemplate[] = []): PsdDesign | null {
  if (!isPsd(saved)) return null;
  const template = typeof saved.template === "string" ? (templates.find((one) => one.id === saved.template) ?? null) : templateOf(saved.template);
  if (!template) return null;
  const isId = (one: unknown): one is string => typeof one === "string" && !!one;
  const pictures = record(saved.pictures, isId);
  const added = (Array.isArray(saved.added) ? (saved.added as unknown[]) : []).filter((entry): entry is PsdAdded => {
    const one = entry as Partial<PsdAdded> | null;
    return !!one && typeof one === "object" && typeof one.path === "string" && (one.text ? isAddedText(one.text) : !!pictures[one.path]) && typeof one.name === "string" && isBox(one.place);
  });
  return {
    version: "psd",
    template,
    shown: record(saved.shown, (one): one is boolean => typeof one === "boolean"),
    pictures,
    words: record(saved.words, (one): one is string => typeof one === "string"),
    moves: record(saved.moves, (one): one is PsdMove => Array.isArray(one) && one.length === 3 && one.every(Number.isFinite) && one[2] > 0),
    added,
    order: record(saved.order, (one): one is string[] => Array.isArray(one) && one.every((path) => typeof path === "string")),
    originals: record(saved.originals, isId),
  };
}

/** `design` as a channel keeps it. */
export const savedPsd = (design: PsdDesign): PsdSaved => ({ ...design, template: design.template.id });

export function eachLayer(layers: readonly PsdLayer[], visit: (layer: PsdLayer, parent: PsdLayer | null) => void, parent: PsdLayer | null = null): void {
  for (const layer of layers) {
    visit(layer, parent);
    if (layer.children) eachLayer(layer.children, visit, layer);
  }
}

/** A design for `template`, keeping the changes `from` made to layers the two share, such as the same team's players. */
export function freshPsd(template: PsdTemplate, from?: PsdDesign | null): PsdDesign {
  const kinds = new Map<string, PsdKind>();
  eachLayer(template.layers, (layer) => kinds.set(layer.path, layer.kind));
  const keep = <T>(changes: Record<string, T> | undefined, only?: PsdKind[]) =>
    Object.fromEntries(Object.entries(changes ?? {}).filter(([path]) => kinds.has(path) && (!only || only.includes(kinds.get(path)!))));
  return { version: "psd", template, shown: keep(from?.shown), pictures: keep(from?.pictures, ["picture", "pixels"]), words: keep(from?.words, ["text"]), moves: {}, added: [], order: {}, originals: from?.originals ?? {} };
}

/** The file's layers with what the person added on top, as layers of their own. */
const unarranged = (design: PsdDesign): PsdLayer[] => (design.added.length ? [...design.template.layers, ...design.added.map(layerFor)] : design.template.layers);

/** What's in each group, by path, and on the thumbnail itself (""), bottom first. */
function listsOf(layers: readonly PsdLayer[]): Map<string, string[]> {
  const lists = new Map([["", layers.map((layer) => layer.path)]]);
  eachLayer(layers, (layer) => layer.children && lists.set(layer.path, layer.children.map((child) => child.path)));
  return lists;
}

/** Every layer, the file's and the added ones, in the order they're drawn: bottom first. */
export function layersOf(design: PsdDesign): PsdLayer[] {
  const layers = unarranged(design);
  if (!Object.keys(design.order).length) return layers;
  const all = new Map<string, PsdLayer>();
  eachLayer(layers, (layer) => all.set(layer.path, layer));
  const homes = listsOf(layers);
  const placed = new Set<string>();
  const lists = new Map(
    Object.entries(design.order).flatMap(([group, paths]) => (homes.has(group) ? [[group, paths.filter((path) => all.has(path) && !placed.has(path) && placed.add(path))] as const] : [])),
  );
  let found = 0;
  const build = (group: string): PsdLayer[] =>
    [...(lists.get(group) ?? []), ...homes.get(group)!.filter((path) => !placed.has(path))].map((path) => {
      found++;
      const layer = all.get(path)!;
      return layer.children ? { ...layer, children: build(path) } : layer;
    });
  const arranged = build("");
  // Groups saved inside each other would take their layers out of the picture.
  return found === all.size ? arranged : layers;
}

function layerFor({ path, name, place, text, inside }: PsdAdded): PsdLayer {
  const layer: PsdLayer = { path, name, kind: "picture", hidden: false, opacity: 1, blend: "source-over", clip: !!inside, place, ...(inside && { inside }) };
  if (!text) return layer;
  const look = { opacity: 1, blend: "source-over" as const, grows: true };
  const thick = text.outline ? text.size * 0.07 : 0;
  const shadows: PsdShadow[] = [
    ...(text.shadow ? [{ ...look, color: "#000000", opacity: 0.65, x: text.size * 0.03, y: text.size * 0.05, blur: text.size * 0.12, spread: thick }] : []),
    ...(text.outline ? [{ ...look, color: text.outline, x: 0, y: 0, blur: 0, spread: thick }] : []),
  ];
  return { ...layer, name: text.value.trim().replace(/\s+/g, " ") || name, kind: "text", text, ...(shadows.length && { shadows }) };
}

const SLANT = -0.21;
let ruler: CanvasRenderingContext2D | null = null;
/** `text`, slanted or not, set in the page's `family` with its ink middled on `x`, `y`, and the box that ink fills; null when it has none. */
export function laidOut<T extends PsdText>(text: T, slanted: boolean, family: string, { x, y }: { x: number; y: number }): { text: T; place: Box } | null {
  ruler ??= document.createElement("canvas").getContext("2d")!;
  ruler.font = `${text.size}px "${family}"`;
  ruler.textAlign = text.align;
  const slant = slanted ? SLANT : 0;
  const boxes = linesOf(text.capitals ? text.value.toUpperCase() : text.value).flatMap((line, index): Box[] => {
    if (!line.trim()) return [];
    const ink = ruler!.measureText(line);
    const [top, bottom] = [index * text.lineHeight - ink.actualBoundingBoxAscent, index * text.lineHeight + ink.actualBoundingBoxDescent];
    const left = -ink.actualBoundingBoxLeft + slant * bottom;
    return [{ x: left, y: top, w: ink.actualBoundingBoxRight + slant * top - left, h: bottom - top }];
  });
  const box = around(boxes);
  if (!box) return null;
  const place = { x: x - box.w / 2, y: y - box.h / 2, w: box.w, h: box.h };
  return { text: { ...text, matrix: [1, 0, slant, 1, place.x - box.x, place.y - box.y], width: box.w }, place };
}
export const isSlanted = (text: PsdText) => text.matrix[2] !== 0;

/** Whether `layer`'s words are set here, as added or changed ones are, rather than drawn as the file has them. */
const isSet = (design: PsdDesign, layer: PsdLayer) => !!layer.text && ((!layer.piece && !!layer.place) || (design.words[layer.path] !== undefined && design.words[layer.path] !== layer.text.value));

/** `design` with the picture at `path` swapped for its cut-out, `cut`, remembering the picture it was made from. */
export function withCutout(design: PsdDesign, path: string, cut: string): PsdDesign {
  const pictures = { ...design.pictures, [path]: cut };
  const used = new Set(Object.values(pictures));
  return { ...design, pictures, originals: Object.fromEntries(Object.entries({ ...design.originals, [cut]: design.pictures[path] }).filter(([id]) => used.has(id))) };
}

export const isAdded = (design: PsdDesign, path: string) => design.added.some((one) => one.path === path);

export const isShown = (design: PsdDesign, layer: PsdLayer) => design.shown[layer.path] ?? !layer.hidden;

/** Where a layer is drawn from where the file has it: `s` times bigger, then moved by `x`, `y`. Layers never turn. */
export type Shift = { s: number; x: number; y: number };
export const STILL: Shift = { s: 1, x: 0, y: 0 };
export const within = (outer: Shift, inner: Shift): Shift => ({ s: outer.s * inner.s, x: outer.s * inner.x + outer.x, y: outer.s * inner.y + outer.y });
export const shifted = (shift: Shift, box: Box): Box => ({ x: box.x * shift.s + shift.x, y: box.y * shift.s + shift.y, w: box.w * shift.s, h: box.h * shift.s });
export const unshifted = (shift: Shift, x: number, y: number) => ({ x: (x - shift.x) / shift.s, y: (y - shift.y) / shift.s });

/** What a layer covers as the file has it, its children's own moves included; null when it draws nothing of its own. */
export function extentOf(design: PsdDesign, layer: PsdLayer): Box | null {
  if (layer.children) {
    const boxes = layer.children.flatMap((child) => {
      const box = child.clip ? null : extentOf(design, child);
      return box ? [shifted(ownShift(design, child), box)] : [];
    });
    return around(boxes);
  }
  if (isReplaceable(layer) && design.pictures[layer.path] && layer.place) return layer.place;
  if (!layer.piece) return layer.text ? (layer.place ?? null) : null;
  const box = { x: layer.piece.x, y: layer.piece.y, w: layer.piece.w, h: layer.piece.h };
  return layer.mask && !layer.mask.outside && keepsMask(design, layer) ? (overlapOf(box, layer.mask) ?? box) : box;
}

/** The one box that holds all of `boxes`. */
export function around(boxes: readonly Box[]): Box | null {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y };
}

export function overlapOf(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

function ownShift(design: PsdDesign, layer: PsdLayer): Shift {
  const move = design.moves[layer.path];
  if (!move) return STILL;
  const [dx, dy, s] = move;
  const box = extentOf(design, layer);
  const cx = box ? box.x + box.w / 2 : 0;
  const cy = box ? box.y + box.h / 2 : 0;
  return { s, x: cx - s * cx + dx, y: cy - s * cy + dy };
}

/** Where every layer is drawn: its groups' moves and its own. A clipped layer goes where the layer it's clipped to goes. */
export function shiftsOf(design: PsdDesign): Map<string, Shift> {
  const shifts = new Map<string, Shift>();
  const visit = (layers: readonly PsdLayer[], outer: Shift) => {
    let base = outer;
    for (const layer of layers) {
      const shift = within(layer.clip ? base : outer, ownShift(design, layer));
      if (!layer.clip) base = shift;
      shifts.set(layer.path, shift);
      if (layer.children) visit(layer.children, shift);
    }
  };
  visit(layersOf(design), STILL);
  return shifts;
}

/** `design` with its moves made over so each layer is drawn where `where` has it, whatever it's in now. */
function settled(design: PsdDesign, where: ReadonlyMap<string, Shift>): PsdDesign {
  const next = { ...design, moves: { ...design.moves } };
  const same = (a: Shift, b: Shift) => Math.abs(a.s - b.s) < 1e-6 && Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.y - b.y) < 1e-3;
  const visit = (layers: readonly PsdLayer[], outer: Shift) => {
    let base = outer;
    for (const layer of layers) {
      const at = where.get(layer.path) ?? outer;
      const from = layer.clip ? base : outer;
      if (!layer.clip) base = at;
      // A group grows about the middle of what's in it, so what's in it settles first.
      if (layer.children) visit(layer.children, at);
      const own = { s: at.s / from.s, ...unshifted(from, at.x, at.y) };
      if (layer.kind === "lookup" || same(ownShift(next, layer), own)) continue;
      const box = extentOf(next, layer);
      const [cx, cy] = box ? [box.x + box.w / 2, box.y + box.h / 2] : [0, 0];
      if (same(own, STILL)) delete next.moves[layer.path];
      else next.moves[layer.path] = [own.x - cx * (1 - own.s), own.y - cy * (1 - own.s), own.s];
    }
  };
  visit(layersOf(next), STILL);
  return next;
}

/** `design` with its groups holding `lists`, keeping only those that differ from the file's. */
function arrangedAs(design: PsdDesign, lists: ReadonlyMap<string, string[]>): PsdDesign {
  const homes = listsOf(unarranged(design));
  return { ...design, order: Object.fromEntries([...lists].filter(([group, paths]) => paths.join("\n") !== homes.get(group)?.join("\n"))) };
}

/** A place in the stack: in `group` ("" for the thumbnail itself), right over `under`, or at the group's bottom. */
export type Spot = { group: string; under: string | null };

/**
 * `design` with the layer at `path` put at `to`, along with what's clipped to it, still drawn where it was; `design`
 * itself when it can't go there or is there already. A picture kept inside a box comes out of it.
 */
export function restacked(design: PsdDesign, path: string, to: Spot): PsdDesign {
  const layers = layersOf(design);
  const lists = listsOf(layers);
  const clips = new Set<string>();
  let within = false;
  eachLayer(layers, (layer) => {
    if (layer.clip) clips.add(layer.path);
    if (layer.path === path) within = to.group === path || (!!layer.children && listsOf(layer.children).has(to.group) && to.group !== "");
  });
  const from = [...lists].find(([, paths]) => paths.includes(path))?.[0];
  const inside = !!design.added.find((one) => one.path === path)?.inside;
  if (from === undefined || !lists.has(to.group) || within || (clips.has(path) && !inside)) return design;
  /** Where the layers clipped to the one at `at`, or along with it, end. */
  const endOf = (list: readonly string[], at: number) => {
    let end = at + 1;
    while (clips.has(list[end])) end++;
    return end;
  };
  const was = lists.get(from)!;
  const at = was.indexOf(path);
  const going = inside ? [path] : was.slice(at, endOf(was, at));
  if (to.under !== null && going.includes(to.under)) return design;
  lists.set(from, was.filter((one) => !going.includes(one)));
  const list = lists.get(to.group)!;
  const under = to.under === null ? -1 : list.indexOf(to.under);
  if (to.under !== null && under < 0) return design;
  const index = under < 0 ? 0 : endOf(list, under);
  lists.set(to.group, [...list.slice(0, index), ...going, ...list.slice(index)]);
  if (!inside && from === to.group && lists.get(from)!.every((one, n) => one === was[n])) return design;
  return settled(arrangedAs({ ...design, added: takenOut(design.added, path) }, lists), shiftsOf(design));
}

const takenOut = (added: readonly PsdAdded[], path?: string) => added.map(({ inside, ...one }) => (inside && path !== undefined && one.path !== path ? { ...one, inside } : one));

/** `design` with its layers in the file's own order again, and what was added on top. */
export const unstacked = (design: PsdDesign): PsdDesign => settled({ ...design, added: takenOut(design.added), order: {} }, shiftsOf(design));

/** `design` without the added layer at `path`. */
export function withoutAdded(design: PsdDesign, path: string): PsdDesign {
  const without = <T>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).filter(([key]) => key !== path));
  const next = { ...design, pictures: without(design.pictures), shown: without(design.shown), moves: without(design.moves), added: design.added.filter((one) => one.path !== path) };
  return arrangedAs(next, listsOf(layersOf(next)));
}

/** The box right under the added picture at `path`, which it can be kept inside: a layer of the file's, smaller than the thumbnail. */
export function boxUnder(design: PsdDesign, path: string): PsdLayer | null {
  if (!design.added.some((one) => one.path === path && !one.text)) return null;
  let siblings: readonly PsdLayer[] = layersOf(design);
  eachLayer(siblings, (layer) => layer.children?.some((child) => child.path === path) && (siblings = layer.children));
  const base = siblings.slice(0, siblings.findIndex((one) => one.path === path)).findLast((one) => !one.clip);
  if (!base?.piece || (base.kind !== "pixels" && base.kind !== "picture") || !isShown(design, base)) return null;
  const box = shifted(shiftsOf(design).get(base.path)!, extentOf(design, base)!);
  return box.w * box.h < design.template.width * design.template.height * 0.9 ? base : null;
}

/** `design` with the added picture at `path` kept inside the box under it, made to fill it if it didn't. */
export function keptInside(design: PsdDesign, path: string): PsdDesign {
  const base = boxUnder(design, path);
  const one = design.added.find((other) => other.path === path);
  if (!base || !one) return design;
  const where = shiftsOf(design);
  const box = shifted(where.get(base.path)!, extentOf(design, base)!);
  const now = shifted(where.get(path)!, one.place);
  if (now.x > box.x || now.y > box.y || now.x + now.w < box.x + box.w || now.y + now.h < box.y + box.h) {
    const s = Math.max(box.w / one.place.w, box.h / one.place.h);
    where.set(path, { s, x: box.x + box.w / 2 - s * (one.place.x + one.place.w / 2), y: box.y + box.h / 2 - s * (one.place.y + one.place.h / 2) });
  }
  return settled({ ...design, added: design.added.map((other) => (other === one ? { ...one, inside: true } : other)) }, where);
}

/** How much of each pixel of a flat box is its fill rather than its border, 0 to 255; null when it isn't flat, or has no border. */
export function fillOf(pixels: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray | null {
  const middle = (Math.floor(h / 2) * w + Math.floor(w / 2)) * 4;
  if (pixels[middle + 3] < 250) return null;
  const off = (at: number) => [0, 1, 2].map((n) => pixels[at + n] - pixels[middle + n]);
  let [solid, flat, furthest] = [0, 0, 0];
  let border = [0, 0, 0];
  for (let at = 0; at < pixels.length; at += 4) {
    if (pixels[at + 3] < 250) continue;
    solid++;
    const by = off(at);
    const far = Math.hypot(...by);
    if (far < 12) flat++;
    if (far > furthest) [furthest, border] = [far, by];
  }
  if (furthest < 32 || flat < solid * 0.6) return null;
  const fill = new Uint8ClampedArray(w * h);
  for (let at = 0; at < pixels.length; at += 4) {
    const by = off(at);
    fill[at / 4] = pixels[at + 3] ? 255 * (1 - (by[0] * border[0] + by[1] * border[1] + by[2] * border[2]) / furthest ** 2) : 0;
  }
  return fill;
}

/** Placed pictures side by side in one group, which a video shows some of; `one` when the file shows just one. */
export type PsdSet = { name: string; items: PsdLayer[]; one: boolean };

/** Names Photoshop gives a layer itself, in its languages, such as "Calque 7" or "Layer 1 copy". */
const MADE_UP = /^(layer|calque|ebene|capa|livello|camada|laag|warstwa|vrstva|réteg|katman|слой|шар|レイヤー|图层|圖層|레이어)\s*\d/i;

/**
 * What changes per video: the words, and the placed pictures by group, top first as Photoshop lists them. Pictures
 * blended into what's under them, such as a texture set to Overlay, are part of the look and stay as they are.
 */
export function slotsOf(template: PsdTemplate): { words: PsdLayer[]; sets: PsdSet[] } {
  const words: PsdLayer[] = [];
  const sets: PsdSet[] = [];
  const visit = (layers: readonly PsdLayer[], group: string) => {
    const top = [...layers].reverse();
    const items = top.filter((layer) => layer.kind === "picture" && layer.blend === "source-over");
    const name = items.length === 1 && !MADE_UP.test(items[0].name) ? items[0].name : group;
    if (items.length) sets.push({ name, items, one: items.length > 1 && items.filter((layer) => !layer.hidden).length === 1 });
    for (const layer of top) {
      if (layer.kind === "text" && !layer.hidden) words.push(layer);
      if (layer.children) visit(layer.children, layer.name);
    }
  };
  visit(template.layers, template.name);
  return { words, sets };
}

const squash = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The person's own font that is `font` ("Mongoose-BoldItalic" is "Mongoose Bold Italic" too), if they've added it. */
export function ownFontFor(font: string, families: readonly string[]): string | null {
  const wanted = squash(font);
  return families.find((family) => squash(family) === wanted) ?? null;
}

/** Text layers whose words were changed and whose font isn't one of `families`, by font. */
export function fontsWanted(design: PsdDesign, families: readonly string[]): string[] {
  const wanted = new Set<string>();
  eachLayer(design.template.layers, (layer) => {
    if (layer.text && design.words[layer.path] !== undefined && design.words[layer.path] !== layer.text.value && !ownFontFor(layer.text.font, families)) wanted.add(layer.text.font);
  });
  return [...wanted];
}

/** "Mongoose-BoldItalic" as people read it: "Mongoose Bold Italic". */
export const fontLabel = (font: string) => font.replace(/[-_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");

/** A placed picture's replacement fitted into its place: whole, centred. */
export function fitted(place: Box, width: number, height: number): Box {
  const scale = Math.min(place.w / width, place.h / height);
  return { x: place.x + (place.w - width * scale) / 2, y: place.y + (place.h - height * scale) / 2, w: width * scale, h: height * scale };
}

export type PsdTools = {
  /** A picture by id, ready to draw on a canvas that is read back. */
  image(id: string): Promise<HTMLImageElement | null>;
  /** The page's family for a PostScript font name, or null to use the stand-in. */
  font(font: string): string | null;
  /** A condensed font on the page for words whose font isn't here. */
  standIn: string;
};

export type Surface = { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };
export type PsdPictures = { sheets: (HTMLImageElement | null)[]; own: Map<string, HTMLImageElement | null> };
/** One canvas of a layer, itself or a shadow of it, and how it goes onto what's under it. */
export type PsdPart = { canvas: HTMLCanvasElement; x: number; y: number; alpha: number; blend: GlobalCompositeOperation };

/** Every picture `design` is drawn from. */
export async function picturesOf(design: PsdDesign, tools: PsdTools): Promise<PsdPictures> {
  const wanted = new Set<string>();
  eachLayer(layersOf(design), (layer) => {
    if (isReplaceable(layer) && design.pictures[layer.path]) wanted.add(design.pictures[layer.path]);
  });
  const [sheets, own] = await Promise.all([
    Promise.all(design.template.sheets.map((sheet) => tools.image(sheet.id))),
    Promise.all([...wanted].map(async (id) => [id, await tools.image(id)] as const)).then((list) => new Map(list)),
  ]);
  return { sheets, own };
}

/** Draws `design` onto `canvas` at the template's size times `scale`. */
export async function drawPsd(canvas: HTMLCanvasElement, design: PsdDesign, tools: PsdTools, scale = 1): Promise<void> {
  const pictures = await picturesOf(design, tools);
  canvas.width = Math.round(design.template.width * scale);
  canvas.height = Math.round(design.template.height * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return;
  const { surface, stack } = painterOf(design, pictures, tools, scale, { x: 0, y: 0, w: canvas.width, h: canvas.height });
  const whole = surface();
  stack(whole.context, layersOf(design));
  context.drawImage(whole.canvas, 0, 0);
}

/**
 * Draws layers of `design` onto surfaces that hold `region` of the thumbnail, in pixels at `scale`. `shifts` can put
 * layers elsewhere than the design does; surfaces that are never read back are quicker without `readable`.
 */
export function painterOf(design: PsdDesign, { sheets, own: pictures }: PsdPictures, tools: PsdTools, scale: number, region: Box, shifts = shiftsOf(design), readable = true) {
  const { template } = design;
  const { x: left, y: top, w, h } = region;
  const shiftOf = (layer: PsdLayer) => shifts.get(layer.path) ?? STILL;
  const moveTo = (target: CanvasRenderingContext2D, layer: PsdLayer) => {
    const { s, x, y } = shiftOf(layer);
    if (s !== 1 || x || y) target.transform(s, 0, 0, s, x, y);
  };

  const surface = (): Surface => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext("2d", { willReadFrequently: readable })!;
    context.setTransform(scale, 0, 0, scale, -left, -top);
    return { canvas, context };
  };
  const put = (target: CanvasRenderingContext2D, piece: PsdPiece) => {
    const sheet = sheets[piece.sheet];
    if (sheet) target.drawImage(sheet, piece.sx, piece.sy, piece.w, piece.h, piece.x, piece.y, piece.w, piece.h);
  };
  const replaced = (layer: PsdLayer) => (isReplaceable(layer) && design.pictures[layer.path] ? (pictures.get(design.pictures[layer.path]) ?? null) : null);

  const words = (target: CanvasRenderingContext2D, text: PsdText, value: string, draw?: (line: string, y: number) => void) => {
    const colors = text.colors && wordColors(text.colors, value.split(/\s+/).filter(Boolean).length);
    /** A line whose words have their own colours, set word by word where the whole line would put them. */
    const colored = (line: string, y: number) => {
      const wide = target.measureText(line).width;
      const left = text.align === "center" ? -wide / 2 : text.align === "right" ? -wide : 0;
      target.textAlign = "left";
      for (const word of line.matchAll(/\S+/g)) {
        target.fillStyle = colors!.shift() ?? text.color;
        target.fillText(word[0], left + target.measureText(line.slice(0, word.index)).width, y);
      }
      target.textAlign = text.align;
    };
    draw ??= colors ? colored : (line, y) => target.fillText(line, 0, y);
    const own = tools.font(text.font);
    const family = own ?? tools.standIn;
    const shown = linesOf(text.capitals ? value.toUpperCase() : value);
    target.save();
    target.transform(...text.matrix);
    target.textAlign = text.align;
    target.fillStyle = text.color;
    let size = text.size;
    if (!own) {
      // A stand-in is set as wide as the designer's words came out, so it fills the same room.
      target.font = `${size}px "${family}"`;
      const was = Math.max(...linesOf(text.capitals ? text.value.toUpperCase() : text.value).map((line) => target.measureText(line).width));
      if (was > 0 && text.width > 0) size *= text.width / was;
      if (/italic|oblique/i.test(text.font)) target.transform(1, 0, -0.21, 1, 0, 0);
    }
    target.font = `${size}px "${family}"`;
    shown.forEach((line, index) => draw!(line, index * text.lineHeight * (size / text.size)));
    target.restore();
  };

  const content = (layer: PsdLayer, target: CanvasRenderingContext2D) => {
    if (layer.children) return stack(target, layer.children);
    target.save();
    moveTo(target, layer);
    const picture = replaced(layer);
    if (picture && layer.place) {
      const box = fitted(layer.place, picture.naturalWidth, picture.naturalHeight);
      target.drawImage(picture, box.x, box.y, box.w, box.h);
    } else if (layer.text && isSet(design, layer)) words(target, layer.text, design.words[layer.path] ?? layer.text.value);
    else if (layer.piece) put(target, layer.piece);
    target.restore();
  };

  /** The layer alone, with its overlay and mask, on a surface of its own. */
  const alone = (layer: PsdLayer, fill = (target: CanvasRenderingContext2D) => content(layer, target)): Surface => {
    const own = surface();
    fill(own.context);
    for (const gradient of layer.gradients ?? []) {
      const shape = gradient.blend === "source-over" ? null : surface();
      shape?.context.setTransform(1, 0, 0, 1, 0, 0);
      shape?.context.drawImage(own.canvas, 0, 0);
      own.context.save();
      moveTo(own.context, layer);
      own.context.globalCompositeOperation = shape ? gradient.blend : "source-atop";
      own.context.globalAlpha = gradient.opacity;
      own.context.fillStyle = paintOf(own.context, gradient);
      own.context.fillRect(-template.width, -template.height, template.width * 3, template.height * 3);
      if (shape) {
        own.context.setTransform(1, 0, 0, 1, 0, 0);
        own.context.globalAlpha = 1;
        own.context.globalCompositeOperation = "destination-in";
        own.context.drawImage(shape.canvas, 0, 0);
      }
      own.context.restore();
    }
    if (layer.fill) {
      own.context.save();
      own.context.globalCompositeOperation = "source-atop";
      own.context.globalAlpha = layer.fill.opacity;
      own.context.fillStyle = layer.fill.color;
      own.context.setTransform(1, 0, 0, 1, 0, 0);
      own.context.fillRect(0, 0, w, h);
      own.context.restore();
    }
    if (layer.mask && keepsMask(design, layer)) {
      const mask = maskOf(layer.mask, shiftOf(layer));
      own.context.save();
      own.context.setTransform(1, 0, 0, 1, 0, 0);
      own.context.globalCompositeOperation = "destination-in";
      own.context.drawImage(mask, 0, 0);
      own.context.restore();
    }
    return own;
  };
  // A layer's mask moves with it, as Photoshop links them.
  const masks = new Map<string, HTMLCanvasElement>();
  const maskOf = (mask: PsdPiece & { outside: number }, shift: Shift) => {
    const key = JSON.stringify([mask, shift]);
    let found = masks.get(key);
    if (!found) {
      const { canvas, context } = surface();
      context.fillStyle = `rgb(${mask.outside} ${mask.outside} ${mask.outside})`;
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.fillRect(0, 0, w, h);
      context.restore();
      context.transform(shift.s, 0, 0, shift.s, shift.x, shift.y);
      context.clearRect(mask.x, mask.y, mask.w, mask.h);
      put(context, mask);
      context.setTransform(1, 0, 0, 1, 0, 0);
      const pixels = context.getImageData(0, 0, w, h);
      for (let at = 0; at < pixels.data.length; at += 4) pixels.data[at + 3] = pixels.data[at];
      context.putImageData(pixels, 0, 0);
      masks.set(key, (found = canvas));
    }
    return found;
  };

  /** The fill of the box `layer` as a mask over its piece, when it has a border of another colour. */
  const fillMaskOf = (layer: PsdLayer): HTMLCanvasElement | null => {
    const sheet = layer.piece && !replaced(layer) ? sheets[layer.piece.sheet] : null;
    if (!sheet || !layer.piece) return null;
    const { sx, sy, w, h } = layer.piece;
    const key = [sheet.src, sx, sy, w, h].join();
    let mask = fills.get(key);
    if (mask === undefined) {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [w, h];
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(sheet, sx, sy, w, h, 0, 0, w, h);
      const pixels = context.getImageData(0, 0, w, h);
      const fill = fillOf(pixels.data, w, h);
      fill?.forEach((level, at) => (pixels.data[at * 4 + 3] = level));
      context.putImageData(pixels, 0, 0);
      fills.set(key, (mask = fill && canvas));
    }
    return mask;
  };

  /** Puts what's on `target` through the adjustment layer `layer`, within `cut`, in pixels. */
  const adjust = (target: CanvasRenderingContext2D, layer: PsdLayer, cut: Box = { x: 0, y: 0, w, h }) => {
    const table = lookupOf(layer);
    if (!table) return;
    const pixels = target.getImageData(cut.x, cut.y, cut.w, cut.h);
    const mask = layer.mask && maskOf(layer.mask, shiftOf(layer)).getContext("2d")!.getImageData(cut.x, cut.y, cut.w, cut.h);
    lookUp(pixels.data, table, layer.opacity, mask?.data);
    target.putImageData(pixels, cut.x, cut.y);
  };

  /** Where `layer` goes on past what's drawn of it, in pixels: at the thumbnail's edges, where its picture was cut, and at the surface's. */
  const cutOff = (layer: PsdLayer): Partial<Record<Side, number>> => {
    const extent = extentOf(design, layer);
    if (!extent) return {};
    const box = shifted(shiftOf(layer), extent);
    const piece = replaced(layer) ? null : layer.piece;
    const at = { top: box.y * scale - top, left: box.x * scale - left, bottom: (box.y + box.h) * scale - top, right: (box.x + box.w) * scale - left };
    return {
      ...((at.top < 0 || piece?.y === 0) && { top: Math.max(0, at.top) }),
      ...((at.left < 0 || piece?.x === 0) && { left: Math.max(0, at.left) }),
      ...((at.bottom > h || (piece && piece.y + piece.h === template.height)) && { bottom: Math.min(h, at.bottom) }),
      ...((at.right > w || (piece && piece.x + piece.w === template.width)) && { right: Math.min(w, at.right) }),
    };
  };

  /** `layer` with `clipped` clipped to it, bottom first: its shadows, then itself. */
  const partsOf = (layer: PsdLayer, clipped: readonly PsdLayer[], fill?: (target: CanvasRenderingContext2D) => void): PsdPart[] => {
    const base = alone(layer, fill);
    if (layer.rim) lightRim(base, layer.rim, scale * shiftOf(layer).s, cutOff(layer));
    for (const over of clipped) {
      if (over.kind === "lookup") {
        adjust(base.context, over);
        continue;
      }
      const top = alone(over);
      const fill = over.inside || layer.framed ? fillMaskOf(layer) : null;
      if (fill) {
        top.context.save();
        moveTo(top.context, layer);
        top.context.globalCompositeOperation = "destination-in";
        top.context.drawImage(fill, layer.piece!.x, layer.piece!.y);
        top.context.restore();
      }
      const mixed = surface();
      mixed.context.setTransform(1, 0, 0, 1, 0, 0);
      mixed.context.drawImage(base.canvas, 0, 0);
      mixed.context.globalAlpha = over.opacity;
      mixed.context.globalCompositeOperation = over.blend === "source-over" ? "source-atop" : over.blend;
      mixed.context.drawImage(top.canvas, 0, 0);
      mixed.context.globalAlpha = 1;
      mixed.context.globalCompositeOperation = "destination-in";
      mixed.context.drawImage(base.canvas, 0, 0);
      base.context.save();
      base.context.setTransform(1, 0, 0, 1, 0, 0);
      base.context.clearRect(0, 0, w, h);
      base.context.drawImage(mixed.canvas, 0, 0);
      base.context.restore();
    }
    const shadows = (layer.shadows ?? []).flatMap((shadow): PsdPart[] => {
      const size = shadow.grows ? scale * shiftOf(layer).s : scale;
      const cut = cast(base.canvas, shadow, size);
      return cut ? [{ canvas: cut.canvas, x: cut.x + shadow.x * size, y: cut.y + shadow.y * size, alpha: layer.opacity * shadow.opacity, blend: shadow.blend }] : [];
    });
    return [...shadows, { canvas: base.canvas, x: 0, y: 0, alpha: layer.opacity, blend: layer.blend }];
  };

  /** Where `layer` leaves any ink on the thumbnail, in thumbnail pixels: re-set words as they come out, and shadows too. */
  function drawnBox(layer: PsdLayer): Box | null {
    let box: Box | null = null;
    if (layer.children) box = around(layer.children.flatMap((child) => (child.clip || !isShown(design, child) ? [] : (drawnBox(child) ?? []))));
    else if (layer.text && isSet(design, layer)) {
      const { context } = surface();
      const boxes: Box[] = [];
      context.setTransform(1, 0, 0, 1, 0, 0);
      moveTo(context, layer);
      words(context, layer.text, design.words[layer.path] ?? layer.text.value, (line, y) => {
        const ink = context.measureText(line);
        const matrix = context.getTransform();
        const corners = [-ink.actualBoundingBoxLeft, ink.actualBoundingBoxRight].flatMap((x) => [y - ink.actualBoundingBoxAscent, y + ink.actualBoundingBoxDescent].map((down) => matrix.transformPoint({ x, y: down })));
        const [x0, y0] = [Math.min(...corners.map((one) => one.x)), Math.min(...corners.map((one) => one.y))];
        boxes.push({ x: x0, y: y0, w: Math.max(...corners.map((one) => one.x)) - x0, h: Math.max(...corners.map((one) => one.y)) - y0 });
      });
      box = around(boxes);
    } else {
      const extent = extentOf(design, layer);
      box = extent && shifted(shiftOf(layer), extent);
    }
    const reach = Math.max(0, ...(layer.shadows ?? []).map((one) => {
        const size = one.grows ? shiftOf(layer).s : 1;
        return reachOf(one, size) + Math.max(Math.abs(one.x), Math.abs(one.y)) * size;
      }));
    return box && { x: box.x - reach, y: box.y - reach, w: box.w + reach * 2, h: box.h + reach * 2 };
  }

  function stack(target: CanvasRenderingContext2D, layers: readonly PsdLayer[]) {
    layers.forEach((layer, index) => {
      if (layer.clip || !isShown(design, layer)) return;
      if (layer.kind === "lookup") {
        adjust(target, layer);
        return;
      }
      const clipped: PsdLayer[] = [];
      for (let next = index + 1; next < layers.length && layers[next].clip; next++) if (isShown(design, layers[next])) clipped.push(layers[next]);
      target.save();
      target.globalAlpha = layer.opacity;
      target.globalCompositeOperation = layer.blend;
      if (!layer.children && !layer.fill && !layer.gradients && !layer.shadows && !layer.rim && !layer.mask && !clipped.length && !replaced(layer) && !isSet(design, layer)) {
        moveTo(target, layer);
        if (layer.piece) put(target, layer.piece);
        target.restore();
        return;
      }
      target.setTransform(1, 0, 0, 1, 0, 0);
      for (const part of partsOf(layer, clipped)) {
        target.globalAlpha = part.alpha;
        target.globalCompositeOperation = part.blend;
        target.drawImage(part.canvas, part.x, part.y);
      }
      target.restore();
    });
  }

  return { surface, stack, partsOf, adjust, inkOf: drawnBox };
}

/** A canvas blur per pixel of Photoshop's, which falls off faster: measured against Photoshop's own render. */
const BLUR = 0.8;

/** Where `shape` has any ink, found on a copy an eighth its size and rounded out to cover it. */
function inkOf(shape: HTMLCanvasElement): Box | null {
  const by = 8;
  const small = document.createElement("canvas");
  [small.width, small.height] = [Math.ceil(shape.width / by), Math.ceil(shape.height / by)];
  const paint = small.getContext("2d", { willReadFrequently: true })!;
  paint.drawImage(shape, 0, 0, small.width, small.height);
  const data = paint.getImageData(0, 0, small.width, small.height).data;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
  for (let y = 0; y < small.height; y++)
    for (let x = 0; x < small.width; x++)
      if (data[(y * small.width + x) * 4 + 3]) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  return x1 < 0 ? null : { x: (x0 - 1) * by, y: (y0 - 1) * by, w: (x1 - x0 + 3) * by, h: (y1 - y0 + 3) * by };
}

/** How far `shadow` runs past its shape: a canvas blur fades out within about one and a half times its size. */
const reachOf = (shadow: PsdShadow, scale: number) => Math.ceil(((shadow.spread ?? 0) + shadow.blur * BLUR * 1.5) * scale + 2);

/** `shape`'s shadow or glow, thickened by its spread, blurred and coloured, cut to where it lands, and where that is. */
function cast(shape: HTMLCanvasElement, shadow: PsdShadow, scale: number): { canvas: HTMLCanvasElement; x: number; y: number } | null {
  const ink = inkOf(shape);
  if (!ink) return null;
  const spread = (shadow.spread ?? 0) * scale;
  const blur = shadow.blur * scale * BLUR;
  const reach = reachOf(shadow, scale);
  const x = Math.max(0, ink.x - reach);
  const y = Math.max(0, ink.y - reach);
  const w = Math.min(shape.width, ink.x + ink.w + reach) - x;
  const h = Math.min(shape.height, ink.y + ink.h + reach) - y;
  if (w <= 0 || h <= 0) return null;
  const grown = document.createElement("canvas");
  [grown.width, grown.height] = [w, h];
  const thick = grown.getContext("2d")!;
  // Copies round two circles, so thin parts thicken evenly.
  for (const around of spread >= 0.5 ? [spread, spread / 2] : []) {
    const count = Math.min(48, Math.max(8, Math.ceil(around * 2 * Math.PI)));
    for (let step = 0; step < count; step++) thick.drawImage(shape, Math.cos((step / count) * 2 * Math.PI) * around - x, Math.sin((step / count) * 2 * Math.PI) * around - y);
  }
  thick.drawImage(shape, -x, -y);
  const out = document.createElement("canvas");
  [out.width, out.height] = [w, h];
  const paint = out.getContext("2d", { willReadFrequently: !!shadow.range && shadow.range < 1 })!;
  // Only the shadow lands: the shape is drawn out of sight and its shadow offset back. Safari's canvas has no `filter`.
  const away = 2 * (w + h);
  paint.shadowColor = "#000";
  paint.shadowBlur = blur;
  paint.shadowOffsetX = away;
  paint.drawImage(grown, -away, 0);
  paint.shadowColor = "transparent";
  const range = shadow.range ?? 1;
  if (range < 1) {
    const pixels = paint.getImageData(0, 0, w, h);
    for (let at = 3; at < pixels.data.length; at += 4) pixels.data[at] = Math.min(255, pixels.data[at] / range);
    paint.putImageData(pixels, 0, 0);
  }
  paint.globalCompositeOperation = "source-in";
  paint.fillStyle = shadow.color;
  paint.fillRect(0, 0, w, h);
  return { canvas: out, x, y };
}

type Side = "top" | "left" | "bottom" | "right";
/** Lights the edges of a shape that face `rim`'s light, but not the sides in `open`, where the shape goes on unseen. */
function lightRim({ canvas, context }: Surface, rim: PsdRim, scale: number, open: Partial<Record<Side, number>>): void {
  const made = () => {
    const one = document.createElement("canvas");
    [one.width, one.height] = [canvas.width, canvas.height];
    return { canvas: one, context: one.getContext("2d")! };
  };
  const size = rim.size * scale;
  const light = made();
  light.context.fillStyle = rim.color;
  light.context.fillRect(0, 0, canvas.width, canvas.height);
  light.context.globalCompositeOperation = "destination-out";
  const [dx, dy] = [rim.x * size, rim.y * size];
  light.context.drawImage(canvas, dx, dy);
  const [w, h] = [canvas.width, canvas.height];
  const [down, along] = [Math.ceil(Math.abs(dy)), Math.ceil(Math.abs(dx))];
  if (dy > 0.5 && open.top !== undefined) light.context.drawImage(canvas, 0, Math.ceil(open.top), w, 1, 0, open.top, w, down);
  if (dy < -0.5 && open.bottom !== undefined) light.context.drawImage(canvas, 0, Math.floor(open.bottom) - 1, w, 1, 0, open.bottom - down, w, down);
  if (dx > 0.5 && open.left !== undefined) light.context.drawImage(canvas, Math.ceil(open.left), 0, 1, h, open.left, 0, along, h);
  if (dx < -0.5 && open.right !== undefined) light.context.drawImage(canvas, Math.floor(open.right) - 1, 0, 1, h, open.right - along, 0, along, h);
  light.context.globalCompositeOperation = "destination-in";
  light.context.drawImage(canvas, 0, 0);
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  const shape = made();
  shape.context.drawImage(canvas, 0, 0);
  context.globalAlpha = rim.opacity;
  context.globalCompositeOperation = rim.blend;
  context.drawImage(light.canvas, 0, 0);
  context.globalAlpha = 1;
  context.globalCompositeOperation = "destination-in";
  context.drawImage(shape.canvas, 0, 0);
  context.restore();
}

function paintOf(context: CanvasRenderingContext2D, gradient: PsdGradient): CanvasGradient {
  const paint = context.createLinearGradient(...gradient.from, ...gradient.to);
  if (!gradient.reflected) for (const [at, color] of gradient.stops) paint.addColorStop(at, color);
  else {
    for (const [at, color] of [...gradient.stops].reverse()) paint.addColorStop(0.5 - at / 2, color);
    for (const [at, color] of gradient.stops) paint.addColorStop(0.5 + at / 2, color);
  }
  return paint;
}

const fills = new Map<string, HTMLCanvasElement | null>();

// Sampling a look takes longer than using it, and a drag redraws the same template many times over.
const tables = new Map<string, Float32Array | null>();
export function lookupOf(layer: PsdLayer): Float32Array | null {
  const key = layer.lookup ?? (layer.adjust && JSON.stringify(layer.adjust));
  if (!key) return null;
  let table = tables.get(key);
  if (table === undefined) {
    const link = layer.adjust ? adjusterOf(layer.adjust) : deviceLink(Uint8Array.from(atob(key), (one) => one.charCodeAt(0)));
    tables.set(key, (table = link && lookupTable(link)));
  }
  return table;
}

/** The designer's word colours spread over `count` words, the first and last word keeping theirs. */
export const wordColors = (colors: readonly string[], count: number): string[] => Array.from({ length: count }, (_, at) => colors[count > 1 ? Math.round((at * (colors.length - 1)) / (count - 1)) : 0]);

const linesOf = (value: string) => value.split(/\r\n|\r|\n/);

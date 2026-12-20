/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A thumbnail template from a Photoshop file: its layers, scaled to the thumbnail and packed onto a few pictures
// ("sheets"), redrawn the way Photoshop composites them. Per video, words change, placed pictures are replaced, and
// layers are shown or hidden; everything else stays as the designer made it.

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
  capitals: boolean;
  lineHeight: number;
  /** How wide the designer's widest line came out, in the text's own space. */
  width: number;
};
export type PsdKind = "group" | "pixels" | "picture" | "text" | "lookup";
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
  piece?: PsdPiece;
  /** Grey levels of the mask; `outside` is the level beyond it, 0 to 255. */
  mask?: PsdPiece & { outside: number };
  /** Photoshop's Color Overlay. */
  fill?: { color: string; opacity: number };
  /** Where a placed picture sits, unclipped: a replacement is fitted into it. */
  place?: Box;
  /** The placed picture is a cut-out, so a replacement has its background removed too. */
  cutout?: boolean;
  text?: PsdText;
  /** A Color Lookup's ICC device link, base64. */
  lookup?: string;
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
/** A video's thumbnail from a template: the changes it makes, by layer path. */
export type PsdDesign = {
  version: "psd";
  template: PsdTemplate;
  shown: Record<string, boolean>;
  /** Picture ids standing in for placed pictures. */
  pictures: Record<string, string>;
  words: Record<string, string>;
  moves: Record<string, PsdMove>;
};
/** A design as a channel keeps it: its template by id, since the channel keeps its templates once. */
export type PsdSaved = Omit<PsdDesign, "template"> & { template: string };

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
  return {
    version: "psd",
    template,
    shown: record(saved.shown, (one): one is boolean => typeof one === "boolean"),
    pictures: record(saved.pictures, (one): one is string => typeof one === "string" && !!one),
    words: record(saved.words, (one): one is string => typeof one === "string"),
    moves: record(saved.moves, (one): one is PsdMove => Array.isArray(one) && one.length === 3 && one.every(Number.isFinite) && one[2] > 0),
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
  const keep = <T>(changes: Record<string, T> | undefined, kind?: PsdKind) =>
    Object.fromEntries(Object.entries(changes ?? {}).filter(([path]) => kinds.has(path) && (!kind || kinds.get(path) === kind)));
  return { version: "psd", template, shown: keep(from?.shown), pictures: keep(from?.pictures, "picture"), words: keep(from?.words, "text"), moves: {} };
}

export const isShown = (design: PsdDesign, layer: PsdLayer) => design.shown[layer.path] ?? !layer.hidden;

/** Where a layer is drawn from where the file has it: `s` times bigger, then moved by `x`, `y`. Layers never turn. */
export type Shift = { s: number; x: number; y: number };
const STILL: Shift = { s: 1, x: 0, y: 0 };
const within = (outer: Shift, inner: Shift): Shift => ({ s: outer.s * inner.s, x: outer.s * inner.x + outer.x, y: outer.s * inner.y + outer.y });
export const shifted = (shift: Shift, box: Box): Box => ({ x: box.x * shift.s + shift.x, y: box.y * shift.s + shift.y, w: box.w * shift.s, h: box.h * shift.s });
export const unshifted = (shift: Shift, x: number, y: number) => ({ x: (x - shift.x) / shift.s, y: (y - shift.y) / shift.s });

/** What a layer covers as the file has it, its children's own moves included; null when it draws nothing of its own. */
export function extentOf(design: PsdDesign, layer: PsdLayer): Box | null {
  if (layer.children) {
    const boxes = layer.children.flatMap((child) => {
      const box = child.clip ? null : extentOf(design, child);
      return box ? [shifted(ownShift(design, child), box)] : [];
    });
    if (!boxes.length) return null;
    const x = Math.min(...boxes.map((box) => box.x));
    const y = Math.min(...boxes.map((box) => box.y));
    return { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y };
  }
  if (layer.kind === "picture" && design.pictures[layer.path] && layer.place) return layer.place;
  return layer.piece ? { x: layer.piece.x, y: layer.piece.y, w: layer.piece.w, h: layer.piece.h } : null;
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
  visit(design.template.layers, STILL);
  return shifts;
}

/**
 * The part of the thumbnail that can look different between two set-ups of one template that differ only in where
 * things sit; null when the whole of it has to be drawn again. Re-set words can run past where the file had them.
 */
export function movedArea(before: PsdDesign, after: PsdDesign): Box | null {
  if (before.template.id !== after.template.id || JSON.stringify([before.shown, before.pictures, before.words]) !== JSON.stringify([after.shown, after.pictures, after.words])) return null;
  const paths = [...new Set([...Object.keys(before.moves), ...Object.keys(after.moves)])].filter((path) => JSON.stringify(before.moves[path]) !== JSON.stringify(after.moves[path]));
  const found = new Map<string, PsdLayer>();
  eachLayer(after.template.layers, (layer) => found.set(layer.path, layer));
  const boxes: Box[] = [];
  for (const path of paths) {
    const layer = found.get(path);
    if (!layer || layer.clip) return null;
    let plain = true;
    eachLayer([layer], (one) => (plain &&= one.kind !== "lookup" && !(one.text && after.words[one.path] !== undefined && after.words[one.path] !== one.text.value)));
    if (!plain) return null;
    for (const design of [before, after]) {
      const box = extentOf(design, layer);
      if (box) boxes.push(shifted(shiftsOf(design).get(path) ?? STILL, box));
    }
  }
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y };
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

type Surface = { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };

/** Draws `design` onto `canvas` at the template's size times `scale`; with `area` (see movedArea), only that part of what's on it already. */
export async function drawPsd(canvas: HTMLCanvasElement, design: PsdDesign, tools: PsdTools, scale = 1, area: Box | null = null): Promise<void> {
  const { template } = design;
  const width = Math.round(template.width * scale);
  const height = Math.round(template.height * scale);
  // Whole pixels, one over on each side for the edges smoothing reaches.
  const left = area ? Math.max(0, Math.floor(area.x * scale) - 1) : 0;
  const top = area ? Math.max(0, Math.floor(area.y * scale) - 1) : 0;
  const right = area ? Math.min(width, Math.ceil((area.x + area.w) * scale) + 1) : width;
  const bottom = area ? Math.min(height, Math.ceil((area.y + area.h) * scale) + 1) : height;
  const [w, h] = [right - left, bottom - top];
  if (w <= 0 || h <= 0) return;
  const wanted = new Set<string>();
  eachLayer(template.layers, (layer) => {
    if (layer.kind === "picture" && design.pictures[layer.path]) wanted.add(design.pictures[layer.path]);
  });
  const [sheets, pictures] = await Promise.all([
    Promise.all(template.sheets.map((sheet) => tools.image(sheet.id))),
    Promise.all([...wanted].map(async (id) => [id, await tools.image(id)] as const)).then((list) => new Map(list)),
  ]);
  if (!area) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return;
  const shifts = shiftsOf(design);
  const shiftOf = (layer: PsdLayer) => shifts.get(layer.path) ?? STILL;
  const moveTo = (target: CanvasRenderingContext2D, layer: PsdLayer) => {
    const { s, x, y } = shiftOf(layer);
    if (s !== 1 || x || y) target.transform(s, 0, 0, s, x, y);
  };

  const surface = (): Surface => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.setTransform(scale, 0, 0, scale, -left, -top);
    return { canvas, context };
  };
  const put = (target: CanvasRenderingContext2D, piece: PsdPiece) => {
    const sheet = sheets[piece.sheet];
    if (sheet) target.drawImage(sheet, piece.sx, piece.sy, piece.w, piece.h, piece.x, piece.y, piece.w, piece.h);
  };
  const changedText = (layer: PsdLayer) => !!layer.text && design.words[layer.path] !== undefined && design.words[layer.path] !== layer.text.value;
  const replaced = (layer: PsdLayer) => (layer.kind === "picture" && design.pictures[layer.path] ? (pictures.get(design.pictures[layer.path]) ?? null) : null);

  const words = (target: CanvasRenderingContext2D, text: PsdText, value: string) => {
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
    shown.forEach((line, index) => target.fillText(line, 0, index * text.lineHeight * (size / text.size)));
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
    } else if (layer.text && changedText(layer)) words(target, layer.text, design.words[layer.path]);
    else if (layer.piece) put(target, layer.piece);
    target.restore();
  };

  /** The layer alone, with its overlay and mask, on a surface of its own. */
  const alone = (layer: PsdLayer): Surface => {
    const own = surface();
    content(layer, own.context);
    if (layer.fill) {
      own.context.save();
      own.context.globalCompositeOperation = "source-atop";
      own.context.globalAlpha = layer.fill.opacity;
      own.context.fillStyle = layer.fill.color;
      own.context.fillRect(0, 0, template.width, template.height);
      own.context.restore();
    }
    if (layer.mask) {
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
      context.fillRect(0, 0, template.width, template.height);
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

  function stack(target: CanvasRenderingContext2D, layers: readonly PsdLayer[]) {
    layers.forEach((layer, index) => {
      if (layer.clip || !isShown(design, layer)) return;
      if (layer.kind === "lookup") {
        const table = lookupOf(layer);
        if (!table) return;
        const pixels = target.getImageData(0, 0, w, h);
        lookUp(pixels.data, table, layer.opacity);
        target.putImageData(pixels, 0, 0);
        return;
      }
      const clipped: PsdLayer[] = [];
      for (let next = index + 1; next < layers.length && layers[next].clip; next++) if (isShown(design, layers[next])) clipped.push(layers[next]);
      target.save();
      target.globalAlpha = layer.opacity;
      target.globalCompositeOperation = layer.blend;
      if (!layer.children && !layer.fill && !layer.mask && !clipped.length && !replaced(layer) && !changedText(layer)) {
        moveTo(target, layer);
        if (layer.piece) put(target, layer.piece);
        target.restore();
        return;
      }
      const base = alone(layer);
      for (const over of clipped) {
        const top = alone(over);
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
      target.setTransform(1, 0, 0, 1, 0, 0);
      target.drawImage(base.canvas, 0, 0);
      target.restore();
    });
  }

  const whole = surface();
  stack(whole.context, template.layers);
  context.clearRect(left, top, w, h);
  context.drawImage(whole.canvas, left, top);
}

// Sampling a look takes longer than using it, and a drag redraws the same template many times over.
const tables = new Map<string, Float32Array | null>();
function lookupOf(layer: PsdLayer): Float32Array | null {
  if (!layer.lookup) return null;
  let table = tables.get(layer.lookup);
  if (table === undefined) {
    const link = deviceLink(Uint8Array.from(atob(layer.lookup), (one) => one.charCodeAt(0)));
    tables.set(layer.lookup, (table = link && lookupTable(link)));
  }
  return table;
}

const linesOf = (value: string) => value.split(/\r\n|\r|\n/);

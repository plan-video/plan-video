/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Reads a Photoshop file on this device into a PsdTemplate. Only the layers go up, scaled to the thumbnail and
// packed onto a few sheets: a designer's file is mostly the full-size originals inside its smart objects, which a
// thumbnail never needs, so those are skipped unread.

import type { BlendMode, Color, Layer, Psd } from "ag-psd";

import { msg, t } from "@/lib/i18n";
import type { Box, PsdKind, PsdLayer, PsdPiece, PsdTemplate } from "@/lib/psd-template";

const SHEET = 2048;
/** What the picture route takes. */
const MOST_SHEET_BYTES = 8 * 1024 ** 2;
/** Room around each piece so smoothing never reaches its neighbour. */
const GAP = 2;

const BLENDS: Partial<Record<BlendMode, GlobalCompositeOperation>> = {
  "pass through": "source-over",
  normal: "source-over",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  darken: "darken",
  lighten: "lighten",
  "color dodge": "color-dodge",
  "color burn": "color-burn",
  "hard light": "hard-light",
  "soft light": "soft-light",
  difference: "difference",
  exclusion: "exclusion",
  hue: "hue",
  saturation: "saturation",
  color: "color",
  luminosity: "luminosity",
  "linear dodge": "lighter",
};
/** Effects not drawn yet, by their English names, which the note translates. */
const EFFECTS: Record<string, string> = {
  dropShadow: msg("Drop shadow"),
  innerShadow: msg("Inner shadow"),
  outerGlow: msg("Outer glow"),
  innerGlow: msg("Inner glow"),
  bevel: msg("Bevel"),
  satin: msg("Satin"),
  stroke: msg("Stroke"),
  gradientOverlay: msg("Gradient overlay"),
  patternOverlay: msg("Pattern overlay"),
};

const hex = (value: number) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0");
function cssOf(color: Color | undefined): string | null {
  if (color && "r" in color) return `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`;
  if (color && "fr" in color) return `#${hex(color.fr * 255)}${hex(color.fg * 255)}${hex(color.fb * 255)}`;
  return null;
}

type Pending = { source: HTMLCanvasElement; sx: number; sy: number; sw: number; sh: number; piece: PsdPiece };

/** Reads `file` and puts its layers up with `upload`, which returns each sheet's picture id. */
export async function importPsd(file: File, upload: (sheet: Blob) => Promise<string>): Promise<PsdTemplate> {
  const { readPsd } = await import("ag-psd");
  let psd: Psd;
  try {
    psd = readPsd(await file.arrayBuffer(), { skipLinkedFilesData: true, skipThumbnail: true, skipCompositeImageData: true });
  } catch {
    throw new Error(t("That file isn't a Photoshop file we can read. Save it as a .psd and try again."));
  }
  if (psd.colorMode !== undefined && psd.colorMode !== 3) throw new Error(t("That PSD isn't in RGB. In Photoshop, pick Image › Mode › RGB Color, save it and try again."));
  const template = templateOf(psd, file.name);
  const sheets = packed(template.pending);
  if (!template.layers.length || !sheets.length) throw new Error(t("That PSD has no layers to make a template from."));
  const uploaded: PsdTemplate["sheets"] = [];
  for (const sheet of sheets) uploaded.push({ id: await upload(await sheetBlob(sheet)), w: sheet.width, h: sheet.height });
  return { id: crypto.randomUUID(), name: template.name, width: template.width, height: template.height, sheets: uploaded, layers: template.layers, missing: template.missing };
}

/** The template's layers in thumbnail space (1280 × 720, the file centred and covering it), still to be packed. */
export function templateOf(psd: Psd, fileName: string, width = 1280, height = 720) {
  const scale = Math.max(width / psd.width, height / psd.height);
  const left = (width - psd.width * scale) / 2;
  const top = (height - psd.height * scale) / 2;
  const pending: Pending[] = [];
  const missing = new Map<string, PsdTemplate["missing"][number]>();
  const miss = (what: string, layer: string) => missing.set(`${what}\u0000${layer}`, { what, layer });
  const taken = new Set<string>();

  /** `canvas`, drawn at `x`, `y` in the file, as a piece of the thumbnail; nothing when none of it is on it. */
  const pieceOf = (canvas: HTMLCanvasElement | undefined, x: number, y: number): PsdPiece | undefined => {
    if (!canvas?.width || !canvas.height) return;
    const x0 = Math.max(0, left + x * scale);
    const y0 = Math.max(0, top + y * scale);
    const x1 = Math.min(width, left + (x + canvas.width) * scale);
    const y1 = Math.min(height, top + (y + canvas.height) * scale);
    if (x1 - x0 < 0.5 || y1 - y0 < 0.5) return;
    const piece: PsdPiece = { sheet: 0, sx: 0, sy: 0, x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1) - Math.floor(x0), h: Math.ceil(y1) - Math.floor(y0) };
    const sx = (piece.x - left) / scale - x;
    const sy = (piece.y - top) / scale - y;
    pending.push({ source: canvas, sx, sy, sw: piece.w / scale, sh: piece.h / scale, piece });
    return piece;
  };

  const layerOf = (layer: Layer, parent: string): PsdLayer | null => {
    const name = layer.name?.trim() || t("Layer");
    let path = parent ? `${parent} / ${name}` : name;
    for (let n = 2; taken.has(path); n++) path = `${parent ? `${parent} / ` : ""}${name} (${n})`;
    taken.add(path);
    const blend = BLENDS[layer.blendMode ?? "normal"];
    if (!blend) miss(layer.blendMode ?? "", name);
    const fills = layer.effects && !layer.effects.disabled ? layer.effects : undefined;
    for (const [key, label] of Object.entries(EFFECTS)) {
      const found = fills?.[key as keyof typeof fills];
      if ([found].flat().some((one) => one && typeof one === "object" && "enabled" in one && one.enabled)) miss(label, name);
    }
    const solid = fills?.solidFill?.find((one) => one.enabled);
    const fillColor = solid ? cssOf(solid.color) : null;
    let kind: PsdKind = layer.children ? "group" : layer.text ? "text" : layer.placedLayer ? "picture" : "pixels";
    const lookup = layer.adjustment?.type === "color lookup" && layer.adjustment.profile ? layer.adjustment.profile : null;
    if (layer.adjustment) {
      if (!lookup) {
        miss(layer.adjustment.type, name);
        return null;
      }
      kind = "lookup";
    }
    const out: PsdLayer = {
      path,
      name,
      kind,
      hidden: !!layer.hidden,
      opacity: Math.round((layer.opacity ?? 1) * (layer.fillOpacity ?? 1) * 1000) / 1000,
      blend: blend ?? "source-over",
      clip: !!layer.clipping,
    };
    if (lookup) out.lookup = btoa(Array.from(lookup, (byte) => String.fromCharCode(byte)).join(""));
    if (fillColor && solid) out.fill = { color: fillColor, opacity: solid.opacity ?? 1 };
    const mask = layer.mask;
    if (mask?.canvas && !mask.disabled) {
      const piece = pieceOf(mask.canvas, mask.left ?? 0, mask.top ?? 0);
      if (piece) out.mask = { ...piece, outside: mask.defaultColor ?? 0 };
    }
    if (layer.children) {
      out.children = layer.children.map((child) => layerOf(child, path)).filter((child): child is PsdLayer => !!child);
      return out;
    }
    if (kind !== "lookup") out.piece = pieceOf(layer.canvas, layer.left ?? 0, layer.top ?? 0);
    const corners = layer.placedLayer?.transform;
    if (corners?.length === 8) {
      const xs = [corners[0], corners[2], corners[4], corners[6]].map((x) => left + x * scale);
      const ys = [corners[1], corners[3], corners[5], corners[7]].map((y) => top + y * scale);
      out.place = boxAround(xs, ys);
      if (layer.canvas && seeThrough(layer.canvas)) out.cutout = true;
    }
    const text = layer.text;
    const style = text?.style;
    const matrix = text?.transform;
    if (text && style && matrix?.length === 6) {
      const [a, b, c, d, e, f] = matrix;
      const size = style.fontSize ?? 12;
      const justified = text.paragraphStyle?.justification ?? "left";
      const ownScale = Math.hypot(a, b) || 1;
      out.text = {
        value: text.text,
        font: style.font?.name ?? "",
        size,
        matrix: [a * scale, b * scale, c * scale, d * scale, left + e * scale, top + f * scale].map((value) => Math.round(value * 10_000) / 10_000) as [number, number, number, number, number, number],
        align: justified.endsWith("center") ? "center" : justified.endsWith("right") ? "right" : "left",
        color: cssOf(style.fillColor) ?? "#ffffff",
        capitals: style.fontCaps === 2,
        lineHeight: style.autoLeading === false && style.leading ? style.leading : size * 1.2,
        width: round(((layer.right ?? 0) - (layer.left ?? 0)) / ownScale),
      };
    }
    return out;
  };

  const layers = (psd.children ?? []).map((layer) => layerOf(layer, "")).filter((layer): layer is PsdLayer => !!layer);
  return { name: fileName.replace(/\.(psd|psb)$/i, "").trim().slice(0, 60) || t("Template"), width, height, layers, pending, missing: [...missing.values()] };
}

/** Whether a fair share of `canvas` is see-through, as a cut-out's background is. */
function seeThrough(canvas: HTMLCanvasElement): boolean {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  let clear = 0;
  let seen = 0;
  for (let at = 3; at < data.length; at += 4 * 37, seen++) if (data[at] < 200) clear++;
  return clear > seen / 20;
}

/** Hundredths of a pixel are plenty, and keep a channel's templates small enough to save. */
const round = (value: number) => Math.round(value * 100) / 100;

function boxAround(xs: number[], ys: number[]): Box {
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x: round(x), y: round(y), w: round(Math.max(...xs) - x), h: round(Math.max(...ys) - y) };
}

/** Shelves of pieces, tallest first, on sheets of up to 2048 × 2048; sets each piece's sheet and place on it. */
export function packed(pending: Pending[]): HTMLCanvasElement[] {
  const order = [...pending].sort((a, b) => b.piece.h - a.piece.h);
  const spots: { sheet: number; x: number; y: number }[] = [];
  const heights: number[] = [];
  let sheet = 0;
  let x = 0;
  let y = 0;
  let shelf = 0;
  for (const one of order) {
    const w = one.piece.w + GAP;
    const h = one.piece.h + GAP;
    if (x + w > SHEET) {
      x = 0;
      y += shelf;
      shelf = 0;
    }
    if (y + h > SHEET) {
      heights[sheet] = y;
      sheet++;
      x = 0;
      y = 0;
      shelf = 0;
    }
    spots.push({ sheet, x, y });
    x += w;
    shelf = Math.max(shelf, h);
    heights[sheet] = y + shelf;
  }
  const sheets = heights.map((h) => {
    const canvas = document.createElement("canvas");
    canvas.width = SHEET;
    canvas.height = Math.max(1, Math.ceil(h));
    return canvas;
  });
  order.forEach((one, index) => {
    const spot = spots[index];
    Object.assign(one.piece, { sheet: spot.sheet, sx: spot.x, sy: spot.y });
    const context = sheets[spot.sheet].getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(one.source, one.sx, one.sy, one.sw, one.sh, spot.x, spot.y, one.piece.w, one.piece.h);
  });
  return sheets;
}

async function sheetBlob(sheet: HTMLCanvasElement): Promise<Blob> {
  const png = await new Promise<Blob | null>((resolve) => sheet.toBlob(resolve, "image/png"));
  if (png && png.size <= MOST_SHEET_BYTES) return png;
  // Photos make big PNGs; WebP keeps them sharp well under the limit, where the browser can write it.
  const webp = await new Promise<Blob | null>((resolve) => sheet.toBlob(resolve, "image/webp", 0.92));
  if (webp?.type === "image/webp" && webp.size <= MOST_SHEET_BYTES) return webp;
  throw new Error(t("That PSD's layers came out too big to keep. Try a smaller file."));
}

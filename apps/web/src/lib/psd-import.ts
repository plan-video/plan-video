/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Reads a Photoshop file on this device into a PsdTemplate. Only the layers go up, scaled to the thumbnail and
// packed onto a few sheets: a designer's file is mostly the full-size originals inside its smart objects, which a
// thumbnail never needs, so those are skipped unread.

import type { AdjustmentLayer, BlendMode, Color, EffectSolidGradient, Layer, LayerEffectBevel, LayerEffectGradientOverlay, LayerTextData, Psd, UnitsValue } from "ag-psd";

import type { Adjustment } from "@/lib/adjustments";
import { msg, t } from "@/lib/i18n";
import { overlapOf, type Box, type PsdGradient, type PsdKind, type PsdLayer, type PsdPiece, type PsdRim, type PsdShadow, type PsdTemplate } from "@/lib/psd-template";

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
  innerShadow: msg("Inner shadow"),
  innerGlow: msg("Inner glow"),
  satin: msg("Satin"),
  patternOverlay: msg("Pattern overlay"),
};

const hex = (value: number) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0");
function cssOf(color: Color | undefined): string | null {
  if (color && "r" in color) return `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`;
  if (color && "fr" in color) return `#${hex(color.fr * 255)}${hex(color.fg * 255)}${hex(color.fb * 255)}`;
  return null;
}

/** `gradient`'s colours and see-through stops as one list of stops, `reverse`d when Photoshop's Reverse is ticked. */
function stopsOf(gradient: EffectSolidGradient, reverse: boolean): [number, string][] {
  type Stop = { at: number; value: number[] };
  const colors: Stop[] = gradient.colorStops.map((stop) => ({ at: stop.location, value: stop.color && "r" in stop.color ? [stop.color.r, stop.color.g, stop.color.b] : [0, 0, 0] }));
  const alphas: Stop[] = gradient.opacityStops.map((stop) => ({ at: stop.location, value: [stop.opacity] }));
  const valueAt = (stops: Stop[], at: number, none: number[]) => {
    const after = stops.findIndex((stop) => stop.at >= at);
    if (after <= 0) return stops.at(after)?.value ?? none;
    const [a, b] = [stops[after - 1], stops[after]];
    const k = b.at > a.at ? (at - a.at) / (b.at - a.at) : 1;
    return a.value.map((one, index) => one * (1 - k) + b.value[index] * k);
  };
  const css = (at: number, rgb: number[], [alpha]: number[]) => [at, `rgb(${rgb.map(Math.round).join(" ")} / ${Math.round(alpha * 1000) / 1000})`] as [number, string];
  const stops = [
    ...colors.map((stop) => css(stop.at, stop.value, valueAt(alphas, stop.at, [1]))),
    ...alphas.filter((stop) => !colors.some((one) => one.at === stop.at)).map((stop) => css(stop.at, valueAt(colors, stop.at, [0, 0, 0]), stop.value)),
  ].sort((a, b) => a[0] - b[0]);
  return reverse ? stops.reverse().map(([at, color]) => [1 - at, color]) : stops;
}

/** Where a Gradient Overlay's stops 0 and 1 land in `box`, as Photoshop lays it across the box at its angle. */
function gradientOf(effect: LayerEffectGradientOverlay, box: Box): PsdGradient | null {
  const { gradient, type = "linear" } = effect;
  if (gradient?.type !== "solid" || (type !== "linear" && type !== "reflected")) return null;
  const angle = ((effect.angle ?? 90) * Math.PI) / 180;
  const [dx, dy] = [Math.cos(angle), -Math.sin(angle)];
  const length = Math.min(Math.abs(dx) > 1e-6 ? box.w / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-6 ? box.h / Math.abs(dy) : Infinity) * (effect.scale ?? 1);
  const cx = box.x + box.w / 2 + (effect.offset?.x ?? 0) * box.w;
  const cy = box.y + box.h / 2 + (effect.offset?.y ?? 0) * box.h;
  const half = length / 2;
  return {
    from: [round(cx - dx * half), round(cy - dy * half)],
    to: [round(cx + dx * half), round(cy + dy * half)],
    reflected: type === "reflected",
    stops: stopsOf(gradient, !!effect.reverse),
    opacity: effect.opacity ?? 1,
    blend: BLENDS[(effect.blendMode ?? "normal") as BlendMode] ?? "source-over",
  };
}

/** A drop shadow or outer glow in thumbnail pixels: Photoshop's spread thickens the shape by its share of the size, and the rest blurs. */
function shadowOf(scale: number, size: UnitsValue | undefined, spread: UnitsValue | undefined, color: Color | undefined, opacity = 1, blend: BlendMode = "normal", x = 0, y = 0, range = 1): PsdShadow | null {
  const css = cssOf(color);
  if (!css) return null;
  const grown = ((size?.value ?? 0) * (spread?.value ?? 0)) / 100;
  const shadow: PsdShadow = { color: css, opacity, blend: BLENDS[blend] ?? "source-over", x: round(x * scale), y: round(y * scale), blur: round(((size?.value ?? 0) - grown) * scale) };
  if (grown) shadow.spread = round(grown * scale);
  if (range < 1) shadow.range = range;
  return shadow;
}

/** The light of an inner bevel; null for a bevel with more to it. */
function rimOf(bevel: LayerEffectBevel, scale: number, globalAngle = 120): PsdRim | null {
  const color = cssOf(bevel.highlightColor);
  if (!color || (bevel.style ?? "inner bevel") !== "inner bevel" || bevel.direction === "down" || bevel.shadowOpacity || bevel.useTexture || bevel.useShape) return null;
  const angle = ((bevel.useGlobalLight ? globalAngle : (bevel.angle ?? 120)) * Math.PI) / 180;
  return { color, opacity: bevel.highlightOpacity ?? 1, blend: BLENDS[bevel.highlightBlendMode ?? "screen"] ?? "screen", x: round(-Math.cos(angle)), y: round(Math.sin(angle)), size: round((bevel.size?.value ?? 0) * scale) };
}

/** An adjustment layer as we draw it, or null when we don't yet. */
function adjustmentOf(layer: AdjustmentLayer): Adjustment | null {
  if (layer.type === "curves" && layer.channels?.some((points) => points?.length)) {
    return { type: "curves", curves: layer.channels.slice(0, 4).map((points) => (points?.length ? points.map(({ input, output }) => [input, output] as [number, number]) : null)) };
  }
  if (layer.type === "hue/saturation" && !layer.colorize) {
    const { master = { hue: 0, saturation: 0, lightness: 0 }, reds, yellows, greens, cyans, blues, magentas } = layer;
    if ([reds, yellows, greens, cyans, blues, magentas].some((range) => range && (range.hue || range.saturation || range.lightness))) return null;
    return { type: "hue", hue: master.hue, saturation: master.saturation, lightness: master.lightness };
  }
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
    const shadows: PsdShadow[] = [];
    for (const one of fills?.dropShadow ?? []) {
      if (!one.enabled) continue;
      const angle = (((one.useGlobalLight ? psd.imageResources?.globalAngle : one.angle) ?? 120) * Math.PI) / 180;
      const distance = one.distance?.value ?? 0;
      const shadow = shadowOf(scale, one.size, one.choke, one.color, one.opacity, one.blendMode, -distance * Math.cos(angle), distance * Math.sin(angle));
      if (shadow) shadows.push(shadow);
      else miss(msg("Drop shadow"), name);
    }
    const glow = fills?.outerGlow;
    if (glow?.enabled) {
      const shadow = shadowOf(scale, glow.size, glow.choke, glow.color, glow.opacity, glow.blendMode, 0, 0, glow.range);
      if (shadow) shadows.push(shadow);
      else miss(msg("Outer glow"), name);
    }
    for (const one of fills?.stroke ?? []) {
      if (!one.enabled) continue;
      const color = (one.position ?? "outside") === "outside" && (one.fillType ?? "color") === "color" ? cssOf(one.color) : null;
      if (color) shadows.push({ color, opacity: one.opacity ?? 1, blend: BLENDS[one.blendMode ?? "normal"] ?? "source-over", x: 0, y: 0, blur: 0, spread: round((one.size?.value ?? 0) * scale) });
      else miss(msg("Stroke"), name);
    }
    const rim = fills?.bevel?.enabled ? rimOf(fills.bevel, scale, psd.imageResources?.globalAngle) : undefined;
    if (rim === null) miss(msg("Bevel"), name);
    const bounds = { x: left + (layer.left ?? 0) * scale, y: top + (layer.top ?? 0) * scale, w: ((layer.right ?? 0) - (layer.left ?? 0)) * scale, h: ((layer.bottom ?? 0) - (layer.top ?? 0)) * scale };
    const gradients: PsdGradient[] = [];
    for (const one of fills?.gradientOverlay ?? []) {
      if (!one.enabled) continue;
      const box = one.align === false ? { x: left, y: top, w: psd.width * scale, h: psd.height * scale } : bounds;
      const gradient = box.w > 0 && box.h > 0 ? gradientOf(one, box) : null;
      if (gradient) gradients.push(gradient);
      else miss(msg("Gradient overlay"), name);
    }
    let kind: PsdKind = layer.children ? "group" : layer.text ? "text" : layer.placedLayer ? "picture" : "pixels";
    const lookup = layer.adjustment?.type === "color lookup" && layer.adjustment.profile ? layer.adjustment.profile : null;
    const adjust = layer.adjustment && !lookup ? adjustmentOf(layer.adjustment) : null;
    if (layer.adjustment) {
      if (!lookup && !adjust) {
        miss(layer.adjustment.type, name);
        return null;
      }
      kind = "lookup";
      if (blend && blend !== "source-over") miss(layer.blendMode ?? "", name);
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
    if (adjust) out.adjust = adjust;
    if (rim) out.rim = rim;
    if (layer.vectorStroke?.strokeEnabled) out.framed = true;
    if (fillColor && solid) out.fill = { color: fillColor, opacity: solid.opacity ?? 1 };
    if (shadows.length) out.shadows = shadows;
    if (gradients.length) out.gradients = gradients;
    const mask = layer.mask;
    if (mask?.canvas && !mask.disabled) {
      const piece = pieceOf(mask.canvas, mask.left ?? 0, mask.top ?? 0);
      if (piece) out.mask = Object.assign(piece, { outside: mask.defaultColor ?? 0 });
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
    } else if (kind === "pixels" && out.piece && !layer.vectorMask && !layer.vectorFill) {
      const seen = out.mask && !out.mask.outside ? overlapOf(out.piece, out.mask) : out.piece;
      if (seen) out.place = { x: seen.x, y: seen.y, w: seen.w, h: seen.h };
      if ((layer.canvas && seeThrough(layer.canvas)) || (mask?.canvas && out.mask && seeThrough(mask.canvas, 0, 4))) out.cutout = true;
    }
    const text = layer.text;
    const style = text && { ...text.style, ...text.styleRuns?.[0]?.style };
    const matrix = text?.transform;
    if (text && style && matrix?.length === 6) {
      const [wide, tall] = [style.horizontalScale || 1, style.verticalScale || 1];
      const [a, b, c, d, e, f] = matrix.map((value, index) => value * (index < 2 ? wide : index < 4 ? tall : 1));
      const size = style.fontSize ?? 12;
      const justified = text.paragraphStyle?.justification ?? "left";
      const ownScale = Math.hypot(a, b) || 1;
      const colors = colorsOf(text);
      out.text = {
        value: text.text,
        font: style.font?.name ?? "",
        size,
        matrix: [a * scale, b * scale, c * scale, d * scale, left + e * scale, top + f * scale].map((value) => Math.round(value * 10_000) / 10_000) as [number, number, number, number, number, number],
        align: justified.endsWith("center") ? "center" : justified.endsWith("right") ? "right" : "left",
        color: cssOf(style.fillColor) ?? "#ffffff",
        ...(colors && { colors }),
        capitals: style.fontCaps === 2,
        lineHeight: (style.autoLeading === false && style.leading ? style.leading : size * 1.2) / tall,
        width: round(((layer.right ?? 0) - (layer.left ?? 0)) / ownScale),
      };
    }
    return out;
  };

  const layers = (psd.children ?? []).map((layer) => layerOf(layer, "")).filter((layer): layer is PsdLayer => !!layer);
  return { name: fileName.replace(/\.(psd|psb)$/i, "").trim().slice(0, 60) || t("Template"), width, height, layers, pending, missing: [...missing.values()] };
}

/** Each word's colour, by its first letter; undefined when they're all the same. */
function colorsOf(text: LayerTextData): string[] | undefined {
  const ends: number[] = [];
  for (const run of text.styleRuns ?? []) ends.push((ends.at(-1) ?? 0) + run.length);
  const colors = [...text.text.matchAll(/\S+/g)].map((word) => {
    const run = ends.findIndex((end) => word.index < end);
    return cssOf(text.styleRuns?.[run]?.style.fillColor ?? text.style?.fillColor) ?? "#ffffff";
  });
  return new Set(colors).size > 1 ? colors : undefined;
}

/** Whether one part in `share` of `canvas` is see-through, as a cut-out's background is; `channel` 0 reads a mask's grey. */
function seeThrough(canvas: HTMLCanvasElement, channel = 3, share = 20): boolean {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  let clear = 0;
  let seen = 0;
  for (let at = channel; at < data.length; at += 4 * 37, seen++) if (data[at] < 200) clear++;
  return clear > seen / share;
}

/** Hundredths of a pixel are plenty, and keep a channel's templates small enough to save. */
const round = (value: number) => Math.round(value * 100) / 100 || 0;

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

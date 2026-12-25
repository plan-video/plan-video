/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The channel tag: the network's logo and the streamer's name, over the whole clip. Like a caption
// picture it's drawn once into a picture, so the preview and the export show the very same pixels.

import { drawText } from "@plan.video/runtime";

import { msg } from "@/lib/i18n";
import { socialPlatform } from "@/lib/social";

import type { PictureIn } from "@/lib/post-builder";
import type { StreamVideo } from "@/lib/stream-clips";

export type TagLogo = "twitch" | "kick" | "youtube" | "tiktok" | "instagram" | "x" | "none";
export type TagLook = "outline" | "sticker" | "plain" | "dark" | "light" | "brand";
export type TagAnimation = "pop" | "slide" | "fade" | "none";

/**
 * `name` and `logo` left out are the stream's own. `size` is its height in px on the 1080-wide frame;
 * x and y place its middle as shares of the frame, null in the top left corner.
 */
export type ClipTag = { on: boolean; name?: string; logo?: TagLogo; look: TagLook; size: number; opacity?: number; x: number | null; y: number | null; animation: TagAnimation; show?: TagShow };

/** Up for the first or last `seconds` of the clip; left out, up the whole clip. */
export type TagShow = { at: "start" | "end"; seconds: number };
export const TAG_SECONDS = { min: 1, max: 20, standard: 4 };


export const CLIP_TAG: ClipTag = { on: false, look: "outline", size: 84, x: null, y: null, animation: "pop" };
export const TAG_SIZE = { min: 48, max: 180 };
/** As a share; any fainter and it stops reading on a busy frame. */
export const TAG_OPACITY = { min: 0.1, max: 1 };
export const MOST_TAG_LETTERS = 30;
/** Where it sits by itself: its left edge in from the frame's, its middle this share of the way down. */
export const TAG_LEFT = 60;
export const TAG_Y = 0.1;

export const TAG_LOGOS: { id: TagLogo; label: string }[] = [
  { id: "twitch", label: "Twitch" },
  { id: "kick", label: "Kick" },
  { id: "youtube", label: "YouTube" },
  { id: "tiktok", label: "TikTok" },
  { id: "instagram", label: "Instagram" },
  { id: "x", label: "X" },
  { id: "none", label: msg("No logo") },
];

export const TAG_LOOKS: { id: TagLook; label: string }[] = [
  { id: "outline", label: msg("Outline") },
  { id: "sticker", label: msg("Sticker") },
  { id: "plain", label: msg("Plain") },
  { id: "dark", label: msg("Dark") },
  { id: "light", label: msg("Light") },
  { id: "brand", label: msg("Brand") },
];

export const TAG_ANIMATIONS: { id: TagAnimation; label: string; in: PictureIn }[] = [
  { id: "pop", label: msg("Pop"), in: "pop" },
  { id: "slide", label: msg("Slide"), in: "slideRight" },
  { id: "fade", label: msg("Fade"), in: "fade" },
  { id: "none", label: msg("None"), in: "none" },
];

const known = <T extends string>(list: { id: T }[], value: unknown, fallback: T): T => list.find((entry) => entry.id === value)?.id ?? fallback;

/** Saved tags may come from before a field was; anything unknown falls back to the default. */
export function clipTagOf(tag: Partial<ClipTag> | undefined): ClipTag {
  const merged = { ...CLIP_TAG, ...tag };
  return {
    on: !!merged.on,
    ...(merged.name !== undefined ? { name: merged.name } : {}),
    ...(merged.logo !== undefined ? { logo: known(TAG_LOGOS, merged.logo, "twitch") } : {}),
    look: known(TAG_LOOKS, merged.look, CLIP_TAG.look),
    size: Math.min(TAG_SIZE.max, Math.max(TAG_SIZE.min, Math.round(merged.size) || CLIP_TAG.size)),
    ...(typeof merged.opacity === "number" && merged.opacity < 1 ? { opacity: Math.max(TAG_OPACITY.min, Math.round(merged.opacity * 100) / 100) } : {}),
    x: merged.x ?? null,
    y: merged.y ?? null,
    animation: known(TAG_ANIMATIONS, merged.animation, CLIP_TAG.animation),
    ...(merged.show && (merged.show.at === "start" || merged.show.at === "end") && Number.isFinite(merged.show.seconds)
      ? { show: { at: merged.show.at, seconds: Math.min(TAG_SECONDS.max, Math.max(TAG_SECONDS.min, Math.round(merged.show.seconds * 2) / 2)) } }
      : {}),
  };
}

/** The logo and name the tag shows: the clip's own, else the stream's. */
export function tagWords(tag: ClipTag, video: Pick<StreamVideo, "channel" | "source">): { name: string; logo: TagLogo } {
  return { name: (tag.name ?? video.channel).trim().slice(0, MOST_TAG_LETTERS), logo: tag.logo ?? video.source ?? "twitch" };
}

/** Whether the clip shows a tag: switched on, with a name or a logo to show. */
export const tagShown = (tag: ClipTag | undefined, video: Pick<StreamVideo, "channel" | "source">): boolean => {
  if (!tag?.on) return false;
  const { name, logo } = tagWords(tag, video);
  return !!name || logo !== "none";
};

/** When the tag is up in a clip `length` seconds long, and whether it leaves before the clip ends. */
export function tagWindow(tag: Pick<ClipTag, "show">, length: number): { start: number; end: number; leaves: boolean } {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  if (!tag.show || tag.show.seconds >= length) return { start: 0, end: round(length), leaves: false };
  if (tag.show.at === "start") return { start: 0, end: round(tag.show.seconds), leaves: true };
  return { start: round(length - tag.show.seconds), end: round(length), leaves: false };
}

export const tagIn = (animation: TagAnimation): PictureIn => TAG_ANIMATIONS.find((entry) => entry.id === animation)?.in ?? "pop";

/** What changes the drawn tag; moving it or changing its animation doesn't redraw it. */
export const tagBakeKey = (tag: ClipTag, words: { name: string; logo: TagLogo }) => JSON.stringify([words.name, words.logo, tag.look, tag.size, tag.opacity ?? 1]);

export const TAG_FONT = { family: "Montserrat" as const, weight: 800 };

// Marks from Simple Icons (CC0), on a 24 px square. `inner`: the light parts inside the mark.
export const TWITCH = "M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0 1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z";
export const KICK = "M1.333 0h8v5.333H12V2.667h2.667V0h8v8H20v2.667h-2.667v2.666H20V16h2.667v8h-8v-2.667H12v-2.666H9.333V24h-8Z";
const YOUTUBE = "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z";

type Mark = {
  path: string;
  /** Its colour standing alone on the video. */
  ink: string | "instagram";
  inner?: { path: string; color: string };
  /** The tile it sits on in a box, and the mark's colour there. */
  tile: string | "instagram";
  onTile: string;
  /** The colour of the brand box, and its words. */
  brand: string | "instagram";
  onBrand: string;
};

const MARKS: Record<Exclude<TagLogo, "none">, () => Mark> = {
  twitch: () => ({ path: TWITCH, ink: "#9146FF", inner: { path: "M20.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z", color: "#FFFFFF" }, tile: "#9146FF", onTile: "#FFFFFF", brand: "#9146FF", onBrand: "#FFFFFF" }),
  kick: () => ({ path: KICK, ink: "#53FC18", tile: "#0B0E0F", onTile: "#53FC18", brand: "#53FC18", onBrand: "#0B0E0F" }),
  youtube: () => ({ path: YOUTUBE, ink: "#FF0000", inner: { path: "M9.545 15.568V8.432L15.818 12z", color: "#FFFFFF" }, tile: "#FF0000", onTile: "#FFFFFF", brand: "#FF0000", onBrand: "#FFFFFF" }),
  tiktok: () => ({ path: socialPlatform("tiktok").logo, ink: "#FFFFFF", tile: "#000000", onTile: "#FFFFFF", brand: "#000000", onBrand: "#FFFFFF" }),
  instagram: () => ({ path: socialPlatform("instagram").logo, ink: "instagram", tile: "instagram", onTile: "#FFFFFF", brand: "instagram", onBrand: "#FFFFFF" }),
  x: () => ({ path: socialPlatform("x").logo, ink: "#FFFFFF", tile: "#000000", onTile: "#FFFFFF", brand: "#000000", onBrand: "#FFFFFF" }),
};

/** The logo's mark and the tile it sits on, for pickers. */
export function tagMark(logo: Exclude<TagLogo, "none">): { path: string; tile: string; ink: string } {
  const mark = MARKS[logo]();
  return { path: mark.path, tile: mark.tile === "instagram" ? "linear-gradient(45deg, #FEDA75, #FA7E1E 30%, #D62976 55%, #962FBF 80%, #4F5BD5)" : mark.tile, ink: mark.onTile };
}

type Canvas = OffscreenCanvas | HTMLCanvasElement;
type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function canvasOf(width: number, height: number): { canvas: Canvas; ctx: Context } {
  const w = Math.max(1, Math.ceil(width));
  const h = Math.max(1, Math.ceil(height));
  const canvas: Canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  return { canvas, ctx: canvas.getContext("2d") as Context };
}

/** Instagram's colours across a box. */
function paint(ctx: Context, color: string, x: number, y: number, size: number): string | CanvasGradient {
  if (color !== "instagram") return color;
  const gradient = ctx.createLinearGradient(x, y + size, x + size, y);
  gradient.addColorStop(0, "#FEDA75");
  gradient.addColorStop(0.3, "#FA7E1E");
  gradient.addColorStop(0.55, "#D62976");
  gradient.addColorStop(0.8, "#962FBF");
  gradient.addColorStop(1, "#4F5BD5");
  return gradient;
}

/** The mark alone, `size` px square, its top left at (x, y). */
function drawMark(ctx: Context, logo: Exclude<TagLogo, "none">, x: number, y: number, size: number, color?: string) {
  const mark = MARKS[logo]();
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  if (mark.inner && !color) {
    ctx.fillStyle = mark.inner.color;
    ctx.fill(new Path2D(mark.inner.path));
  }
  const path = new Path2D(mark.path);
  if (logo === "tiktok" && !color) {
    // TikTok's note sits on its cyan and pink echoes.
    for (const [dx, echo] of [[-0.7, "#25F4EE"], [0.7, "#FE2C55"]] as const) {
      ctx.save();
      ctx.translate(dx, dx);
      ctx.fillStyle = echo;
      ctx.fill(path);
      ctx.restore();
    }
  }
  ctx.fillStyle = color ?? paint(ctx, mark.ink, 0, 0, 24);
  ctx.fill(path);
  ctx.restore();
}

/** The mark on its rounded tile. */
function drawTile(ctx: Context, logo: Exclude<TagLogo, "none">, x: number, y: number, size: number) {
  const mark = MARKS[logo]();
  ctx.save();
  ctx.fillStyle = paint(ctx, mark.tile, x, y, size);
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, size * 0.24);
  ctx.fill();
  ctx.restore();
  const inset = size * 0.2;
  drawMark(ctx, logo, x + inset, y + inset, size - inset * 2, mark.onTile);
}

/** `canvas` grown by `width` px all round in `color`, under it: an outline along its own edge. */
function outlined(source: Canvas, width: number, color: string): Canvas {
  const out = canvasOf(source.width + width * 2, source.height + width * 2);
  const steps = Math.min(48, Math.max(16, Math.round(width * 3)));
  for (const ring of width > 4 ? [width, width / 2] : [width]) {
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      out.ctx.drawImage(source, width + Math.cos(angle) * ring, width + Math.sin(angle) * ring);
    }
  }
  out.ctx.globalCompositeOperation = "source-in";
  out.ctx.fillStyle = color;
  out.ctx.fillRect(0, 0, out.canvas.width, out.canvas.height);
  out.ctx.globalCompositeOperation = "source-over";
  out.ctx.drawImage(source, width, width);
  return out.canvas;
}

/** `canvas` with a soft drop shadow, in room enough for it. */
function shadowed(source: Canvas, blur: number, drop: number, alpha: number): Canvas {
  const spill = Math.ceil(blur * 1.5 + drop);
  const out = canvasOf(source.width + spill * 2, source.height + spill * 2);
  out.ctx.shadowColor = `rgba(0,0,0,${alpha})`;
  out.ctx.shadowBlur = blur;
  out.ctx.shadowOffsetY = drop;
  out.ctx.drawImage(source, spill, spill);
  return out.canvas;
}

const fontOf = (px: number) => `${TAG_FONT.weight} ${Math.round(px)}px ${TAG_FONT.family}, sans-serif`;

/**
 * The tag as the post shows it, about `tag.size` px tall on the 1080-wide frame. Its font has to be
 * loaded first, or the browser draws the name in a fallback.
 */
export function bakeTag(tag: Pick<ClipTag, "look" | "size" | "opacity">, words: { name: string; logo: TagLogo }): Canvas {
  const drawn = drawTag(tag, words);
  const opacity = tag.opacity ?? 1;
  if (opacity >= 1) return drawn;
  // Drawn into the picture rather than set on the layer: the project's fade in would otherwise replace it.
  const faded = canvasOf(drawn.width, drawn.height);
  faded.ctx.globalAlpha = opacity;
  faded.ctx.drawImage(drawn, 0, 0);
  return faded.canvas;
}

function drawTag(tag: Pick<ClipTag, "look" | "size">, words: { name: string; logo: TagLogo }): Canvas {
  const size = tag.size;
  const logo = words.logo === "none" ? null : words.logo;
  const name = words.name;
  const boxed = tag.look === "dark" || tag.look === "light" || tag.look === "brand";
  const measure = canvasOf(1, 1).ctx;

  if (boxed) {
    const mark = logo ? MARKS[logo]() : null;
    const text = size * 0.46;
    const pad = size * 0.14;
    const tile = size - pad * 2;
    measure.font = fontOf(text);
    const nameWidth = name ? measure.measureText(name).width : 0;
    const gap = logo && name ? size * 0.2 : 0;
    const right = name ? size * 0.34 : pad;
    const width = pad + (logo ? tile : 0) + gap + nameWidth + right + (logo ? 0 : size * 0.2);
    const { canvas, ctx } = canvasOf(width, size);
    const fill = tag.look === "dark" ? "rgba(12,12,14,0.78)" : tag.look === "light" ? "#FFFFFF" : paint(ctx, mark?.brand ?? "#111111", 0, 0, Math.max(width, size));
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, size / 2);
    ctx.fill();
    let x = logo ? pad : size * 0.34;
    if (logo) {
      if (tag.look === "brand") drawMark(ctx, logo, x + tile * 0.08, pad + tile * 0.08, tile * 0.84, mark!.onBrand);
      else drawTile(ctx, logo, x, pad, tile);
      x += tile + gap;
    }
    if (name) {
      ctx.font = fontOf(text);
      ctx.textBaseline = "middle";
      ctx.fillStyle = tag.look === "light" ? "#111111" : tag.look === "brand" ? (mark?.onBrand ?? "#FFFFFF") : "#FFFFFF";
      drawText(ctx, name, x, size / 2 + text * 0.04);
    }
    return shadowed(canvas, size * 0.16, size * 0.05, tag.look === "light" ? 0.3 : 0.4);
  }

  // The mark at full height beside the name, then outlined along their own edges.
  const text = size * 0.62;
  const gap = logo && name ? size * 0.16 : 0;
  measure.font = fontOf(text);
  const nameWidth = name ? measure.measureText(name).width : 0;
  const { canvas, ctx } = canvasOf((logo ? size : 0) + gap + nameWidth, size);
  if (logo) drawMark(ctx, logo, 0, 0, size);
  if (name) {
    ctx.font = fontOf(text);
    ctx.textBaseline = "middle";
    ctx.fillStyle = tag.look === "sticker" ? "#111111" : "#FFFFFF";
    drawText(ctx, name, (logo ? size : 0) + gap, size / 2 + text * 0.04);
  }
  if (tag.look === "plain") return shadowed(canvas, size * 0.14, size * 0.04, 0.55);
  const line = Math.max(2, Math.round(size * (tag.look === "sticker" ? 0.1 : 0.08)));
  return shadowed(outlined(canvas, line, tag.look === "sticker" ? "#FFFFFF" : "#0A0A0A"), size * 0.12, size * 0.06, 0.5);
}

/** The drawn tag as a PNG, for the post's project. */
export async function tagPng(canvas: Canvas): Promise<Blob> {
  return canvas instanceof OffscreenCanvas
    ? await canvas.convertToBlob({ type: "image/png" })
    : await new Promise<Blob>((resolve, reject) => canvas.toBlob((made) => (made ? resolve(made) : reject(new Error("toBlob"))), "image/png"));
}

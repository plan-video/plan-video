/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// How a caption's picture looks and moves. The look is drawn into the picture itself, once, so the
// preview and the export show the very same pixels; the export only places it and plays its motion.

import { msg } from "@/lib/i18n";

import type { PictureIn, PictureLoop, PictureMotion, PictureOut } from "@/lib/post-builder";

export type PictureLook = "plain" | "sticker" | "circle" | "rounded" | "tilted" | "shadow";
export type PictureAnimation = "pop" | "bounce" | "fade" | "slide" | "wiggle" | "none";

/** `size` is px of the longer side on the 1080-wide frame; x and y place its middle as shares of the frame, null above the captions. */
export type PictureStyle = { x: number | null; y: number | null; size: number; look: PictureLook; animation: PictureAnimation };

export const PICTURE_STYLE: PictureStyle = { x: null, y: null, size: 420, look: "plain", animation: "pop" };

export const PICTURE_SIZE = { min: 160, max: 900 };

/** Saved styles may come from before a field was; anything unknown falls back to the default. */
export function pictureStyleOf(style: Partial<PictureStyle> | undefined): PictureStyle {
  const merged = { ...PICTURE_STYLE, ...style };
  return {
    x: merged.x,
    y: merged.y,
    size: merged.size,
    look: merged.look in PICTURE_LOOKS ? merged.look : PICTURE_STYLE.look,
    animation: merged.animation in PICTURE_ANIMATIONS ? merged.animation : PICTURE_STYLE.animation,
  };
}

type Drawn = { shape: "original" | "rounded" | "circle"; outline: number; shadow: number; rotate: number };

export const PICTURE_LOOKS: Record<PictureLook, Drawn & { label: string }> = {
  plain: { label: msg("Plain"), shape: "original", outline: 0, shadow: 0, rotate: 0 },
  sticker: { label: msg("Sticker"), shape: "original", outline: 12, shadow: 40, rotate: 0 },
  circle: { label: msg("Circle"), shape: "circle", outline: 10, shadow: 40, rotate: 0 },
  rounded: { label: msg("Rounded"), shape: "rounded", outline: 0, shadow: 40, rotate: 0 },
  tilted: { label: msg("Tilted"), shape: "original", outline: 12, shadow: 40, rotate: -8 },
  shadow: { label: msg("Shadow"), shape: "original", outline: 0, shadow: 70, rotate: 0 },
};

export const PICTURE_ANIMATIONS: Record<PictureAnimation, { label: string; in: PictureIn; out: PictureOut; loop: PictureLoop }> = {
  pop: { label: msg("Pop"), in: "pop", out: "fade", loop: "none" },
  bounce: { label: msg("Bounce"), in: "bounce", out: "pop", loop: "none" },
  fade: { label: msg("Fade"), in: "fade", out: "fade", loop: "none" },
  slide: { label: msg("Slide"), in: "slideUp", out: "fade", loop: "none" },
  wiggle: { label: msg("Wiggle"), in: "pop", out: "fade", loop: "wiggle" },
  none: { label: msg("None"), in: "none", out: "none", loop: "none" },
};

/** Where the post puts the picture and how it moves there. */
export function pictureMotion(style: PictureStyle): PictureMotion {
  const { in: comeIn, out, loop } = PICTURE_ANIMATIONS[style.animation];
  return { x: style.x, y: style.y, in: comeIn, out, loop };
}

/** What changes the drawn picture; moving it or changing its animation doesn't redraw it. */
export const bakeKey = (style: PictureStyle): string => `${style.size}:${style.look}`;

/** Changes whenever one of the clip's pictures needs drawing again; the hook's are drawn as they are. */
export const bakedImagesKey = (images: { id: string; on: string; style?: Partial<PictureStyle>; moving?: { seconds: number; video?: string } }[]): string =>
  images.map((image) => `${image.id}:${image.on === "hook" ? "" : bakeKey(pictureStyleOf(image.style))}${image.moving ? `:${image.moving.video ?? ""}:${image.moving.seconds}` : ""}`).join();

type Canvas = OffscreenCanvas | HTMLCanvasElement;
type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function canvasOf(width: number, height: number): { canvas: Canvas; ctx: Context } {
  const w = Math.max(1, Math.ceil(width));
  const h = Math.max(1, Math.ceil(height));
  const canvas: Canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  return { canvas, ctx: canvas.getContext("2d") as Context };
}

/** The shadow's blur, drop and darkness at a strength of 0–100. */
function shadowOf(strength: number) {
  const s = strength / 100;
  return { blur: 6 + 36 * s, drop: 3 + 15 * s, alpha: 0.3 + 0.45 * s };
}

/**
 * The picture as the post shows it, at its size in px on the 1080-wide frame: cut to its look's shape,
 * outlined in white along its own edge (so a cut-out gets a sticker outline), shadowed and turned.
 */
export function bakePicture(source: CanvasImageSource & { width: number; height: number }, style: PictureStyle): Canvas {
  const look = PICTURE_LOOKS[style.look];
  const longest = Math.max(source.width, source.height, 1);
  const fit = style.size / longest;
  const circle = look.shape === "circle";
  const width = Math.max(1, Math.round(circle ? style.size : source.width * fit));
  const height = Math.max(1, Math.round(circle ? style.size : source.height * fit));

  const shaped = canvasOf(width, height);
  if (circle) {
    // Cover: the middle of the picture fills the circle.
    const cover = style.size / Math.min(source.width, source.height, longest);
    const w = source.width * cover;
    const h = source.height * cover;
    shaped.ctx.drawImage(source, (width - w) / 2, (height - h) / 2, w, h);
  } else shaped.ctx.drawImage(source, 0, 0, width, height);
  if (look.shape !== "original") {
    shaped.ctx.globalCompositeOperation = "destination-in";
    shaped.ctx.beginPath();
    if (circle) shaped.ctx.arc(width / 2, height / 2, width / 2, 0, Math.PI * 2);
    else shaped.ctx.roundRect(0, 0, width, height, Math.min(width, height) * 0.16);
    shaped.ctx.fill();
    shaped.ctx.globalCompositeOperation = "source-over";
  }

  // The outline: the picture's own shape, grown by its width, under the picture.
  const line = look.outline;
  const outlined = canvasOf(width + line * 2, height + line * 2);
  if (line > 0) {
    const steps = Math.min(48, Math.max(16, Math.round(line * 3)));
    for (const ring of line > 4 ? [line, line / 2] : [line]) {
      for (let i = 0; i < steps; i++) {
        const angle = (i / steps) * Math.PI * 2;
        outlined.ctx.drawImage(shaped.canvas, line + Math.cos(angle) * ring, line + Math.sin(angle) * ring);
      }
    }
    outlined.ctx.globalCompositeOperation = "source-in";
    outlined.ctx.fillStyle = "#FFFFFF";
    outlined.ctx.fillRect(0, 0, outlined.canvas.width, outlined.canvas.height);
    outlined.ctx.globalCompositeOperation = "source-over";
  }
  outlined.ctx.drawImage(shaped.canvas, line, line);

  // Room for the shadow and the turn, then the whole of it drawn once, shadowed along its own edge.
  const shadow = look.shadow > 0 ? shadowOf(look.shadow) : null;
  const spill = shadow ? Math.ceil(shadow.blur * 1.5 + shadow.drop) : 0;
  const w = outlined.canvas.width + spill * 2;
  const h = outlined.canvas.height + spill * 2;
  const turn = (look.rotate * Math.PI) / 180;
  const cos = Math.abs(Math.cos(turn));
  const sin = Math.abs(Math.sin(turn));
  const out = canvasOf(w * cos + h * sin, w * sin + h * cos);
  out.ctx.translate(out.canvas.width / 2, out.canvas.height / 2);
  out.ctx.rotate(turn);
  if (shadow) {
    out.ctx.shadowColor = `rgba(0,0,0,${shadow.alpha})`;
    out.ctx.shadowBlur = shadow.blur;
    // The drop stays straight down however the picture is turned.
    out.ctx.shadowOffsetX = 0;
    out.ctx.shadowOffsetY = shadow.drop;
  }
  out.ctx.drawImage(outlined.canvas, -outlined.canvas.width / 2, -outlined.canvas.height / 2);
  return out.canvas;
}

/** The styled picture as a PNG, for the post's project. */
export async function bakedPng(blob: Blob, style: PictureStyle): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = bakePicture(bitmap, style);
    return canvas instanceof OffscreenCanvas
      ? await canvas.convertToBlob({ type: "image/png" })
      : await new Promise<Blob>((resolve, reject) => canvas.toBlob((made) => (made ? resolve(made) : reject(new Error("toBlob"))), "image/png"));
  } finally {
    bitmap.close();
  }
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { MARK_BOX, MARK_PATH } from "@/components/brand/logo";
import { TAG_LEFT } from "@/lib/clip-tag";
import { track } from "@/lib/analytics";
import { showClipsOut } from "@/lib/clips-allowance";
import { askForAccount, inGuestMode } from "@/lib/guest";
import { downloadsMarked } from "@/lib/paid-tools";
import { SAFE_TOP } from "@/lib/post-builder";
import { LAYOUT_HEIGHT, LAYOUT_WIDTH, type Box } from "@/lib/stream-layouts";
import { projectMaker, type MarkSide } from "@/projects/host";

type EncoderOverlay = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;

const FONT_FAMILY = "Inter, system-ui, sans-serif";
const fontAt = (size: number) => `600 ${size}px ${FONT_FAMILY}`;

/** Canvas text falls back to another font until Inter is loaded, so draw after this settles. */
export const watermarkFont = () => document.fonts.load(fontAt(40)).then(() => undefined, () => undefined);

const [boxX, boxY, boxWidth, boxHeight] = MARK_BOX.split(" ").map(Number) as [number, number, number, number];
let mark: Path2D | undefined;
const WORDS = "plan.video";

const PAD = 20;

const setMarkFont = (ctx: CanvasRenderingContext2D, size: number) => {
  ctx.font = fontAt(size);
  ctx.letterSpacing = `${-0.03 * size}px`;
};

/** How big the mark is on a frame `width` × `height` and how far down it stands, in its pixels. */
export function markSpot(width: number, height: number) {
  const portrait = height > width;
  // In the layout's 1080×1920 units on an upright frame; anything else is scaled by its short side.
  const unit = portrait ? width / LAYOUT_WIDTH : Math.min(width, height) / LAYOUT_WIDTH;
  const size = 39 * unit;
  return { unit, size, baseline: portrait ? (SAFE_TOP - 16) * unit : height * 0.06 + size };
}

/** Where the mark goes on a frame `width` × `height`, in its pixels; sets its font on `ctx`. */
function markPlace(ctx: CanvasRenderingContext2D, width: number, height: number, side: MarkSide) {
  const { unit, size, baseline } = markSpot(width, height);
  setMarkFont(ctx, size);
  // The squirrel stands on the text's baseline, one cap high, as in the app's own logo.
  const scale = (size * 0.73 * 1.1) / boxHeight;
  const squirrel = boxWidth * scale + size * 0.3;
  const wide = squirrel + ctx.measureText(WORDS).width;
  const at = side === "left" ? TAG_LEFT * unit : width - TAG_LEFT * unit - wide;
  return { size, baseline, scale, squirrel, at, wide };
}

/** The space the mark takes on a frame `width` × `height`, in its pixels. */
export function markBounds(ctx: CanvasRenderingContext2D, width: number, height: number, side: MarkSide): Box {
  ctx.save();
  const { at, wide, baseline, size } = markPlace(ctx, width, height, side);
  ctx.restore();
  const top = baseline - size * 0.82;
  return { x: at, y: top, width: wide, height: baseline + size * 0.24 - top };
}

/** The same on the 1080×1920 layout, with room around it. */
function markBox(ctx: CanvasRenderingContext2D, side: MarkSide): Box {
  const { x, y, width, height } = markBounds(ctx, LAYOUT_WIDTH, LAYOUT_HEIGHT, side);
  return { x: x - PAD, y: y - PAD, width: width + 2 * PAD, height: height + 2 * PAD };
}

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/**
 * The top right, unless something the clip places at any point in it sits there and the top left is clearer.
 * Chosen once for the whole clip, so the mark never jumps while it plays.
 */
export function markSide(ctx: CanvasRenderingContext2D, taken: Box[]): MarkSide {
  const covered = (side: MarkSide) => {
    const box = markBox(ctx, side);
    return taken.reduce((sum, other) => sum + overlap(box, other), 0);
  };
  const right = covered("right");
  return right > 0 && covered("left") < right ? "left" : "right";
}

/**
 * The plan.video mark mirrors the channel tag's default spot: in the strip between the feeds' own buttons and
 * where Clip Studio's words may start, so a hook never runs into it, and high on a facecam, over the room.
 */
export function drawWatermark(ctx: CanvasRenderingContext2D, width: number, height: number, side: MarkSide = "right"): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "alphabetic";
  const { size, baseline, scale, squirrel, at } = markPlace(ctx, width, height, side);
  // Enough shade to read on a pale sky or a white wall, without a box around it.
  ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
  ctx.shadowBlur = size * 0.12;
  ctx.shadowOffsetY = size * 0.04;

  // The words keep a plain dot rather than the logo's play button, so they read as the address to type.
  ctx.save();
  ctx.translate(at, baseline - boxHeight * scale);
  ctx.scale(scale, scale);
  ctx.translate(-boxX, -boxY);
  ctx.fill((mark ??= new Path2D(MARK_PATH)));
  ctx.restore();
  ctx.fillText(WORDS, at + squirrel, baseline);
  ctx.restore();
}

/** What a download of the project in `dir` draws over its frames: the mark, on Free. */
export async function watermarkFor(dir: string): Promise<EncoderOverlay | undefined> {
  if (!downloadsMarked()) return undefined;
  const made = await projectMaker(dir);
  await watermarkFont();
  return (ctx, width, height) => drawWatermark(ctx, width, height, made?.markSide);
}

/** The way to downloads without the mark: a trial or a plan, or an account first in the demo. */
export function offerCleanExports(): void {
  track("watermark_remove_clicked");
  offerExports();
}

/** 1440p and 4K come with the same plans. */
export function offerSharperExports(): void {
  track("export_quality_locked_clicked");
  offerExports();
}

function offerExports(): void {
  if (inGuestMode()) askForAccount({ reason: "watermark" });
  else showClipsOut({ code: "clips_watermark" });
}

/** The timeline hands over the project's own media, which would be a way around the mark. */
export function offerTimelineExport(): void {
  if (inGuestMode()) askForAccount({ reason: "timeline" });
  else showClipsOut({ code: "timeline_export" });
}

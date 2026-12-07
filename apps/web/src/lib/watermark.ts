/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { MARK_BOX, MARK_PATH } from "@/components/brand/logo";
import { TAG_LEFT } from "@/lib/clip-tag";
import { clipsWatermarked } from "@/lib/paid-tools";
import { SAFE_TOP } from "@/lib/post-builder";
import { LAYOUT_WIDTH } from "@/lib/stream-layouts";
import { projectMaker } from "@/projects/host";

const FONT_FAMILY = "Inter, system-ui, sans-serif";
const fontAt = (size: number) => `600 ${size}px ${FONT_FAMILY}`;

/** Canvas text falls back to another font until Inter is loaded, so draw after this settles. */
export const watermarkFont = () => document.fonts.load(fontAt(40)).then(() => undefined, () => undefined);

const [boxX, boxY, boxWidth, boxHeight] = MARK_BOX.split(" ").map(Number) as [number, number, number, number];
let mark: Path2D | undefined;
const WORDS = "plan.video";

/**
 * The plan.video mark mirrors the channel tag's default spot, in the top right: in the strip between the feeds'
 * own buttons and where Clip Studio's words may start, so a hook never runs into it, and high on a facecam,
 * over the room rather than the face.
 */
export function drawWatermark(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const portrait = height > width;
  // In the layout's 1080×1920 units on an upright frame; anything else is scaled by its short side.
  const unit = portrait ? width / LAYOUT_WIDTH : Math.min(width, height) / LAYOUT_WIDTH;
  const size = 39 * unit;
  const baseline = portrait ? (SAFE_TOP - 16) * unit : height * 0.06 + size;
  const right = width - TAG_LEFT * unit;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = "#ffffff";
  // Enough shade to read on a pale sky or a white wall, without a box around it.
  ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
  ctx.shadowBlur = size * 0.12;
  ctx.shadowOffsetY = size * 0.04;
  ctx.font = fontAt(size);
  ctx.letterSpacing = `${-0.03 * size}px`;
  ctx.textBaseline = "alphabetic";

  // The squirrel stands on the text's baseline, one cap high, as in the app's own logo. The words keep a plain
  // dot rather than the logo's play button, so they read as the address to type.
  const scale = (size * 0.73 * 1.1) / boxHeight;
  const squirrel = boxWidth * scale + size * 0.3;
  const at = right - (squirrel + ctx.measureText(WORDS).width);

  ctx.save();
  ctx.translate(at, baseline - boxHeight * scale);
  ctx.scale(scale, scale);
  ctx.translate(-boxX, -boxY);
  ctx.fill((mark ??= new Path2D(MARK_PATH)));
  ctx.restore();
  ctx.fillText(WORDS, at + squirrel, baseline);
  ctx.restore();
}

/** What an export of the project in `dir` draws over its frames: the mark, for a clip Clip Studio made, on Free. */
export async function watermarkFor(dir: string): Promise<typeof drawWatermark | undefined> {
  if (!clipsWatermarked() || (await projectMaker(dir)) !== "clip-studio") return undefined;
  await watermarkFont();
  return drawWatermark;
}

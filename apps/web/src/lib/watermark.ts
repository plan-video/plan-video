/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { MARK_BOX, MARK_PATH } from "@/components/brand/logo";
import { clipsWatermarked } from "@/lib/paid-tools";
import { projectMaker } from "@/projects/host";

const FONT_FAMILY = "Inter, system-ui, sans-serif";
const fontAt = (size: number) => `600 ${size}px ${FONT_FAMILY}`;

/** Canvas text falls back to another font until Inter is loaded, so draw after this settles. */
export const watermarkFont = () => document.fonts.load(fontAt(40)).then(() => undefined, () => undefined);

const [boxX, boxY, boxWidth, boxHeight] = MARK_BOX.split(" ").map(Number) as [number, number, number, number];
let mark: Path2D | undefined;

/**
 * The plan.video mark in the frame's top right: under the feeds' own icons in that corner, above their
 * buttons down the right side, and clear of Clip Studio's channel tag (top left), hook and killfeed.
 */
export function drawWatermark(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const unit = Math.min(width, height);
  const size = unit * 0.036;
  const top = height > width ? height * 0.1 : height * 0.06;
  const baseline = top + size;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
  ctx.shadowBlur = size * 0.35;
  ctx.shadowOffsetY = size * 0.04;
  ctx.font = fontAt(size);
  ctx.letterSpacing = `${-0.03 * size}px`;
  ctx.textBaseline = "alphabetic";

  // The squirrel stands on the text's baseline, one cap high, as in the app's own logo.
  const scale = (size * 0.73 * 1.1) / boxHeight;
  const squirrel = boxWidth * scale + size * 0.3;
  const plan = ctx.measureText("plan").width + size * 0.09;
  const playHeight = size * 0.4;
  const playWidth = size * 0.38;
  const play = playWidth + size * 0.11;
  // Inside the safe area the network previews draw, which keeps 13% clear on the right.
  let at = width * (height > width ? 0.87 : 0.95) - (squirrel + plan + play + ctx.measureText("video").width);

  ctx.save();
  ctx.translate(at, baseline - boxHeight * scale);
  ctx.scale(scale, scale);
  ctx.translate(-boxX, -boxY);
  ctx.fill((mark ??= new Path2D(MARK_PATH)));
  ctx.restore();
  at += squirrel;
  ctx.fillText("plan", at, baseline);
  at += plan;
  // The play triangle that stands for the dot.
  ctx.beginPath();
  ctx.moveTo(at, baseline);
  ctx.lineTo(at, baseline - playHeight);
  ctx.lineTo(at + playWidth, baseline - playHeight / 2);
  ctx.closePath();
  ctx.fill();
  at += play;
  ctx.fillText("video", at, baseline);
  ctx.restore();
}

/** What an export of the project in `dir` draws over its frames: the mark, for a clip Clip Studio made, on Free. */
export async function watermarkFor(dir: string): Promise<typeof drawWatermark | undefined> {
  if (!clipsWatermarked() || (await projectMaker(dir)) !== "clip-studio") return undefined;
  await watermarkFont();
  return drawWatermark;
}

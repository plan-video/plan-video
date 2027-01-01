/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A teammate's name tag, which says whose words the captions show: their agent's face and name.

import { KILLFEED_FONT, loadKillfeedFont } from "@/lib/killfeed";
import { killfeedAgent } from "@/lib/killfeed-assets";

import type { TalkerPicture } from "@/lib/clip-short";

/** In px of the 1080-wide frame. */
export const TAG_HEIGHT = 72;
const FACE = 72;
const TEXT = 38;
const PADDING = { left: 14, right: 20 };
const RADIUS = 14;
/** Drawn bigger than it shows, for posts in more than 1080p. */
const SCALE = 2;

/** Null for an agent there's no picture of. */
export async function talkerTag(agent: string): Promise<TalkerPicture | null> {
  // The voice list shows Veto's ultimate as an icon of its own.
  const known = killfeedAgent(agent.replace(/ Ult$/, ""));
  if (!known) return null;
  const face = new Image();
  face.src = known.icon;
  await Promise.all([face.decode(), loadKillfeedFont().catch(() => {})]);

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `700 ${TEXT}px "${KILLFEED_FONT}"`;
  ctx.font = font;
  const width = Math.ceil(FACE + PADDING.left + ctx.measureText(known.name).width + PADDING.right);
  canvas.width = width * SCALE;
  canvas.height = TAG_HEIGHT * SCALE;
  ctx.scale(SCALE, SCALE);
  ctx.imageSmoothingQuality = "high";
  ctx.beginPath();
  ctx.roundRect(0, 0, width, TAG_HEIGHT, RADIUS);
  ctx.clip();
  ctx.fillStyle = "rgba(14, 15, 17, 0.82)";
  ctx.fillRect(0, 0, width, TAG_HEIGHT);
  // Behind the face, as some are as dark as the tag.
  ctx.fillStyle = "#3f8f81";
  ctx.fillRect(0, 0, FACE, FACE);
  ctx.drawImage(face, 0, 0, FACE, FACE);
  ctx.font = font;
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.fillText(known.name, FACE + PADDING.left, TAG_HEIGHT / 2 + 2);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob && { blob, width: canvas.width, height: canvas.height, size: width };
}

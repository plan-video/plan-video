/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Who says what the captions show: a teammate's name over the words, in the captions' own font.

import { killfeedAgent } from "@/lib/killfeed-assets";

import type { TextLook } from "@plan.video/runtime";
import type { TalkerPicture, TalkerTag } from "@/lib/clip-short";

/** In px of the 1080-wide frame. */
export const TAG_HEIGHT = 72;
const TEXT = 46;
const BASELINE = 54;
const FACE = { size: 56, y: 9, gap: 14 };
/** Room at the sides for the shadow. */
const SIDE = 14;
/** Drawn bigger than it shows, for posts in more than 1080p. */
const SCALE = 2;

/** One each, bright enough to read on a game. */
const COLORS: Record<string, string> = {
  Astra: "#B07CFF", Breach: "#FF8A3D", Brimstone: "#FF9B4A", Chamber: "#E8C15A", Clove: "#FF86C8", Cypher: "#D9DEE8", Deadlock: "#8FC3FF", Fade: "#C9B8A8", Gekko: "#A6F04B",
  Harbor: "#2FC7B5", Hush: "#C58BFF", ISO: "#8E7BFF", Jett: "#9BE4FF", Kayo: "#6FA8FF", Killjoy: "#FFD93B", Miks: "#FF6FB5", Neon: "#4F9DFF", Omen: "#8C93FF", Phoenix: "#FF8F2E",
  Raze: "#FFA02E", Reyna: "#D56BFF", Sage: "#4FE3C4", Skye: "#7FD957", Sova: "#6CB8FF", Tejo: "#FFB866", Veto: "#58D6C9", Viper: "#4BE07A", Vyse: "#A99BFF", Waylay: "#FFC46B", Yoru: "#5A7BFF",
};

/** `look`: the captions', whose font has to be loaded by now. Null for an agent there's no picture of. */
export async function talkerTag(agent: string, tag: TalkerTag, look: TextLook): Promise<TalkerPicture | null> {
  // The voice list shows Veto's ultimate as an icon of its own.
  const known = killfeedAgent(agent.replace(/ Ult$/, ""));
  if (!known) return null;
  const color = COLORS[known.name] ?? "#FFFFFF";
  const name = look.textCase === "upper" ? known.name.toUpperCase() : look.textCase === "lower" ? known.name.toLowerCase() : known.name;
  const face = tag === "picture" ? new Image() : null;
  if (face) {
    face.src = known.icon;
    await face.decode();
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `${look.italic ? "italic " : ""}${look.weight} ${Math.round(TEXT * look.size)}px "${look.font}", sans-serif`;
  ctx.font = font;
  const left = SIDE + (face ? FACE.size + FACE.gap : 0);
  const width = Math.ceil(left + ctx.measureText(name).width + SIDE);
  canvas.width = width * SCALE;
  canvas.height = TAG_HEIGHT * SCALE;
  ctx.scale(SCALE, SCALE);
  ctx.imageSmoothingQuality = "high";
  if (face) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(SIDE + FACE.size / 2, FACE.y + FACE.size / 2, FACE.size / 2, 0, 2 * Math.PI);
    ctx.clip();
    // Behind the face, which is cut out.
    ctx.fillStyle = color;
    ctx.fillRect(SIDE, FACE.y, FACE.size, FACE.size);
    ctx.drawImage(face, SIDE, FACE.y, FACE.size, FACE.size);
    ctx.restore();
  }
  ctx.font = font;
  ctx.fillStyle = face ? "#FFFFFF" : color;
  ctx.shadowColor = "rgba(0, 0, 0, 0.7)";
  // A canvas's shadow isn't scaled with what it draws.
  ctx.shadowBlur = 10 * SCALE;
  ctx.shadowOffsetY = 2 * SCALE;
  ctx.fillText(name, left, BASELINE);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob && { blob, width: canvas.width, height: canvas.height, size: width };
}

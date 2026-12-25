/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What social stickers are drawn with: the networks' marks, and shapes and words on a canvas. Sizes are px on a
// 1080-wide frame.

import { KICK, TWITCH } from "@/lib/clip-tag";
import { socialPlatform, type PlatformId } from "@/lib/social";

import type { WebFonts } from "@plan.video/runtime";

export type StickerNetwork = "twitch" | "youtube" | "kick" | "tiktok" | "instagram" | "x" | "facebook" | "threads" | "discord" | "bluesky" | "pinterest" | "linkedin";

export type Network = {
  id: StickerNetwork;
  label: string;
  path: string;
  /** The parts of the mark that show through it, and their colour when it stands alone. */
  inner?: { path: string; color: string };
  /** Its own colour, what reads on that, and a shade of it that reads on white. */
  color: string;
  on: string;
  deep: string;
  /** The mark standing alone on a video. */
  alone: string;
  page(name: string): string;
};

const DISCORD = "M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z";
const INSTAGRAM = "instagram";
/** TikTok, X and Threads: black, so on a dark ground their edge has to be drawn. */
const BLACK = "#111111";
export const DARK = "#111214";
const glyph = (id: PlatformId) => socialPlatform(id).logo;

export const STICKER_NETWORKS: readonly Network[] = [
  { id: "twitch", label: "Twitch", path: TWITCH, inner: { path: "M20.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z", color: "#FFFFFF" }, color: "#9146FF", on: "#FFFFFF", deep: "#772CE8", alone: "#9146FF", page: (name) => `twitch.tv/${name}` },
  { id: "youtube", label: "YouTube", path: glyph("youtube"), inner: { path: "M9.545 15.568V8.432L15.818 12z", color: "#FFFFFF" }, color: "#FF0000", on: "#FFFFFF", deep: "#E60000", alone: "#FF0000", page: (name) => `youtube.com/@${name}` },
  { id: "kick", label: "Kick", path: KICK, color: "#53FC18", on: "#0B0E0F", deep: "#0E9F0A", alone: "#53FC18", page: (name) => `kick.com/${name}` },
  { id: "tiktok", label: "TikTok", path: glyph("tiktok"), color: BLACK, on: "#FFFFFF", deep: BLACK, alone: "#FFFFFF", page: (name) => `tiktok.com/@${name}` },
  { id: "instagram", label: "Instagram", path: glyph("instagram"), color: INSTAGRAM, on: "#FFFFFF", deep: INSTAGRAM, alone: INSTAGRAM, page: (name) => `instagram.com/${name}` },
  { id: "x", label: "X", path: glyph("x"), color: BLACK, on: "#FFFFFF", deep: BLACK, alone: "#FFFFFF", page: (name) => `x.com/${name}` },
  { id: "facebook", label: "Facebook", path: glyph("facebook"), inner: { path: "M6 5h12v19H6z", color: "#FFFFFF" }, color: "#0866FF", on: "#FFFFFF", deep: "#0866FF", alone: "#0866FF", page: (name) => `facebook.com/${name}` },
  { id: "threads", label: "Threads", path: glyph("threads"), color: BLACK, on: "#FFFFFF", deep: BLACK, alone: "#FFFFFF", page: (name) => `threads.com/@${name}` },
  { id: "discord", label: "Discord", path: DISCORD, inner: { path: "M5 9.5h14v6.5H5z", color: "#FFFFFF" }, color: "#5865F2", on: "#FFFFFF", deep: "#4752E0", alone: "#5865F2", page: (name) => `discord.gg/${name}` },
  { id: "bluesky", label: "Bluesky", path: glyph("bluesky"), color: "#1185FE", on: "#FFFFFF", deep: "#0A7AFF", alone: "#1185FE", page: (name) => (name.includes(".") ? `@${name}` : `@${name}.bsky.social`) },
  { id: "pinterest", label: "Pinterest", path: glyph("pinterest"), inner: { path: "M6.5 5h11v16h-11z", color: "#FFFFFF" }, color: "#E60023", on: "#FFFFFF", deep: "#E60023", alone: "#E60023", page: (name) => `pinterest.com/${name}` },
  { id: "linkedin", label: "LinkedIn", path: glyph("linkedin"), inner: { path: "M2.5 2.5h19v19h-19z", color: "#FFFFFF" }, color: "#0A66C2", on: "#FFFFFF", deep: "#0A66C2", alone: "#0A66C2", page: (name) => `linkedin.com/in/${name}` },
];

export const networkOf = (id: StickerNetwork): Network => STICKER_NETWORKS.find((network) => network.id === id)!;

/** Its colour as CSS. */
export const networkTile = (network: Network): string => (network.color === INSTAGRAM ? socialPlatform(INSTAGRAM).background : network.color);

export type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
export type Font = { family: keyof typeof WebFonts; weight: number };

export const clamp = (value: number) => Math.min(1, Math.max(0, value));
/** How far `time` is from `from` to `to`. */
export const part = (time: number, from: number, to: number) => clamp((time - from) / (to - from));
export const easeOut = (x: number) => 1 - (1 - x) ** 4;
export const easeIn = (x: number) => x ** 3;
export const easeBoth = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
/** Lands a little past, then settles. */
export const spring = (x: number, past = 1.2) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 + (past + 1) * (x - 1) ** 3 + past * (x - 1) ** 2);
/** Up and back down between the two times. */
export const bump = (time: number, from: number, to: number) => Math.sin(part(time, from, to) * Math.PI);
export const mix = (from: number, to: number, x: number) => from + (to - from) * x;

const css = (font: Font, size: number) => `${font.weight} ${size}px "${font.family}", "Inter", sans-serif`;

export function widthOf(ctx: Context, text: string, font: Font, size: number): number {
  ctx.font = css(font, size);
  return ctx.measureText(text).width;
}

/** The colour across a box: Instagram's is a gradient. */
export function inkOf(ctx: Context, color: string, x: number, y: number, width: number, height: number): string | CanvasGradient {
  if (color !== INSTAGRAM) return color;
  const gradient = ctx.createLinearGradient(x, y + height, x + width, y);
  for (const [stop, value] of [[0, "#FEDA75"], [0.25, "#FA7E1E"], [0.5, "#D62976"], [0.78, "#962FBF"], [1, "#4F5BD5"]] as const) gradient.addColorStop(stop, value);
  return gradient;
}

export type Pose = { x?: number; y?: number; scale?: number; scaleX?: number; scaleY?: number; rotate?: number; alpha?: number };

/** Draws moved, turned and sized about a point. */
export function posed(ctx: Context, cx: number, cy: number, pose: Pose, draw: () => void) {
  const { scale = 1, scaleX = 1, scaleY = 1, alpha = 1 } = pose;
  if (alpha <= 0 || scale * scaleX === 0 || scale * scaleY === 0) return;
  ctx.save();
  ctx.globalAlpha *= clamp(alpha);
  ctx.translate(cx + (pose.x ?? 0), cy + (pose.y ?? 0));
  if (pose.rotate) ctx.rotate((pose.rotate * Math.PI) / 180);
  ctx.scale(scale * scaleX, scale * scaleY);
  ctx.translate(-cx, -cy);
  draw();
  ctx.restore();
}

export function box(ctx: Context, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(0, width), height, Math.min(radius, Math.max(0, width) / 2, height / 2));
}

export function fillBox(ctx: Context, color: string, x: number, y: number, width: number, height: number, radius: number, shade = 0) {
  if (width <= 0) return;
  box(ctx, x, y, width, height, radius);
  ctx.fillStyle = inkOf(ctx, color, x, y, width, height);
  ctx.fill();
  if (shade) {
    ctx.fillStyle = `rgba(0,0,0,${shade})`;
    ctx.fill();
  }
}

export function clipped(ctx: Context, x: number, y: number, width: number, height: number, radius: number, draw: () => void) {
  if (width <= 0) return;
  ctx.save();
  box(ctx, x, y, width, height, radius);
  ctx.clip();
  draw();
  ctx.restore();
}

/** Past the edge of any canvas a sticker is drawn on. */
const AWAY = 6000;

/** The drawing with one shadow under all of it, so its parts don't shade one another. It can't clip: only the shadow
 *  lands on the canvas on the first pass. */
export function shadowed(ctx: Context, blur: number, drop: number, alpha: number, draw: () => void) {
  ctx.save();
  // Shadows ignore the canvas's scale.
  const { a, b, c, d, e, f } = ctx.getTransform();
  const scale = Math.hypot(a, b);
  ctx.setTransform(a, b, c, d, e - AWAY, f);
  ctx.shadowColor = `rgba(0,0,0,${alpha})`;
  ctx.shadowBlur = blur * scale;
  ctx.shadowOffsetX = AWAY;
  ctx.shadowOffsetY = drop * scale;
  draw();
  ctx.restore();
  draw();
}

export type Write = { color: string; outline?: { color: string; width: number }; align?: "left" | "center" };

/** Words with their capitals centred on `y`. */
export function write(ctx: Context, text: string, font: Font, size: number, x: number, y: number, look: Write) {
  ctx.font = css(font, size);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = look.align ?? "left";
  const base = y + ctx.measureText("H").actualBoundingBoxAscent / 2;
  if (look.outline) {
    ctx.lineJoin = "round";
    ctx.lineWidth = look.outline.width * 2;
    ctx.strokeStyle = look.outline.color;
    ctx.strokeText(text, x, base);
  }
  const width = look.color === INSTAGRAM ? ctx.measureText(text).width : 0;
  ctx.fillStyle = inkOf(ctx, look.color, look.align === "center" ? x - width / 2 : x, y - size / 2, width, size);
  ctx.fillText(text, x, base);
}

export type LogoLook = "own" | "paper" | "tile" | "disc" | { color: string; outline?: { color: string; width: number } };

/** The mark in its own colours, or in one. */
export function mark(ctx: Context, network: Network, cx: number, cy: number, size: number, look: { color?: string; outline?: { color: string; width: number } } = {}) {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 24, size / 24);
  const path = new Path2D(network.path);
  if (look.outline) {
    ctx.lineJoin = "round";
    ctx.lineWidth = (look.outline.width * 2 * 24) / size;
    ctx.strokeStyle = look.outline.color;
    ctx.stroke(path);
  }
  if (!look.color) {
    if (network.inner) {
      ctx.fillStyle = network.inner.color;
      ctx.fill(new Path2D(network.inner.path));
    }
    if (network.id === "tiktok") {
      // Its note sits on cyan and pink echoes.
      for (const [by, echo] of [[-0.7, "#25F4EE"], [0.7, "#FE2C55"]] as const) {
        ctx.save();
        ctx.translate(by, by);
        ctx.fillStyle = echo;
        ctx.fill(path);
        ctx.restore();
      }
    }
  }
  ctx.fillStyle = inkOf(ctx, look.color ?? network.alone, 0, 0, 24, 24);
  ctx.fill(path);
  ctx.restore();
}

/** A logo: its mark alone on the video or on white, on a tile or a disc of its colour, or in one colour. */
export function logo(ctx: Context, network: Network, cx: number, cy: number, size: number, look: LogoLook) {
  if (look === "own") return mark(ctx, network, cx, cy, size);
  if (look === "paper") return mark(ctx, network, cx, cy, size, network.alone === "#FFFFFF" || network.id === "kick" ? { color: network.deep } : {});
  if (typeof look === "object") return mark(ctx, network, cx, cy, size, look);
  const radius = look === "disc" ? size / 2 : size * 0.26;
  brand(ctx, network, cx - size / 2, cy - size / 2, size, size, radius);
  mark(ctx, network, cx, cy, size * 0.56, { color: network.on });
}

export const rowWidth = (count: number, size: number, gap: number) => count * size + (count - 1) * gap;

/** Every logo side by side from `x`, each posed on its own. */
export function logos(ctx: Context, networks: Network[], x: number, cy: number, size: number, gap: number, look: LogoLook, pose?: (index: number) => Pose) {
  networks.forEach((network, i) => {
    const cx = x + size / 2 + i * (size + gap);
    posed(ctx, cx, cy, pose?.(i) ?? {}, () => logo(ctx, network, cx, cy, size, look));
  });
}

function edge(ctx: Context, x: number, y: number, width: number, height: number, radius: number, color: string, line = 2.5) {
  if (width <= line) return;
  box(ctx, x + line / 2, y + line / 2, width - line, height - line, radius - line / 2);
  ctx.lineWidth = line;
  ctx.strokeStyle = color;
  ctx.stroke();
}

/** A box of the network's colour. */
export function brand(ctx: Context, network: Network, x: number, y: number, width: number, height: number, radius: number) {
  fillBox(ctx, network.color, x, y, width, height, radius);
  if (network.color === BLACK) edge(ctx, x, y, width, height, radius, "rgba(255,255,255,0.2)");
}

export type Ground = "white" | "dark" | "glass" | "brand";

/** What a name sits on. */
export function ground(ctx: Context, kind: Ground, network: Network, x: number, y: number, width: number, height: number, radius: number) {
  if (kind === "brand") return brand(ctx, network, x, y, width, height, radius);
  fillBox(ctx, kind === "white" ? "#FFFFFF" : kind === "dark" ? "#141518" : "rgba(18,19,22,0.52)", x, y, width, height, radius);
  if (kind === "dark") edge(ctx, x, y, width, height, radius, "rgba(255,255,255,0.1)");
  if (kind === "glass") edge(ctx, x, y, width, height, radius, "rgba(255,255,255,0.28)");
}

/** What reads on it. */
export const inkOn = (kind: Ground, network: Network) => (kind === "white" ? DARK : kind === "brand" ? network.on : "#FFFFFF");

/** A pointer that comes in, presses at `press`, and goes. Its tip lands on (x, y). */
export function pointer(ctx: Context, time: number, press: number, x: number, y: number) {
  const come = easeOut(part(time, press - 0.6, press - 0.08));
  const go = easeIn(part(time, press + 0.4, press + 0.75));
  posed(ctx, x, y, { x: mix(46, 0, come) + go * 40, y: mix(40, 0, come) + go * 34, alpha: Math.min(part(time, press - 0.6, press - 0.4), 1 - go), scale: 1 - 0.16 * bump(time, press - 0.08, press + 0.16) }, () => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(2.5, 2.5);
    const arrow = new Path2D("M0 0V17.2L4 13.6L6.7 19.9L10 18.5L7.3 12.3H12.6Z");
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = DARK;
    ctx.stroke(arrow);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill(arrow);
    ctx.restore();
  });
}

export function tick(ctx: Context, cx: number, cy: number, size: number, color: string, drawn: number) {
  if (drawn <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.42, cy + size * 0.02);
  ctx.lineTo(cx - size * 0.1, cy + size * 0.32);
  ctx.lineTo(cx + size * 0.44, cy - size * 0.3);
  ctx.setLineDash([size * 1.4 * drawn, size * 3]);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = size * 0.2;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}

// From Lucide (ISC), closed so they can be filled.
const ICONS = {
  bell: ["M10.268 21a2 2 0 0 0 3.464 0", "M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326z"],
  heart: ["M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5z"],
  thumb: ["M7 10h-3a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1.4V10z", "M9 21V9.6L12 2a3.13 3.13 0 0 1 3 3.88L14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H10a1 1 0 0 1-1-1z"],
  link: ["m11 6 1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13", "m13 18-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11", "m9 15 6-6"],
  lock: ["M7 11V7a5 5 0 0 1 10 0v4", "M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z"],
  plus: ["M5 12h14", "M12 5v14"],
};

export function icon(ctx: Context, name: keyof typeof ICONS, cx: number, cy: number, size: number, color: string) {
  const open = name === "link" || name === "plus";
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.lineWidth = open ? 2.8 : name === "thumb" ? 1 : 2;
  ctx.fillStyle = ctx.strokeStyle = color;
  ICONS[name].forEach((part, i) => {
    const path = new Path2D(part);
    ctx.stroke(path);
    if (!open && !(name === "lock" && i === 0)) ctx.fill(path);
  });
  ctx.restore();
}

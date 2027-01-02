/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Draws a clip as its post will look, from the small preview copy: the same layout maths as the
// project, the captions' look and the hook. The project itself renders the final video.

import { cubicBezier } from "animejs";
import { AnimationPhase, AnimationType, NEUTRAL_GRADE, Token, WebFonts, drawText, emojiReady, faceDescriptors, getTextLook, glowFilter, sideBlurFilter, gradeFilterUrl, poseAnimation, textBoxes, type AnimationPose, type GradeValues, type TextLook } from "@plan.video/runtime";

import { chatBoxArea, chatKey, chatLookOf, chatMotion, chatPlaces, clipChats, drawChat, paintChatBox } from "@/lib/clip-chat-messages";
import { PLAIN_CAPTIONS, clipPictures, captionStyleOf, clipLines, clipWords, ownCaptionPlace, type ClipWord, hookImages, hookLookKey, hookMotionOf, killMotion, killPlace, postGrade, postHook, postVisuals, type ClipCaptionStyle, type ClipEdit } from "@/lib/clip-studio";
import { SHINE_BANDS, SHINE_SLANT, shineAt, VIBRATE_SECONDS } from "@/lib/killfeed-feed";
import { CAPTION_SHAKE_SECONDS, HOOK_OUT_SECONDS, KILL_IN_SECONDS, KILL_OUT_SECONDS, HOOK_IMAGE_DELAY, captionHalf, tagRoom, IMAGE_OUT_SECONDS, IMAGE_POP_SECONDS, PICTURE_LOOP_SECONDS, captionImageBox, captionsClearOfKills, captionsPlace, dropKeys, tagBox, hookAccents, hookColors, hookImageBoxes, hookInSeconds, hookMiddle, hookSecondsBeside, killfeedBoxes, killYAt, postLayout, type HookKey, type KillBox, type KillFrame, type PictureIn, type PictureLoop, type PictureOut, type PostLines, restyledLook } from "@/lib/post-builder";
import { TAG_HEIGHT } from "@/lib/talker-tag";
import { LAYOUT_HEIGHT, LAYOUT_WIDTH, layoutLines, slotView, type Box, type Slot } from "@/lib/stream-layouts";
import { bakeKey, bakePicture, pictureMotion, pictureStyleOf } from "@/lib/clip-pictures";
import { forgetGifs, movingDrawn, type MovingDrawn } from "./moving-pictures";
import { clipLength, toBroadcast } from "@/lib/clip-cuts";
import { layoutAt } from "@/lib/clip-layouts";
import { textAlignOf, textWindow, type ClipText } from "@/lib/clip-texts";
import { visualPose } from "@/lib/clip-visual-effects";
import { t } from "@/lib/i18n";
import { TAG_FONT, bakeTag, clipTagOf, tagBakeKey, tagIn, tagShown, tagWindow, tagWords } from "@/lib/clip-tag";
import { loadOwnFonts } from "@/lib/own-fonts";

import type { DrawnKill } from "./clip-killfeed";

import type { StreamVideo } from "@/lib/stream-clips";
import { drawWatermark, markSide } from "@/lib/watermark";
import type { MarkSide } from "@/projects";

const LINGER = 0.3;
const POP_SECONDS = 0.16;

const loading = new Map<string, Promise<void>>();

/** Loads a look's face once; `onReady` redraws when it arrives. */
export function useFont(look: TextLook, onReady: () => void): void {
  void fontReady(look).then(onReady);
}

/** Settles once a look's face is loaded, or can't be. */
export function fontReady(look: Pick<TextLook, "font" | "weight">): Promise<void> {
  const key = `${look.font} ${look.weight}`;
  if (typeof FontFace === "undefined") return Promise.resolve();
  let pending = loading.get(key);
  if (!pending) {
    const source = Object.hasOwn(WebFonts, look.font) ? WebFonts[look.font as keyof typeof WebFonts] : null;
    if (!source) return loadOwnFonts();
    const face = new FontFace(look.font, `url(${source.url})`, faceDescriptors(look.font, String(look.weight)));
    pending = face.load().then((loaded) => void document.fonts.add(loaded)).catch(() => {});
    loading.set(key, pending);
  }
  return pending;
}

/** How a caption style's words look; one without a look of its own is plain white. */
export const styleLook = (style: Pick<ClipCaptionStyle, "look">): TextLook => (style.look && getTextLook(style.look)) || PLAIN_CAPTIONS;

export const captionLook = (clip: ClipEdit): TextLook => styleLook(captionStyleOf(clip.captions));

export const hookLook = (clip: ClipEdit): TextLook => getTextLook(hookLookKey(clip.hook)) ?? getTextLook("hook")!;

export const textLook = (text: ClipText): TextLook => restyledLook(getTextLook(text.look) ?? getTextLook("hook")!, text);

type Words = { words: ClipWord[]; start: number; end: number };

/** Groups of up to `most` words, a new one at each sentence mark and pause, as the captions read them. */
export function captionGroups(words: ClipWord[], most: number): Words[] {
  const groups: Words[] = [];
  let current: ClipWord[] = [];
  const flush = () => {
    if (current.length) groups.push({ words: current, start: current[0]!.start, end: current[current.length - 1]!.end });
    current = [];
  };
  for (const word of words) {
    const previous = current[current.length - 1];
    if (previous && (word.start - previous.end > 0.45 || current.length >= most)) flush();
    current.push(word);
    if (/[.!?,;]$/.test(word.text)) flush();
  }
  flush();
  return groups;
}

function groupAt(groups: Words[], time: number): Words | null {
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i]!;
    const next = groups[i + 1];
    const until = Math.min(group.end + LINGER, next ? next.start : Infinity);
    if (time >= group.start && time < until) return group;
  }
  return null;
}

const cased = (text: string, look: TextLook) => (look.textCase === "upper" ? text.toUpperCase() : look.textCase === "lower" ? text.toLowerCase() : text);

function setFont(ctx: CanvasRenderingContext2D, look: TextLook, size: number) {
  ctx.font = `${look.italic ? "italic " : ""}${look.weight} ${size}px "${look.font}"`;
  ctx.letterSpacing = look.letterSpacing ? `${look.letterSpacing * size}px` : "0px";
}

/** Lines of words that fit `width`, at the font already set. */
function wrap(ctx: CanvasRenderingContext2D, words: string[], width: number): string[][] {
  const lines: string[][] = [];
  let line: string[] = [];
  for (const word of words) {
    const tried = [...line, word].join(" ");
    if (line.length && ctx.measureText(tried).width > width) {
      lines.push(line);
      line = [word];
    } else line.push(word);
  }
  if (line.length) lines.push(line);
  return lines;
}

/** A run of text in a look: shadows, then the widest outline first, then the fill. */
function paintText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, look: TextLook, size: number, fill: string | null, picture?: CanvasPattern | null) {
  ctx.lineJoin = "round";
  const colour = fill ?? (typeof look.fill === "string" ? look.fill : look.fill.from);
  // As the project draws it: an outlined text's shadow is its widest outline's silhouette, and a boxed one's is its box's.
  const widest = look.strokes?.reduce((best, stroke) => (stroke.width > best.width ? stroke : best));
  for (const shadow of look.box ? [] : look.shadows ?? []) {
    ctx.save();
    ctx.shadowColor = withOpacity(shadow.color, shadow.opacity ?? 1);
    ctx.shadowBlur = shadow.blur * size;
    ctx.shadowOffsetX = (shadow.x ?? 0) * size;
    ctx.shadowOffsetY = (shadow.y ?? 0) * size;
    if (widest) {
      ctx.strokeStyle = widest.color;
      ctx.lineWidth = widest.width * size;
      drawText(ctx, text, x, y, true);
    } else {
      ctx.fillStyle = colour;
      drawText(ctx, text, x, y);
    }
    ctx.restore();
  }
  for (const stroke of look.strokes ?? []) {
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width * size;
    drawText(ctx, text, x, y, true);
  }
  ctx.fillStyle = colour;
  drawText(ctx, text, x, y);
  if (!picture) return;
  ctx.fillStyle = picture;
  drawText(ctx, text, x, y);
}

/** A look's box behind each line, centred on x = 0 at the font already set, laid out as the project lays it out. */
function paintBoxes(ctx: CanvasRenderingContext2D, texts: string[], ys: number[], size: number, color: string, shadows: TextLook["shadows"] = []) {
  const lines = texts.map((text, row) => {
    const token = new Token({ chars: text, offset: 0, metrics: ctx.measureText(text), ranges: [] });
    token.setLine({ offsetX: 0, offsetY: ys[row]!, baseline: 0, height: size * 1.2 });
    return [token];
  });
  ctx.save();
  ctx.beginPath();
  for (const rect of textBoxes(lines, size)) ctx.roundRect(rect.x, rect.y, rect.width, rect.height, rect.radii);
  for (const shadow of shadows) {
    ctx.save();
    ctx.shadowColor = withOpacity(shadow.color, shadow.opacity ?? 1);
    ctx.shadowBlur = shadow.blur * size;
    ctx.shadowOffsetX = (shadow.x ?? 0) * size;
    ctx.shadowOffsetY = (shadow.y ?? 0) * size;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function withOpacity(color: string, opacity: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return color;
  const n = Number.parseInt(hex, 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${opacity})`;
}

/** The pop the captions and hook come in with: up past full size, then settling. */
function popScale(age: number): number {
  if (age >= POP_SECONDS * 2) return 1;
  if (age < POP_SECONDS) return 0.6 + (age / POP_SECONDS) * 0.5;
  return 1.1 - ((age - POP_SECONDS) / POP_SECONDS) * 0.1;
}

/** Caption groups by clip: the editor hands over a new plain copy on every edit, so one copy's groups never change. */
const grouped = new WeakMap<ClipEdit, Words[]>();

/**
 * The caption last drawn on a canvas, at rest in layout px, for dragging: `from`–`to` when its words start on the clip's clock,
 * `own` where it was moved on its own. `shared` is the middle of the rest as a share of the height, `auto` where Auto puts it.
 */
export type DrawnCaption = { box: Box; from: number; to: number; own: number | undefined; shared: number };
const drawnCaptions = new WeakMap<CanvasRenderingContext2D, { caption: DrawnCaption | null; auto: number | null }>();

export function captionsDrawn(ctx: CanvasRenderingContext2D): { caption: DrawnCaption | null; auto: number | null } {
  return drawnCaptions.get(ctx) ?? { caption: null, auto: null };
}

/** Where a caption moved on its own sits: its first moved word's place. */
const ownPlace = (words: ClipWord[]) => words.find((word) => word.y !== undefined)?.y;

function drawCaptions(ctx: CanvasRenderingContext2D, clip: ClipEdit, time: number, scale: number, shared: number): DrawnCaption | null {
  const style = captionStyleOf(clip.captions);
  const look = captionLook(clip);
  let groups = grouped.get(clip);
  if (!groups) grouped.set(clip, (groups = captionGroups(clipWords(clip), Math.max(1, clip.captions.words))));
  const group = groupAt(groups, time);
  if (!group) return null;
  const own = ownPlace(group.words);
  const middle = own === undefined ? shared : own * LAYOUT_HEIGHT * scale;
  const size = clip.captions.size * scale;
  setFont(ctx, look, size);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const texts = group.words.map((word) => cased(word.text, look));
  const lines = wrap(ctx, texts, (LAYOUT_WIDTH - 160) * scale);
  const leading = size * 1.15;
  const cx = (LAYOUT_WIDTH / 2) * scale;
  const pop = style.preset === "pop" || style.preset === "classic" ? popScale(time - group.start) : 1;
  const accent = style.colors?.[0] ?? "#FFE14D";
  const wide = Math.max(...lines.map((line) => ctx.measureText(line.join(" ")).width)) / scale;
  const tall = (lines.length * leading) / scale;
  const box = { x: LAYOUT_WIDTH / 2 - wide / 2, y: middle / scale - tall / 2, width: wide, height: tall };
  const caption = { box, from: group.words[0]!.start, to: group.words[group.words.length - 1]!.start, own, shared: shared / scale / LAYOUT_HEIGHT };

  ctx.save();
  if (clip.captions.shake) {
    const pose: AnimationPose = { opacity: 1, volume: 0, scaleX: 1, scaleY: 1, rotation: 0, offsetX: 0, offsetY: 0, blur: 0, chars: "" };
    poseAnimation(pose, AnimationType.JITTER, AnimationPhase.LOOP, (time % CAPTION_SHAKE_SECONDS) / CAPTION_SHAKE_SECONDS, "");
    // About the frame's middle, as the editor turns its caption layer.
    ctx.translate(cx + pose.offsetX * scale, (LAYOUT_HEIGHT / 2 + pose.offsetY) * scale);
    ctx.rotate((pose.rotation * Math.PI) / 180);
    ctx.translate(-cx, (-LAYOUT_HEIGHT / 2) * scale);
  }
  ctx.translate(cx, middle);
  ctx.scale(pop, pop);
  if (look.box) paintBoxes(ctx, lines.map((line) => line.join(" ")), lines.map((_, row) => (row - (lines.length - 1) / 2) * leading), size, look.box, look.shadows);
  let index = 0;
  lines.forEach((line, row) => {
    const y = (row - (lines.length - 1) / 2) * leading;
    const full = line.join(" ");
    const lineWidth = ctx.measureText(full).width;
    let x = -lineWidth / 2;
    for (const word of line) {
      const spoken = group.words[index]!;
      const width = ctx.measureText(word).width;
      const now = time >= spoken.start && time < spoken.end + 0.05;
      const said = time >= spoken.start;
      let fill = clip.captions.color;
      if (style.preset === "box" && now) {
        const pad = size * 0.12;
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.roundRect(x - pad, y - size * 0.62, width + pad * 2, size * 1.2, size * 0.16);
        ctx.fill();
      }
      if (style.preset === "spotlight" && now) fill = accent;
      ctx.save();
      if (style.preset === "rise") {
        const age = time - spoken.start;
        ctx.globalAlpha = said ? Math.min(1, age / 0.15) : 0;
        ctx.translate(0, said ? Math.max(0, 1 - age / 0.15) * size * 0.3 : 0);
      }
      ctx.textAlign = "left";
      paintText(ctx, word, x, y, look, size, fill);
      ctx.restore();
      x += width + ctx.measureText(" ").width;
      index += 1;
    }
  });
  ctx.restore();
  return caption;
}

/**
 * Words in a look at rest, centred on (x, y) and wrapped at `width`, as the clip draws them: for showing a
 * style off the clip. `lit` colours one word, or with `box` the box behind it, as captions light the word being said.
 */
export function drawTextSample(ctx: CanvasRenderingContext2D, text: string, look: TextLook, size: number, x: number, y: number, width: number, lit?: { word: number; color: string; box?: boolean }) {
  ctx.save();
  setFont(ctx, look, size);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const lines = wrap(ctx, cased(text, look).split(/\s+/).filter(Boolean), width);
  const leading = size * 1.15;
  const ys = lines.map((_, row) => y + (row - (lines.length - 1) / 2) * leading);
  if (look.box) {
    ctx.save();
    ctx.translate(x, 0);
    ctx.textAlign = "center";
    paintBoxes(ctx, lines.map((line) => line.join(" ")), ys, size, look.box, look.shadows);
    ctx.restore();
  }
  let index = 0;
  lines.forEach((line, row) => {
    let at = x - ctx.measureText(line.join(" ")).width / 2;
    for (const word of line) {
      const shown = lit?.word === index;
      if (shown && lit.box) {
        const pad = size * 0.12;
        ctx.fillStyle = lit.color;
        ctx.beginPath();
        ctx.roundRect(at - pad, ys[row]! - size * 0.62, ctx.measureText(word).width + pad * 2, size * 1.2, size * 0.16);
        ctx.fill();
      }
      paintText(ctx, word, at, ys[row]!, look, size, shown && !lit.box ? lit.color : null);
      at += ctx.measureText(`${word} `).width;
      index += 1;
    }
  });
  ctx.restore();
}

/** The runtime's ease for fades and slides. */
const easeOut = (progress: number) => 1 - (1 - Math.min(1, Math.max(0, progress))) ** 3;

/** The hook last drawn on a canvas, at rest in layout px, for dragging up or down; `auto` is the middle Auto gives it. */
const drawnHooks = new WeakMap<CanvasRenderingContext2D, { box: Box; auto: number } | null>();

export function hookDrawn(ctx: CanvasRenderingContext2D): { box: Box; auto: number } | null {
  return drawnHooks.get(ctx) ?? null;
}

function drawHook(ctx: CanvasRenderingContext2D, clip: ClipEdit, time: number, scale: number, slots: Slot[], images: PictureImages, seconds: number): { box: Box; auto: number } | null {
  const { hook } = clip;
  const text = hook.text.trim();
  if (!hook.on || !text || time >= seconds) return null;
  const look = hookLook(clip);
  const motion = hookMotionOf(hook);
  const comeIn = hookInSeconds(motion, text, seconds);
  const size = hook.size * look.size * scale;
  setFont(ctx, look, size);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const rows = text.split("\n").map((row) => cased(row, look).split(/\s+/).filter(Boolean));
  const wrapped = (words: string[][]) => words.flatMap((row) => wrap(ctx, row, (LAYOUT_WIDTH - 140) * scale));
  const whole = wrapped(rows);
  let left = motion === "words" && time < comeIn ? Math.floor((time / comeIn) * rows.flat().length) : Infinity;
  const lines =
    left === Infinity
      ? whole
      : wrapped(
          rows.map((row) => {
            const shown = row.slice(0, left);
            left -= shown.length;
            return shown;
          }),
        );
  const leading = size * (look.leading ?? 1.05) * 1.2;
  const placed = postHook(clip);
  if (!placed) return null;
  const middle = hookMiddle(slots, placed) * scale;
  const width = Math.max(...whole.map((line) => ctx.measureText(line.join(" ")).width)) / scale;
  const height = (whole.length * leading) / scale;
  const { y: _moved, ...free } = placed;
  const rest = { box: { x: (LAYOUT_WIDTH - width) / 2, y: middle / scale - height / 2, width, height }, auto: hookMiddle(slots, free) };
  ctx.save();
  let alpha = motion === "drop" || motion === "none" ? 1 : Math.min(1, Math.max(0, (seconds - time) / HOOK_OUT_SECONDS));
  let offset = 0;
  let shift = 0;
  if (motion === "drop") {
    const keys = dropKeys(seconds);
    offset = sampleKeys(keys.offsetY, time) * scale;
    shift = sampleKeys(keys.offsetX, time) * scale;
    const blur = sampleKeys(keys.blur, time) * scale;
    if (blur > 0.1) ctx.filter = `blur(${blur}px)`;
  }
  if (motion === "fade") alpha *= easeOut(time / comeIn);
  if (motion === "slide") {
    const eased = easeOut(time / comeIn);
    alpha *= eased;
    offset = -100 * (1 - eased) * scale;
  }
  ctx.globalAlpha = alpha;
  ctx.translate((LAYOUT_WIDTH / 2) * scale + shift, middle + offset);
  const pictures = hookImages(clip);
  const age = motion === "drop" ? time - HOOK_IMAGE_DELAY : time;
  if (age >= 0)
    hookImageBoxes(slots, placed, pictures).forEach((box, i) => {
      const bitmap = images.get(pictures[i]!.id);
      if (!bitmap || "frame" in bitmap) return;
      const grow = motion === "drop" || motion === "pop" || motion === "words" ? popScale(age) : 1;
      const x = box.x * scale - (LAYOUT_WIDTH / 2) * scale;
      const y = box.y * scale - middle;
      ctx.save();
      ctx.translate(x + (box.width * scale) / 2, y + (box.height * scale) / 2);
      ctx.scale(grow, grow);
      ctx.drawImage(bitmap, (-box.width * scale) / 2, (-box.height * scale) / 2, box.width * scale, box.height * scale);
      ctx.restore();
    });
  const pop = motion === "pop" ? popScale(time) : 1;
  ctx.scale(pop, pop);
  if (motion === "snap" && time < comeIn) {
    const pose: AnimationPose = { opacity: 1, volume: 0, scaleX: 1, scaleY: 1, rotation: 0, offsetX: 0, offsetY: 0, blur: 0, chars: "" };
    poseAnimation(pose, AnimationType.SNAP, AnimationPhase.IN, time / comeIn, "");
    ctx.scale(pose.scaleX, pose.scaleY);
    ctx.globalAlpha = alpha * pose.opacity;
    if (pose.blur > 0) ctx.filter = `blur(${pose.blur * scale}px)`;
  }
  const colors = hookColors(look, hook.color);
  const ys = lines.map((_, row) => (row - (lines.length - 1) / 2) * leading);
  if (colors.box) paintBoxes(ctx, lines.map((line) => line.join(" ")), ys, size, colors.box, look.shadows);
  lines.forEach((line, row) => paintText(ctx, line.join(" "), 0, ys[row]!, look, size, colors.fill));
  for (const accent of hookAccents(look, placed)) {
    const wordsIn = (part: string) => part.split(/\s+/).filter(Boolean).length;
    const from = wordsIn(text.slice(0, accent.start));
    const to = from + wordsIn(text.slice(accent.start, accent.end));
    let index = 0;
    ctx.textAlign = "left";
    ctx.fillStyle = accent.color;
    lines.forEach((line, row) => {
      const [first, last] = [Math.max(0, from - index), Math.min(line.length, to - index)];
      index += line.length;
      if (first >= last) return;
      const before = line.slice(0, first).join(" ");
      drawText(ctx, line.slice(first, last).join(" "), -ctx.measureText(line.join(" ")).width / 2 + ctx.measureText(before && `${before} `).width, ys[row]!);
    });
  }
  ctx.restore();
  return rest;
}

const easings = new Map<string, (progress: number) => number>();

/** As the project's keyframes ease: `cubicBezier(x1,y1,x2,y2)`, else straight. */
function easing(name: string | undefined): (progress: number) => number {
  if (!name) return (progress) => progress;
  let fn = easings.get(name);
  if (!fn) {
    const [x1, y1, x2, y2] = /^cubicBezier\((.+)\)$/.exec(name)?.[1]?.split(",").map(Number) ?? [];
    fn = x1 === undefined ? (progress: number) => progress : cubicBezier(x1, y1!, x2!, y2!);
    easings.set(name, fn);
  }
  return fn;
}

/** A keyframed value at `time`, holding the first and last keyframes outside them. */
function sampleKeys(keys: HookKey[], time: number): number {
  const first = keys[0]!;
  if (time <= first.time) return first.value;
  for (let i = 0; i < keys.length - 1; i++) {
    const from = keys[i]!;
    const to = keys[i + 1]!;
    if (time < to.time) return from.value + (to.value - from.value) * easing(from.easing)((time - from.time) / (to.time - from.time));
  }
  return keys.at(-1)!.value;
}

/** The clip's pictures ready to draw, by id: the hook's as it is, caption ones styled. */
export type DrawnImages = Map<string, CanvasImageSource & { width: number; height: number }>;

/** The clip's pictures ready to draw, a GIF or video by its frame at the moment. */
export type PictureImages = Map<string, (CanvasImageSource & { width: number; height: number }) | MovingDrawn>;

// A picture's file never changes under its id, so it's decoded once; a style redraws only what it changed.
const decoded = new Map<string, Promise<ImageBitmap | null>>();
let baked = new Map<string, ReturnType<typeof bakePicture>>();

/** Decodes the clip's pictures and draws each caption one in its style; ones that fail are left out. */
export async function drawClipImages(clip: ClipEdit): Promise<PictureImages> {
  const drawn: PictureImages = new Map();
  const kept = new Map<string, ReturnType<typeof bakePicture>>();
  forgetGifs(new Set((clip.images ?? []).flatMap((image) => (image.moving ? [image.id] : []))));
  for (const image of clip.images ?? []) {
    if (image.moving && image.on !== "hook") {
      const moving = await movingDrawn(image);
      if (moving) drawn.set(image.id, moving);
      continue;
    }
    let bitmap = decoded.get(image.id);
    if (!bitmap) decoded.set(image.id, (bitmap = createImageBitmap(image.blob).catch(() => null)));
    const source = await bitmap;
    if (!source) continue;
    if (image.on === "hook") {
      drawn.set(image.id, source);
      continue;
    }
    const style = pictureStyleOf(image.style);
    const key = `${image.id}:${bakeKey(style)}`;
    const picture = baked.get(key) ?? kept.get(key) ?? bakePicture(source, style);
    kept.set(key, picture);
    drawn.set(image.id, picture);
  }
  for (const text of clip.texts ?? []) {
    const picture = text.picture;
    if (!picture || drawn.has(TEXT_BOX + picture.id)) continue;
    let bitmap = decoded.get(picture.id);
    if (!bitmap) decoded.set(picture.id, (bitmap = createImageBitmap(picture.blob).catch(() => null)));
    const source = await bitmap;
    if (source) drawn.set(TEXT_BOX + picture.id, source);
  }
  baked = kept;
  return drawn;
}

const ANIMATIONS: Record<Exclude<PictureIn | PictureOut | PictureLoop, "none">, AnimationType> = {
  pop: AnimationType.POP,
  bounce: AnimationType.BOUNCE,
  fade: AnimationType.FADE,
  grow: AnimationType.GROW,
  spin: AnimationType.SPIN,
  blur: AnimationType.BLUR,
  slideUp: AnimationType.SLIDE_UP,
  slideDown: AnimationType.SLIDE_DOWN,
  slideLeft: AnimationType.SLIDE_LEFT,
  slideRight: AnimationType.SLIDE_RIGHT,
  float: AnimationType.FLOAT,
  pulse: AnimationType.PULSE,
  wiggle: AnimationType.WIGGLE,
  shake: AnimationType.SHAKE,
  breathe: AnimationType.BREATHE,
};

/** The clip's pictures by clip, like `grouped`. */
const pictured = new WeakMap<ClipEdit, ReturnType<typeof clipPictures>>();

/** Where each caption picture was last drawn on a canvas, at rest, in layout px: for picking one up. */
const drawnBoxes = new WeakMap<CanvasRenderingContext2D, { id: string; box: Box }[]>();

/** The caption picture drawn at layout point (x, y), the topmost first. */
export function pictureAt(ctx: CanvasRenderingContext2D, x: number, y: number): { id: string; box: Box } | null {
  const boxes = drawnBoxes.get(ctx) ?? [];
  return boxes.findLast(({ box }) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) ?? null;
}

/** The corner of picture `id`'s box within `reach` of layout point (x, y): 0 top left, then clockwise. */
export function pictureCorner(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, reach: number): { corner: number; box: Box } | null {
  const box = drawnBoxes.get(ctx)?.find((entry) => entry.id === id)?.box;
  if (!box) return null;
  const corners = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x + box.width, box.y + box.height],
    [box.x, box.y + box.height],
  ];
  const corner = corners.findIndex(([cx, cy]) => Math.abs(x - cx!) <= reach && Math.abs(y - cy!) <= reach);
  return corner < 0 ? null : { corner, box };
}

/** The pictures over the captions, placed, moving and styled as the project has them. */
function drawCaptionImages(ctx: CanvasRenderingContext2D, clip: ClipEdit, time: number, scale: number, captionsMiddle: number | null, images: PictureImages, selected: string | null, resting: boolean) {
  let shown = pictured.get(clip);
  if (!shown) pictured.set(clip, (shown = clipPictures(clip)));
  const boxes: { id: string; box: Box }[] = [];
  for (const { image, start, end, x } of shown) {
    const picture = images.get(image.id);
    if (!picture || time < start || time >= end) continue;
    const style = { ...pictureMotion(pictureStyleOf(image.style)), ...(x !== undefined ? { x } : {}) };
    const own = captionsMiddle === null ? undefined : ownCaptionPlace(clip, start, end);
    const box = captionImageBox(own === undefined ? captionsMiddle : own * LAYOUT_HEIGHT, { width: picture.width, height: picture.height, x: style.x, y: style.y, row: image.row }, captionHalf(clip.captions.size));
    boxes.push({ id: image.id, box });
    // As the runtime stacks them: the in, then the out (winning where they meet), then the loop on top.
    const pose: AnimationPose = { opacity: 1, volume: 0, scaleX: 1, scaleY: 1, rotation: 0, offsetX: 0, offsetY: 0, blur: 0, chars: "" };
    const age = time - start;
    // The picture being styled holds still while paused, so one just added at the playhead can be seen and dragged.
    if (image.id !== selected || !resting) {
      if (style.in !== "none" && age < IMAGE_POP_SECONDS) poseAnimation(pose, ANIMATIONS[style.in], AnimationPhase.IN, age / IMAGE_POP_SECONDS, "");
      if (style.out !== "none" && end - time < IMAGE_OUT_SECONDS) poseAnimation(pose, ANIMATIONS[style.out], AnimationPhase.OUT, 1 - (end - time) / IMAGE_OUT_SECONDS, "");
      if (style.loop !== "none") {
        const cycle = PICTURE_LOOP_SECONDS[style.loop];
        poseAnimation(pose, ANIMATIONS[style.loop], AnimationPhase.LOOP, (age % cycle) / cycle, "");
      }
    }
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, pose.opacity));
    if (pose.blur > 0) ctx.filter = `blur(${pose.blur * scale}px)`;
    ctx.translate((box.x + box.width / 2 + pose.offsetX) * scale, (box.y + box.height / 2 + pose.offsetY) * scale);
    ctx.rotate((pose.rotation * Math.PI) / 180);
    ctx.scale(pose.scaleX, pose.scaleY);
    ctx.imageSmoothingQuality = "high";
    const frame = "frame" in picture ? picture.frame(age) : picture;
    if (frame) ctx.drawImage(frame, (-box.width * scale) / 2, (-box.height * scale) / 2, box.width * scale, box.height * scale);
    ctx.restore();
    if (image.id === selected) drawSelection(ctx, box, scale);
  }
  drawnBoxes.set(ctx, boxes);
}

/** A dashed outline with corner handles round a box being changed; `label` sits on a chip above it, or under it near the top. */
function drawSelection(ctx: CanvasRenderingContext2D, box: Box, scale: number, label?: string) {
  const ratio = window.devicePixelRatio || 1;
  ctx.save();
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = Math.max(1, 2 * ratio);
  ctx.setLineDash([6 * ratio, 4 * ratio]);
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 4;
  ctx.strokeRect(box.x * scale, box.y * scale, box.width * scale, box.height * scale);
  ctx.setLineDash([]);
  const handle = 9 * ratio;
  ctx.fillStyle = "#FFFFFF";
  for (const [cx, cy] of [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x + box.width, box.y + box.height],
    [box.x, box.y + box.height],
  ])
    ctx.fillRect(cx! * scale - handle / 2, cy! * scale - handle / 2, handle, handle);
  if (label) {
    ctx.shadowColor = "transparent";
    ctx.font = `500 ${11 * ratio}px Inter, system-ui, sans-serif`;
    const width = ctx.measureText(label).width + 16 * ratio;
    const height = 20 * ratio;
    const gap = 8 * ratio;
    const left = Math.min(Math.max(4 * ratio, (box.x + box.width / 2) * scale - width / 2), LAYOUT_WIDTH * scale - width - 4 * ratio);
    const above = box.y * scale - gap - height;
    const top = above >= 4 * ratio ? above : (box.y + box.height) * scale + gap;
    ctx.fillStyle = "rgba(0,0,0,0.72)";
    ctx.beginPath();
    ctx.roundRect(left, top, width, height, height / 2);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(label, left + width / 2, top + height / 2 + 0.5 * ratio);
  }
  ctx.restore();
}

/** A text's id among the boxes that can be picked up in the preview. */
export const TEXT_BOX = "text:";

/** Texts put anywhere, as the project draws them; the one being changed shows, still, while paused, its words a stand-in until typed. */
function drawTexts(ctx: CanvasRenderingContext2D, clip: ClipEdit, time: number, scale: number, selected: string | null, resting: boolean, images: PictureImages, outlined: string | null) {
  const boxes = drawnBoxes.get(ctx) ?? [];
  for (const text of clip.texts ?? []) {
    const chosen = selected === TEXT_BOX + text.id;
    const window = textWindow(clip, text);
    const typed = text.text.trim();
    const held = chosen && resting;
    if (!window || (!typed && !held) || (!held && (time < window.start || time >= window.end))) continue;
    const look = textLook(text);
    const size = text.size * look.size * scale;
    const width = text.width * LAYOUT_WIDTH * scale;
    const seconds = window.end - window.start;
    const age = held ? Infinity : time - window.start;
    const comeIn = text.motion === "none" ? 0 : Math.min(seconds / 2, hookInSeconds(text.motion, typed, seconds));
    setFont(ctx, look, size);
    ctx.textBaseline = "middle";
    // Boxes are measured round centred text, as the hook's are.
    ctx.textAlign = "center";
    const paragraphs = cased(typed || t("Your text"), look).split("\n");
    let left = text.motion === "words" && age < comeIn ? Math.floor((age / comeIn) * paragraphs.join(" ").split(/\s+/).length) : Infinity;
    const lines = paragraphs.flatMap((paragraph) => {
      const words = paragraph.split(/\s+/).filter(Boolean);
      const shown = words.slice(0, Math.max(0, left));
      left -= words.length;
      return shown.length ? wrap(ctx, shown, width).map((line) => line.join(" ")) : words.length ? [] : [""];
    });
    const leading = size * (look.leading ? look.leading * 1.2 : 1.05);
    const widths = lines.map((line) => ctx.measureText(line).width);
    const widest = Math.max(1, ...widths);
    const align = textAlignOf(text);
    const middle = { x: text.x * LAYOUT_WIDTH * scale, y: text.y * LAYOUT_HEIGHT * scale };
    /** Each line's middle, from the text's middle: its edge of the box for left and right. */
    const lineX = (w: number) => (align === "left" ? -width / 2 + w / 2 : align === "right" ? width / 2 - w / 2 : 0);
    const ys = lines.map((_, row) => (row - (lines.length - 1) / 2) * leading);
    const edge = align === "left" ? -width / 2 : align === "right" ? width / 2 - widest : -widest / 2;
    const pad = size * 0.25;
    const box = { x: (middle.x + edge - pad) / scale, y: (middle.y - (lines.length * leading) / 2 - pad) / scale, width: (widest + pad * 2) / scale, height: (lines.length * leading + pad * 2) / scale };
    boxes.push({ id: TEXT_BOX + text.id, box });

    let alpha = typed ? 1 : 0.55;
    let offset = 0;
    let grow = 1;
    if (!held && text.motion !== "none") {
      alpha *= Math.min(1, Math.max(0, (window.end - time) / Math.min(seconds / 2, HOOK_OUT_SECONDS)));
      if (text.motion === "pop") grow = popScale(age);
      if (text.motion === "fade") alpha *= easeOut(age / comeIn);
      if (text.motion === "slide") {
        const eased = easeOut(age / comeIn);
        alpha *= eased;
        offset = -100 * (1 - eased) * scale;
      }
    }
    const colors = hookColors(look, text.color);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(middle.x, middle.y + offset);
    ctx.scale(grow, grow);
    // Centred lines share one box shape, as the project draws them; lines against an edge get one each.
    if (colors.box && align === "center") paintBoxes(ctx, lines, ys, size, colors.box, look.shadows);
    // Every box goes down before any words, so one line's glow never lands on another's.
    if (colors.box && align !== "center")
      lines.forEach((line, row) => {
        if (!line) return;
        ctx.save();
        ctx.translate(lineX(widths[row]!), 0);
        paintBoxes(ctx, [line], [ys[row]!], size, colors.box!, look.shadows);
        ctx.restore();
      });
    const shown = text.picture && images.get(TEXT_BOX + text.picture.id);
    const picture = shown && !("frame" in shown) ? letterPattern(ctx, shown, lines, ys, lineX) : null;
    lines.forEach((line, row) => {
      if (line) paintText(ctx, line, lineX(widths[row]!), ys[row]!, look, size, colors.fill, picture);
    });
    ctx.restore();
    if (outlined === TEXT_BOX + text.id) drawSelection(ctx, box, scale);
  }
  drawnBoxes.set(ctx, boxes);
}

/** A picture covering the lines' ink, keeping its shape, as the project fills a text with one, at the font already set. */
function letterPattern(ctx: CanvasRenderingContext2D, image: CanvasImageSource & { width: number; height: number }, lines: string[], ys: number[], lineX: (width: number) => number): CanvasPattern | null {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  lines.forEach((line, row) => {
    if (!line.trim()) return;
    const metrics = ctx.measureText(line);
    const x = lineX(metrics.width);
    left = Math.min(left, x - metrics.actualBoundingBoxLeft);
    right = Math.max(right, x + metrics.actualBoundingBoxRight);
    top = Math.min(top, ys[row]! - metrics.actualBoundingBoxAscent);
    bottom = Math.max(bottom, ys[row]! + metrics.actualBoundingBoxDescent);
  });
  if (!image.width || !image.height || left >= right || top >= bottom) return null;
  const pattern = ctx.createPattern(image, "no-repeat");
  const scale = Math.max((right - left) / image.width, (bottom - top) / image.height);
  const x = (left + right - image.width * scale) / 2, y = (top + bottom - image.height * scale) / 2;
  pattern?.setTransform(new DOMMatrix([scale, 0, 0, scale, x, y]));
  return pattern;
}

/** The channel tag's id among the boxes that can be picked up in the preview. */
export const TAG_ID = "channel-tag";
/** The killfeed's id among them: its kills move and resize as one. */
export const KILLFEED_ID = "killfeed";

/** Where the killfeed's first kill was last drawn, the middle of its top, in layout px: what a drag moves. */
const killAnchors = new WeakMap<CanvasRenderingContext2D, { x: number; y: number }>();
export const killAnchor = (ctx: CanvasRenderingContext2D) => killAnchors.get(ctx) ?? null;

export type DrawnTag = ReturnType<typeof bakeTag>;

let bakedTag: { key: string; tag: DrawnTag } | null = null;

/** The clip's channel tag, drawn once its font is in; null when it shows none. */
export async function drawClipTag(clip: ClipEdit, stream: Pick<StreamVideo, "channel" | "source">): Promise<DrawnTag | null> {
  const video = clip.video ?? stream;
  if (!tagShown(clip.tag, video)) return null;
  const tag = clipTagOf(clip.tag);
  const words = tagWords(tag, video);
  const key = tagBakeKey(tag, words);
  if (bakedTag?.key === key) return bakedTag.tag;
  await Promise.all([fontReady({ font: TAG_FONT.family, weight: TAG_FONT.weight }), emojiReady(words.name)]);
  bakedTag = { key, tag: bakeTag(tag, words) };
  return bakedTag.tag;
}

/** The tag over the whole clip, coming in as it was asked to; it can be picked up and moved. */
function drawTag(ctx: CanvasRenderingContext2D, clip: ClipEdit, picture: DrawnTag, time: number, scale: number, selected: boolean) {
  const tag = clipTagOf(clip.tag);
  const box = tagBox({ width: picture.width, height: picture.height, x: tag.x, y: tag.y });
  const { start, end, leaves } = tagWindow(tag, clipLength(clip));
  const up = time >= start && time < end;
  // Off its stretch it isn't drawn, unless being changed: then faintly, so it can still be moved.
  if (!up && !selected) return;
  const pose: AnimationPose = { opacity: 1, volume: 0, scaleX: 1, scaleY: 1, rotation: 0, offsetX: 0, offsetY: 0, blur: 0, chars: "" };
  const comeIn = tagIn(tag.animation);
  const age = time - start;
  // Paused where it starts, it shows where it lands rather than not yet there.
  if (up && comeIn !== "none" && age > 0 && age < IMAGE_POP_SECONDS) poseAnimation(pose, ANIMATIONS[comeIn], AnimationPhase.IN, age / IMAGE_POP_SECONDS, "");
  if (up && leaves && end - time < IMAGE_OUT_SECONDS) poseAnimation(pose, AnimationType.FADE, AnimationPhase.OUT, 1 - (end - time) / IMAGE_OUT_SECONDS, "");
  ctx.save();
  ctx.globalAlpha = up ? Math.max(0, Math.min(1, pose.opacity)) : 0.3;
  ctx.translate((box.x + box.width / 2 + pose.offsetX) * scale, (box.y + box.height / 2 + pose.offsetY) * scale);
  ctx.scale(pose.scaleX, pose.scaleY);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(picture, (-box.width * scale) / 2, (-box.height * scale) / 2, box.width * scale, box.height * scale);
  ctx.restore();
  drawnBoxes.set(ctx, [...(drawnBoxes.get(ctx) ?? []), { id: TAG_ID, box }]);
  if (selected) drawSelection(ctx, box, scale, t("Drag to move"));
}

/** Chat messages' ids among the boxes that can be picked up in the preview start with this. */
export const CHAT_BOX = "chat:";

/** The chat box, as one thing to pick up in the preview: it moves by its left edge and bottom. */
export const CHAT_STACK = `${CHAT_BOX}*`;

let bakedChats = new Map<string, Promise<HTMLCanvasElement | null>>();

/** The clip's chat messages drawn, by id; ones that fail are left out. */
export async function drawClipChats(clip: ClipEdit): Promise<DrawnImages> {
  const look = chatLookOf(clip);
  const kept = new Map<string, Promise<HTMLCanvasElement | null>>();
  const drawn: DrawnImages = new Map();
  for (const chat of clip.chats ?? []) {
    if (!chat.text.trim()) continue;
    const key = chatKey(look, chat);
    const picture = bakedChats.get(key) ?? kept.get(key) ?? drawChat(look, chat).catch(() => null);
    kept.set(key, picture);
    const canvas = await picture;
    if (canvas) drawn.set(chat.id, canvas);
  }
  bakedChats = kept;
  return drawn;
}

/** Chat messages where they were put, moving as the project moves them; each can be picked up and moved. */
function drawChats(ctx: CanvasRenderingContext2D, clip: ClipEdit, time: number, scale: number, chats: DrawnImages) {
  const boxes = drawnBoxes.get(ctx) ?? [];
  const shown = clipChats(clip).flatMap((entry) => {
    const picture = chats.get(entry.chat.id);
    return picture ? [{ ...entry, picture, height: picture.height }] : [];
  });
  const look = chatLookOf(clip);
  if (look.style === "box") {
    const painted = paintChatBox(ctx, shown, shown.map((entry) => entry.picture), look, time, scale);
    if (painted) boxes.push({ id: CHAT_STACK, box: painted });
    drawnBoxes.set(ctx, boxes);
    return;
  }
  const places = chatPlaces(shown);
  const motion = chatMotion(look);
  for (const [i, { chat, start, picture }] of shown.entries()) {
    const { end } = places[i]!;
    if (time < start || time >= end) continue;
    const box = captionImageBox(null, { width: picture.width, height: picture.height, ...places[i]! });
    boxes.push({ id: CHAT_BOX + chat.id, box });
    const pose: AnimationPose = { opacity: 1, volume: 0, scaleX: 1, scaleY: 1, rotation: 0, offsetX: 0, offsetY: 0, blur: 0, chars: "" };
    const age = time - start;
    if (motion.in !== "none" && age < IMAGE_POP_SECONDS) poseAnimation(pose, ANIMATIONS[motion.in], AnimationPhase.IN, age / IMAGE_POP_SECONDS, "");
    if (motion.out !== "none" && end - time < IMAGE_OUT_SECONDS) poseAnimation(pose, ANIMATIONS[motion.out], AnimationPhase.OUT, 1 - (end - time) / IMAGE_OUT_SECONDS, "");
    if (motion.loop !== "none") {
      const cycle = PICTURE_LOOP_SECONDS[motion.loop];
      poseAnimation(pose, ANIMATIONS[motion.loop], AnimationPhase.LOOP, (age % cycle) / cycle, "");
    }
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, pose.opacity));
    if (pose.blur > 0) ctx.filter = `blur(${pose.blur * scale}px)`;
    ctx.translate((box.x + box.width / 2 + pose.offsetX) * scale, (box.y + box.height / 2 + pose.offsetY) * scale);
    ctx.rotate((pose.rotation * Math.PI) / 180);
    ctx.scale(pose.scaleX, pose.scaleY);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(picture, (-box.width * scale) / 2, (-box.height * scale) / 2, box.width * scale, box.height * scale);
    ctx.restore();
  }
  drawnBoxes.set(ctx, boxes);
}

let shineCanvas: HTMLCanvasElement | null = null;

/** The kill with its shine, as the project's shader draws it: a leaning band of light on the kill's own pixels. */
function shined(picture: HTMLCanvasElement, middle: number, width: number, height: number): HTMLCanvasElement {
  shineCanvas ??= document.createElement("canvas");
  const canvas = shineCanvas;
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  // White drawn source-atop screens each band over the kill's own pixels, as the project's shader does.
  ctx.globalCompositeOperation = "source-atop";
  // Leaning `/`: the light sits `SHINE_SLANT` heights further right at the top than at the bottom.
  ctx.setTransform(1, 0, -SHINE_SLANT, 1, (SHINE_SLANT * height) / 2, 0);
  for (const band of SHINE_BANDS) {
    const at = middle + band.at * height;
    const spread = band.width * height;
    const light = ctx.createLinearGradient(at - 3 * spread, 0, at + 3 * spread, 0);
    for (let i = 0; i <= 12; i++) {
      const x = i / 2 - 3;
      light.addColorStop(i / 12, `rgba(255,255,255,${(band.strength * Math.exp(-x * x)).toFixed(3)})`);
    }
    ctx.fillStyle = light;
    ctx.fillRect(at - 3 * spread, 0, 6 * spread, height);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  return canvas;
}

/** The killfeed where the post puts it, moving and shining as the project's animations and shader do. */
/** Returns the box around the kills up at `time`, null when none is; held still while `still`, so they can be seen and dragged. */
function drawKills(ctx: CanvasRenderingContext2D, clip: ClipEdit, kills: DrawnKill[], boxes: KillBox[], time: number, scale: number, still: boolean): Box | null {
  const motion = killMotion(clip);
  if (boxes[0]) killAnchors.set(ctx, { x: boxes[0].x + boxes[0].width / 2, y: boxes[0].y });
  let around: Box | null = null;
  boxes.forEach((stackedBox, i) => {
    if (time < stackedBox.start || time >= stackedBox.end) return;
    const box = { ...stackedBox, y: killYAt(stackedBox, time) };
    around = around ? unionBox(around, box) : { x: box.x, y: box.y, width: box.width, height: box.height };
    if (still) {
      ctx.save();
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(kills[i]!.picture, box.x * scale, box.y * scale, box.width * scale, box.height * scale);
      ctx.restore();
      return;
    }
    const age = time - box.start;
    const pose: AnimationPose = { opacity: 1, volume: 0, scaleX: 1, scaleY: 1, rotation: 0, offsetX: 0, offsetY: 0, blur: 0, chars: "" };
    if (age < KILL_IN_SECONDS && motion.animation !== "none") {
      poseAnimation(pose, motion.animation === "slide" ? AnimationType.SLIDE_RIGHT : AnimationType.FADE, AnimationPhase.IN, age / KILL_IN_SECONDS, "");
    }
    if (box.end - time < KILL_OUT_SECONDS && motion.animation !== "none") {
      poseAnimation(pose, AnimationType.FADE, AnimationPhase.OUT, 1 - (box.end - time) / KILL_OUT_SECONDS, "");
    }
    if (motion.vibrate) poseAnimation(pose, AnimationType.VIBRATE, AnimationPhase.LOOP, (age % VIBRATE_SECONDS) / VIBRATE_SECONDS, "");
    const width = box.width * scale;
    const height = box.height * scale;
    const middle = motion.shine ? shineAt(age, width, height) : null;
    const picture = middle === null ? kills[i]!.picture : shined(kills[i]!.picture, middle, width, height);
    ctx.save();
    ctx.globalAlpha = Math.max(0, pose.opacity);
    ctx.translate((box.x + box.width / 2 + pose.offsetX) * scale, (box.y + box.height / 2 + pose.offsetY) * scale);
    ctx.rotate((pose.rotation * Math.PI) / 180);
    ctx.beginPath();
    ctx.rect(-width / 2, -height / 2, width, height);
    ctx.clip();
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(picture, -width / 2, -height / 2, width, height);
    ctx.restore();
  });
  return around;
}

const unionBox = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

/** As the post draws them: bars filled, outlines stroked along the cam's edge. */
export function drawLines(ctx: CanvasRenderingContext2D, slots: Slot[], style: PostLines, scale: number) {
  ctx.save();
  ctx.fillStyle = style.color;
  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.width * scale;
  ctx.lineJoin = "round";
  ctx.globalAlpha = style.opacity ?? 1;
  for (const line of layoutLines(slots, style.width, style.places)) {
    const { x, y, width, height } = line.box;
    if (!line.outline) {
      ctx.fillRect(x * scale, y * scale, width * scale, height * scale);
      continue;
    }
    ctx.beginPath();
    ctx.roundRect(x * scale, y * scale, width * scale, height * scale, line.radius * scale);
    ctx.stroke();
  }
  ctx.restore();
}

/** Where the tag, pictures, chat, killfeed and hook sit at any point in the clip, on the layout. */
function placedBoxes(ctx: CanvasRenderingContext2D, clip: ClipEdit, slots: Slot[], captionsMiddle: number | null, killBoxes: KillBox[], images: PictureImages, tag: DrawnTag | null, chats: DrawnImages | null): Box[] {
  const boxes: Box[] = [];
  if (tag) {
    const { x, y } = clipTagOf(clip.tag);
    boxes.push(tagBox({ width: tag.width, height: tag.height, x, y }));
  }
  for (const { image, start, end, x } of clipPictures(clip)) {
    const picture = images.get(image.id);
    if (!picture) continue;
    const style = { ...pictureStyleOf(image.style), ...(x !== undefined ? { x } : {}) };
    const own = captionsMiddle === null ? undefined : ownCaptionPlace(clip, start, end);
    boxes.push(captionImageBox(own === undefined ? captionsMiddle : own * LAYOUT_HEIGHT, { width: picture.width, height: picture.height, x: style.x, y: style.y, row: image.row }, captionHalf(clip.captions.size)));
  }
  if (chats?.size && chatLookOf(clip).style === "box") boxes.push(chatBoxArea(chatLookOf(clip)));
  else if (chats?.size) {
    const shown = clipChats(clip).flatMap((entry) => {
      const picture = chats.get(entry.chat.id);
      return picture ? [{ ...entry, picture, height: picture.height }] : [];
    });
    chatPlaces(shown).forEach(({ x, y }, i) => boxes.push(captionImageBox(null, { width: shown[i]!.picture.width, height: shown[i]!.picture.height, x, y })));
  }
  const hook = postHook(clip);
  boxes.push(...killBoxes);
  const text = clip.hook.text.trim();
  if (hook && clip.hook.on && text) {
    const look = hookLook(clip);
    const size = clip.hook.size * look.size;
    ctx.save();
    setFont(ctx, look, size);
    const lines = wrap(ctx, cased(text, look).split(/\s+/), LAYOUT_WIDTH - 140);
    const widest = Math.max(...lines.map((line) => ctx.measureText(line.join(" ")).width));
    ctx.restore();
    const tall = lines.length * size * (look.leading ? look.leading * 1.2 : 1.05) + (look.box ? 0.32 * size : 0);
    boxes.push({ x: (LAYOUT_WIDTH - widest) / 2, y: hookMiddle(slots, hook) - tall / 2, width: widest, height: tall });
    boxes.push(...hookImageBoxes(slots, hook, hookImages(clip)));
  }
  return boxes;
}

let lastGrade: { grade: Partial<GradeValues>; filter: string } | null = null;

/** The grade as a canvas filter, kept while the grade is the same so playback doesn't rebuild it each frame. */
function gradeFilter(grade: Partial<GradeValues> | null): string {
  if (!grade) return "";
  if (lastGrade?.grade !== grade) lastGrade = { grade, filter: gradeFilterUrl({ ...NEUTRAL_GRADE, ...grade }) ?? "" };
  return lastGrade.filter;
}

/** A video at the moment it's at, or one frame of it. */
export type ClipPicture = HTMLVideoElement | (HTMLCanvasElement & { videoWidth: number; videoHeight: number });

/**
 * Draws `clip` at `time` seconds into it onto `ctx`, sized `width` across (9:16). `source` is the
 * picture at that moment; null draws only the words over black. `kills` are its killfeed, drawn.
 * With `watermark`, the plan.video mark goes over it all, and the corner it took comes back.
 */
export function drawClip(ctx: CanvasRenderingContext2D, clip: ClipEdit, time: number, width: number, source: ClipPicture | null, kills: DrawnKill[] = [], images: PictureImages = new Map(), selected: string | null = null, tag: DrawnTag | null = null, chats: DrawnImages | null = null, resting = false, watermark = false, outlined: string | null = selected): MarkSide | null {
  const scale = width / LAYOUT_WIDTH;
  const height = LAYOUT_HEIGHT * scale;
  ctx.save();
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, width, height);
  const sourceWidth = source?.videoWidth ?? 0;
  const sourceHeight = source?.videoHeight ?? 0;
  let middle = (clip.captions.y ?? 0.72) * LAYOUT_HEIGHT * scale;
  let shownSlots: Slot[] = [];
  let frame: KillFrame | undefined;
  let auto: number | null = null;
  let killBoxes: KillBox[] = [];
  let hookSeconds = clip.hook.seconds;
  if (source && sourceWidth && sourceHeight) {
    const size = { width: sourceWidth, height: sourceHeight };
    // Words and kills sit where the clip's own layout wants them, as the post puts them.
    const own = postLayout(clip.layout, size, clip.crops, clip.picture, clip.camSpots);
    // The last frame still belongs to the part it ends.
    const playing = layoutAt(clip, toBroadcast(clip, Math.min(time, clipLength(clip) - 0.001)));
    const { slots, crops } = playing === clip.layout ? own : postLayout(playing, size, clip.crops, clip.picture, clip.camSpots);
    shownSlots = own.slots;
    frame = { crops: own.crops, source: size, picture: clip.picture };
    auto = captionsPlace(own.slots, postHook(clip));
    if (kills.length) {
      const drawn = kills.map((kill) => ({ width: kill.picture.width, height: kill.picture.height, start: kill.start, end: kill.end }));
      killBoxes = killfeedBoxes(own.slots, drawn, frame, killPlace(clip));
      const hook = postHook(clip);
      if (hook) hookSeconds = hookSecondsBeside(own.slots, hook, killBoxes, killPlace(clip));
      if (clip.captions.on) auto = captionsClearOfKills(auto * LAYOUT_HEIGHT, clip.captions.size, killBoxes, clip.images?.some((image) => image.row) ? tagRoom(captionHalf(clip.captions.size), TAG_HEIGHT) : undefined) / LAYOUT_HEIGHT;
    }
    if (clip.captions.y === null) middle = auto * LAYOUT_HEIGHT * scale;
    const visuals = postVisuals(clip);
    const pose = visuals.length ? visualPose(visuals, time) : null;
    const filters = [gradeFilter(postGrade(clip)), pose?.blur ? `blur(${pose.blur * scale}px)` : "", pose?.gray ? "grayscale(1)" : ""].filter(Boolean).join(" ");
    ctx.save();
    const hit = pose?.hit;
    if (hit) {
      ctx.translate(width / 2, height / 2);
      ctx.scale(hit.scale, hit.scale);
      ctx.translate(-width / 2, -height / 2);
    }
    // The project stacks each effect over the last, so the last one added moves the picture last.
    for (const move of [...(pose?.moves ?? [])].reverse()) {
      ctx.translate(move.x * scale + width / 2, move.y * scale + height / 2);
      ctx.rotate((move.rotation * Math.PI) / 180);
      ctx.scale(move.scale, move.scale);
      ctx.translate(-width / 2, -height / 2);
    }
    if (filters) ctx.filter = filters;
    // As the project draws a kill flash: white over the game's own box, under any cam floating on it.
    const gameAt = slots.findIndex((slot) => slot.crop === "gameplay" && !slot.blur);
    const veil = (box: { x: number; y: number; width: number; height: number }) => {
      if (!pose?.veil) return;
      ctx.globalAlpha = Math.min(1, pose.veil);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(box.x, box.y, box.width, box.height);
      ctx.globalAlpha = 1;
    };
    for (const [index, slot] of slots.entries()) {
      const crop = crops[slot.crop];
      if (!crop) continue;
      const shown = slotView(slot, crop);
      const box = { x: slot.box.x * scale, y: slot.box.y * scale, width: slot.box.width * scale, height: slot.box.height * scale };
      ctx.save();
      ctx.beginPath();
      if (slot.radius) ctx.roundRect(box.x, box.y, box.width, box.height, slot.radius * scale);
      else ctx.rect(box.x, box.y, box.width, box.height);
      ctx.clip();
      if (slot.blur) ctx.filter = `${filters} blur(${Math.max(1, slot.blur * scale)}px)`.trim();
      else ctx.imageSmoothingQuality = "high";
      const light = (hit?.light ?? 1) * (pose?.light ?? 1);
      const lit = light !== 1 || pose?.smear ? { light, soft: hit?.soft ?? 0, bloom: hit?.bloom ?? 0, smear: pose?.smear ?? 0 } : null;
      if (lit && "filter" in ctx) ctx.filter = [ctx.filter === "none" ? "" : ctx.filter, `brightness(${lit.light})`, `blur(${lit.soft * scale}px)`, sideBlurFilter(lit.smear * scale) ?? "", glowFilter(lit.bloom * scale) ?? ""].filter(Boolean).join(" ");
      const draw = () => ctx.drawImage(source, shown.x, shown.y, shown.width, shown.height, box.x, box.y, box.width, box.height);
      draw();
      if (lit && lit.light > 1 && !("filter" in ctx)) {
        const plain = ctx as CanvasRenderingContext2D;
        plain.globalCompositeOperation = "lighter";
        plain.globalAlpha = Math.min(1, lit.light - 1);
        draw();
        plain.globalCompositeOperation = "source-over";
        plain.globalAlpha = 1;
      }
      if (index === gameAt) veil(box);
      ctx.restore();
    }
    if (gameAt < 0) veil({ x: 0, y: 0, width, height });
    const lines = clipLines(clip);
    if (lines) drawLines(ctx, slots, lines, scale);
    ctx.restore();
    if (pose?.flash) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, pose.flash);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
  const killBox = killBoxes.length ? drawKills(ctx, clip, kills, killBoxes, time, scale, selected === KILLFEED_ID && resting) : null;
  drawnCaptions.set(ctx, { caption: clip.captions.on && clip.heard ? drawCaptions(ctx, clip, time, scale, middle) : null, auto });
  drawCaptionImages(ctx, clip, time, scale, clip.captions.on ? middle / scale : null, images, selected, resting);
  // Under everything picked up after it, as it's drawn under them.
  if (killBox) {
    drawnBoxes.set(ctx, [{ id: KILLFEED_ID, box: killBox }, ...(drawnBoxes.get(ctx) ?? [])]);
    if (selected === KILLFEED_ID) drawSelection(ctx, killBox, scale);
  }
  drawnHooks.set(ctx, drawHook(ctx, clip, time, scale, shownSlots, images, hookSeconds));
  drawTexts(ctx, clip, time, scale, selected, resting, images, outlined);
  if (tag) drawTag(ctx, clip, tag, time, scale, selected === TAG_ID);
  if (chats?.size) drawChats(ctx, clip, time, scale, chats);
  ctx.restore();
  if (!watermark) return null;
  const side = markSide(ctx, placedBoxes(ctx, clip, shownSlots, clip.captions.on ? middle / scale : null, killBoxes, images, tag, chats));
  drawWatermark(ctx, width, height, side);
  return side;
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Text put anywhere on a clip: it comes up at a moment, stays a while, and a voice can read it out.

import {
  clipCuts,
  clipLength,
  toClipTime,
  type CutClip,
} from "@/lib/clip-cuts";
import { msg } from "@/lib/i18n";

import type { TextLookName } from "@plan.video/jsx";
import type { HookVoice } from "@/lib/clip-sound-effects";
import type { HookMotion, PostText, TextFont, TextGlow } from "@/lib/post-builder";

export type TextMotion = Exclude<HookMotion, "drop"> | "none";
export type TextAlign = "left" | "center" | "right";

/**
 * `at`: the broadcast second it comes up, staying `seconds` of the post. `x`/`y`: its middle, as shares of the frame;
 * `width`: how wide its lines may run, as a share of the frame. `voice`: read aloud as it comes up, as the hook's is.
 */
export type ClipText = {
  id: string;
  text: string;
  at: number;
  seconds: number;
  x: number;
  y: number;
  width: number;
  size: number;
  look: TextLookName;
  color?: string | null;
  align?: TextAlign;
  motion: TextMotion;
  voice?: HookVoice;
  volume?: number;
  picture?: TextPicture;
  /** A face in place of the look's own, until another look is picked. */
  font?: TextFont;
  glow?: TextGlow;
};

/** A picture the letters are cut out of, cropped to all of them; its `id` changes with the file. */
export type TextPicture = { id: string; blob: Blob; width: number; height: number };

/** A text as the post takes it, its picture still the file. */
export type TextOnPost = Omit<PostText, "picture"> & { picture?: Blob };

export const TEXT_SECONDS = 3;
export const TEXT_LENGTH = { least: 0.5, most: 30 };
/** Px on the 1080-wide frame, before the look's own scale. */
export const TEXT_SIZE = { least: 30, most: 160, first: 64 };
export const TEXT_WIDTH = { least: 0.2, most: 1, first: 0.8 };
export const TEXT_GLOW_SIZE = { least: 10, most: 100, first: 50 };
export const MOST_TEXT_CHARACTERS = 200;
/** Where a new text goes, a little down from the top, out of the hook's way. */
const TEXT_SPOT = { x: 0.5, y: 0.3 };
const TEXT_LOOK: TextLookName = "white-box";

export const TEXT_MOTIONS: { id: TextMotion; label: string }[] = [
  { id: "pop", label: msg("Pop") },
  { id: "slide", label: msg("Slide") },
  { id: "words", label: msg("Words") },
  { id: "fade", label: msg("Fade") },
  { id: "none", label: msg({ message: "None", context: "no animation" }) },
];

export const TEXT_ALIGNS: { id: TextAlign; label: string }[] = [
  { id: "left", label: msg("Left") },
  { id: "center", label: msg("Center") },
  { id: "right", label: msg("Right") },
];

export const textAlignOf = (text: ClipText): TextAlign =>
  text.align ?? "center";

type TextClip = CutClip & { texts?: ClipText[] };

const round = (value: number) => Math.round(value * 1000) / 1000;

/** A new text at broadcast second `at`, set below any other showing in the same spot then; `like` lends it the look of the last one added. */
export function addText(
  clip: TextClip,
  at: number,
  id: string,
  like?: Partial<Pick<ClipText, "width" | "size" | "look" | "color" | "align" | "motion" | "font" | "glow">>,
): ClipText {
  const now = toClipTime(clip, at);
  const showing = (clip.texts ?? []).filter((text) => {
    const window = textWindow(clip, text);
    return window && now >= window.start && now < window.end;
  });
  let y = TEXT_SPOT.y;
  while (showing.some((text) => Math.abs(text.y - y) < 0.06) && y < 0.85)
    y = round(y + 0.08);
  const text: ClipText = {
    id,
    text: "",
    at,
    seconds: TEXT_SECONDS,
    x: TEXT_SPOT.x,
    y,
    width: like?.width ?? TEXT_WIDTH.first,
    size: like?.size ?? TEXT_SIZE.first,
    look: like?.look ?? TEXT_LOOK,
    ...(like?.color ? { color: like.color } : {}),
    ...(like?.align && like.align !== "center" ? { align: like.align } : {}),
    motion: like?.motion ?? "pop",
    ...(like?.font ? { font: like.font } : {}),
    ...(like?.glow ? { glow: { ...like.glow } } : {}),
  };
  clip.texts = [...(clip.texts ?? []), text];
  return text;
}

/** When a text is up, on the post's clock; null when it's placed in a cut or outside the trim. */
export function textWindow(
  clip: TextClip,
  text: ClipText,
): { start: number; end: number } | null {
  if (
    text.at < clip.start ||
    text.at >= clip.end ||
    clipCuts(clip).some(([from, to]) => text.at >= from && text.at < to)
  )
    return null;
  const start = toClipTime(clip, text.at);
  const end = Math.min(clipLength(clip), start + text.seconds);
  return end > start ? { start: round(start), end: round(end) } : null;
}

/** The texts the post shows, on its own clock; an empty one, or one placed in a cut or outside the trim, doesn't show. */
export function clipTexts(
  clip: TextClip,
): { text: ClipText; start: number; end: number }[] {
  return (clip.texts ?? []).flatMap((text) => {
    const window = text.text.trim() ? textWindow(clip, text) : null;
    return window ? [{ text, ...window }] : [];
  });
}

/** Made for the words it has now: one made for other words stays silent until made again. */
export const textVoiceReady = (text: ClipText): boolean =>
  !!text.voice?.file &&
  !!text.voice.seconds &&
  text.voice.text === text.text.trim();

export function postTexts(clip: TextClip): TextOnPost[] {
  return clipTexts(clip).map(({ text, start, end }) => ({
    text: text.text.trim(),
    start,
    end,
    size: text.size,
    look: text.look,
    ...(text.color ? { fill: text.color } : {}),
    motion: text.motion,
    x: text.x,
    y: text.y,
    width: text.width,
    align: textAlignOf(text),
    ...(text.picture ? { picture: text.picture.blob } : {}),
    ...(text.font ? { font: text.font } : {}),
    ...(text.glow ? { glow: text.glow } : {}),
  }));
}

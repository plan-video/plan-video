/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Text styles people make themselves, for a clip's captions or its title: what the style editor sets,
// turned into the runtime's look, which the preview and the export both draw.

import { WebFonts, isFamilyName, type TextLook } from "@plan.video/runtime";
import type { WrittenLook } from "@plan.video/jsx";

/** One of the WebFonts, or a font someone added from a file (lib/own-fonts.ts). */
export type TextFont = string;

/** The weights to offer for a face: a web font's own, or one for a font from a file, which draws every weight alike. */
export function fontWeights(font: TextFont): number[] {
  return Object.hasOwn(WebFonts, font) ? WebFonts[font as keyof typeof WebFonts].weights.map(Number) : [400];
}

/** Lengths are in ems of the font size, like a look's. */
export type OwnStyle = {
  font: TextFont;
  weight: number;
  italic: boolean;
  textCase: "none" | "upper" | "lower";
  letterSpacing: number;
  fill: string;
  stroke: { color: string; width: number } | null;
  /** A second outline around the first. */
  outer: { color: string; width: number } | null;
  shadow: { color: string; blur: number; distance: number; opacity: number } | null;
  /** `size`: how far it spreads, 50 being the Neon style's. */
  glow: { color: string; size: number } | null;
  /** A rounded box behind each line. */
  box: string | null;
  /** Captions only: the word being said, in this colour. */
  lit: string | null;
};

export const OWN_STYLE_LIMITS = {
  letterSpacing: { least: -0.05, most: 0.3 },
  stroke: { least: 0.02, most: 0.4 },
  outer: { least: 0.04, most: 0.5 },
  blur: { least: 0, most: 1 },
  distance: { least: 0, most: 0.2 },
  glow: { least: 10, most: 100 },
};

export const NEW_OWN_STYLE: OwnStyle = {
  font: "Inter",
  weight: 800,
  italic: false,
  textCase: "none",
  letterSpacing: 0,
  fill: "#FFFFFF",
  stroke: { color: "#000000", width: 0.12 },
  outer: null,
  shadow: null,
  glow: null,
  box: null,
  lit: null,
};

/** The look the style draws as. The shadow falls down and to the right, as in most edits. */
export function ownLook(style: OwnStyle): TextLook {
  const strokes = [
    ...(style.outer ? [{ color: style.outer.color, width: round((style.stroke?.width ?? 0) + style.outer.width) }] : []),
    ...(style.stroke ? [{ color: style.stroke.color, width: style.stroke.width }] : []),
  ];
  const spread = (style.glow?.size ?? 0) / 50;
  const shadows = [
    ...(style.shadow ? [{ color: style.shadow.color, blur: style.shadow.blur, x: round(style.shadow.distance * 0.7), y: round(style.shadow.distance * 0.7), opacity: style.shadow.opacity }] : []),
    ...(style.glow
      ? [
          { color: style.glow.color, blur: round(0.7 * spread) },
          { color: style.glow.color, blur: round(0.2 * spread) },
        ]
      : []),
  ];
  return {
    font: style.font,
    weight: style.weight,
    ...(style.italic ? { italic: true } : {}),
    size: 1,
    ...(style.textCase !== "none" ? { textCase: style.textCase } : {}),
    ...(style.letterSpacing ? { letterSpacing: style.letterSpacing } : {}),
    fill: style.fill,
    ...(strokes.length ? { strokes } : {}),
    ...(shadows.length ? { shadows } : {}),
    ...(style.box ? { box: style.box } : {}),
  };
}

/** The style as a look the runtime reads by itself, for a project's `look`. */
export const writtenLook = (style: OwnStyle): WrittenLook => JSON.stringify(ownLook(style)) as WrittenLook;

const round = (value: number) => Math.round(value * 1000) / 1000;

const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const isIn = (value: unknown, limit: { least: number; most: number }) => typeof value === "number" && Number.isFinite(value) && value >= limit.least && value <= limit.most;
const isLine = (value: unknown, limit: { least: number; most: number }) => {
  const line = value as OwnStyle["stroke"];
  return line === null || (!!line && typeof line === "object" && isColor(line.color) && isIn(line.width, limit));
};

/** Whether a saved style is one this app can draw: kept rows come from storage and other devices. */
export function isOwnStyle(value: unknown): value is OwnStyle {
  if (!value || typeof value !== "object") return false;
  const style = value as OwnStyle;
  const shadow = style.shadow;
  const glow = style.glow;
  return (
    typeof style.font === "string" &&
    isFamilyName(style.font) &&
    fontWeights(style.font).includes(style.weight) &&
    typeof style.italic === "boolean" &&
    ["none", "upper", "lower"].includes(style.textCase) &&
    isIn(style.letterSpacing, OWN_STYLE_LIMITS.letterSpacing) &&
    isColor(style.fill) &&
    isLine(style.stroke, OWN_STYLE_LIMITS.stroke) &&
    isLine(style.outer, OWN_STYLE_LIMITS.outer) &&
    (shadow === null || (!!shadow && typeof shadow === "object" && isColor(shadow.color) && isIn(shadow.blur, OWN_STYLE_LIMITS.blur) && isIn(shadow.distance, OWN_STYLE_LIMITS.distance) && isIn(shadow.opacity, { least: 0, most: 1 }))) &&
    (glow === null || (!!glow && typeof glow === "object" && isColor(glow.color) && isIn(glow.size, OWN_STYLE_LIMITS.glow))) &&
    (style.box === null || isColor(style.box)) &&
    (style.lit === null || isColor(style.lit))
  );
}

/** The weight a face has nearest to `weight`. */
export function nearestWeight(font: TextFont, weight: number): number {
  return fontWeights(font).reduce((best, next) => (Math.abs(next - weight) < Math.abs(best - weight) ? next : best));
}

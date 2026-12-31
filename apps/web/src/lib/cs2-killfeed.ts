/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Copies the bar, type and colours of github.com/StrikerProd09/killfeed-generator; the icons are the game's own.

import fontUrl from "@/assets/fonts/StratumNo2-Bold.otf?url";

import { CS2_EXTRAS, CS2_FLASH_ASSIST_URL, cs2Weapon } from "./cs2-killfeed-assets";
import { fitName, shareRoom, type FittedName } from "./killfeed-fit";
import { USUAL_NAME } from "./killfeed-feed";

export type Cs2Side = "ct" | "t";

export type Cs2KillfeedSpec = {
  killer: string;
  victim: string;
  weapon: string;
  /** CT is blue then gold, the generator's default. */
  side: Cs2Side;
  /** Marks by id, drawn where the game draws them whatever their order here. */
  extras: string[];
  /** Who helped, drawn as "+ name" after the killer; empty for no one. */
  assister?: string;
  /** The help was a flash: its icon goes before the helper's name. */
  flashAssist?: boolean;
  /** The game rings your own kills in red; others' have no ring. */
  mine?: boolean;
  /** Your own death, which the game fills in red instead. */
  death?: boolean;
};

export const DEFAULT_CS2_KILLFEED: Cs2KillfeedSpec = {
  killer: "Player1",
  victim: "Player2",
  weapon: "ak47",
  side: "ct",
  extras: [],
  assister: "",
  flashAssist: false,
  mine: true,
};

/** The narrowest a placed notice is. */
export const USUAL_CS2_KILLFEED: Cs2KillfeedSpec = { ...DEFAULT_CS2_KILLFEED, killer: USUAL_NAME, victim: USUAL_NAME };

export const CS2_KILLFEED_FONT = "Stratum No2";
export const CS2_KILLFEED_HEIGHT = 46;
export const CS2_ENTRY_HEIGHT = CS2_KILLFEED_HEIGHT;
export const CS2_TOP = 72;

const FONT_SIZE = 22;
const ICON = 30;
const PAD_X = 14;
const PAD_Y = 6;
const GAP = 10;
const BORDER = 2;
const RADIUS = 6;

const CT = "#a2aed5";
const T = "#f6d180";
const BACKGROUND = "rgba(12, 12, 12, 0.7)";
const DEATH_BACKGROUND = "rgba(140, 10, 18, 0.7)";
const BORDER_COLOR = "rgb(181, 72, 57)";
const PLUS = "rgba(255, 255, 255, 0.75)";

let fontLoad: Promise<void> | undefined;

export function loadCs2KillfeedFont(): Promise<void> {
  fontLoad ??= new FontFace(CS2_KILLFEED_FONT, `url(${fontUrl})`, { weight: "700" })
    .load()
    .then((face) => {
      document.fonts.add(face);
    })
    .catch((error: unknown) => {
      fontLoad = undefined;
      throw error;
    });
  return fontLoad;
}

const images = new Map<string, Promise<HTMLImageElement>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  let loading = images.get(url);
  if (!loading) {
    loading = new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`Could not load ${url}`));
      image.src = url;
    });
    loading.catch(() => images.delete(url));
    images.set(url, loading);
  }
  return loading;
}

type TextPart = { kind: "text"; text: string; color: string; width: number; size: number };
type IconPart = { kind: "icon"; image: HTMLImageElement; width: number };
type Part = TextPart | IconPart;

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, Math.max(0, radius));
}

export async function renderCs2Killfeed(spec: Cs2KillfeedSpec, scale = 1, fixedWidth?: number): Promise<HTMLCanvasElement> {
  const weapon = cs2Weapon(spec.weapon) ?? cs2Weapon(DEFAULT_CS2_KILLFEED.weapon)!;
  const selected = new Set(spec.extras);
  const marks = (place: string) => CS2_EXTRAS.filter((extra) => extra.place === place && selected.has(extra.id));
  const assister = spec.assister?.trim() ?? "";
  const flash = !!assister && !!spec.flashAssist;
  const load = (extras: { url: string }[]) => Promise.all(extras.map((extra) => loadImage(extra.url)));

  const [weaponImage, leadImages, prefixImages, suffixImages, flashImages] = await Promise.all([
    loadImage(weapon.url),
    load(marks("lead")),
    load(marks("prefix")),
    load(marks("suffix")),
    load(flash ? [{ url: CS2_FLASH_ASSIST_URL }] : []),
    loadCs2KillfeedFont().catch(() => undefined),
  ]);

  const s = scale;
  const fontSize = FONT_SIZE * s;
  const iconH = ICON * s;
  const padX = PAD_X * s;
  const padY = PAD_Y * s;
  const gap = GAP * s;
  const border = BORDER * s;

  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = `700 ${fontSize}px "${CS2_KILLFEED_FONT}"`;
  const font = (size: number) => `700 ${size}px "${CS2_KILLFEED_FONT}"`;
  const textWidth = (text: string) => Math.ceil(measure.measureText(text).width);
  const iconWidth = (image: HTMLImageElement) => (image.naturalWidth * iconH) / image.naturalHeight;

  const killerColor = spec.side === "ct" ? CT : T;
  const victimColor = spec.side === "ct" ? T : CT;
  const icon = (image: HTMLImageElement): IconPart => ({ kind: "icon", image, width: iconWidth(image) });
  const text = (value: string, color: string): TextPart => ({ kind: "text", text: value, color, width: textWidth(value), size: fontSize });
  const killerPart = text(spec.killer, killerColor);
  const victimPart = text(spec.victim, victimColor);
  const parts: Part[] = [
    ...leadImages.map(icon),
    killerPart,
    ...(assister ? [text("+", PLUS), ...flashImages.map(icon), text(assister, killerColor)] : []),
    ...prefixImages.map(icon),
    icon(weaponImage),
    ...suffixImages.map(icon),
    victimPart,
  ];

  // In a set width the names give way when too long, and the spare room goes either side of what's between them.
  const frame = parts.reduce((sum, part) => sum + part.width, 0) - killerPart.width - victimPart.width + gap * Math.max(0, parts.length - 1) + padX * 2 + border * 2;
  let spare = 0;
  if (fixedWidth !== undefined) {
    const room = fixedWidth * s - frame;
    if (killerPart.width + victimPart.width > room) {
      const [killerRoom, victimRoom] = shareRoom(Math.max(0, room), killerPart.width, victimPart.width);
      for (const [part, partRoom] of [
        [killerPart, killerRoom],
        [victimPart, victimRoom],
      ] as const) {
        const fitted: FittedName = fitName(measure, font, part.text, fontSize, partRoom);
        Object.assign(part, { text: fitted.text, width: fitted.width, size: fitted.size });
      }
      measure.font = font(fontSize);
    }
    spare = Math.max(0, room - killerPart.width - victimPart.width);
  }
  const contentWidth = parts.reduce((sum, part) => sum + part.width, 0) + gap * Math.max(0, parts.length - 1);
  const width = Math.ceil(Math.max(contentWidth + padX * 2 + border * 2, fixedWidth !== undefined ? fixedWidth * s : 0));
  const height = Math.ceil(iconH + padY * 2 + border * 2);

  const element = document.createElement("canvas");
  element.width = Math.max(1, width);
  element.height = Math.max(1, height);
  const ctx = element.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";

  rounded(ctx, 0, 0, width, height, RADIUS * s);
  ctx.fillStyle = spec.death ? DEATH_BACKGROUND : BACKGROUND;
  ctx.fill();

  if (spec.mine !== false && !spec.death) {
    rounded(ctx, border / 2, border / 2, width - border, height - border, RADIUS * s - border / 2);
    ctx.lineWidth = border;
    ctx.strokeStyle = BORDER_COLOR;
    ctx.stroke();
  }

  ctx.font = measure.font;
  ctx.textBaseline = "alphabetic";
  const reference = ctx.measureText("Hg");
  const ascent = reference.actualBoundingBoxAscent || fontSize * 0.8;
  const descent = reference.actualBoundingBoxDescent || fontSize * 0.2;
  const contentTop = border + padY;
  const baseline = contentTop + iconH / 2 + (ascent - descent) / 2;

  ctx.shadowOffsetX = 0.7 * s;
  ctx.shadowOffsetY = 0.7 * s;
  ctx.shadowBlur = 3.5 * s;
  ctx.shadowColor = "rgba(0, 0, 0, 0.56)";

  let x = border + padX;
  for (const part of parts) {
    if (part === victimPart) x += spare / 2;
    if (part.kind === "text") {
      ctx.font = font(part.size);
      ctx.fillStyle = part.color;
      ctx.fillText(part.text, x, baseline + ((ascent - descent) * (part.size / fontSize - 1)) / 2);
    } else {
      ctx.drawImage(part.image, x, contentTop, part.width, iconH);
    }
    x += part.width + gap;
    if (part === killerPart) x += spare / 2;
  }

  return element;
}

export function cs2KillfeedFileName(spec: Cs2KillfeedSpec): string {
  const clean = (text: string) => text.replace(/[\\/:*?"<>|]+/g, "").trim() || "Player";
  return `${clean(spec.killer)} vs ${clean(spec.victim)}.png`;
}

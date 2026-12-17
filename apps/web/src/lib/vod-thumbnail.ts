/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// VOD Studio's thumbnail: one design (a frame, the streamer's photo, someone on the left, a game's character and
// two lines of words), filled in per channel and changed per video, drawn in the browser at 1280 × 720.

import { t } from "@/lib/i18n";
import type { Storyboard } from "@/lib/stream-clips";
import { fillTemplate, type TitleFacts, type VodPart } from "@/lib/vod-studio";

export const THUMB_W = 1280;
export const THUMB_H = 720;
/** YouTube's own limit for a thumbnail. */
const MOST_BYTES = 2 * 1024 ** 2;

export type Box = { x: number; y: number; w: number; h: number };
export type ThumbPiece = "character" | "left" | "photo" | "words";
/** Bottom to top, as they're drawn and picked on the canvas. */
export const PIECES: readonly ThumbPiece[] = ["character", "left", "photo", "words"];

export type Game = "lol" | "valorant" | "deadlock";
export const GAMES: readonly Game[] = ["lol", "valorant", "deadlock"];
/** A game's character as a design keeps it: `art` is the picture drawn. */
export type ThumbCharacter = { game: Game; id: string; art: string };

export type ThumbDesign = {
  version: 2;
  /** The big slanted word; may hold {title}, {game}, {date}, {part} and {channel}. */
  big: string;
  /** The wide line above it. */
  line: string;
  /** null: Auto, a colour that stands out from the background. */
  color: string | null;
  /** A photo's picture id, or null to take the channel's photos in turn. */
  photo: string | null;
  left: string | null;
  /** A League champion, a Valorant agent or a Deadlock hero. */
  character: ThumbCharacter | null;
  background: { at: number } | { picture: string };
  /** Pieces moved or resized from where the design puts them. */
  boxes: Partial<Record<ThumbPiece, Box>>;
};

/** A picture a channel keeps for its thumbnails; `role` is unset on ones from before roles. */
export type ThumbPicture = { id: string; name: string; role?: "photo" | "left" };

export type ThumbSources = {
  /** Where the part starts and ends in its stream, in seconds; null when there's no stream yet. */
  span: { start: number; end: number } | null;
  /** The part's frame at `at` (0 to 1 through it), or null when there's no broadcast to take it from. */
  frame(at: number): Promise<string | null>;
  picture(id: string): Promise<string | null>;
  /** The stream's seek-bar frames, for picking a moment quickly. */
  storyboard(): Promise<Storyboard | null>;
};

/** A storyboard frame drawn as the background while a moment is being picked, before the stream's own frame loads. */
export type ThumbPeek = { sheet: string; col: number; row: number; cols: number; rows: number };

export type ThumbInput = {
  facts: TitleFacts;
  sources: ThumbSources;
  /** The channel's photos, which Auto takes in turn. */
  photos: readonly string[];
  /** Which turn this video is. */
  turn: number;
  peek?: ThumbPeek | null;
  /** The colour Auto picked last, kept while peeking so the words don't flicker. */
  auto?: string | null;
};

/** The storyboard frame nearest `seconds` into the stream. */
export function peekOf(board: Storyboard, seconds: number): ThumbPeek | null {
  const perSheet = board.cols * board.rows;
  const index = Math.min(board.count - 1, Math.max(0, Math.round(seconds / board.interval)));
  const sheet = board.images[Math.floor(index / perSheet)];
  if (!sheet) return null;
  const within = index % perSheet;
  return { sheet, col: within % board.cols, row: Math.floor(within / board.cols), cols: board.cols, rows: board.rows };
}

export const SWATCHES = ["#ec4899", "#ef4444", "#f97316", "#facc15", "#22c55e", "#06b6d4", "#3b82f6", "#8b5cf6"];

/** Where the design puts each piece until it's moved. */
export const PLACES: Record<ThumbPiece, Box> = {
  character: { x: 0, y: 0, w: 400, h: 728 },
  left: { x: 110, y: 120, w: 520, h: 600 },
  photo: { x: 620, y: 30, w: 680, h: 690 },
  words: { x: 64, y: 380, w: 860, h: 300 },
};

/**
 * `box` moved so that `drawn`, the piece as drawn from it, keeps a quarter of itself (at least 80 pixels) on the
 * thumbnail, so it can always be grabbed again.
 */
export function keptOn(box: Box, drawn: Box): Box {
  const shift = (start: number, size: number, room: number) => {
    const keep = Math.min(size, Math.max(80, size / 4));
    return Math.max(keep - size - start, Math.min(room - keep - start, 0));
  };
  return { ...box, x: box.x + shift(drawn.x, drawn.w, THUMB_W), y: box.y + shift(drawn.y, drawn.h, THUMB_H) };
}

export function defaultDesign(): ThumbDesign {
  return { version: 2, big: "{game}", line: "{channel}", color: null, photo: null, left: null, character: null, background: { at: 0.5 }, boxes: {} };
}

/** A channel's saved thumbnail as this design; anything saved before it starts again from the default. */
export function designOf(saved: unknown): ThumbDesign {
  const found = saved && typeof saved === "object" && (saved as { version?: unknown }).version === 2 ? (saved as Partial<ThumbDesign> & { champion?: string | null; boxes?: { champion?: Box } }) : {};
  const { champion, ...design } = found;
  const boxes: Partial<Record<ThumbPiece | "champion", Box>> = { ...(found.boxes ?? {}) };
  // Saved before other games: a League champion's id, and its box under "champion".
  if (boxes.champion) boxes.character ??= boxes.champion;
  delete boxes.champion;
  const character = design.character ?? (champion ? { game: "lol" as const, id: champion, art: championArt(champion) } : null);
  return { ...defaultDesign(), ...design, character, boxes };
}

export const photosOf = (pictures: readonly ThumbPicture[] | undefined) => (pictures ?? []).filter((one) => one.role !== "left");
export const leftsOf = (pictures: readonly ThumbPicture[] | undefined) => (pictures ?? []).filter((one) => one.role === "left");

/** Where a video stands among its channel's, so videos next to each other get different photos. */
export function turnOf(part: Pick<VodPart, "id">, parts: readonly Pick<VodPart, "id" | "channel_id" | "stream" | "start_s" | "created_at">[]): number {
  const channel = parts.find((one) => one.id === part.id)?.channel_id;
  const ordered = parts
    .filter((one) => one.channel_id === channel)
    .sort((a, b) => (Date.parse(a.stream.createdAt ?? a.created_at) || 0) - (Date.parse(b.stream.createdAt ?? b.created_at) || 0) || a.start_s - b.start_s);
  return Math.max(0, ordered.findIndex((one) => one.id === part.id));
}

export function photoFor(design: ThumbDesign, input: Pick<ThumbInput, "photos" | "turn">): string | null {
  if (design.photo) return design.photo;
  return input.photos.length ? input.photos[input.turn % input.photos.length] : null;
}

const DDRAGON = "https://ddragon.leagueoflegends.com";
const championArt = (id: string) => `${DDRAGON}/cdn/img/champion/loading/${id}_0.jpg`;

/** A character to pick: `icon` is a small square of them. */
export type Character = ThumbCharacter & { name: string; icon: string };

async function json<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status}`);
  return (await response.json()) as T;
}

// League from Riot's Data Dragon; Valorant agents from valorant-api.com and Deadlock heroes from deadlock-api.com,
// both community mirrors of the games' own files. All three let a canvas draw their pictures.
const LOADERS: Record<Game, () => Promise<Character[]>> = {
  lol: async () => {
    const [version] = await json<string[]>(`${DDRAGON}/api/versions.json`);
    const { data } = await json<{ data: Record<string, { id: string; name: string }> }>(`${DDRAGON}/cdn/${version}/data/en_US/champion.json`);
    return Object.values(data).map(({ id, name }) => ({ game: "lol", id, name, icon: `${DDRAGON}/cdn/${version}/img/champion/${id}.png`, art: championArt(id) }));
  },
  valorant: async () => {
    const { data } = await json<{ data: { uuid: string; displayName: string; displayIcon: string | null; fullPortrait: string | null }[] }>("https://valorant-api.com/v1/agents?isPlayableCharacter=true");
    return data.flatMap((one) => (one.displayIcon && one.fullPortrait ? [{ game: "valorant" as const, id: one.uuid, name: one.displayName, icon: one.displayIcon, art: one.fullPortrait }] : []));
  },
  deadlock: async () => {
    type Hero = { id: number; name: string; player_selectable?: boolean; disabled?: boolean; in_development?: boolean; images?: { icon_image_small?: string; icon_hero_card?: string } };
    const heroes = await json<Hero[]>("https://api.deadlock-api.com/v1/assets/heroes?only_active=true");
    return heroes.flatMap((one) =>
      one.player_selectable && !one.disabled && !one.in_development && one.images?.icon_image_small && one.images.icon_hero_card
        ? [{ game: "deadlock" as const, id: String(one.id), name: one.name, icon: one.images.icon_image_small, art: one.images.icon_hero_card }]
        : [],
    );
  },
};
const characters = new Map<Game, Promise<Character[]>>();

/** Every character of `game`, by name. */
export function loadCharacters(game: Game): Promise<Character[]> {
  let found = characters.get(game);
  if (!found) {
    found = LOADERS[game]().then((list) => [...new Map(list.map((one) => [one.name, one])).values()].sort((a, b) => a.name.localeCompare(b.name)));
    found.catch(() => characters.delete(game));
    characters.set(game, found);
  }
  return found;
}

/** The game a stream's category is, if it's one with characters to pick. */
export function gameOf(category: string): Game | null {
  const name = category.trim().toLowerCase();
  return name === "league of legends" ? "lol" : name === "valorant" ? "valorant" : name === "deadlock" ? "deadlock" : null;
}

/** Characters named in a stream's title or a part's label, such as "Tristana vs Jhin". */
export function charactersIn<T extends { name: string }>(text: string, list: readonly T[]): T[] {
  const words = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}']+/gu, " ")} `;
  return list.filter((one) => words.includes(` ${one.name.toLowerCase().replace(/[^\p{L}\p{N}']+/gu, " ")} `));
}

const images = new Map<string, Promise<HTMLImageElement | null>>();
/** `loose`: without asking for CORS, for pictures only ever shown, never read back (a storyboard while peeking). */
function imageOf(url: string, loose = false): Promise<HTMLImageElement | null> {
  const key = loose ? `loose:${url}` : url;
  let found = images.get(key);
  if (!found) {
    found = new Promise((resolve) => {
      const image = new Image();
      if (!loose && /^https?:/.test(url)) image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = url;
    });
    if (images.size > 100) images.clear();
    images.set(key, found);
  }
  return found;
}

const BIG = "VOD Big";
const WIDE = "VOD Wide";
let fonts: Promise<void> | null = null;
function fontsReady(): Promise<void> {
  if (typeof FontFace === "undefined") return Promise.resolve();
  fonts ??= Promise.all([
    new FontFace(BIG, "url(https://fonts.gstatic.com/s/anton/v27/1Ptgg87LROyAm3Kz-C8CSKlv.woff2)").load(),
    // Archivo at 125% width and 900 weight, as one static file.
    new FontFace(WIDE, "url(https://fonts.gstatic.com/s/archivo/v25/k3k6o8UDI-1M0wlSV9XAw6lQkqWY8Q8EsJaRE-NWIDdgffTTnTRZ9xdpBU7iVNRQ.woff2)", { weight: "900" }).load(),
  ])
    .then((faces) => faces.forEach((face) => document.fonts.add(face)))
    .catch(() => {});
  return fonts;
}

function rgbOf(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
const mix = (hex: string, toward: [number, number, number], share: number) => {
  const [r, g, b] = rgbOf(hex);
  return `rgb(${Math.round(r + (toward[0] - r) * share)} ${Math.round(g + (toward[1] - g) * share)} ${Math.round(b + (toward[2] - b) * share)})`;
};
const alpha = (hex: string, share: number) => {
  const [r, g, b] = rgbOf(hex);
  return `rgb(${r} ${g} ${b} / ${share})`;
};

function hueOf([r, g, b]: readonly number[]): { hue: number; saturation: number } {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const delta = max - min;
  if (!delta) return { hue: 0, saturation: 0 };
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const hue = max === rr ? ((gg - bb) / delta) % 6 : max === gg ? (bb - rr) / delta + 2 : (rr - gg) / delta + 4;
  return { hue: (hue * 60 + 360) % 360, saturation: delta / (1 - Math.abs(max + min - 1) || 1) };
}

/** The swatch furthest round the colour wheel from the background's own colour. */
export function standOutColor(average: readonly number[]): string {
  const { hue, saturation } = hueOf(average);
  if (saturation < 0.12) return "#facc15";
  const distance = (swatch: string) => {
    const away = Math.abs(hueOf(rgbOf(swatch)).hue - hue) % 360;
    return Math.min(away, 360 - away);
  };
  return [...SWATCHES].sort((a, b) => distance(b) - distance(a))[0];
}

function averageOf(canvas: HTMLCanvasElement): number[] {
  const small = document.createElement("canvas");
  small.width = 16;
  small.height = 9;
  const context = small.getContext("2d", { willReadFrequently: true });
  if (!context) return [0, 0, 0];
  context.drawImage(canvas, 0, 0, 16, 9);
  try {
    const { data } = context.getImageData(0, 0, 16, 9);
    const sum = [0, 0, 0];
    for (let index = 0; index < data.length; index += 4) for (let channel = 0; channel < 3; channel++) sum[channel] += data[index + channel];
    return sum.map((value) => value / (data.length / 4));
  } catch {
    return [0, 0, 0];
  }
}

const trims = new WeakMap<HTMLImageElement, HTMLCanvasElement | HTMLImageElement>();
/** A cut-out without the empty space around it, so it fills its box. */
function trimmed(image: HTMLImageElement): HTMLCanvasElement | HTMLImageElement {
  const known = trims.get(image);
  if (known) return known;
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  let result: HTMLCanvasElement | HTMLImageElement = image;
  if (context && canvas.width && canvas.height) {
    context.drawImage(image, 0, 0);
    try {
      const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
      let [left, top, right, bottom] = [width, height, -1, -1];
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          if (data[(y * width + x) * 4 + 3] > 16) {
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            bottom = y;
          }
      if (right >= left) {
        const cut = document.createElement("canvas");
        cut.width = right - left + 1;
        cut.height = bottom - top + 1;
        cut.getContext("2d")?.drawImage(canvas, -left, -top);
        result = cut;
      }
    } catch {
      // A picture the canvas may not read stays as it is.
    }
  }
  trims.set(image, result);
  return result;
}

/** An image's rectangle inside `box`: its whole self, standing on the box's bottom. */
function standing(image: { width: number; height: number }, box: Box): Box {
  const scale = Math.min(box.w / image.width, box.h / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  return { x: box.x + (box.w - w) / 2, y: box.y + box.h - h, w, h };
}

function fitFont(context: CanvasRenderingContext2D, text: string, font: (size: number) => string, size: number, width: number): number {
  let current = size;
  context.font = font(current);
  const measured = context.measureText(text).width;
  if (measured > width) current = Math.max(12, Math.floor((size * width) / measured));
  return current;
}

const SLANT = 0.18;

/**
 * Draws `design` for one video onto `canvas` at 1280 × 720 and says where each piece landed, for the editor to
 * put its handles on.
 */
export async function drawThumbnail(canvas: HTMLCanvasElement, design: ThumbDesign, input: ThumbInput): Promise<{ placed: Partial<Record<ThumbPiece, Box>>; color: string }> {
  const photo = photoFor(design, input);
  const peek = input.peek ?? null;
  const [background, character, left, face] = await Promise.all([
    peek
      ? imageOf(peek.sheet, true)
      : ("picture" in design.background ? input.sources.picture(design.background.picture) : input.sources.frame(design.background.at)).catch(() => null).then((url) => (url ? imageOf(url) : null)),
    design.character ? imageOf(design.character.art).then((image) => (image && design.character?.game !== "lol" ? trimmed(image) : image)) : null,
    design.left ? input.sources.picture(design.left).catch(() => null).then((url) => (url ? imageOf(url) : null)) : null,
    photo ? input.sources.picture(photo).catch(() => null).then((url) => (url ? imageOf(url) : null)) : null,
    fontsReady(),
  ]);
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const context = canvas.getContext("2d");
  if (!context) return { placed: {}, color: design.color ?? "#facc15" };
  const placed: Partial<Record<ThumbPiece, Box>> = {};
  const boxOf = (piece: ThumbPiece) => design.boxes[piece] ?? PLACES[piece];

  context.fillStyle = "#15161a";
  context.fillRect(0, 0, THUMB_W, THUMB_H);
  if (background) {
    const crop = peek ? { x: (background.width / peek.cols) * peek.col, y: (background.height / peek.rows) * peek.row, w: background.width / peek.cols, h: background.height / peek.rows } : { x: 0, y: 0, w: background.width, h: background.height };
    const scale = Math.max(THUMB_W / crop.w, THUMB_H / crop.h);
    context.drawImage(background, crop.x, crop.y, crop.w, crop.h, (THUMB_W - crop.w * scale) / 2, (THUMB_H - crop.h * scale) / 2, crop.w * scale, crop.h * scale);
  }
  // A storyboard can't be read back, so while peeking Auto keeps the colour it had.
  const color = design.color ?? (peek && input.auto ? input.auto : standOutColor(averageOf(canvas)));
  context.fillStyle = "rgb(8 10 16 / 0.28)";
  context.fillRect(0, 0, THUMB_W, THUMB_H);

  const photoBox = face ? standing(face, boxOf("photo")) : boxOf("photo");
  const glow = context.createRadialGradient(photoBox.x + photoBox.w / 2, photoBox.y + photoBox.h * 0.7, 30, photoBox.x + photoBox.w / 2, photoBox.y + photoBox.h * 0.7, photoBox.w * 0.95);
  glow.addColorStop(0, alpha(color, 0.85));
  glow.addColorStop(0.5, alpha(color, 0.3));
  glow.addColorStop(1, alpha(color, 0));
  context.fillStyle = glow;
  context.fillRect(0, 0, THUMB_W, THUMB_H);

  if (character && design.character?.game !== "lol") {
    const at = standing(character, boxOf("character"));
    context.drawImage(character, at.x, at.y, at.w, at.h);
    placed.character = at;
  } else if (character) {
    // League's loading art is a painting, not a cut-out: fade its sides into the background.
    const at = standing(character, boxOf("character"));
    const art = document.createElement("canvas");
    art.width = Math.max(1, Math.round(at.w));
    art.height = Math.max(1, Math.round(at.h));
    const paint = art.getContext("2d");
    if (paint) {
      paint.drawImage(character, 0, 0, art.width, art.height);
      paint.globalCompositeOperation = "destination-in";
      const across = paint.createLinearGradient(0, 0, art.width, 0);
      across.addColorStop(0, "rgb(0 0 0 / 0.35)");
      across.addColorStop(0.18, "#000");
      across.addColorStop(0.7, "#000");
      across.addColorStop(1, "rgb(0 0 0 / 0)");
      paint.fillStyle = across;
      paint.fillRect(0, 0, art.width, art.height);
      context.drawImage(art, at.x, at.y, at.w, at.h);
    }
    placed.character = at;
  }
  if (left) {
    const at = standing(left, boxOf("left"));
    context.drawImage(left, at.x, at.y, at.w, at.h);
    placed.left = at;
  }
  if (face) {
    context.drawImage(face, photoBox.x, photoBox.y, photoBox.w, photoBox.h);
    placed.photo = photoBox;
  }

  const shade = context.createLinearGradient(0, THUMB_H * 0.42, 0, THUMB_H);
  shade.addColorStop(0, "rgb(0 0 0 / 0)");
  shade.addColorStop(1, "rgb(0 0 0 / 0.78)");
  context.fillStyle = shade;
  context.fillRect(0, 0, THUMB_W, THUMB_H);

  const line = fillTemplate(design.line, input.facts).toUpperCase();
  const big = fillTemplate(design.big, input.facts).toUpperCase();
  if (line || big) {
    const box = boxOf("words");
    const wide = (size: number) => `900 ${size}px "${WIDE}", "Inter", sans-serif`;
    const tall = (size: number) => `400 ${size}px "${BIG}", "Inter", sans-serif`;
    const lineSize = line ? fitFont(context, line, wide, Math.round(box.h * 0.2), box.w) : 0;
    const bigRoom = box.h - (line ? lineSize * 1.12 : 0);
    // Slanting pushes the top of the word right by a share of its height.
    const bigSize = big ? fitFont(context, big, tall, Math.round(bigRoom / 0.92), box.w - bigRoom * SLANT) : 0;
    context.textBaseline = "alphabetic";
    context.textAlign = "left";
    let right = box.x;
    let bottom = box.y;
    if (line) {
      context.font = wide(lineSize);
      const y = box.y + lineSize * 0.92;
      context.lineJoin = "round";
      context.strokeStyle = "rgb(0 0 0 / 0.55)";
      context.lineWidth = Math.max(2, lineSize * 0.16);
      context.strokeText(line, box.x, y);
      context.fillStyle = "#ffffff";
      context.fillText(line, box.x, y);
      right = Math.max(right, box.x + context.measureText(line).width);
      bottom = box.y + lineSize * 1.12;
    }
    if (big) {
      context.save();
      context.font = tall(bigSize);
      const baseline = box.y + (line ? lineSize * 1.12 : 0) + bigSize * 0.92;
      context.translate(box.x + bigSize * 0.92 * SLANT * 0.5, baseline);
      context.transform(1, 0, -SLANT, 1, 0, 0);
      const fill = context.createLinearGradient(0, -bigSize * 0.85, 0, 0);
      fill.addColorStop(0, mix(color, [255, 255, 255], 0.8));
      fill.addColorStop(0.45, color);
      fill.addColorStop(1, mix(color, [0, 0, 0], 0.35));
      context.shadowColor = "rgb(0 0 0 / 0.6)";
      context.shadowBlur = bigSize * 0.08;
      context.shadowOffsetY = bigSize * 0.025;
      context.fillStyle = fill;
      context.fillText(big, 0, 0);
      context.restore();
      context.font = tall(bigSize);
      right = Math.max(right, box.x + context.measureText(big).width + bigSize * 0.92 * SLANT);
      bottom = baseline + bigSize * 0.06;
    }
    placed.words = { x: box.x, y: box.y, w: Math.max(40, right - box.x), h: Math.max(30, bottom - box.y) };
  }
  return { placed, color };
}

/** The thumbnail as a JPEG under YouTube's 2 MB. */
export async function thumbnailJpeg(design: ThumbDesign, input: ThumbInput): Promise<Blob> {
  const canvas = document.createElement("canvas");
  await drawThumbnail(canvas, design, input);
  for (const quality of [0.92, 0.85, 0.75, 0.6]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= MOST_BYTES) return blob;
  }
  throw new Error(t("That thumbnail came out too big for YouTube."));
}

/** A photo ready to keep: its background removed unless it's already a cut-out, and no taller than 1400 px. */
export async function cutOutPhoto(file: File, removeBackground: (file: Blob) => Promise<Blob>): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / bitmap.height, 1400 / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error(t("That picture couldn't be read."));
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let clear = 0;
  for (let index = 3; index < data.length; index += 4 * 16) if (data[index] < 200) clear++;
  const cut = clear > data.length / (4 * 16) / 50;
  const source = cut ? await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(t("That picture couldn't be read.")))), "image/png")) : await removeBackground(file);
  if (cut) return source;
  const cutout = await createImageBitmap(source);
  const fit = Math.min(1, 1400 / cutout.height, 1400 / cutout.width);
  canvas.width = Math.round(cutout.width * fit);
  canvas.height = Math.round(cutout.height * fit);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(cutout, 0, 0, canvas.width, canvas.height);
  cutout.close();
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(t("That picture couldn't be read.")))), "image/png"));
}

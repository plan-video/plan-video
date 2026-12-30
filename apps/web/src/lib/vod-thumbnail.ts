/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// VOD Studio's thumbnail: one design (a frame, the streamer's photo, someone on the left, a game's character and
// two lines of words), filled in per channel and changed per video, drawn in the browser at 1280 × 720.

import { isFamilyName } from "@plan.video/runtime";

import { drawEnv, newCanvas } from "@/lib/draw-env";
import { t } from "@/lib/i18n";
import { loadOwnFonts, ownFonts } from "@/lib/own-fonts";
import { dragPsd, type DragFrame } from "@/lib/psd-drag";
import { drawPsd, fontsWanted, freshPsd, isPsd, laidOut, ownFontFor, psdDesignOf, savedPsd, templatesOf, type PsdAddedText, type PsdDesign, type PsdTemplate, type PsdTools } from "@/lib/psd-template";
import type { Storyboard } from "@/lib/stream-clips";
import { fillWords, inTwo, namedIn, popularIn, seedOf } from "@/lib/vod-thumb-bold";
import type { TitleFacts, VodPart, VodSettings } from "@/lib/vod-studio";

export const THUMB_W = 1280;
export const THUMB_H = 720;
/** YouTube's own limit for a thumbnail. */
const MOST_BYTES = 2 * 1024 ** 2;

export type Box = { x: number; y: number; w: number; h: number };
export type CharacterPiece = "character" | "character2" | "character3" | "character4" | "character5";
export const CHARACTER_PIECES: readonly CharacterPiece[] = ["character", "character2", "character3", "character4", "character5"];
export type ThumbPiece = CharacterPiece | "left" | "photo" | "words" | "badge";
/** Bottom to top, as they're drawn and picked on the canvas. */
export const PIECES: readonly ThumbPiece[] = [...CHARACTER_PIECES, "left", "photo", "words", "badge"];
/** Pieces that are pictures, which can be flipped and outlined. */
const PICTURES: readonly ThumbPiece[] = [...CHARACTER_PIECES, "left", "photo"];

export type Game = "lol" | "valorant" | "deadlock";
export const GAMES: readonly Game[] = ["lol", "valorant", "deadlock"];
/** A game's character as a design keeps it: `art` is the picture drawn. */
export type ThumbCharacter = { game: Game; id: string; art: string };
/** Each keeps its piece while others come and go, so nobody jumps to another's place. */
export type ThumbCharacters = Partial<Record<CharacterPiece, ThumbCharacter>>;

export type ThumbDesign = {
  version: 2;
  /** Unset on the built-in design; see VodSettings.made. */
  id?: string;
  name?: string;
  /** How it's put together: "bold", on the game's art with the words on a label, or "classic", as designs saved before it are. */
  look: ThumbLook;
  /** The big slanted word; may hold {short}, {title}, {game}, {date}, {part} and {channel}. */
  big: string;
  /** The wide line above it. Without one, the bold look breaks the big word in two. */
  line: string;
  /** null: Auto, a colour that stands out from the background. */
  color: string | null;
  /** A photo's picture id, NO_PHOTO for none, or null to take the channel's photos in turn, or the face found in the stream. */
  photo: string | null;
  left: string | null;
  /** League champions, Valorant agents and Deadlock heroes. */
  characters: ThumbCharacters;
  /** With no `characters`, one of the stream's game is picked for each video. */
  autoCharacter: boolean;
  background: ThumbSource;
  /** A second picture on the left, the background then only filling the right; null for one picture across. */
  split: ThumbSplit | null;
  /** Words on a label, such as REACT; empty for none. */
  badge: string;
  badgeColor: ThumbBadgeColor;
  /** A line around the whole thumbnail, following the corners YouTube rounds; null for none. */
  border: ThumbBorder | null;
  /** Pieces moved or resized from where the design puts them. */
  boxes: Partial<Record<ThumbPiece, Box>>;
  text: ThumbText;
  /** The line drawn around the cut-outs: your photo, the left side and a cut-out character. */
  outline: ThumbOutline;
  /** Pictures drawn mirrored, so a face can look into the thumbnail. */
  flipped: ThumbPiece[];
  backdrop: ThumbBackdrop;
};

export type ThumbLook = "bold" | "classic";
/** "glow" is a thin light edge with the words' colour shining out behind it. */
export type ThumbOutline = "none" | "white" | "color" | "glow";
/** `color` is a hex colour; `width` is in pixels of the 1280-wide thumbnail; `glow` 0 to 1. */
export type ThumbBorder = { color: string; width: number; glow: number };
const OUTLINES: readonly ThumbOutline[] = ["none", "white", "color", "glow"];
export const DEFAULT_BORDER: ThumbBorder = { color: "#ffffff", width: 5, glow: 0.6 };
export const BORDER_WIDTHS = { least: 3, most: 30 };
/** The badge's tag: red, the big word's colour, or black. */
export type ThumbBadgeColor = "red" | "color" | "black";
/** A moment of the stream, 0 to 1 through the part, a picture of the person's own, or the game's own art (the stream, softened, for a game with none). */
export type ThumbSource = { at: number } | { picture: string } | { game: true };
/** The left of a split background, aimed by `x` and `y` like the background, at the background's zoom. */
export type ThumbSplit = { source: ThumbSource; x: number; y: number };
export const NO_PHOTO = "none";
/** How far the seam of a split background leans: it meets the top this much right of the middle, the bottom as much left. */
export const SPLIT_LEAN = 36;
/** The share of the thumbnail's width each side of a split background spans at its widest. */
export const SPLIT_SHARE = (THUMB_W / 2 + SPLIT_LEAN) / THUMB_W;
const BADGE_FONT = "Montserrat";
const BADGE_RED = "#e11d2a";
/** How the background is framed: `zoom` from 1 to 3 around `x` and `y`, 0 to 1 across the picture. */
export type ThumbBackdrop = { zoom: number; x: number; y: number; shade: "bright" | "dim" | "dark"; blur: boolean };
export const DEFAULT_BACKDROP: ThumbBackdrop = { zoom: 1, x: 0.5, y: 0.5, shade: "dim", blur: false };
export const MOST_ZOOM = 3;
const SHADES: Record<ThumbBackdrop["shade"], number> = { bright: 0.06, dim: 0.28, dark: 0.5 };

/** How the words are set. A font is one of THUMB_FONTS or the family of one of the person's own fonts. */
export type ThumbText = { bigFont: string; lineFont: string; capitals: boolean; slant: boolean; gradient: boolean };

const LATIN = "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
const LATIN_EXT = "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF";
const GSTATIC = "https://fonts.gstatic.com/s/";

/** Fonts made for thumbnails, tall ones for the big word first; files are Google Fonts' latin and latin-ext ones. */
export const THUMB_FONTS: Record<string, { weight: number; latin: string; ext: string }> = {
  "Saira Extra Condensed": { weight: 900, latin: "sairaextracondensed/v15/-nFvOHYr-vcC7h8MklGBkrvmUG9rbpkisrTra2_h2wphmGy-oA.woff2", ext: "sairaextracondensed/v15/-nFvOHYr-vcC7h8MklGBkrvmUG9rbpkisrTra2_h1QphmGy-oO3K.woff2" },
  Anton: { weight: 400, latin: "anton/v27/1Ptgg87LROyAm3Kz-C8CSKlv.woff2", ext: "anton/v27/1Ptgg87LROyAm3K9-C8CSKlvPfE.woff2" },
  "Big Shoulders Display": { weight: 900, latin: "bigshouldersdisplay/v24/fC1MPZJEZG-e9gHhdI4-NBbfd2ys3SjJCx12wPgf9g-_3F0YdSY8FFkwSDH92ZWI0g.woff2", ext: "bigshouldersdisplay/v24/fC1MPZJEZG-e9gHhdI4-NBbfd2ys3SjJCx12wPgf9g-_3F0YdSY8FFcwSDH92ZWI0g5D.woff2" },
  "Bebas Neue": { weight: 400, latin: "bebasneue/v16/JTUSjIg69CK48gW7PXoo9WlhyyTh89Y.woff2", ext: "bebasneue/v16/JTUSjIg69CK48gW7PXoo9WdhyyTh89ZNpQ.woff2" },
  Teko: { weight: 700, latin: "teko/v23/LYjYdG7kmE0gV69VVPPdFl06VN_wHIS11zOmu1CET6g.woff2", ext: "teko/v23/LYjYdG7kmE0gV69VVPPdFl06VN_wHIS71zOmu1CET6g9Bw.woff2" },
  Oswald: { weight: 700, latin: "oswald/v57/TK3_WkUHHAIjg75cFRf3bXL8LICs1xZosUZiZSSUhiCXAA.woff2", ext: "oswald/v57/TK3_WkUHHAIjg75cFRf3bXL8LICs1xZosUhiZSSUhiCXABTV.woff2" },
  Bangers: { weight: 400, latin: "bangers/v25/FeVQS0BTqb0h60ACH55Q2J5hm24.woff2", ext: "bangers/v25/FeVQS0BTqb0h60ACH5BQ2J5hm25mww.woff2" },
  Syncopate: { weight: 700, latin: "syncopate/v24/pe0pMIuPIYBCpEV5eFdKvtKqBP5vWVYgVw.woff2", ext: "syncopate/v24/pe0pMIuPIYBCpEV5eFdKvtKqCv5vWVYgV6l-.woff2" },
  // Archivo at 125% width and 900 weight, as one static file.
  "Archivo Expanded": { weight: 900, latin: "archivo/v25/k3k6o8UDI-1M0wlSV9XAw6lQkqWY8Q8EsJaRE-NWIDdgffTTnTRZ9xdpBU7iVNRQ.woff2", ext: "archivo/v25/k3k6o8UDI-1M0wlSV9XAw6lQkqWY8Q8EsJaRE-NWIDdgffTTnTRZ-RdpBU7iVNRQGG4.woff2" },
  Unbounded: { weight: 800, latin: "unbounded/v12/Yq6F-LOTXCb04q32xlpat-6uR42XTqtG65j244rNgdyOV0c1bQ.woff2", ext: "unbounded/v12/Yq6F-LOTXCb04q32xlpat-6uR42XTqtG65j244TNgdyOV0c1bY8p.woff2" },
  Montserrat: { weight: 900, latin: "montserrat/v31/JTUHjIg1_i6t8kCHKm4532VJOt5-QNFgpCvC73w5aXp-p7K4KLg.woff2", ext: "montserrat/v31/JTUHjIg1_i6t8kCHKm4532VJOt5-QNFgpCvC73w3aXp-p7K4KLjztg.woff2" },
};

export const DEFAULT_TEXT: ThumbText = { bigFont: "Saira Extra Condensed", lineFont: "Syncopate", capitals: true, slant: true, gradient: true };
const BOLD_TEXT: ThumbText = { ...DEFAULT_TEXT, bigFont: "Archivo Expanded", lineFont: "Archivo Expanded" };

/** A picture a channel keeps for its thumbnails; `role` is unset on ones from before roles. */
export type ThumbPicture = { id: string; name: string; role?: "photo" | "left" };

export type ThumbSources = {
  /** Where the part starts and ends in its stream, in seconds; null when there's no stream yet. */
  span: { start: number; end: number } | null;
  /** The part's frame at `at` (0 to 1 through it), or null when there's no broadcast to take it from. */
  frame(at: number): Promise<string | null>;
  picture(id: string): Promise<string | null>;
  /** The stream's category where the part starts, for a part named after something else. */
  category(): Promise<string>;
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
  /** The streamer cut out of their camera at its best moment, as a picture id. */
  face?: string | null;
  /** The channel's picture, beside its name where the thumbnail is shown as YouTube would. */
  picture?: string | null;
  peek?: ThumbPeek | null;
  /** The same for the left of a split background. */
  peekSplit?: ThumbPeek | null;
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

/** Bright enough to light a picture, dark enough for white words. */
const BOLD_COLORS = ["#ff3b4e", "#ff3d8b", "#c04bff", "#4f7dff", "#0aa5e8", "#0fb58a", "#ff6a1a"];
export const SWATCHES = ["#ec4899", "#ef4444", "#f97316", "#facc15", "#22c55e", "#06b6d4", "#3b82f6", "#8b5cf6"];

/** Where the design puts each piece until it's moved. */
export const PLACES: Record<ThumbPiece, Box> = {
  character: { x: 0, y: 0, w: 400, h: 728 },
  character2: { x: 440, y: 0, w: 400, h: 728 },
  character3: { x: 220, y: 0, w: 400, h: 728 },
  character4: { x: 880, y: 0, w: 400, h: 728 },
  character5: { x: 660, y: 0, w: 400, h: 728 },
  left: { x: 110, y: 120, w: 520, h: 600 },
  photo: { x: 620, y: 30, w: 680, h: 690 },
  words: { x: 64, y: 380, w: 860, h: 300 },
  // Clear of the words, a face, and the corner where YouTube shows the video's length.
  badge: { x: 48, y: 48, w: 300, h: 100 },
};

/** The same for the bold look, its pictures standing taller than the thumbnail; without a `person` on the right the character takes their place. Deadlock's heroes are painted to the chest, Valorant's agents to the feet. */
const boldPlaces = (person: boolean, game?: Game): Record<ThumbPiece, Box> => ({
  ...PLACES,
  character: game === "deadlock" ? { x: person ? -150 : 440, y: 40, w: 960, h: 692 } : person ? { x: -230, y: 18, w: 1120, h: 1060 } : { x: 265, y: 18, w: 1330, h: 1230 },
  left: { x: 60, y: 60, w: 560, h: 672 },
  photo: { x: 555, y: 62, w: 840, h: 672 },
  words: { x: 42, y: 388, w: person ? 700 : 760, h: 280 },
});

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

/** What a design saved before there were looks is filled in from. */
export function classicDesign(): ThumbDesign {
  return { version: 2, look: "classic", big: "{game}", line: "{channel}", color: null, photo: null, left: null, characters: {}, autoCharacter: false, background: { at: 0.5 }, boxes: {}, text: { ...DEFAULT_TEXT }, outline: "none", flipped: [], backdrop: { ...DEFAULT_BACKDROP }, split: null, badge: "", badgeColor: "red", border: null };
}

export function defaultDesign(): ThumbDesign {
  return { ...classicDesign(), look: "bold", big: "{short}", line: "", autoCharacter: true, background: { game: true }, text: { ...BOLD_TEXT }, outline: "glow", backdrop: { ...DEFAULT_BACKDROP, shade: "bright" } };
}

const share = (value: unknown, least: number, most: number, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : fallback);

function borderOf(saved: unknown): ThumbBorder | null {
  if (!saved || typeof saved !== "object") return null;
  const found = saved as Partial<Record<keyof ThumbBorder, unknown>>;
  return {
    color: typeof found.color === "string" && /^#[0-9a-f]{6}$/i.test(found.color) ? found.color : DEFAULT_BORDER.color,
    width: share(found.width, BORDER_WIDTHS.least, BORDER_WIDTHS.most, DEFAULT_BORDER.width),
    glow: share(found.glow, 0, 1, DEFAULT_BORDER.glow),
  };
}

function sourceOf(saved: unknown): ThumbSource | null {
  if (!saved || typeof saved !== "object") return null;
  const found = saved as { at?: unknown; picture?: unknown; game?: unknown };
  if (found.game === true) return { game: true };
  if (typeof found.picture === "string" && found.picture) return { picture: found.picture };
  return typeof found.at === "number" ? { at: share(found.at, 0, 1, 0.5) } : null;
}

function splitOf(saved: unknown): ThumbSplit | null {
  const source = saved && typeof saved === "object" ? sourceOf((saved as { source?: unknown }).source) : null;
  if (!source) return null;
  const found = saved as { x?: unknown; y?: unknown };
  return { source, x: share(found.x, 0, 1, 0.5), y: share(found.y, 0, 1, 0.5) };
}

function backdropOf(saved: unknown, fallback: ThumbBackdrop): ThumbBackdrop {
  const found = saved && typeof saved === "object" ? (saved as Partial<Record<keyof ThumbBackdrop, unknown>>) : {};
  return {
    zoom: share(found.zoom, 1, MOST_ZOOM, 1),
    x: share(found.x, 0, 1, 0.5),
    y: share(found.y, 0, 1, 0.5),
    shade: typeof found.shade === "string" && found.shade in SHADES ? (found.shade as ThumbBackdrop["shade"]) : fallback.shade,
    blur: found.blur === true,
  };
}

function textOf(saved: unknown, normal: ThumbText): ThumbText {
  const found = saved && typeof saved === "object" ? (saved as Partial<Record<keyof ThumbText, unknown>>) : {};
  const font = (value: unknown, fallback: string) => (typeof value === "string" && isFamilyName(value) ? value : fallback);
  const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
  return {
    bigFont: font(found.bigFont, normal.bigFont),
    lineFont: font(found.lineFont, normal.lineFont),
    capitals: flag(found.capitals, normal.capitals),
    slant: flag(found.slant, normal.slant),
    gradient: flag(found.gradient, normal.gradient),
  };
}

function charactersOf(saved: unknown): ThumbCharacters {
  const found = saved && typeof saved === "object" ? (saved as Partial<Record<CharacterPiece, Partial<ThumbCharacter> | null>>) : {};
  return Object.fromEntries(
    CHARACTER_PIECES.flatMap((piece) => {
      const one = found[piece];
      return one && typeof one.id === "string" && typeof one.art === "string" && GAMES.includes(one.game as Game) ? [[piece, { game: one.game, id: one.id, art: one.art }]] : [];
    }),
  );
}

/** The piece `one` is on, if it's on the thumbnail. */
export const pieceOf = (characters: ThumbCharacters, one: Pick<ThumbCharacter, "game" | "id">): CharacterPiece | undefined =>
  CHARACTER_PIECES.find((piece) => characters[piece]?.game === one.game && characters[piece]?.id === one.id);

/** The first piece without a character, or undefined when there's no room for another. */
export const freePiece = (characters: ThumbCharacters): CharacterPiece | undefined => CHARACTER_PIECES.find((piece) => !characters[piece]);

/** What takes `piece` off the thumbnail; where it stood is kept for what's put there next. */
export function withoutPiece(design: ThumbDesign, piece: ThumbPiece): Partial<ThumbDesign> {
  if (piece === "photo") return { photo: NO_PHOTO };
  if (piece === "left") return { left: null };
  if (piece === "words") return { big: "", line: "" };
  if (piece === "badge") return { badge: "" };
  const characters = { ...design.characters };
  delete characters[piece];
  return { characters, autoCharacter: false };
}

/** A channel's saved thumbnail as this design; anything saved before it starts again from the default. */
export function designOf(saved: unknown): ThumbDesign {
  const known = !!saved && typeof saved === "object" && (saved as { version?: unknown }).version === 2;
  const normal = known && (saved as { look?: unknown }).look !== "bold" ? classicDesign() : defaultDesign();
  const found = known ? (saved as Partial<ThumbDesign> & { champion?: string | null; character?: ThumbCharacter | null; boxes?: { champion?: Box } }) : {};
  const { champion, character, ...design } = found;
  const boxes: Partial<Record<ThumbPiece | "champion", Box>> = { ...(found.boxes ?? {}) };
  // Saved before other games: a League champion's id, and its box under "champion".
  if (boxes.champion) boxes.character ??= boxes.champion;
  delete boxes.champion;
  // Saved before there could be several: the one character, or the League champion's id.
  const only = character ?? (champion ? { game: "lol" as const, id: champion, art: championArt(champion) } : null);
  return {
    ...normal,
    ...design,
    look: normal.look,
    characters: charactersOf(design.characters ?? { character: only }),
    boxes,
    autoCharacter: typeof design.autoCharacter === "boolean" ? design.autoCharacter : normal.autoCharacter,
    text: textOf(design.text, normal.text),
    outline: OUTLINES.includes(design.outline as ThumbOutline) ? (design.outline as ThumbOutline) : normal.outline,
    flipped: Array.isArray(design.flipped) ? PICTURES.filter((piece) => design.flipped?.includes(piece)) : [],
    backdrop: backdropOf(design.backdrop, normal.backdrop),
    background: sourceOf(design.background) ?? normal.background,
    split: splitOf(design.split),
    badge: typeof design.badge === "string" ? design.badge.slice(0, 24) : "",
    badgeColor: design.badgeColor === "color" || design.badgeColor === "black" ? design.badgeColor : "red",
    border: borderOf(design.border),
  };
}

/** A video's thumbnail: this design, or one from the person's own Photoshop template. */
export type VodThumb = ThumbDesign | PsdDesign;

/**
 * A saved thumbnail as either kind, its template found among `templates`. A template that's gone, or anything else,
 * starts from `fallback`, a saved built-in design.
 */
export const thumbOf = (saved: unknown, templates: readonly PsdTemplate[] = [], fallback?: unknown): VodThumb =>
  psdDesignOf(saved, templates) ?? designOf(isPsd(saved) ? fallback : saved);

/** The built-in design as it was last set up, or the default. Channels from before `builtin` kept it as `thumbnail`. */
export const builtinOf = (settings: Pick<VodSettings, "thumbnail" | "builtin">): ThumbDesign =>
  designOf(settings.builtin ?? (settings.thumbnail && !isPsd(settings.thumbnail) ? settings.thumbnail : undefined));

type ThumbSettings = Pick<VodSettings, "thumbnail" | "templates" | "builtin" | "made" | "designs">;

/** The built-in design's place among a channel's designs, beside its templates' ids. */
export const BUILTIN = "builtin";

export const designIdOf = (design: VodThumb) => (isPsd(design) ? design.template.id : (design.id ?? BUILTIN));

export const designName = (design: VodThumb) => (isPsd(design) ? design.template.name : design.name || t("Built-in"));

const madeOf = (settings: ThumbSettings): ThumbDesign[] => (settings.made ?? []).filter((one) => !!one?.id).map(designOf);

/** Every design a channel has, the built-in one first, then the person's own and their Photoshop templates, each as it was last set up. */
export function designsOf(settings: ThumbSettings): { id: string; design: VodThumb }[] {
  const templates = templatesOf(settings.templates);
  return [
    { id: BUILTIN, design: builtinOf(settings) },
    ...madeOf(settings).map((design) => ({ id: design.id!, design })),
    ...templates.map((template) => ({ id: template.id, design: psdDesignOf(settings.designs?.[template.id], templates) ?? freshPsd(template) })),
  ];
}

/** The settings that keep `design` as its template is set up, for videos to start from. */
export function keepDesign(settings: ThumbSettings, design: VodThumb): Partial<VodSettings> {
  if (isPsd(design)) return { designs: { ...settings.designs, [design.template.id]: savedPsd(design) } };
  return design.id ? { made: madeOf(settings).map((one) => (one.id === design.id ? design : one)) } : { builtin: design };
}

/** The settings with a design of its own started from `design`, and its id. */
export function copyDesign(settings: ThumbSettings, design: VodThumb, name: string): { id: string; patch: Partial<VodSettings> } {
  const id = crypto.randomUUID();
  if (!isPsd(design)) return { id, patch: { made: [...madeOf(settings), { ...design, id, name }] } };
  const template = { ...design.template, id, name };
  return { id, patch: { templates: [...templatesOf(settings.templates), template], designs: { ...settings.designs, [id]: savedPsd({ ...design, template }) } } };
}

export function renameDesign(settings: ThumbSettings, design: VodThumb, name: string): Partial<VodSettings> {
  if (!isPsd(design)) return keepDesign(settings, { ...design, name });
  return { templates: templatesOf(settings.templates).map((one) => (one.id === design.template.id ? { ...one, name } : one)) };
}

/** The design a video's thumbnail is made from once Template is picked for it: the newest Photoshop template, else the newest of the person's own, else the built-in one. */
export const starterOf = (settings: ThumbSettings): VodThumb => designsOf(settings).at(-1)!.design;

/** The settings without the template or design `id` and its set-up. */
export function dropTemplate(settings: ThumbSettings, id: string): Partial<VodSettings> {
  const designs = { ...settings.designs };
  delete designs[id];
  return { templates: templatesOf(settings.templates).filter((one) => one.id !== id), made: madeOf(settings).filter((one) => one.id !== id), designs };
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

/** Whether `design` would show the streamer's face from the stream, if one was found. */
export const wantsFace = (design: VodThumb, photos: readonly string[]) => !isPsd(design) && design.look === "bold" && design.photo === null && !photos.length;

export function photoFor(design: ThumbDesign, input: Pick<ThumbInput, "photos" | "turn" | "face">): string | null {
  if (design.photo === NO_PHOTO) return null;
  if (design.photo) return design.photo;
  if (input.photos.length) return input.photos[input.turn % input.photos.length];
  return design.look === "bold" ? (input.face ?? null) : null;
}

const DDRAGON = "https://ddragon.leagueoflegends.com";
const championScene = (id: string) => `${DDRAGON}/cdn/img/champion/splash/${id}_0.jpg`;
const championArt = (id: string) => `${DDRAGON}/cdn/img/champion/loading/${id}_0.jpg`;

/** A character to pick: `icon` is a small square of them, `scene` a wide painting of or for them. */
export type Character = ThumbCharacter & { name: string; icon: string; scene?: string };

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
    return Object.values(data).map(({ id, name }) => ({ game: "lol", id, name, icon: `${DDRAGON}/cdn/${version}/img/champion/${id}.png`, art: championArt(id), scene: championScene(id) }));
  },
  valorant: async () => {
    const { data } = await json<{ data: { uuid: string; displayName: string; displayIcon: string | null; fullPortrait: string | null }[] }>("https://valorant-api.com/v1/agents?isPlayableCharacter=true");
    return data.flatMap((one) => (one.displayIcon && one.fullPortrait ? [{ game: "valorant" as const, id: one.uuid, name: one.displayName, icon: one.displayIcon, art: one.fullPortrait }] : []));
  },
  deadlock: async () => {
    type Hero = { id: number; name: string; player_selectable?: boolean; disabled?: boolean; in_development?: boolean; images?: { icon_image_small?: string; icon_hero_card?: string; background_image?: string } };
    const heroes = await json<Hero[]>("https://api.deadlock-api.com/v1/assets/heroes?only_active=true");
    return heroes.flatMap((one) =>
      one.player_selectable && !one.disabled && !one.in_development && one.images?.icon_image_small && one.images.icon_hero_card
        ? [{ game: "deadlock" as const, id: String(one.id), name: one.name, icon: one.images.icon_image_small, art: one.images.icon_hero_card, scene: one.images.background_image }]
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
export const charactersIn = namedIn;

type GameMap = { name: string; scene: string };
let valorantMaps: Promise<GameMap[]> | null = null;
/** The maps matches are played on; the practice range and the smaller modes' maps have no sites. */
function loadMaps(): Promise<GameMap[]> {
  valorantMaps ??= json<{ data: { displayName: string; tacticalDescription: string | null; splash: string | null }[] }>("https://valorant-api.com/v1/maps").then(({ data }) =>
    data.flatMap((one) => (one.tacticalDescription && one.splash ? [{ name: one.displayName, scene: one.splash }] : [])),
  );
  valorantMaps.catch(() => (valorantMaps = null));
  return valorantMaps;
}

/**
 * Who stands on a design for one video, and the game's art behind them: null when it has none. A League champion's
 * art is already a scene with them in it, so the first one isn't put on it again.
 */
async function castOf(design: ThumbDesign, input: ThumbInput): Promise<{ characters: ThumbCharacters; scene: string | null }> {
  const { title, game: label, part } = input.facts;
  const game = gameOf(label) ?? (design.autoCharacter || "game" in design.background ? gameOf(await input.sources.category().catch(() => "")) : null);
  const seed = seedOf(`${title}|${part}`);
  const text = `${title} ${label}`;
  const wanted = "game" in design.background;
  const list = game && (design.autoCharacter || wanted) ? await loadCharacters(game).catch(() => []) : [];
  const own = CHARACTER_PIECES.find((piece) => design.characters[piece]);
  const auto = !own && design.autoCharacter && game ? popularIn(game, text, list, seed) : null;
  const characters: ThumbCharacters = auto ? { character: { game: auto.game, id: auto.id, art: auto.art } } : design.characters;
  if (!wanted || !game) return { characters, scene: null };
  if (game === "valorant") {
    const maps = await loadMaps().catch(() => []);
    return { characters, scene: (namedIn(text, maps)[0] ?? maps[seed % maps.length])?.scene ?? null };
  }
  const first = CHARACTER_PIECES.find((piece) => characters[piece]?.game === game);
  const scene = (first ? list.find((one) => one.id === characters[first]!.id) : popularIn(game, text, list, seed))?.scene ?? null;
  if (game !== "lol" || !first || !scene) return { characters, scene };
  const others = { ...characters };
  delete others[first];
  return { characters: others, scene };
}

const images = new Map<string, Promise<HTMLImageElement | null>>();
/** `loose`: without asking for CORS, for pictures only ever shown, never read back (a storyboard while peeking). */
function imageOf(url: string, loose = false): Promise<HTMLImageElement | null> {
  const key = loose ? `loose:${url}` : url;
  let found = images.get(key);
  if (!found) {
    const own = drawEnv().image;
    found = own ? own(url) : new Promise((resolve) => {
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

const faceName = (font: string) => (font in THUMB_FONTS ? `VOD ${font}` : font);
const facesOfFont = new Map<string, FontFace[]>();
/** A thumbnail font's faces, added to the page once; the browser fetches a file only when text needs it. */
function facesOf(font: string, known: (typeof THUMB_FONTS)[string]): FontFace[] {
  let faces = facesOfFont.get(font);
  if (!faces) {
    faces = [
      new FontFace(faceName(font), `url(${GSTATIC}${known.latin})`, { weight: String(known.weight), unicodeRange: LATIN }),
      new FontFace(faceName(font), `url(${GSTATIC}${known.ext})`, { weight: String(known.weight), unicodeRange: LATIN_EXT }),
    ];
    faces.forEach((face) => document.fonts.add(face));
    facesOfFont.set(font, faces);
  }
  return faces;
}

/** Lets the page show every thumbnail font in itself, as a list of them does. */
export function showThumbFonts(): void {
  if (typeof FontFace === "undefined") return;
  for (const [font, known] of Object.entries(THUMB_FONTS)) facesOf(font, known);
}

/** Puts `fonts` on the page, ready to draw: thumbnail fonts by their files, the person's own with the rest of theirs. */
export function thumbFontsReady(fonts: readonly string[]): Promise<void> {
  const own = drawEnv().fonts;
  if (own) return own(fonts.flatMap((font) => (THUMB_FONTS[font] ? [{ family: faceName(font), url: `${GSTATIC}${THUMB_FONTS[font].latin}`, weight: THUMB_FONTS[font].weight }] : [])));
  if (typeof FontFace === "undefined") return Promise.resolve();
  return Promise.all(
    fonts.map((font) => {
      const known = THUMB_FONTS[font];
      if (!known) return loadOwnFonts().catch(() => {});
      // A canvas doesn't fetch a font on its own: it draws whatever is ready.
      return Promise.all(facesOf(font, known).map((face) => face.load())).catch(() => {});
    }),
  ).then(() => {});
}

/** The canvas `font` for `font` at `size` pixels; a font not on the page falls back to Inter. */
export const fontAt = (font: string, size: number) => `${THUMB_FONTS[font]?.weight ?? 400} ${size}px "${faceName(font)}", "Inter", sans-serif`;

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
  return hueOf(average).saturation < 0.12 ? "#facc15" : awayFrom(average, SWATCHES)[0];
}

/** `swatches`, the furthest round the colour wheel from `average` first. */
function awayFrom(average: readonly number[], swatches: readonly string[]): string[] {
  const { hue } = hueOf(average);
  const distance = (swatch: string) => {
    const away = Math.abs(hueOf(rgbOf(swatch)).hue - hue) % 360;
    return Math.min(away, 360 - away);
  };
  return [...swatches].sort((a, b) => distance(b) - distance(a));
}

function averageOf(canvas: HTMLCanvasElement): number[] {
  const small = newCanvas();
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
  const canvas = newCanvas();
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
        const cut = newCanvas();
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

/** From one line of the big word's capitals to the next, in capital heights. */
const BIG_LEADING = 1.2;

/**
 * The big word set as large as `room` (a height) and `width` allow: on one line, or broken at a space onto two
 * when that makes it clearly bigger. `measure` gives a text's width at a size; `cap` is capital height per size.
 */
export function setBig(text: string, measure: (text: string, size: number) => number, room: number, width: number, cap: number, slant: number): { lines: string[]; size: number } {
  const fit = (lines: string[], most: number) => Math.max(12, Math.min(most, ...lines.map((line) => Math.floor((most * (width - most * cap * slant)) / Math.max(1, measure(line, most))))));
  const most = Math.round(room / cap);
  const one = { lines: [text], size: fit([text], most) };
  const words = text.split(" ");
  if (words.length < 2) return one;
  const mostOfTwo = Math.round(room / (cap * (1 + BIG_LEADING)));
  let two = { lines: [] as string[], size: 0 };
  for (let at = 1; at < words.length; at++) {
    const lines = [words.slice(0, at).join(" "), words.slice(at).join(" ")];
    const size = fit(lines, mostOfTwo);
    if (size > two.size) two = { lines, size };
  }
  return two.size > one.size * 1.15 ? two : one;
}

/** Where each piece landed and where the design puts it until it's moved, the colour the words got, and how tall the big word's capitals stand. */
export type Drawn = { placed: Partial<Record<ThumbPiece, Box>>; places: Record<ThumbPiece, Box>; color: string; bigCap: number };

/** The part of `crop` the background shows: all of it covering the thumbnail at zoom 1, closer around its x and y beyond. */
export function framed(crop: Box, backdrop: Pick<ThumbBackdrop, "zoom" | "x" | "y">, width = THUMB_W, height = THUMB_H): Box {
  const scale = Math.max(width / crop.w, height / crop.h) * Math.min(MOST_ZOOM, Math.max(1, backdrop.zoom));
  const w = width / scale;
  const h = height / scale;
  return { x: crop.x + Math.min(crop.w - w, Math.max(0, backdrop.x * crop.w - w / 2)), y: crop.y + Math.min(crop.h - h, Math.max(0, backdrop.y * crop.h - h / 2)), w, h };
}

/** A soft blur that draws the same in every browser: Safari's canvas has no `filter`. */
function blur(canvas: HTMLCanvasElement): void {
  let from: HTMLCanvasElement = canvas;
  const steps: HTMLCanvasElement[] = [];
  for (const by of [4, 16, 40]) {
    const step = newCanvas();
    step.width = Math.round(THUMB_W / by);
    step.height = Math.round(THUMB_H / by);
    const paint = step.getContext("2d");
    if (!paint) return;
    paint.imageSmoothingQuality = "high";
    paint.drawImage(from, 0, 0, step.width, step.height);
    steps.push(step);
    from = step;
  }
  for (const step of [...steps.slice(0, -1)].reverse()) {
    const paint = step.getContext("2d");
    paint?.drawImage(from, 0, 0, step.width, step.height);
    from = step;
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  context.imageSmoothingQuality = "high";
  context.drawImage(from, 0, 0, THUMB_W, THUMB_H);
}

const outlines = new WeakMap<CanvasImageSource, { key: string; canvas: HTMLCanvasElement }>();
/** `image` with a line of `color` around its shape, drawn at `at`'s size: a sticker's edge. */
function outlined(image: CanvasImageSource, at: Box, color: string): { canvas: HTMLCanvasElement; pad: number } {
  const pad = Math.max(3, Math.round(at.h * 0.011));
  const w = Math.max(1, Math.round(at.w));
  const h = Math.max(1, Math.round(at.h));
  const key = `${w}x${h}:${color}`;
  const known = outlines.get(image);
  if (known?.key === key) return { canvas: known.canvas, pad };
  const canvas = newCanvas();
  canvas.width = w + pad * 2;
  canvas.height = h + pad * 2;
  const paint = canvas.getContext("2d");
  if (paint) {
    // Two rings of copies, so thin bits like hair get a closed edge too.
    for (const [count, reach] of [[24, pad], [12, pad / 2]]) {
      for (let step = 0; step < count; step++) {
        const angle = (step / count) * Math.PI * 2;
        paint.drawImage(image, pad + Math.cos(angle) * reach, pad + Math.sin(angle) * reach, w, h);
      }
    }
    paint.globalCompositeOperation = "source-in";
    paint.fillStyle = color;
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.globalCompositeOperation = "source-over";
    paint.drawImage(image, pad, pad, w, h);
  }
  outlines.set(image, { key, canvas });
  return { canvas, pad };
}

/** How far aside a shape is drawn while only its shadow lands on the thumbnail. */
const ASIDE = THUMB_W * 4;

/** `edge`: a line of that colour around it. `glow`: a thin light edge with that colour shining out behind. `shade`: a soft dark halo. */
function drawCutout(context: CanvasRenderingContext2D, image: CanvasImageSource, at: Box, flip: boolean, { edge, glow, shade }: { edge?: string | null; glow?: string | null; shade?: boolean } = {}): void {
  context.save();
  if (flip) {
    context.translate(at.x * 2 + at.w, 0);
    context.scale(-1, 1);
  }
  const shadows: [string, number][] = glow ? [[glow, 64], [glow, 24], ["rgb(255 255 255 / 0.9)", 4]] : shade ? [["rgb(0 0 0 / 0.55)", 44]] : [];
  if (shadows.length) {
    context.save();
    context.shadowOffsetX = ASIDE;
    for (const [color, size] of shadows) {
      context.shadowColor = color;
      context.shadowBlur = size;
      context.drawImage(image, at.x + (flip ? ASIDE : -ASIDE), at.y, at.w, at.h);
    }
    context.restore();
  }
  if (edge) {
    const { canvas, pad } = outlined(image, at, edge);
    context.drawImage(canvas, at.x - pad, at.y - pad, at.w + pad * 2, at.h + pad * 2);
  } else context.drawImage(image, at.x, at.y, at.w, at.h);
  context.restore();
}

/** League's loading art is a painting, not a cut-out: its sides fade into the background. */
function faded(image: HTMLImageElement, at: Box): HTMLCanvasElement {
  const art = newCanvas();
  art.width = Math.max(1, Math.round(at.w));
  art.height = Math.max(1, Math.round(at.h));
  const paint = art.getContext("2d");
  if (paint) {
    paint.drawImage(image, 0, 0, art.width, art.height);
    paint.globalCompositeOperation = "destination-in";
    const across = paint.createLinearGradient(0, 0, art.width, 0);
    across.addColorStop(0, "rgb(0 0 0 / 0.35)");
    across.addColorStop(0.18, "#000");
    across.addColorStop(0.7, "#000");
    across.addColorStop(1, "rgb(0 0 0 / 0)");
    paint.fillStyle = across;
    paint.fillRect(0, 0, art.width, art.height);
  }
  return art;
}

type Standing = { piece: CharacterPiece; painting: boolean; image: HTMLImageElement | HTMLCanvasElement };
const loadCast = (cast: ThumbCharacters): Promise<(Standing | null)[]> =>
  Promise.all(
    CHARACTER_PIECES.map(async (piece) => {
      const one = cast[piece];
      const image = one ? await imageOf(one.art) : null;
      return one && image ? { piece, painting: one.game === "lol", image: one.game === "lol" ? image : trimmed(image) } : null;
    }),
  );

const loadPicture = (sources: ThumbSources, id: string | null) => (id ? sources.picture(id).catch(() => null).then((url) => (url ? imageOf(url) : null)) : null);
/** The game's own art is picked by castOf; without any, the stream's middle stands in. */
const loadSource = (sources: ThumbSources, source: ThumbSource, peeked: ThumbPeek | null) =>
  peeked ? imageOf(peeked.sheet, true) : ("picture" in source ? sources.picture(source.picture) : sources.frame("at" in source ? source.at : 0.5)).catch(() => null).then((url) => (url ? imageOf(url) : null));

/** The background alone, before it's shaded: one picture across, or two either side of a leaning seam. */
function drawBackdrop(design: ThumbDesign, background: HTMLImageElement | null, beside: HTMLImageElement | null, peek: ThumbPeek | null, peekSplit: ThumbPeek | null): HTMLCanvasElement {
  const canvas = newCanvas();
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  context.fillStyle = "#15161a";
  context.fillRect(0, 0, THUMB_W, THUMB_H);
  const cropOf = (image: HTMLImageElement, peeked: ThumbPeek | null): Box =>
    peeked ? { x: (image.width / peeked.cols) * peeked.col, y: (image.height / peeked.rows) * peeked.row, w: image.width / peeked.cols, h: image.height / peeked.rows } : { x: 0, y: 0, w: image.width, h: image.height };
  /** `image` framed into `region`, inside the shape `corners` draws. */
  const fill = (image: HTMLImageElement, peeked: ThumbPeek | null, aim: Pick<ThumbBackdrop, "x" | "y">, region: Box, corners: [number, number][]) => {
    context.save();
    context.beginPath();
    corners.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
    context.closePath();
    context.clip();
    const shown = framed(cropOf(image, peeked), { zoom: design.backdrop.zoom, x: aim.x, y: aim.y }, region.w, region.h);
    context.drawImage(image, shown.x, shown.y, shown.w, shown.h, region.x, region.y, region.w, region.h);
    context.restore();
  };
  const top = THUMB_W / 2 + SPLIT_LEAN;
  const foot = THUMB_W / 2 - SPLIT_LEAN;
  if (!design.split) {
    if (background) fill(background, peek, design.backdrop, { x: 0, y: 0, w: THUMB_W, h: THUMB_H }, [[0, 0], [THUMB_W, 0], [THUMB_W, THUMB_H], [0, THUMB_H]]);
  } else {
    if (background) fill(background, peek, design.backdrop, { x: foot, y: 0, w: THUMB_W - foot, h: THUMB_H }, [[top, 0], [THUMB_W, 0], [THUMB_W, THUMB_H], [foot, THUMB_H]]);
    if (beside) fill(beside, peekSplit, design.split, { x: 0, y: 0, w: top, h: THUMB_H }, [[0, 0], [top, 0], [foot, THUMB_H], [0, THUMB_H]]);
  }
  if (design.backdrop.blur && (background || beside)) blur(canvas);
  if (design.split) {
    context.strokeStyle = "#0b0c0f";
    context.lineWidth = 6;
    context.beginPath();
    context.moveTo(top, -4);
    context.lineTo(foot, THUMB_H + 4);
    context.stroke();
  }
  return canvas;
}

const rimOf = (outline: ThumbOutline, color: string) => ({ edge: outline === "white" ? "#ffffff" : outline === "color" ? color : null, glow: outline === "glow" ? color : null });

/** The last background drawn, for the next drawing to start from while only what's on it changes. */
export type Backdrops = { last?: { of: readonly unknown[]; canvas: HTMLCanvasElement; average: number[] } };

/**
 * Draws `design` for one video onto `canvas` at 1280 × 720 and says where each piece landed, for the editor to
 * put its handles on.
 */
export async function drawThumbnail(canvas: HTMLCanvasElement, design: ThumbDesign, input: ThumbInput, backdrops: Backdrops = {}): Promise<Drawn> {
  if (design.look === "bold") return drawBold(canvas, design, input, backdrops);
  const places = PLACES;
  const photo = photoFor(design, input);
  const peek = input.peek ?? null;
  const peekSplit = input.peekSplit ?? null;
  const [background, beside, characters, left, face] = await Promise.all([
    loadSource(input.sources, design.background, peek),
    design.split ? loadSource(input.sources, design.split.source, peekSplit) : null,
    loadCast(design.characters),
    loadPicture(input.sources, design.left),
    loadPicture(input.sources, photo),
    thumbFontsReady(design.badge.trim() ? [design.text.bigFont, design.text.lineFont, BADGE_FONT] : [design.text.bigFont, design.text.lineFont]),
  ]);
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const context = canvas.getContext("2d");
  if (!context) return { placed: {}, places, color: design.color ?? "#facc15", bigCap: 0 };
  const placed: Partial<Record<ThumbPiece, Box>> = {};
  const boxOf = (piece: ThumbPiece) => design.boxes[piece] ?? places[piece];

  const of = [background, beside, JSON.stringify([design.backdrop, design.split, peek, peekSplit])];
  let backdrop = backdrops.last;
  if (!backdrop || !of.every((one, index) => one === backdrop!.of[index])) {
    const drawn = drawBackdrop(design, background, beside, peek, peekSplit);
    backdrops.last = backdrop = { of, canvas: drawn, average: averageOf(drawn) };
  }
  context.drawImage(backdrop.canvas, 0, 0);
  // While peeking Auto keeps the colour it had.
  const color = design.color ?? (peek && input.auto ? input.auto : standOutColor(backdrop.average));
  context.fillStyle = `rgb(8 10 16 / ${SHADES[design.backdrop.shade]})`;
  context.fillRect(0, 0, THUMB_W, THUMB_H);
  const rim = rimOf(design.outline, color);
  const flipped = (piece: ThumbPiece) => design.flipped.includes(piece);

  const photoBox = face ? standing(face, boxOf("photo")) : boxOf("photo");
  if (face) {
    const glow = context.createRadialGradient(photoBox.x + photoBox.w / 2, photoBox.y + photoBox.h * 0.7, 30, photoBox.x + photoBox.w / 2, photoBox.y + photoBox.h * 0.7, photoBox.w * 0.95);
    glow.addColorStop(0, alpha(color, 0.85));
    glow.addColorStop(0.5, alpha(color, 0.3));
    glow.addColorStop(1, alpha(color, 0));
    context.fillStyle = glow;
    context.fillRect(0, 0, THUMB_W, THUMB_H);
  }

  for (const character of characters) {
    if (!character) continue;
    const at = standing(character.image, boxOf(character.piece));
    placed[character.piece] = at;
    drawCutout(context, character.painting ? faded(character.image as HTMLImageElement, at) : character.image, at, flipped(character.piece), character.painting ? {} : rim);
  }
  if (left) {
    const at = standing(left, boxOf("left"));
    drawCutout(context, left, at, flipped("left"), rim);
    placed.left = at;
  }
  if (face) {
    drawCutout(context, face, photoBox, flipped("photo"), rim);
    placed.photo = photoBox;
  }

  const shade = context.createLinearGradient(0, THUMB_H * 0.42, 0, THUMB_H);
  shade.addColorStop(0, "rgb(0 0 0 / 0)");
  shade.addColorStop(1, "rgb(0 0 0 / 0.78)");
  context.fillStyle = shade;
  context.fillRect(0, 0, THUMB_W, THUMB_H);

  const look = design.text;
  const cased = (text: string) => (look.capitals ? text.toUpperCase() : text);
  let bigCap = 0;
  const line = cased(fillWords(design.line, input.facts));
  const big = cased(fillWords(design.big, input.facts));
  if (line || big) {
    const box = boxOf("words");
    const slant = look.slant ? SLANT : 0;
    const wide = (size: number) => fontAt(look.lineFont, size);
    const tall = (size: number) => fontAt(look.bigFont, size);
    const lineSize = line ? fitFont(context, line, wide, Math.round(box.h * 0.2), box.w) : 0;
    // Placed by the letters drawn, so lowercase rising above the capitals or hanging below the line never touches.
    context.font = wide(lineSize);
    const lineInk = line ? context.measureText(line) : null;
    const lineBase = box.y + (lineInk ? Math.max(lineInk.actualBoundingBoxAscent, lineSize * 0.7) : 0);
    const lineBlock = lineInk ? lineBase - box.y + Math.max(0, lineInk.actualBoundingBoxDescent) + lineSize * 0.2 : 0;
    const bigRoom = box.h - lineBlock;
    // Sized by its capitals, so a narrow font stands as tall as a wide one.
    context.font = tall(100);
    const cap = Math.max(0.4, (context.measureText("H").actualBoundingBoxAscent || 72) / 100);
    const { lines: bigLines, size: bigSize } = big ? setBig(big, (text, size) => ((context.font = tall(size)), context.measureText(text).width), bigRoom * 0.8, box.w, cap, slant) : { lines: [], size: 0 };
    context.textBaseline = "alphabetic";
    context.textAlign = "left";
    let right = box.x;
    let bottom = box.y;
    if (line) {
      context.save();
      context.font = wide(lineSize);
      const y = lineBase;
      context.shadowColor = "rgb(0 0 0 / 0.55)";
      context.shadowBlur = lineSize * 0.3;
      context.shadowOffsetY = lineSize * 0.06;
      context.fillStyle = "#ffffff";
      context.fillText(line, box.x, y);
      context.restore();
      context.font = wide(lineSize);
      right = Math.max(right, box.x + context.measureText(line).width);
      bottom = box.y + lineBlock;
    }
    if (bigLines.length) {
      const capHeight = bigSize * cap;
      bigCap = capHeight;
      context.font = tall(bigSize);
      let baseline = box.y + lineBlock + Math.max(capHeight, context.measureText(bigLines[0]).actualBoundingBoxAscent);
      for (const [index, text] of bigLines.entries()) {
        if (index) baseline += capHeight * BIG_LEADING;
        context.save();
        context.font = tall(bigSize);
        context.translate(box.x + capHeight * slant * 0.5, baseline);
        context.transform(1, 0, -slant, 1, 0, 0);
        if (look.gradient) {
          const fill = context.createLinearGradient(0, -capHeight, 0, 0);
          fill.addColorStop(0, color);
          fill.addColorStop(0.35, color);
          fill.addColorStop(1, mix(color, [255, 255, 255], 0.72));
          context.fillStyle = fill;
        } else context.fillStyle = color;
        context.shadowColor = "rgb(0 0 0 / 0.6)";
        context.shadowBlur = bigSize * 0.08;
        context.shadowOffsetY = bigSize * 0.025;
        context.fillText(text, 0, 0);
        context.restore();
        context.font = tall(bigSize);
        right = Math.max(right, box.x + context.measureText(text).width + capHeight * slant);
      }
      bottom = baseline + bigSize * 0.06;
    }
    placed.words = { x: box.x, y: box.y, w: Math.max(40, right - box.x), h: Math.max(30, bottom - box.y) };
  }
  const label = design.badge.trim().toUpperCase();
  if (label) placed.badge = drawBadge(context, label, boxOf("badge"), design.badgeColor === "red" ? BADGE_RED : design.badgeColor === "black" ? "#111214" : color);
  if (design.border) drawBorder(context, design.border);
  return { placed, places, color, bigCap };
}

/** A light softening, `by` pixels: what's behind stays readable. */
function soften(canvas: HTMLCanvasElement, by: number): void {
  const small = newCanvas();
  small.width = Math.round(THUMB_W / by);
  small.height = Math.round(THUMB_H / by);
  const paint = small.getContext("2d");
  const context = canvas.getContext("2d");
  if (!paint || !context) return;
  paint.imageSmoothingQuality = context.imageSmoothingQuality = "high";
  paint.drawImage(canvas, 0, 0, small.width, small.height);
  context.drawImage(small, 0, 0, THUMB_W, THUMB_H);
}

function mirror(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext("2d");
  if (!context) return;
  context.save();
  context.translate(canvas.width, 0);
  context.scale(-1, 1);
  // A canvas drawn on itself is drawn from a copy.
  context.drawImage(canvas, 0, 0);
  context.restore();
}

/** Stronger, brighter colours, pixel by pixel: Safari's canvas has no `filter`. */
function enliven(canvas: HTMLCanvasElement, saturation: number, brightness: number): void {
  const context = canvas.getContext("2d");
  if (!context) return;
  try {
    const picture = context.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = picture;
    for (let at = 0; at < data.length; at += 4) {
      const grey = 0.213 * data[at] + 0.715 * data[at + 1] + 0.072 * data[at + 2];
      for (let one = at; one < at + 3; one++) data[one] = (grey + (data[one] - grey) * saturation) * brightness;
    }
    context.putImageData(picture, 0, 0);
  } catch {
    // A storyboard peeked at can't be read back; it shows as it is.
  }
}

/** The bold look: the game's art behind, whoever's on it lit in one colour, and the words' last line on a label. */
async function drawBold(canvas: HTMLCanvasElement, design: ThumbDesign, input: ThumbInput, backdrops: Backdrops): Promise<Drawn> {
  const peek = input.peek ?? null;
  const peekSplit = input.peekSplit ?? null;
  const cast = await castOf(design, input);
  const scene = peek ? null : cast.scene;
  const [own, beside, characters, left, person] = await Promise.all([
    scene ? imageOf(scene) : loadSource(input.sources, design.background, peek),
    design.split ? loadSource(input.sources, design.split.source, peekSplit) : null,
    loadCast(cast.characters),
    loadPicture(input.sources, design.left),
    loadPicture(input.sources, photoFor(design, input)),
    thumbFontsReady([design.text.bigFont, design.text.lineFont, ...(design.badge.trim() ? [BADGE_FONT] : [])]),
  ]);
  // Art that wouldn't load leaves the stream to stand in.
  const background = own ?? (scene ? await loadSource(input.sources, { at: 0.5 }, null) : null);
  const painted = !!scene && !!own;
  const champion = painted && scene!.startsWith(`${DDRAGON}/`);
  const front = !!person || !!left || characters.some(Boolean);
  const places = boldPlaces(!!person, cast.characters.character?.game);
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const context = canvas.getContext("2d");
  if (!context) return { placed: {}, places, color: design.color ?? BOLD_COLORS[0], bigCap: 0 };
  const placed: Partial<Record<ThumbPiece, Box>> = {};
  const boxOf = (piece: ThumbPiece) => design.boxes[piece] ?? places[piece];
  const flipped = (piece: ThumbPiece) => design.flipped.includes(piece);

  // The stream's own frame in place of art goes closer, past its overlays, and soft when someone's in front.
  const standIn = "game" in design.background && !painted && !peek;
  const of = [background, beside, JSON.stringify([design.backdrop, design.split, peek, peekSplit, painted, standIn && front, champion && !!person])];
  let backdrop = backdrops.last;
  if (!backdrop || !of.every((one, index) => one === backdrop!.of[index])) {
    const { backdrop: aim } = design;
    // Champions are painted right of the middle: mirrored, they look past the person instead of hiding behind them.
    const mirrored = champion && !!person && !design.split;
    const drawn = drawBackdrop({ ...design, backdrop: { ...aim, zoom: standIn ? Math.max(front ? 1.55 : 1.3, aim.zoom) : aim.zoom, x: mirrored ? 1 - aim.x : aim.x } }, background, beside, peek, peekSplit);
    if (mirrored) mirror(drawn);
    if (standIn && front) soften(drawn, 10);
    else if (painted && !champion && front) soften(drawn, 4);
    if (champion) enliven(drawn, 1.35, 1.4);
    else if ("game" in design.background) enliven(drawn, 1.45, 1.2);
    else enliven(drawn, 1.15, 1.08);
    backdrops.last = backdrop = { of, canvas: drawn, average: averageOf(drawn) };
  }
  context.drawImage(backdrop.canvas, 0, 0);
  const seed = seedOf(`${input.facts.title}|${input.facts.part}`);
  const color = design.color ?? (peek && input.auto ? input.auto : awayFrom(backdrop.average, BOLD_COLORS)[seed % 3]);
  context.fillStyle = `rgb(8 10 16 / ${SHADES[design.backdrop.shade]})`;
  context.fillRect(0, 0, THUMB_W, THUMB_H);

  const photoBox = person ? standing(person, boxOf("photo")) : null;
  const lead = characters.find(Boolean);
  const leadBox = lead ? standing(lead.image, boxOf(lead.piece)) : null;
  // With nobody to light, the light comes in from the side.
  const lit = photoBox ?? leadBox ?? (standIn ? { x: THUMB_W + 60, y: 0, w: 0, h: 0 } : null);
  if (lit) {
    context.save();
    context.globalCompositeOperation = champion ? "screen" : "hard-light";
    context.translate(lit.x + lit.w / 2, 330);
    context.scale(1, 560 / 520);
    const light = context.createRadialGradient(0, 0, 0, 0, 0, 520);
    light.addColorStop(0, alpha(color, 0.8));
    light.addColorStop(0.45, alpha(color, 0.27));
    light.addColorStop(0.72, alpha(color, 0));
    context.fillStyle = light;
    context.fillRect(-THUMB_W * 2, -THUMB_H * 2, THUMB_W * 4, THUMB_H * 4);
    context.restore();
  }
  const line = fillWords(design.line, input.facts);
  const big = fillWords(design.big, input.facts);
  if (line || big) {
    const [x, y] = [0.978 * 701, 0.208 * 701];
    const dark = context.createLinearGradient(THUMB_W / 2 - x, THUMB_H / 2 + y, THUMB_W / 2 + x, THUMB_H / 2 - y);
    dark.addColorStop(0, "rgb(4 6 14 / 0.78)");
    dark.addColorStop(0.34, "rgb(4 6 14 / 0.35)");
    dark.addColorStop(0.58, "rgb(4 6 14 / 0)");
    context.fillStyle = dark;
    context.fillRect(0, 0, THUMB_W, THUMB_H);
  }

  const rim = rimOf(design.outline, color);
  for (const character of characters) {
    if (!character) continue;
    const at = standing(character.image, boxOf(character.piece));
    placed[character.piece] = at;
    // Behind a person, only they shine.
    const own = character.painting ? {} : person && rim.glow ? { shade: true } : rim;
    drawCutout(context, character.painting ? faded(character.image as HTMLImageElement, at) : character.image, at, flipped(character.piece), own);
  }
  if (left) {
    const at = standing(left, boxOf("left"));
    drawCutout(context, left, at, flipped("left"), rim);
    placed.left = at;
  }
  if (person && photoBox) {
    drawCutout(context, person, photoBox, flipped("photo"), rim);
    placed.photo = photoBox;
  }

  let bigCap = 0;
  if (line || big) {
    const cased = (text: string) => (design.text.capitals ? text.toUpperCase() : text);
    const words = drawLabelled(context, cased(line), cased(big), boxOf("words"), design.text, color);
    placed.words = words.box;
    bigCap = words.cap;
  }
  const label = design.badge.trim().toUpperCase();
  if (label) placed.badge = drawBadge(context, label, boxOf("badge"), design.badgeColor === "red" ? BADGE_RED : design.badgeColor === "black" ? "#111214" : color);
  if (design.border) drawBorder(context, design.border);
  return { placed, places, color, bigCap };
}

/** How much the bold words climb, in radians. */
const CLIMB = (3 * Math.PI) / 180;

/** `big` on a label of `color`, `line` over it in white, or `big`'s own first half when there's no line; each as wide as `box` allows, standing on its foot. */
function drawLabelled(context: CanvasRenderingContext2D, line: string, big: string, box: Box, look: ThumbText, color: string): { box: Box; cap: number } {
  const scale = box.w / 700;
  const lean = look.slant ? SLANT : 0;
  const rows = (line ? [line, big] : inTwo(big)).filter(Boolean);
  const set = rows.map((text, index) => {
    const label = index === rows.length - 1 && !!big;
    const font = line && index === 0 ? look.lineFont : look.bigFont;
    const at = (size: number) => {
      context.font = fontAt(font, size);
      if ("letterSpacing" in context) context.letterSpacing = `${(-0.035 * size).toFixed(2)}px`;
      return context.measureText(text).width;
    };
    // The label's sides take some of the width.
    const room = box.w * (label ? 0.9 : 0.94);
    const most = (label ? 150 : 132) * scale;
    const size = Math.max(12, Math.min(most, (most * room) / Math.max(1, at(most))));
    const width = at(size);
    const cap = context.measureText("H").actualBoundingBoxAscent || size * 0.7;
    // Accents above the capitals and letters hanging below the line stay on the label.
    const ink = context.measureText(text);
    const over = Math.max(0, ink.actualBoundingBoxAscent - cap);
    const under = Math.max(0, ink.actualBoundingBoxDescent - size * 0.03);
    return { text, font, size, width, cap, label, over, under, pad: label ? size * 0.17 : 0 };
  });
  const gap = 20 * scale;
  const height = set.reduce((sum, one) => sum + one.cap + one.over + one.under + one.pad * 2, 0) + gap * (set.length - 1);
  const width = Math.max(...set.map((one) => one.width + one.pad * 2 + one.cap * lean));

  context.save();
  context.translate(box.x, box.y + box.h);
  if (look.slant) context.rotate(-CLIMB);
  context.textBaseline = "alphabetic";
  context.textAlign = "left";
  let top = -height;
  for (const one of set) {
    const tall = one.cap + one.over + one.under + one.pad * 2;
    context.save();
    // Leaning from the row's foot, so both start at the same left edge.
    context.translate(0, top + tall);
    context.transform(1, 0, -lean, 1, 0, 0);
    if (one.label) {
      context.save();
      context.shadowColor = "rgb(0 0 0 / 0.45)";
      context.shadowBlur = one.size * 0.16;
      context.shadowOffsetY = one.size * 0.05;
      const fill = context.createLinearGradient(0, -tall, 0, 0);
      fill.addColorStop(0, color);
      fill.addColorStop(1, look.gradient ? mix(color, [0, 0, 0], 0.26) : color);
      context.fillStyle = fill;
      context.fillRect(0, -tall, one.width + one.pad * 2, tall);
      context.restore();
    }
    context.font = fontAt(one.font, one.size);
    if ("letterSpacing" in context) context.letterSpacing = `${(-0.035 * one.size).toFixed(2)}px`;
    // Letters this heavy read in white on all but the lightest colours.
    const dark = one.label && brightnessOf(color) > 0.55;
    context.fillStyle = dark ? "#111214" : "#ffffff";
    context.shadowColor = one.label ? (dark ? "rgb(255 255 255 / 0.2)" : "rgb(0 0 0 / 0.35)") : "rgb(0 0 0 / 0.75)";
    context.shadowBlur = one.label ? 0 : one.size * 0.14;
    context.shadowOffsetY = one.size * 0.04;
    context.fillText(one.text, one.pad, -one.pad - one.under);
    context.restore();
    top += tall + gap;
  }
  context.restore();
  const climb = look.slant ? width * Math.sin(CLIMB) : 0;
  return { box: { x: box.x, y: box.y + box.h - height - climb, w: Math.max(40, width), h: Math.max(30, height + climb) }, cap: Math.min(...set.map((one) => one.cap)) };
}

const BADGE_SKEW = 0.2;

/** How bright `hex` looks, 0 to 1. */
function brightnessOf(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((value) => {
    const share = value / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Whether dark words read better than white ones on `hex`. */
export const isLight = (hex: string): boolean => brightnessOf(hex) > 0.3;

/**
 * A label such as REACT: a tag of `fill` leaning forward, with a white rim, a light sheen and a shadow, its
 * capitals leaning with it. As tall as `box`, from its left edge, as wide as its words.
 */
function drawBadge(context: CanvasRenderingContext2D, label: string, box: Box, fill: string): Box {
  const font = (size: number) => fontAt(BADGE_FONT, size);
  context.font = font(100);
  const cap = Math.max(0.4, (context.measureText("H").actualBoundingBoxAscent || 72) / 100);
  const lean = box.h * BADGE_SKEW;
  const pad = box.h * 0.34;
  const size = fitFont(context, label, font, Math.round((box.h * 0.52) / cap), THUMB_W - 96 - pad * 2 - lean);
  context.font = font(size);
  const w = context.measureText(label).width + pad * 2;
  const rim = Math.max(3, box.h * 0.055);
  context.save();
  // Leaning from the bottom-left corner, so the tag starts at the box's left edge.
  context.translate(box.x + lean, box.y);
  context.transform(1, 0, -BADGE_SKEW, 1, 0, 0);
  const shape = () => {
    context.beginPath();
    context.roundRect(0, 0, w, box.h, box.h * 0.14);
  };
  context.save();
  context.shadowColor = "rgb(0 0 0 / 0.55)";
  context.shadowBlur = box.h * 0.3;
  context.shadowOffsetY = box.h * 0.08;
  shape();
  context.fillStyle = "#ffffff";
  context.fill();
  context.restore();
  const sheen = context.createLinearGradient(0, 0, 0, box.h);
  sheen.addColorStop(0, mix(fill, [255, 255, 255], 0.16));
  sheen.addColorStop(0.55, fill);
  sheen.addColorStop(1, mix(fill, [0, 0, 0], 0.22));
  context.beginPath();
  context.roundRect(rim, rim, w - rim * 2, box.h - rim * 2, Math.max(1, box.h * 0.14 - rim));
  context.fillStyle = sheen;
  context.fill();
  const light = isLight(fill);
  context.shadowColor = light ? "rgb(255 255 255 / 0.25)" : "rgb(0 0 0 / 0.35)";
  context.shadowOffsetY = box.h * 0.03;
  context.shadowBlur = box.h * 0.04;
  context.fillStyle = light ? "#111214" : "#ffffff";
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  context.font = font(size);
  context.fillText(label, w / 2, (box.h + size * cap) / 2);
  context.restore();
  return { x: box.x, y: box.y, w: w + lean, h: box.h };
}

/** A line around the thumbnail, its outer edge a few pixels in and its corners as round as YouTube's. */
function drawBorder(context: CanvasRenderingContext2D, border: ThumbBorder): void {
  const inset = 5 + border.width / 2;
  context.save();
  context.strokeStyle = border.color;
  context.lineWidth = border.width;
  context.beginPath();
  context.roundRect(inset, inset, THUMB_W - inset * 2, THUMB_H - inset * 2, Math.max(4, 38 - inset));
  if (border.glow > 0) {
    context.shadowColor = alpha(border.color, 0.9);
    context.shadowBlur = 44 * border.glow;
    context.stroke();
    context.shadowBlur = 0;
  }
  context.stroke();
  context.restore();
}

/** Words in a template whose font the person hasn't added are set in this. */
const STAND_IN = "Saira Extra Condensed";

/** The page's family for added words in `font`: one of THUMB_FONTS or of the person's own. */
const addedFamily = (font: string) => faceName(font in THUMB_FONTS ? font : (ownFontFor(font, ownFonts()) ?? STAND_IN));

/** `text` laid out around `middle` (see laidOut), once its font is here to be measured. */
export async function setAddedText(text: PsdAddedText, slanted: boolean, middle: { x: number; y: number }) {
  await thumbFontsReady([STAND_IN, text.font]);
  return laidOut(text, slanted, addedFamily(text.font), middle);
}

const WEIGHTS: Record<number, string> = { 400: "Regular", 700: "Bold", 800: "ExtraBold", 900: "Black" };
/** The one of THUMB_FONTS that is a Photoshop file's `font`, such as "Anton-Regular". */
export const thumbFontFor = (font: string): string | null => Object.entries(THUMB_FONTS).find(([name, { weight }]) => ownFontFor(font, [`${name} ${WEIGHTS[weight]}`]))?.[0] ?? null;

async function psdTools(design: PsdDesign, input: ThumbInput): Promise<PsdTools> {
  const added = new Set(design.added.flatMap((one) => (one.text && one.text.font in THUMB_FONTS ? [one.text.font] : [])));
  const ours = fontsWanted(design, []).flatMap((font) => thumbFontFor(font) ?? []);
  await Promise.all([thumbFontsReady([STAND_IN, ...added, ...ours]), loadOwnFonts().catch(() => {})]);
  return {
    image: (id) => input.sources.picture(id).catch(() => null).then((url) => (url ? imageOf(url) : null)),
    font: (font) => {
      const ours = added.has(font) ? font : thumbFontFor(font);
      return (added.has(font) ? null : ownFontFor(font, ownFonts())) ?? (ours && faceName(ours));
    },
    standIn: faceName(STAND_IN),
  };
}

/** Draws either kind of thumbnail; only this design says where its pieces landed. `backdrops` saves drawing the same background again. */
export async function drawVodThumb(canvas: HTMLCanvasElement, design: VodThumb, input: ThumbInput, scale = 1, backdrops?: Backdrops): Promise<Drawn | null> {
  if (!isPsd(design)) return drawThumbnail(canvas, design, input, backdrops);
  await drawPsd(canvas, design, await psdTools(design, input), scale);
  return null;
}

/** Ready to drag the layer at `path` of a Photoshop template (see dragPsd); null when there's nothing to drag. */
export const dragVodThumb = async (design: VodThumb, path: string, input: ThumbInput): Promise<DragFrame | null> => (isPsd(design) ? dragPsd(design, path, await psdTools(design, input)) : null);

/** The thumbnail as a JPEG under YouTube's 2 MB. */
export async function thumbnailJpeg(design: VodThumb, input: ThumbInput): Promise<Blob> {
  const canvas = newCanvas();
  await drawVodThumb(canvas, design, input);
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
  const canvas = newCanvas();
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

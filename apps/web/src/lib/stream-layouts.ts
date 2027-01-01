/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** A slot shows its crop cover-fit, so a crop shaped unlike its slot loses its edges. */

import { msg } from "@/lib/i18n";

export type Box ={ x: number; y: number; width: number; height: number };

export type CropId = "facecam" | "facecam2" | "gameplay" | "ui" | "hud";

export type Crops = Partial<Record<CropId, Box>>;

export const LAYOUT_WIDTH = 1080;
export const LAYOUT_HEIGHT = 1920;

export type CropSpec = {
  id: CropId;
  /** In place of the crop's own name, such as "Items" for a game's HUD. */
  label?: string;
  /** Width / height of the crop a layout starts with. */
  aspect: number;
  /** As fractions of the source. */
  cx: number;
  cy: number;
  height: number;
  /** Shows the picture to its sides, so the stream's own facecam may stay in it. */
  whole?: boolean;
};

/** Where floating cams were dragged to in the frame: each one's middle, as shares of it. */
export type CamSpots = Partial<Record<"facecam" | "facecam2", { x: number; y: number }>>;

/** The layout's slots with each floating cam that has a spot moved there, kept inside the frame. */
export function placeCams(slots: Slot[], spots: CamSpots | undefined): Slot[] {
  if (!spots) return slots;
  return slots.map((slot) => {
    const spot = slot.float && (slot.crop === "facecam" || slot.crop === "facecam2") ? spots[slot.crop] : undefined;
    if (!spot) return slot;
    const { width, height } = slot.box;
    return { ...slot, box: { x: Math.round(clamp(spot.x * W - width / 2, 0, W - width)), y: Math.round(clamp(spot.y * H - height / 2, 0, H - height)), width, height } };
  });
}

export type Slot = {
  crop: CropId;
  box: Box;
  radius?: number;
  blur?: number;
  /** Sits over the others at a size of its own, so a crop's shape reshapes it. */
  float?: boolean;
  /** The killfeed made from the video stacks down from its top edge, big and centred. */
  feed?: boolean;
};

export type StreamLayout = {
  id: string;
  label: string;
  /** Made for one game's HUD; see `GAMES`. */
  game?: string;
  /** Shows the killfeed Clip Studio reads off the video, so picking it reads the kills. */
  killfeed?: boolean;
  crops: CropSpec[];
  /** Crops are in source pixels. */
  slots: (crops: Crops) => Slot[];
};

export const CROP_LABELS: Record<CropId, string> = {
  facecam: msg("Facecam"),
  facecam2: msg("Facecam 2"),
  gameplay: msg("Gameplay"),
  ui: msg("Game UI"),
  hud: msg("Game HUD"),
};

/** Its aspect is in output pixels. */
export type CropShape = "freeform" | "fullscreen" | "wide" | "classic" | "square" | "circle";

export const CROP_SHAPES: { id: CropShape; label: string; aspect: number | null }[] = [
  { id: "freeform", label: msg("Freeform"), aspect: null },
  { id: "fullscreen", label: msg("Fullscreen"), aspect: 9 / 16 },
  { id: "wide", label: msg("Rectangle 16:9"), aspect: 16 / 9 },
  { id: "classic", label: msg("Rectangle 4:3"), aspect: 4 / 3 },
  { id: "square", label: msg("Square"), aspect: 1 },
  { id: "circle", label: msg("Circle"), aspect: 1 },
];

export type CropStyle = {
  shape: CropShape;
  /** 0–100% of half the slot's shorter side. Null keeps the layout's own. */
  rounding: number | null;
};

export type CropStyles = Partial<Record<CropId, CropStyle>>;

export const CROP_COLORS: Record<CropId, string> = {
  facecam: "#008CFF",
  facecam2: "#9B6BFF",
  gameplay: "#2BC47D",
  ui: "#F5A524",
  hud: "#F25C9A",
};

const W = LAYOUT_WIDTH;
const H = LAYOUT_HEIGHT;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Kept between `min` and `max`. A deleted crop wants none. */
function band(crop: Box | undefined, width: number, min: number, max: number): number {
  if (!crop) return 0;
  if (crop.width <= 0) return min;
  return Math.round(clamp((width * crop.height) / crop.width, min, max));
}

const full = (crop: CropId): Slot => ({ crop, box: { x: 0, y: 0, width: W, height: H } });

const gameplay = (aspect: number): CropSpec => ({ id: "gameplay", aspect, cx: 0.5, cy: 0.5, height: 1 });
const facecam = (aspect: number, cx = 0.16, cy = 0.22, height = 0.32): CropSpec => ({ id: "facecam", aspect, cx, cy, height });

function blurredBand(crops: Crops): { slots: Slot[]; top: number } {
  const height = band(crops.gameplay, W, 600, 1400);
  const top = Math.round(920 - height / 2);
  return {
    slots: [
      { crop: "gameplay", box: { x: -80, y: -80, width: W + 160, height: H + 160 }, blur: 48 },
      { crop: "gameplay", box: { x: 0, y: top, width: W, height } },
    ],
    top,
  };
}

/** The camera and the uncropped picture as one block in the middle, over a blurred copy. */
function wholeStack(crops: Crops, first: "facecam" | "gameplay"): Slot[] {
  const heights = { facecam: band(crops.facecam, W, 400, 900), gameplay: band(crops.gameplay, W, 500, 1000) };
  const second = first === "facecam" ? "gameplay" : "facecam";
  const top = Math.round((H - heights.facecam - heights.gameplay) / 2);
  return [
    { crop: "gameplay", box: { x: -80, y: -80, width: W + 160, height: H + 160 }, blur: 48 },
    { crop: first, box: { x: 0, y: top, width: W, height: heights[first] } },
    { crop: second, box: { x: 0, y: top + heights[first], width: W, height: heights[second] } },
  ];
}

const wholeGame: CropSpec = { ...gameplay(16 / 9), whole: true };

/** Where a camera in the corner starts: clear of the edge and of the feeds' own buttons up top. */
const CORNER = { x: 48, y: 180 };

export const STREAM_LAYOUTS: StreamLayout[] = [
  {
    id: "small-facecam",
    label: msg("Small facecam"),
    crops: [gameplay(0.93), facecam(4 / 3, 0.16, 0.22, 0.3)],
    slots: (crops) => {
      const { slots, top } = blurredBand(crops);
      const width = 540;
      const height = band(crops.facecam, width, 240, 600);
      return [
        ...slots,
        { crop: "facecam", box: { x: (W - width) / 2, y: Math.max(80, top - 90), width, height }, radius: 28, float: true },
      ];
    },
  },
  {
    id: "circle-facecam",
    label: msg("Circle facecam"),
    crops: [gameplay(0.93), facecam(1)],
    slots: (crops) => {
      const { slots, top } = blurredBand(crops);
      return [
        ...slots,
        { crop: "facecam", box: { x: 280, y: Math.max(80, top - 220), width: 520, height: 520 }, radius: 260, float: true },
      ];
    },
  },
  {
    id: "corner-facecam",
    label: msg("Corner facecam"),
    crops: [gameplay(9 / 16), facecam(4 / 3, 0.16, 0.22, 0.3)],
    slots: (crops) => [
      full("gameplay"),
      { crop: "facecam", box: { ...CORNER, width: 460, height: band(crops.facecam, 460, 240, 500) }, radius: 28, float: true },
    ],
  },
  {
    id: "corner-circle",
    label: msg("Corner circle"),
    crops: [gameplay(9 / 16), facecam(1)],
    slots: () => [full("gameplay"), { crop: "facecam", box: { ...CORNER, width: 400, height: 400 }, radius: 200, float: true }],
  },
  {
    id: "game-ui",
    label: msg("Game UI"),
    crops: [facecam(1.5), { id: "ui", aspect: 5.4, cx: 0.5, cy: 0.06, height: 0.09 }, gameplay(1.06)],
    slots: (crops) => {
      const top = band(crops.facecam, W, 400, 900);
      const strip = band(crops.ui, W, 120, 420);
      return [
        { crop: "facecam", box: { x: 0, y: 0, width: W, height: top } },
        { crop: "ui", box: { x: 0, y: top, width: W, height: strip } },
        { crop: "gameplay", box: { x: 0, y: top + strip, width: W, height: H - top - strip } },
      ];
    },
  },
  {
    id: "split",
    label: msg("Split"),
    crops: [facecam(1.5), gameplay(0.9)],
    slots: (crops) => {
      const top = band(crops.facecam, W, 400, 1200);
      return [
        { crop: "facecam", box: { x: 0, y: 0, width: W, height: top } },
        { crop: "gameplay", box: { x: 0, y: top, width: W, height: H - top } },
      ];
    },
  },
  {
    id: "whole-game",
    label: msg("Whole game"),
    crops: [facecam(1.5), wholeGame],
    slots: (crops) => wholeStack(crops, "facecam"),
  },
  {
    id: "blurred",
    label: msg("Blurred"),
    crops: [gameplay(16 / 9)],
    slots: (crops) => {
      const height = band(crops.gameplay, W, 400, 1600);
      return [
        { crop: "gameplay", box: { x: -80, y: -80, width: W + 160, height: H + 160 }, blur: 48 },
        { crop: "gameplay", box: { x: 0, y: Math.round((H - height) / 2), width: W, height } },
      ];
    },
  },
  {
    id: "fullscreen",
    label: msg("Fullscreen"),
    crops: [gameplay(9 / 16)],
    slots: () => [full("gameplay")],
  },
  {
    id: "basecam",
    label: msg("Basecam"),
    crops: [gameplay(0.9), facecam(1.5, 0.16, 0.78)],
    slots: (crops) => {
      const bottom = band(crops.facecam, W, 400, 1200);
      return [
        { crop: "facecam", box: { x: 0, y: H - bottom, width: W, height: bottom } },
        { crop: "gameplay", box: { x: 0, y: 0, width: W, height: H - bottom } },
      ];
    },
  },
  {
    id: "reaction",
    label: msg("Reaction"),
    crops: [wholeGame, facecam(1.5, 0.16, 0.78)],
    slots: (crops) => wholeStack(crops, "gameplay"),
  },
  {
    id: "mosaic",
    label: msg("Mosaic"),
    crops: [
      facecam(1.25),
      { id: "ui", aspect: 1.25, cx: 0.88, cy: 0.14, height: 0.26 },
      gameplay(0.73),
    ],
    slots: (crops) => {
      const top = Math.max(band(crops.facecam, W / 2, 300, 900), band(crops.ui, W / 2, 300, 900));
      return [
        { crop: "facecam", box: { x: 0, y: 0, width: W / 2, height: top } },
        { crop: "ui", box: { x: W / 2, y: 0, width: W / 2, height: top } },
        { crop: "gameplay", box: { x: 0, y: top, width: W, height: H - top } },
      ];
    },
  },
  {
    id: "dual-facecam",
    label: msg("Dual facecam"),
    crops: [
      gameplay(9 / 16),
      facecam(1, 0.12, 0.25, 0.3),
      { id: "facecam2", aspect: 1, cx: 0.88, cy: 0.25, height: 0.3 },
    ],
    slots: () => [
      full("gameplay"),
      { crop: "facecam", box: { x: 60, y: 100, width: 440, height: 440 }, radius: 220, float: true },
      { crop: "facecam2", box: { x: 580, y: 100, width: 440, height: 440 }, radius: 220, float: true },
    ],
  },
  {
    id: "duo-split",
    label: msg("Duo split"),
    crops: [
      facecam(0.9, 0.12, 0.25, 0.35),
      { id: "facecam2", aspect: 0.9, cx: 0.88, cy: 0.25, height: 0.35 },
      gameplay(0.9),
    ],
    slots: (crops) => {
      // With one facecam deleted, the other takes the whole width.
      const half = crops.facecam && crops.facecam2 ? W / 2 : W;
      const top = Math.max(band(crops.facecam, half, 300, 900), band(crops.facecam2, half, 300, 900));
      return [
        { crop: "facecam", box: { x: 0, y: 0, width: half, height: top } },
        { crop: "facecam2", box: { x: W - half, y: 0, width: half, height: top } },
        { crop: "gameplay", box: { x: 0, y: top, width: W, height: H - top } },
      ];
    },
  },
  {
    id: "half",
    label: msg("Half"),
    crops: [facecam(1.125, 0.16, 0.22, 0.36), gameplay(1.125)],
    slots: (crops) => {
      if (!crops.facecam || !crops.gameplay) return [full("facecam"), full("gameplay")];
      return [
        { crop: "facecam", box: { x: 0, y: 0, width: W, height: H / 2 } },
        { crop: "gameplay", box: { x: 0, y: H / 2, width: W, height: H / 2 } },
      ];
    },
  },
  {
    // Two people on a call are recorded side by side.
    id: "podcast",
    label: msg("Podcast"),
    crops: [facecam(1.125, 0.25, 0.5, 0.79), { id: "facecam2", aspect: 1.125, cx: 0.75, cy: 0.5, height: 0.79 }],
    slots: (crops) => {
      if (!crops.facecam || !crops.facecam2) return [full("facecam"), full("facecam2")];
      return [
        { crop: "facecam", box: { x: 0, y: 0, width: W, height: H / 2 } },
        { crop: "facecam2", box: { x: 0, y: H / 2, width: W, height: H / 2 } },
      ];
    },
  },
  {
    id: "facecam-only",
    label: msg("Facecam only"),
    crops: [facecam(4 / 3, 0.16, 0.22, 0.3)],
    slots: () => [full("facecam")],
  },
];

export type Game = {
  id: string;
  name: string;
  /** Lower-case category names the platforms give its streams. */
  categories: string[];
  /** Where the game draws what's worth keeping in view, on a 16:9 stream at default HUD scale; shown under the gameplay. */
  hud?: Omit<CropSpec, "id">;
  /** Has a layout with the killfeed Clip Studio draws from the video in a band across the top. */
  killfeed?: boolean;
};

export const GAMES: Game[] = [
  { id: "deadlock", name: "Deadlock", categories: ["deadlock"], hud: { label: msg("Items"), aspect: 2.73, cx: 0.143, cy: 0.931, height: 0.122 } },
  { id: "league", name: "League of Legends", categories: ["league of legends"], hud: { label: msg("HUD"), aspect: 6.5, cx: 0.439, cy: 0.931, height: 0.139 } },
  { id: "dota", name: "Dota 2", categories: ["dota 2"], hud: { label: msg("HUD"), aspect: 5.15, cx: 0.503, cy: 0.923, height: 0.153 } },
  // No minimap: streamers put their facecam over it.
  { id: "valorant", name: "Valorant", categories: ["valorant"], killfeed: true },
  { id: "cs2", name: "Counter-Strike 2", categories: ["counter-strike", "counter-strike 2", "cs2"], hud: { label: msg("Radar"), aspect: 1.15, cx: 0.104, cy: 0.145, height: 0.27 } },
  { id: "fortnite", name: "Fortnite", categories: ["fortnite"], hud: { label: msg("Inventory"), aspect: 6.3, cx: 0.798, cy: 0.885, height: 0.081 } },
];

/** The game a stream's category names, if it has layouts of its own. */
export const gameOf = (category: string | null | undefined): Game | undefined => {
  const name = category?.trim().toLowerCase();
  return name ? GAMES.find((game) => game.categories.includes(name)) : undefined;
};

/** Around a floating box, so it doesn't touch the band's edges. */
const BOX_PAD = 46;

/** The HUD's box, and the band at the foot it floats in; none when its crop was deleted. */
function hudFoot(crop: Box | undefined): { box: Box; height: number } | null {
  if (!crop || crop.width <= 0 || crop.height <= 0) return null;
  const aspect = crop.width / crop.height;
  let height = clamp(700 / aspect, 120, 400);
  const width = Math.min(960, height * aspect);
  height = width / aspect;
  const foot = Math.max(300, Math.round(height + 2 * BOX_PAD));
  return { box: { x: Math.round((W - width) / 2), y: Math.round(H - foot + (foot - height) / 2), width: Math.round(width), height: Math.round(height) }, height: foot };
}

const backdrop: Slot = { crop: "gameplay", box: { x: -80, y: -80, width: W + 160, height: H + 160 }, blur: 48 };

/** Four kills stacked, gaps included. */
const FEED_HEIGHT = 352;

/** Where a layout stacks the killfeed it draws: from its feed slot's top edge down. */
export function feedArea(slots: Slot[]): Box | null {
  const feed = slots.find((slot) => slot.feed);
  if (!feed) return null;
  const left = Math.max(0, feed.box.x);
  return { x: left, y: feed.box.y, width: Math.min(W, feed.box.x + feed.box.width) - left, height: Math.min(FEED_HEIGHT, feed.box.height) };
}

function gameLayouts(game: Game): StreamLayout[] {
  const own: CropSpec[] = game.hud ? [{ id: "hud", ...game.hud }] : [];
  const foot = (crops: Crops) => (game.hud ? hudFoot(crops.hud) : null);
  const hudSlot = (crops: Crops): Slot[] => {
    const placed = foot(crops);
    return placed ? [{ crop: "hud", box: placed.box, radius: 16, float: true }] : [];
  };
  const killfeed: StreamLayout[] = game.killfeed
    ? [
        {
          id: `${game.id}-killfeed`,
          label: msg("Killfeed"),
          game: game.id,
          killfeed: true,
          crops: [facecam(1.6), gameplay(1)],
          // As streamers cut it: the kills hang from the seam under the facecam, over the gameplay's top.
          slots: (crops) => {
            const top = band(crops.facecam, W, 480, 720);
            return [
              { crop: "facecam", box: { x: 0, y: 0, width: W, height: top } },
              { crop: "gameplay", box: { x: 0, y: top, width: W, height: H - top }, feed: true },
            ];
          },
        },
      ]
    : [];
  return [
    {
      id: `${game.id}-stacked`,
      label: msg("Stacked"),
      game: game.id,
      crops: [facecam(1.6), gameplay(1), ...own],
      slots: (crops) => {
        const top = band(crops.facecam, W, 480, 720);
        const bottom = foot(crops)?.height ?? 0;
        return [
          backdrop,
          { crop: "facecam", box: { x: 0, y: 0, width: W, height: top } },
          { crop: "gameplay", box: { x: 0, y: top, width: W, height: H - top - bottom } },
          ...hudSlot(crops),
        ];
      },
    },
    {
      id: `${game.id}-boxed`,
      label: msg("Boxed"),
      game: game.id,
      crops: [facecam(1.5), gameplay(1), ...own],
      slots: (crops) => {
        const cam = crops.facecam;
        const aspect = cam && cam.height > 0 ? cam.width / cam.height : 1.5;
        const height = clamp(640 / aspect, 240, 360);
        const width = Math.min(900, height * aspect);
        const top = cam ? Math.round(height + 2 * BOX_PAD) : 300;
        const bottom = foot(crops)?.height ?? 0;
        return [
          backdrop,
          { crop: "gameplay", box: { x: 0, y: top, width: W, height: H - top - bottom } },
          { crop: "facecam", box: { x: Math.round((W - width) / 2), y: BOX_PAD, width: Math.round(width), height: Math.round(height) }, radius: 20, float: true },
          ...hudSlot(crops),
        ];
      },
    },
    {
      id: `${game.id}-game`,
      label: msg("No facecam"),
      game: game.id,
      crops: [gameplay(1), ...own],
      slots: (crops) => {
        const top = 300;
        const bottom = foot(crops)?.height ?? 0;
        return [backdrop, { crop: "gameplay", box: { x: 0, y: top, width: W, height: H - top - bottom } }, ...hudSlot(crops)];
      },
    },
    ...killfeed,
  ];
}

/** Listed apart from `STREAM_LAYOUTS`, by game. */
export const GAME_LAYOUTS: StreamLayout[] = GAMES.flatMap(gameLayouts);

export const findStreamLayout = (id: string | null | undefined): StreamLayout | undefined =>
  STREAM_LAYOUTS.find((layout) => layout.id === id) ?? GAME_LAYOUTS.find((layout) => layout.id === id);

/** A wide video in a frame of its own shape: 1080×1920 is then the upright middle of it, and the slot goes past its sides. */
export const WHOLE_VIDEO = "whole-video";
export const wholeVideoSlots = (source: { width: number; height: number }): Slot[] => {
  const width = (LAYOUT_HEIGHT * source.width) / source.height;
  return [{ crop: "gameplay", box: { x: (LAYOUT_WIDTH - width) / 2, y: 0, width, height: LAYOUT_HEIGHT } }];
};

export function getStreamLayout(id: string): StreamLayout {
  return findStreamLayout(id) ?? STREAM_LAYOUTS[0]!;
}

export function cropLabel(layoutId: string, id: CropId): string {
  return getStreamLayout(layoutId).crops.find((spec) => spec.id === id)?.label ?? CROP_LABELS[id];
}

/** A line between cams (`outline` false: a filled bar) or around a floating one (a stroke along `box`). */
export type LayoutLine = { box: Box; radius: number; outline: boolean };

/** Which lines a layout draws: between its cams, around its floating ones, or both. */
export type LinePlaces = "both" | "between" | "around";

/**
 * The lines a layout's cams get, `width` thick on the 1080-wide frame: one along each edge two cams share
 * or a cam has inside the frame, and one around each floating cam. Lines stop at floating cams.
 */
export function layoutLines(slots: Slot[], width: number, places: LinePlaces = "both"): LayoutLine[] {
  if (width <= 0) return [];
  if (places !== "both") return layoutLines(slots, width).filter((line) => line.outline === (places === "around"));
  const shown = slots.filter((slot) => !slot.blur && slot.box.width > 0 && slot.box.height > 0);
  const floats = shown.filter((slot) => slot.float || (slot.radius ?? 0) > 0);
  const edges = new Map<string, { across: boolean; at: number; spans: [number, number][] }>();
  const edge = (across: boolean, at: number, from: number, to: number) => {
    const key = `${across ? "h" : "v"}${Math.round(at)}`;
    const entry = edges.get(key) ?? { across, at: Math.round(at), spans: [] };
    entry.spans.push([Math.max(0, from), Math.min(across ? W : H, to)]);
    edges.set(key, entry);
  };
  for (const slot of shown) {
    if (floats.includes(slot)) continue;
    const { x, y, width: w, height: h } = slot.box;
    if (y > 1) edge(true, y, x, x + w);
    if (y + h < H - 1) edge(true, y + h, x, x + w);
    if (x > 1) edge(false, x, y, y + h);
    if (x + w < W - 1) edge(false, x + w, y, y + h);
  }
  const lines: LayoutLine[] = [];
  for (const { across, at, spans } of edges.values()) {
    let pieces = mergeSpans(spans);
    for (const slot of floats) {
      const { x, y, width: w, height: h } = slot.box;
      if (across ? at > y && at < y + h : at > x && at < x + w) pieces = pieces.flatMap((span) => cutSpan(span, across ? x : y, across ? x + w : y + h));
    }
    for (const [from, to] of pieces) {
      if (to - from < 1) continue;
      lines.push({
        box: across ? { x: from, y: at - width / 2, width: to - from, height: width } : { x: at - width / 2, y: from, width, height: to - from },
        radius: 0,
        outline: false,
      });
    }
  }
  for (const slot of floats) lines.push({ box: slot.box, radius: slot.radius ?? 0, outline: true });
  return lines;
}

function mergeSpans(spans: [number, number][]): [number, number][] {
  const merged: [number, number][] = [];
  for (const [a, b] of [...spans].sort((p, q) => p[0] - q[0])) {
    const last = merged.at(-1);
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged;
}

function cutSpan([a, b]: [number, number], from: number, to: number): [number, number][] {
  if (to <= a || from >= b) return [[a, b]];
  return [...(from > a ? [[a, from] as [number, number]] : []), ...(to < b ? [[to, b] as [number, number]] : [])];
}

export function slotRounding(slot: Slot): number {
  const half = Math.min(slot.box.width, slot.box.height) / 2;
  return half > 0 ? clamp(((slot.radius ?? 0) / half) * 100, 0, 100) : 0;
}

/** Its own if set, else freeform with the layout's rounding. */
export function cropStyle(styles: CropStyles, id: CropId): CropStyle {
  return styles[id] ?? { shape: "freeform", rounding: null };
}

/** A floating slot takes its crop's shape about its centre. A circle is fully rounded. */
export function styleSlots(slots: Slot[], styles: CropStyles): Slot[] {
  return slots.map((slot) => {
    const style = styles[slot.crop];
    if (slot.blur || !style) return slot;
    const aspect = CROP_SHAPES.find((shape) => shape.id === style.shape)?.aspect;
    const box = slot.float && aspect ? fitSlot(slot.box, aspect) : slot.box;
    const rounding = style.shape === "circle" ? 100 : (style.rounding ?? slotRounding(slot));
    return { ...slot, box, radius: (Math.min(box.width, box.height) / 2) * (rounding / 100) };
  });
}

/** Keeps its area, inside the frame. */
function fitSlot(box: Box, aspect: number): Box {
  let width = Math.sqrt(box.width * box.height * aspect);
  let height = width / aspect;
  const shrink = Math.min(1, W / width, H / height);
  width *= shrink;
  height *= shrink;
  return {
    x: clamp(box.x + box.width / 2 - width / 2, 0, W - width),
    y: clamp(box.y + box.height / 2 - height / 2, 0, H - height),
    width,
    height,
  };
}

/** Keeps its area where it fits, as fractions of a source of `sourceAspect`. */
export function reshapeCrop(crop: Box, aspect: number, sourceAspect: number): Box {
  const ratio = aspect / sourceAspect;
  let height = Math.sqrt((crop.width * crop.height) / ratio);
  let width = height * ratio;
  if (width > 1) {
    width = 1;
    height = width / ratio;
  }
  if (height > 1) {
    height = 1;
    width = height * ratio;
  }
  const cx = crop.x + crop.width / 2;
  const cy = crop.y + crop.height / 2;
  return {
    x: clamp(cx - width / 2, 0, 1 - width),
    y: clamp(cy - height / 2, 0, 1 - height),
    width,
    height,
  };
}

export function defaultCrop(spec: CropSpec, sourceAspect: number): Box {
  let height = spec.height;
  let width = (height * spec.aspect) / sourceAspect;
  if (width > 1) {
    width = 1;
    height = (width * sourceAspect) / spec.aspect;
  }
  return {
    x: clamp(spec.cx - width / 2, 0, 1 - width),
    y: clamp(spec.cy - height / 2, 0, 1 - height),
    width,
    height,
  };
}

/** Trimmed to that aspect around its center. */
export function coverRect(crop: Box, aspect: number): Box {
  if (crop.width <= 0 || crop.height <= 0 || aspect <= 0) return crop;
  if (crop.width / crop.height > aspect) {
    const width = crop.height * aspect;
    return { x: crop.x + (crop.width - width) / 2, y: crop.y, width, height: crop.height };
  }
  const height = crop.width / aspect;
  return { x: crop.x, y: crop.y + (crop.height - height) / 2, width: crop.width, height };
}

/** Of the height a camera loses to a slot shorter than it, the share cut over the head: faces sit high in a camera. */
const CAMERA_TOP = 1 / 3;

/** The part of its crop a slot shows. */
export function slotView(slot: Slot, crop: Box): Box {
  const shown = coverRect(crop, slot.box.width / slot.box.height);
  if (slot.crop !== "facecam" && slot.crop !== "facecam2") return shown;
  return { ...shown, y: crop.y + (crop.height - shown.height) * CAMERA_TOP };
}

export function toPixels(crops: Crops, width: number, height: number): Crops {
  const out: Crops = {};
  for (const [id, box] of Object.entries(crops) as [CropId, Box][]) {
    out[id] = { x: box.x * width, y: box.y * height, width: box.width * width, height: box.height * height };
  }
  return out;
}

/** On a 16:9 source, for the template cards. */
export function thumbnailSlots(layout: StreamLayout): Slot[] {
  const crops: Crops = {};
  for (const spec of layout.crops) crops[spec.id] = defaultCrop(spec, 16 / 9);
  return layout.slots(toPixels(crops, 1920, 1080));
}

type Frame = CanvasImageSource & { width: number; height: number };

/** `crops` are in source pixels counted at `source`, which the decoder's frame may not match. */
export function drawLayout(
  ctx: CanvasRenderingContext2D,
  frame: Frame,
  slots: Slot[],
  crops: Crops,
  source: { width: number; height: number },
  scale: number,
): void {
  const fx = frame.width / source.width;
  const fy = frame.height / source.height;

  for (const slot of slots) {
    const crop = crops[slot.crop];
    if (!crop) continue;
    const { box } = slot;
    const shown = slotView(slot, crop);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(box.x * scale, box.y * scale, box.width * scale, box.height * scale, (slot.radius ?? 0) * scale);
    ctx.clip();
    if (slot.blur) ctx.filter = `blur(${slot.blur * scale}px)`;
    ctx.drawImage(
      frame,
      shown.x * fx,
      shown.y * fy,
      shown.width * fx,
      shown.height * fy,
      box.x * scale,
      box.y * scale,
      box.width * scale,
      box.height * scale,
    );
    ctx.restore();
  }
}

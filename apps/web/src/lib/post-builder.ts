/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { getTextLook, type GradeValues, type TextLook } from "@plan.video/runtime";

import {
  LAYOUT_HEIGHT,
  LAYOUT_WIDTH,
  coverRect,
  defaultCrop,
  cropLabel,
  getStreamLayout,
  layoutLines,
  feedArea,
  placeCams,
  slotView,
  toPixels,
  type Box,
  type CamSpots,
  type Crops,
  type LayoutLine,
  type LinePlaces,
  type Slot,
  WHOLE_VIDEO,
  wholeVideoSlots,
} from "./stream-layouts";
import { TAG_LEFT, TAG_Y } from "./clip-tag";
import { EDITOR_EFFECT_NAMES, visualTracks, type EffectKey, type PostVisual } from "./clip-visual-effects";
import { t } from "./i18n";
import { nearestWeight, type TextFont } from "./text-styles";
import { KILL_SHINE_WGSL, VIBRATE_SECONDS } from "./killfeed-feed";

import type { CaptionPreset, TextLookName, WrittenLook } from "@plan.video/jsx";

export const HOOK_SECONDS = 3.2;
export const HOOK_SIZE = 88;
/** Under the feed's own buttons at the top. */
export const HOOK_Y = 340 / 1920;

/** How the hook comes in; "none" is there from the first frame. */
export type HookMotion = "snap" | "drop" | "pop" | "slide" | "words" | "fade" | "none";
const HOOK_IN: Record<Exclude<HookMotion, "words" | "drop" | "none">, { type: string; seconds: number }> = {
  snap: { type: "snap", seconds: 0.5 },
  pop: { type: "pop", seconds: 0.3 },
  slide: { type: "slideDown", seconds: 0.45 },
  fade: { type: "fade", seconds: 0.4 },
};
export const HOOK_OUT_SECONDS = 0.3;

/** Seconds the hook takes to come in: word by word, a fifth of a second a word, done by half its time. */
export function hookInSeconds(motion: HookMotion, text: string, seconds: number): number {
  if (motion === "none") return 0;
  if (motion === "drop") return DROP_BLUR_SECONDS;
  if (motion !== "words") return HOOK_IN[motion].seconds;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.round(Math.min(words * 0.2, seconds / 2) * 100) / 100;
}

const EASE_OUT_EXPO = "cubicBezier(0.16,1,0.3,1)";
const EASE_IN_EXPO = "cubicBezier(0.7,0,0.84,0)";
const DROP_BLUR_SECONDS = 0.18;

export type HookKey = { time: number; value: number; easing?: string };
export type DropTrack = "offsetY" | "offsetX" | "blur";

/**
 * The drop, as streamer edits do it: falls in from well above, blurred, slowing hard into place,
 * then whips off to the right, blurring again. Keyframes on the hook's own clock.
 */
export function dropKeys(seconds: number): Record<DropTrack, HookKey[]> {
  const end = Math.round(seconds * 1000) / 1000;
  const settle = Math.round(Math.min(1.7, seconds * 0.55) * 1000) / 1000;
  const leave = Math.round(Math.max(settle, seconds - 0.6) * 1000) / 1000;
  const sharp = Math.round(Math.max(DROP_BLUR_SECONDS, seconds - 0.25) * 1000) / 1000;
  return {
    offsetY: [{ time: 0, value: -520, easing: EASE_OUT_EXPO }, { time: settle, value: 0 }],
    offsetX: [{ time: leave, value: 0, easing: EASE_IN_EXPO }, { time: end, value: 1100 }],
    blur: [
      { time: 0, value: 22, easing: "cubicBezier(0,0,0.58,1)" },
      { time: DROP_BLUR_SECONDS, value: 0 },
      { time: sharp, value: 0, easing: "cubicBezier(0.42,0,1,1)" },
      { time: end, value: 28 },
    ],
  };
}

/** The hook's sounds: the drop's swish in as it starts, and its whoosh out as it leaves. */
export type HookSounds = { in: string; out: string };
export const HOOK_SOUND_SECONDS = { in: 0.32, out: 0.46 };
/** Half the files' own loudness (-6 dB). */
export const HOOK_SOUND_VOLUME = 0.5;

export type PostClip = {
  /** What `src` names. */
  src: string;
  width: number;
  height: number;
  /** Seconds of it that play. */
  duration: number;
  /** Where in the file playing starts. */
  sourceIn?: number;
  /** Shown in this layout in place of the post's own. */
  layoutId?: string;
  /** Framed its own way in place of the post's, when clips of different streams follow each other. */
  framed?: PostFraming;
};

export type PostFraming = { crops?: Crops; picture?: Box; camSpots?: CamSpots };

export type PostCaptions = {
  preset: CaptionPreset;
  /** The face, colour and outlines, over the preset's motion. */
  look?: TextLookName | WrittenLook;
  /** The preset's colour slots, such as a highlight. */
  colors?: string[];
  /** Px on the 1080-wide frame, in place of the preset's own. */
  fontSize?: number;
  /** The words' colour, in place of the look's. */
  fill?: string;
  /** Most words on screen at once. */
  words?: number;
  /** The captions' middle as a share of the frame's height; the layout's own place when left out. */
  y?: number;
  /** They shake slightly for as long as they're up. */
  shake?: boolean;
};

/** One round of the captions' shake. */
export const CAPTION_SHAKE_SECONDS = 4;

export const captionShake = (): PostNode => node("animation", { type: "jitter", phase: "loop", duration: CAPTION_SHAKE_SECONDS });

export type HookAccent = { text: string; color: string };

export type PostHook = {
  text: string;
  seconds: number;
  /** Px on the 1080-wide frame. */
  size?: number;
  /** The hook's middle as a share of the frame's height. */
  y?: number;
  /** The face, colour and outlines; the gaming look when left out. */
  look?: TextLookName | WrittenLook;
  /** The words' colour in place of the look's; on a boxed look, the box's. */
  fill?: string;
  /** A part of the words in a colour of its own. */
  accent?: HookAccent;
  /** What leads up to it, in another. */
  lead?: HookAccent;
  motion?: HookMotion;
  /** Plays the motion's sounds. */
  sounds?: boolean;
  /** The sounds' loudness as a share of the files' own; HOOK_SOUND_VOLUME when left out. */
  volume?: number;
};

/** Text put anywhere, up from `start` to `end` seconds into the post: its middle at `x`/`y` and its lines up to `width`, as shares of the frame. */
export type PostText = {
  text: string;
  start: number;
  end: number;
  /** Px on the 1080-wide frame, before the look's own scale. */
  size: number;
  look: TextLookName;
  fill?: string;
  motion: Exclude<HookMotion, "drop">;
  x: number;
  y: number;
  width: number;
  align: "left" | "center" | "right";
  /** A picture filling the letters, keeping its shape and cropped to all of them. */
  picture?: string;
  /** A face in place of the look's own. */
  font?: TextFont;
  glow?: TextGlow;
};

export type { TextFont };
/** `size`: how far the glow spreads, 50 being the Neon style's. */
export type TextGlow = { color: string; size: number };

/** A look in another face, at the weight nearest its own the face has; a glow takes the place of its shadows. */
export function restyledLook(look: TextLook, change: { font?: TextFont; glow?: TextGlow }): TextLook {
  let next = look;
  if (change.font && change.font !== look.font) next = { ...next, font: change.font, weight: nearestWeight(change.font, look.weight) };
  if (change.glow) {
    const spread = change.glow.size / 50;
    next = { ...next, shadows: [{ color: change.glow.color, blur: 0.7 * spread }, { color: change.glow.color, blur: 0.2 * spread }] };
  }
  return next;
}

/** A kill's picture, up from `start` to `end` seconds into the post. */
export type PostKill = { src: string; width: number; height: number; start: number; end: number };

export type PostSpec = {
  name: string;
  clips: PostClip[];
  layoutId: string;
  /** Null for no captions. */
  captions: PostCaptions | null;
  /** A transcript file for the captions, so nothing is transcribed again. Its times are the scene's. */
  captionsSrc?: string;
  /** Captions moved on their own, each its own layer; their words are out of `captionsSrc`. */
  movedCaptions?: PostMovedCaptions[];
  /** Crops found for the source, as fractions of it, in place of the layout's own. */
  crops?: Crops;
  /** The source's picture inside its black bars, as fractions of it. */
  picture?: Box;
  camSpots?: CamSpots;
  /** A line shown big over the first seconds, to stop the scroll. */
  hook?: PostHook | null;
  /** Killfeed entries, stacked in the gameplay's top right. */
  kills?: PostKill[];
  /** How they come in and go, and whether they vibrate or shine; they fade in and out when left out. */
  killMotion?: PostKillMotion;
  /** Where the kills were put and how big; where they go by themselves when left out. */
  killPlace?: KillPlace;
  /** Lines between the cams and around floating ones; none when left out. */
  lines?: PostLines | null;
  /** The hook's sounds, imported into the project. */
  hookSounds?: HookSounds;
  /** Pictures riding the hook or popping up over the captions. */
  images?: PostImage[];
  /** Text put anywhere on the post. */
  texts?: PostText[];
  /** The clips' own sound, as a share of how loud they are; 1 when left out. */
  sound?: number;
  /** A sound of the person's own under the clips. */
  music?: PostMusic;
  /** The clips' own sound, cleaned up, as one file on the post's clock: played in place of the videos' sound. */
  soundTrack?: { src: string };
  /** Sound effects, each from `start` to `end` seconds into the post. */
  effects?: PostEffect[];
  /** Zooms, shakes and flashes on the stream's picture, never on the words over it. */
  visuals?: PostVisual[];
  /** The colour grade on the stream's picture, as `<grade>` takes it. */
  grade?: Partial<GradeValues>;
};

/** Played from the post's start; `seconds`: the file's length. `volume`: a share of its own loudness. */
export type PostMusic = { src: string; seconds: number; volume: number; start?: number };

/** `volume`: a share of the sound's own loudness. `name`: its layer's, "Sound effect" when left out. `sourceIn`: seconds into the sound it starts at. */
export type PostEffect = { src: string; start: number; end: number; volume: number; name?: string; sourceIn?: number };

/** `width` in px on the 1080-wide frame. */
export type PostLines = { width: number; color: string; opacity?: number; places?: LinePlaces };

export type PostKillMotion = { animation: "none" | "slide" | "fade"; vibrate: boolean; shine: boolean };

export type PostNode = {
  tag: string;
  props: Record<string, unknown>;
  /** A `<text>`'s words. */
  text?: string;
  children: PostNode[];
};

/** Frames a portrait scene at the origin (see docs/reference/jsx/stage.md). */
export const POST_CAMERA = [0.25, 0, 0, 0.25, 235, 70] as const;

const node = (tag: string, props: Record<string, unknown>, children: PostNode[] = []): PostNode => ({ tag, props, children });

/** Scaled so the crop's visible part fills the slot exactly, with a mask keeping only the slot. */
function slotVideo(clip: PostClip, slot: Slot, crop: Box, start: number, sound: number, name: string): PostNode {
  const { box } = slot;
  const shown = slotView(slot, crop);
  const scale = box.width / shown.width;
  const x = Math.round(box.x - shown.x * scale);
  const y = Math.round(box.y - shown.y * scale);

  const mask = {
    mask: true,
    x: Math.round(box.x - x),
    y: Math.round(box.y - y),
    width: Math.round(box.width),
    height: Math.round(box.height),
    ...(slot.radius ? { cornerRadius: slot.radius } : {}),
  };

  return node(
    "video",
    {
      name,
      src: clip.src,
      x,
      y,
      width: Math.round(clip.width * scale),
      height: Math.round(clip.height * scale),
      objectFit: "fill",
      start,
      end: start + clip.duration,
      ...(clip.sourceIn ? { sourceIn: clip.sourceIn } : {}),
      ...(sound <= 0 ? { muted: true } : sound < 1 ? { volume: decibels(sound) } : {}),
    },
    [
      node("rect", mask),
      ...(slot.blur ? [node("effect", { type: "blur", value: slot.blur })] : []),
    ],
  );
}

/** A clip's slots and crops in source pixels, as the post draws them. */
export function postLayout(layoutId: string, clip: { width: number; height: number }, found: Crops = {}, picture?: Box, spots?: CamSpots): { slots: Slot[]; crops: Crops } {
  return layoutFor(layoutId, clip, found, picture, spots);
}

function layoutFor(layoutId: string, clip: { width: number; height: number }, found: Crops = {}, picture?: Box, spots?: CamSpots): { slots: Slot[]; crops: Crops } {
  if (layoutId === WHOLE_VIDEO) return { slots: wholeVideoSlots(clip), crops: { gameplay: { x: 0, y: 0, width: clip.width, height: clip.height } } };
  const layout = getStreamLayout(layoutId);
  const fractions: Crops = {};
  for (const spec of layout.crops) fractions[spec.id] = found[spec.id] ?? defaultCrop(spec, clip.width / clip.height);
  let crops = toPixels(fractions, clip.width, clip.height);
  /** The layout's slots when the facecam's band shows only `facecam` of the camera. */
  const slotsFor = (facecam?: Box) => placeCams(layout.slots(facecam ? { ...crops, facecam } : crops).filter((slot) => crops[slot.crop]), spots);
  const gameIn = (slots: Slot[]) => slots.find((slot) => slot.crop === "gameplay" && !slot.blur);
  let slots = slotsFor();
  // Untouched, the gameplay is centred and as tall as the stream, so the crosshair and the score bar stay in view.
  if (gameIn(slots) && fractions.gameplay && !found.gameplay) {
    // Only a layout showing the facecam keeps it out of the gameplay; elsewhere it's the only view of the streamer.
    const camIn = (slots: Slot[]) => slots.find((slot) => slot.crop === "facecam" && !slot.blur);
    const band = camIn(slots);
    const whole = layout.crops.some((spec) => spec.id === "gameplay" && spec.whole);
    const cam = band && found.facecam && !whole ? withRoom(found.facecam, clip) : undefined;
    const beside = ({ box }: Slot) => gameplayBeside(cam, (box.width / box.height) * (clip.height / clip.width), picture);
    let best = beside(gameIn(slots)!);
    const facecam = crops.facecam;
    if (best.cost > 0 && band && facecam && facecam.height > 0) {
      // A band that shows less of the camera's height leaves the gameplay a narrower crop, further from the camera.
      const aspect = facecam.width / facecam.height;
      const least = Math.max(1 - MOST_TRIM, aspect / WIDEST_CAM);
      for (let keep = 1 - TRIM_STEP; keep >= least - 1e-9; keep -= TRIM_STEP) {
        const trimmed = slotsFor(coverRect(facecam, aspect / keep));
        const game = gameIn(trimmed);
        const shorter = camIn(trimmed);
        if (!game || !shorter) continue;
        const next = beside(game);
        const cost = next.cost + TRIM_COST * Math.max(0, 1 - shorter.box.height / band.box.height);
        if (cost < best.cost) {
          best = { box: next.box, cost };
          slots = trimmed;
        }
      }
    }
    fractions.gameplay = best.box;
    crops = toPixels(fractions, clip.width, clip.height);
  }
  return { slots, crops };
}

/** Kept off the camera's soft edge, as a share of the source. */
const CAMERA_MARGIN = 0.005;
/** Kept clear around a camera for a frame drawn round it, as a share of its shorter side: the facecam finder crops inside one up to this thick (`MOST_FRAME`). */
const CAMERA_ROOM = 0.06;
/** Most of the crop a stream's facecam may cover at its edge before the crop moves: more shows a face twice. */
const SLIVER = 0.025;
/** The crop's middle, as a share of each side, that a facecam may never reach into. */
const MIDDLE = 0.6;
/** Most the crop zooms in to clear a facecam, before the picture goes soft. */
const MOST_ZOOM = 1.6;
/** Most of its height a camera's band gives up to the gameplay, and the widest it shows the camera then: a 4:3 one down to 16:9. */
const MOST_TRIM = 0.25;
const WIDEST_CAM = 16 / 9;
const TRIM_STEP = 0.025;
/** What each costs, per unit: zooming in, moving off the crosshair (as a share of the picture), trimming the camera's band, and facecam left in the crop. */
const ZOOM_COST = 1.5;
const OFF_COST = 8;
const TRIM_COST = 0.3;
const SLIVER_COST = 6;

/** The facecam with the room kept around it, as shares of the source. */
function withRoom(facecam: Box, clip: { width: number; height: number }): Box {
  const room = CAMERA_ROOM * Math.min(facecam.width * clip.width, facecam.height * clip.height);
  const x = Math.max(CAMERA_MARGIN, room / clip.width);
  const y = Math.max(CAMERA_MARGIN, room / clip.height);
  return { x: facecam.x - x, y: facecam.y - y, width: facecam.width + 2 * x, height: facecam.height + 2 * y };
}

const overlapOf = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/**
 * The gameplay crop of `aspect` (as shares of the source) inside `picture`, centred on the crosshair and as
 * tall as the picture, and what it costs to look at. A sliver of `cam` at its edge stays; more is cleared by
 * zooming in a little and moving the crop as little as it takes, so the crosshair stays near the middle.
 */
function gameplayBeside(cam: Box | undefined, aspect: number, picture: Box = { x: 0, y: 0, width: 1, height: 1 }): { box: Box; cost: number } {
  const middleX = picture.x + picture.width / 2;
  const middleY = picture.y + picture.height / 2;
  const fit = (area: Box): Box => {
    const w = Math.max(0, Math.min(area.width, area.height * aspect));
    const h = w / aspect;
    return { x: clampShare(middleX - w / 2, area.x, area.x + area.width - w), y: clampShare(middleY - h / 2, area.y, area.y + area.height - h), width: w, height: h };
  };
  // Wider than the picture, it keeps the picture's height and the slot trims the sides.
  const centred = aspect > picture.width / picture.height ? { ...picture } : fit(picture);
  if (!cam) return { box: centred, cost: 0 };
  const inset = (1 - MIDDLE) / 2;
  const middleOf = (box: Box): Box => ({ x: box.x + box.width * inset, y: box.y + box.height * inset, width: box.width * MIDDLE, height: box.height * MIDDLE });
  const sliver = overlapOf(centred, cam) / (centred.width * centred.height);
  if (sliver <= SLIVER && !overlapOf(middleOf(centred), cam)) return { box: centred, cost: SLIVER_COST * sliver };

  const right = picture.x + picture.width;
  const bottom = picture.y + picture.height;
  const at = (width: number, height: number, cx: number, cy: number): Box => ({
    x: clampShare(cx - width / 2, picture.x, right - width),
    y: clampShare(cy - height / 2, picture.y, bottom - height),
    width,
    height,
  });
  let best: Box | null = null;
  let cost = Infinity;
  for (let zoom = 1; zoom <= MOST_ZOOM + 1e-9; zoom += 0.02) {
    const width = centred.width / zoom;
    const height = centred.height / zoom;
    for (const box of [
      at(width, height, middleX, middleY),
      at(width, height, cam.x - width / 2, middleY),
      at(width, height, cam.x + cam.width + width / 2, middleY),
      at(width, height, middleX, cam.y - height / 2),
      at(width, height, middleX, cam.y + cam.height + height / 2),
    ]) {
      if (overlapOf(box, cam) > 1e-9) continue;
      // Moving off the crosshair shows more than zooming in does.
      const off = Math.abs(box.x + width / 2 - middleX) / picture.width + Math.abs(box.y + height / 2 - middleY) / picture.height;
      const price = ZOOM_COST * (zoom - 1) + OFF_COST * off;
      if (price < cost) [best, cost] = [box, price];
    }
  }
  return { box: best ?? centred, cost };
}

const clampShare = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** A caption layer of its own: `y` its middle as a share of the height, `starts` when its words are said. */
export type PostMovedCaptions = { y: number; src: string; starts: number[] };

/** Slots are listed back to front, and so are the sequences made of them. */
export function buildPost(spec: PostSpec): PostNode {
  const layout = getStreamLayout(spec.layoutId);
  const layoutOf = (clip: PostClip) => clip.layoutId ?? spec.layoutId;
  const framed = (layoutId: string, clip: PostClip) => {
    const { crops, picture, camSpots } = clip.framed ?? spec;
    return layoutFor(layoutId, clip, crops, picture, camSpots);
  };
  const perClip = spec.clips.map((clip) => framed(layoutOf(clip), clip));
  const slotCount = Math.max(0, ...perClip.map((entry) => entry.slots.length));
  // Kill flashes go right over the game's own box, under any cam floating on it.
  const gameAt = perClip.map((entry) => entry.slots.findIndex((slot) => slot.crop === "gameplay" && !slot.blur));
  const starts = spec.clips.map((_, i) => spec.clips.slice(0, i).reduce((sum, clip) => sum + clip.duration, 0));
  // A flash goes with the part it starts in.
  const partOf = (visual: PostVisual) => Math.max(0, starts.findLastIndex((start) => visual.start >= start));
  const veils = (s: number) =>
    (spec.visuals ?? []).flatMap((visual) => {
      const i = partOf(visual);
      return perClip[i] && gameAt[i] === s ? veilNodes([visual], s < 0 ? null : perClip[i].slots[s]!) : [];
    });

  const tracks: PostNode[] = [];
  for (let s = 0; s < slotCount; s++) {
    const videos: PostNode[] = [];
    let label = "";
    spec.clips.forEach((clip, i) => {
      const { slots, crops } = perClip[i]!;
      const slot = slots[s];
      if (slot) {
        // The main gameplay slot keeps the sound, as applying a layout does.
        const main = Math.max(0, gameAt[i]!);
        const own = slot.blur ? t("Background") : t(cropLabel(layoutOf(clip), slot.crop));
        label ||= own;
        videos.push(slotVideo(clip, slot, crops[slot.crop]!, starts[i]!, s === main && !spec.soundTrack ? (spec.sound ?? 1) : 0, spec.clips.length > 1 ? `${own} ${i + 1}` : own));
      }
    });
    if (videos.length) tracks.push(node("sequence", { name: label || t(layout.label) }, videos));
    tracks.push(...veils(s));
  }
  tracks.push(...veils(-1));

  const length = spec.clips.reduce((sum, clip) => sum + clip.duration, 0);
  const picture = [...tracks];
  if (spec.lines) {
    // Each run of parts in one layout gets that layout's lines.
    for (let i = 0; i < spec.clips.length; ) {
      let next = i + 1;
      while (next < spec.clips.length && layoutOf(spec.clips[next]!) === layoutOf(spec.clips[i]!)) next++;
      picture.push(...lineNodes(layoutLines(perClip[i]!.slots, spec.lines.width, spec.lines.places), spec.lines, starts[i]!, next < spec.clips.length ? starts[next]! : length));
      i = next;
    }
  }
  // Grouped, the cams, the game and the lines between them move as one picture.
  if (spec.grade) picture.push(node("grade", { ...spec.grade }));
  const children = spec.visuals?.length || spec.grade ? [node("group", { name: t("Video") }, picture), ...visualNodes(spec.visuals ?? [])] : picture;
  const captions = spec.captions;
  // Words and kills sit where the post's own layout wants them, whichever part is playing.
  const first = spec.clips[0] ? framed(spec.layoutId, spec.clips[0]) : undefined;
  const firstSlots = first?.slots ?? [];
  const hookShown = spec.hook?.text.trim() ? { ...spec.hook, y: hookMiddle(firstSlots, spec.hook) / LAYOUT_HEIGHT } : null;
  const boxes = spec.kills?.length
    ? killfeedBoxes(firstSlots, spec.kills, first && spec.clips[0] ? { crops: first.crops, source: spec.clips[0], picture: spec.picture } : undefined, spec.killPlace)
    : [];
  const hookSeconds = hookShown ? Math.min(hookSecondsBeside(firstSlots, hookShown, boxes, spec.killPlace), length) : 0;
  const auto = captions && captions.y === undefined && first ? captionsAt(firstSlots, hookShown) : null;
  const captionSize = captions?.fontSize ?? KILL_CAPTION_SIZE;
  const over = Math.max(captionSize, ...(spec.images ?? []).map((image) => (image.on === "captions" && image.row ? tagRoom(captionHalf(captionSize), image.height) : 0)));
  const placed = !captions ? null : captions.y !== undefined ? captions.y * LAYOUT_HEIGHT : auto === null ? null : captionsClearOfKills(auto, captionSize, boxes, over);
  // Under the killfeed and the words, which stay still and readable.
  const hits = (spec.visuals ?? []).flatMap((visual) => killHitNode(visual) ?? []);
  if (hits.length) children.push(killHitRow(hits));
  if (spec.kills?.length) {
    const motion = spec.killMotion ?? { animation: "fade", vibrate: false, shine: false };
    spec.kills.forEach((kill, i) => children.push(killNode(kill, boxes[i]!, i + 1, motion)));
  }
  const moved = captions ? (spec.movedCaptions ?? []) : [];
  if (captions) {
    const look = {
      preset: captions.preset,
      ...(captions.look ? { look: captions.look } : {}),
      ...(captions.colors?.length ? { colors: captions.colors } : {}),
      ...(captions.fontSize ? { fontSize: Math.round(captions.fontSize) } : {}),
      ...(captions.fill ? { fill: captions.fill } : {}),
      ...(captions.words ? { words: Math.round(captions.words) } : {}),
    };
    const shaking = captions.shake ? [captionShake()] : [];
    children.push(
      node(
        "captions",
        {
          ...look,
          ...(spec.captionsSrc ? { src: spec.captionsSrc } : {}),
          ...(placed !== null ? { verticalAlign: "center", offsetY: Math.round(placed - LAYOUT_HEIGHT / 2) } : {}),
        },
        shaking,
      ),
    );
    for (const entry of moved) children.push(node("captions", { ...look, src: entry.src, verticalAlign: "center", offsetY: Math.round(entry.y * LAYOUT_HEIGHT - LAYOUT_HEIGHT / 2) }, shaking));
  }
  const rows = new Map<string, PostNode[]>();
  for (const image of spec.images ?? []) {
    if (image.on !== "captions" || image.end <= image.start) continue;
    // A picture beside a caption moved on its own goes with it.
    const own = moved.find((entry) => entry.starts.some((start) => start >= image.start && start < image.end));
    const box = captionImageBox(captions ? (own ? own.y * LAYOUT_HEIGHT : placed) : null, image, captionHalf(captionSize));
    const shown = image.moving ? movingNode(image, image.moving, box, image.start, image.end, pictureMotionNodes(image)) : imageNode(image.row ?? t("Picture"), image, box, image.start, image.end, pictureMotionNodes(image));
    if (image.row) rows.set(image.row, [...(rows.get(image.row) ?? []), shown]);
    else children.push(shown);
  }
  for (const [name, pictures] of rows) children.push(node("sequence", { name }, pictures));
  if (hookShown && length > 1 && hookSeconds > 0) {
    const shown = { ...hookShown, text: hookShown.text.trim(), seconds: hookSeconds };
    const pictures = (spec.images ?? []).filter((image) => image.on === "hook").slice(0, HOOK_PICTURES);
    hookImageBoxes(firstSlots, shown, pictures).forEach((box, i) =>
      children.push(imageNode(t("Hook picture"), pictures[i]!, box, 0, Math.round(shown.seconds * 1000) / 1000, hookMotionNodes(shown.motion ?? "pop", shown, true))),
    );
    children.push(hookText(shown));
    if (shown.motion === "drop" && shown.sounds && spec.hookSounds) children.push(...hookSoundNodes(shown, spec.hookSounds));
  }
  for (const text of spec.texts ?? []) {
    const end = Math.min(length, text.end);
    if (end > text.start && text.text.trim()) children.push(placedText({ ...text, end }));
  }
  const tag = spec.images?.find((image) => image.on === "tag");
  if (tag && length > 0) {
    const start = Math.max(0, tag.start ?? 0);
    const end = Math.round(Math.min(length, tag.end ?? length) * 1000) / 1000;
    const motion = [
      ...(tag.in !== "none" ? [node("animation", { type: tag.in, duration: IMAGE_POP_SECONDS })] : []),
      ...(tag.out && tag.out !== "none" ? [node("animation", { type: tag.out, phase: "out", duration: IMAGE_OUT_SECONDS })] : []),
    ];
    if (end > start) children.push(imageNode(t("Channel tag"), tag, tagBox(tag), start, end, motion));
  }
  const sound = spec.sound ?? 1;
  if (spec.soundTrack && sound > 0 && length > 0) children.push(node("audio", { name: t("Clip sound"), src: spec.soundTrack.src, start: 0, end: Math.round(length * 1000) / 1000, ...(sound < 1 ? { volume: decibels(sound) } : {}) }));
  if (spec.music) children.push(...musicNodes(spec.music, length));
  for (const effect of spec.effects ?? []) {
    const end = Math.min(length, effect.end);
    if (effect.volume > 0 && end > effect.start) children.push(node("audio", { name: effect.name ?? t("Sound effect"), src: effect.src, start: effect.start, end, ...(effect.sourceIn ? { sourceIn: effect.sourceIn } : {}), volume: decibels(effect.volume) }));
  }

  return node(
    "scene",
    { name: spec.name, width: LAYOUT_WIDTH, height: LAYOUT_HEIGHT, fill: "#000000", active: true },
    children,
  );
}

/** A 180° shutter. */
const SHUTTER = 0.5;

const keyNodes = (property: string, keys: EffectKey[]) =>
  node(
    "keyframeTrack",
    { property },
    keys.map((key) => node("keyframe", { time: key.time, value: key.value, ...(key.easing ? { easing: key.easing } : {}) })),
  );

/**
 * Each effect as the editor draws its own: a layer over the picture that moves or filters it,
 * pivoting on the frame's middle. Flashes go over every layer, so none of them moves a flash.
 */
function visualNodes(visuals: PostVisual[]): PostNode[] {
  const layers: PostNode[] = [];
  const flashes: PostNode[] = [];
  for (const visual of visuals) {
    const start = Math.round(visual.start * 1000) / 1000;
    const end = Math.round(visual.end * 1000) / 1000;
    if (end <= start) continue;
    const tracks = visualTracks(visual.kind, visual.strength, Math.round((end - start) * 1000) / 1000);
    const name = EDITOR_EFFECT_NAMES[visual.kind === "punchIn" ? "zoomIn" : visual.kind];
    if (tracks.flash) {
      flashes.push(node("rect", { name, x: 0, y: 0, width: LAYOUT_WIDTH, height: LAYOUT_HEIGHT, start, end, fill: "#FFFFFF", opacity: 0 }, [keyNodes("opacity", tracks.flash)]));
      continue;
    }
    if (tracks.veil || tracks.hit) continue;
    layers.push(
      node("adjustmentLayer", { name, start, end, width: LAYOUT_WIDTH, height: LAYOUT_HEIGHT, ...(tracks.scale !== undefined ? { scale: tracks.scale } : {}) }, [
        ...Object.entries(tracks.moves).map(([property, keys]) => keyNodes(property, keys)),
        ...(tracks.blur ? [node("effect", { type: "blur", value: 0 }, [keyNodes("value", tracks.blur)])] : []),
        ...(tracks.light ? [node("effect", { type: "brightness", value: tracks.light[0]!.value }, [keyNodes("value", tracks.light)])] : []),
        ...(tracks.smear ? [node("effect", { type: "sideBlur", value: tracks.smear[0]!.value }, [keyNodes("value", tracks.smear)])] : []),
        ...(tracks.gray ? [node("effect", { type: "grayscale", value: 1 })] : []),
      ]),
    );
  }
  return [...layers, ...flashes];
}

/** The kills' zooms and glows share a row of the timeline. */
export const killHitRow = (hits: PostNode[], name = t("Kill zoom and glow")): PostNode => node("sequence", { name }, hits);

/** A kill's zoom and glow, on everything under it; null for any other effect. `frame`: the frame's size against the usual one. */
export function killHitNode({ kind, strength, start, end }: PostVisual, frame = 1): PostNode | null {
  const seconds = Math.round((end - start) * 1000) / 1000;
  const hit = seconds > 0 ? visualTracks(kind, strength, seconds).hit : undefined;
  if (!hit) return null;
  const { light, soft, bloom, scale } = hit;
  const px = (keys: EffectKey[]) => keyNodes("value", keys.map((key) => ({ ...key, value: key.value * frame })));
  return node("adjustmentLayer", { name: EDITOR_EFFECT_NAMES[kind as keyof typeof EDITOR_EFFECT_NAMES], scope: "all", start, end, width: LAYOUT_WIDTH * frame, height: LAYOUT_HEIGHT * frame }, [
    ...(scale ? [keyNodes("scale", scale)] : []),
    node("effect", { type: "brightness", value: light[0]!.value }, [keyNodes("value", light)]),
    node("effect", { type: "blur", value: 0 }, [px(soft)]),
    node("effect", { type: "glow", value: 0 }, [px(bloom)]),
    // Shut once it's there: held open, it would blur the footage itself.
    ...(scale ? [node("effect", { type: "motionBlur", value: SHUTTER }, [keyNodes("value", [{ time: 0, value: SHUTTER }, { time: scale[1]!.time, value: SHUTTER }, { time: Math.round((scale[1]!.time + 1 / 30) * 1000) / 1000, value: 0 }])])] : []),
  ]);
}

/** Each kill flash as a white box over `slot`, or the whole frame without one. */
export function veilNodes(visuals: PostVisual[], slot: Slot | null): PostNode[] {
  const box = slot ? { x: Math.round(slot.box.x), y: Math.round(slot.box.y), width: Math.round(slot.box.width), height: Math.round(slot.box.height) } : { x: 0, y: 0, width: LAYOUT_WIDTH, height: LAYOUT_HEIGHT };
  return visuals.flatMap((visual) => {
    const start = Math.round(visual.start * 1000) / 1000;
    const end = Math.round(visual.end * 1000) / 1000;
    const veil = end > start ? visualTracks(visual.kind, visual.strength, Math.round((end - start) * 1000) / 1000).veil : undefined;
    if (!veil) return [];
    return [node("rect", { name: EDITOR_EFFECT_NAMES[visual.kind === "punchIn" ? "zoomIn" : visual.kind], ...box, ...(slot?.radius ? { cornerRadius: slot.radius } : {}), start, end, fill: "#FFFFFF", opacity: 0 }, [keyNodes("opacity", veil)])];
  });
}

/** Bars along the seams, then strokes around the floating cams, up for the whole post. */
function lineNodes(lines: LayoutLine[], style: PostLines, from: number, to: number): PostNode[] {
  const start = Math.round(from * 1000) / 1000;
  const end = Math.round(to * 1000) / 1000;
  const faded = style.opacity !== undefined && style.opacity < 1 ? { opacity: Math.round(style.opacity * 100) / 100 } : {};
  return lines.map((line) => {
    const box = { x: Math.round(line.box.x), y: Math.round(line.box.y), width: Math.round(line.box.width), height: Math.round(line.box.height) };
    if (!line.outline) return node("rect", { name: t("Line"), ...box, fill: style.color, ...faded, start, end });
    return node("rect", { name: t("Outline"), ...box, ...(line.radius ? { cornerRadius: Math.round(line.radius) } : {}), ...faded, start, end }, [
      node("stroke", { color: style.color, width: style.width, join: "round" }),
    ]);
  });
}

/** A killfeed entry's height on the 1080-wide frame, as the editor places one. */
export const KILL_HEIGHT = 64;
const KILL_GAP = 8;
const KILL_MARGIN = 32;
/** Under the feed's own buttons at the top. */
const KILL_TOP = 200;
/** Captions' size when a post leaves it to the preset. */
const KILL_CAPTION_SIZE = 80;
export const KILL_IN_SECONDS = 0.25;
export const KILL_OUT_SECONDS = 0.3;
/** How long a kill takes to slide up into the place of one that left. */
export const KILL_RISE_SECONDS = 0.15;

/** `y` is where it comes in; each of `rises` moves it up to a new `y` from `at` seconds into the post. */
export type KillBox = Box & { start: number; end: number; rises?: { at: number; y: number }[] };

type Timed = { start: number; end: number };

/**
 * Each kill's row over its life, as the game stacks its feed: a new one joins under the ones still up, and when
 * one above it leaves, it moves up a row. `{ at, row }` from its start, then at each move.
 */
export function stackRows(kills: Timed[]): { at: number; row: number }[][] {
  return kills.map((kill, i) => {
    const above = kills.filter((other, j) => (other.start < kill.start || (other.start === kill.start && j < i)) && other.end > kill.start);
    const rows = [{ at: kill.start, row: above.length }];
    for (const end of above.map((other) => other.end).filter((end) => end < kill.end).sort((a, b) => a - b)) rows.push({ at: end, row: rows.at(-1)!.row - 1 });
    return rows;
  });
}

/** Boxes for kills stacked by `stackRows`, `yOf` placing a row for the kill it's given. */
function stacked(kills: Timed[], yOf: (row: number, kill: number) => number, box: (kill: number) => Omit<Box, "y">): KillBox[] {
  return stackRows(kills).map((rows, i) => {
    const [first, ...moves] = rows;
    return { ...box(i), y: yOf(first!.row, i), start: kills[i]!.start, end: kills[i]!.end, ...(moves.length ? { rises: moves.map((move) => ({ at: move.at, y: yOf(move.row, i) })) } : {}) };
  });
}

/** Where a kill's top is `time` seconds into the post, sliding up as `rises` say. */
export function killYAt(box: KillBox, time: number): number {
  let y = box.y;
  let free = box.start;
  for (const rise of box.rises ?? []) {
    const at = Math.max(free, rise.at);
    free = at + KILL_RISE_SECONDS;
    if (time <= at) break;
    const done = Math.min(1, (time - at) / KILL_RISE_SECONDS);
    if (done < 1) return y + (rise.y - y) * (1 - (1 - done) ** 3);
    y = rise.y;
  }
  return y;
}

/** Just under Valorant's round timer, as shares of the stream's picture: across its middle, below the timer's box. */
const UNDER_TIMER = { x: 0.5, y: 0.085 };

/** The stream's frame a layout is cut from, to find the game's own HUD in it. */
export type KillFrame = { crops: Crops; source: { width: number; height: number }; picture?: Box };

/** Where the round timer's foot lands in the gameplay, on the 1080-wide frame; null when the crop leaves it out. */
function underTimer(game: Slot, frame: KillFrame): { x: number; y: number } | null {
  const crop = frame.crops[game.crop];
  if (!crop) return null;
  const shown = coverRect(crop, game.box.width / game.box.height);
  const picture = frame.picture ?? { x: 0, y: 0, width: 1, height: 1 };
  const x = (picture.x + UNDER_TIMER.x * picture.width) * frame.source.width;
  const y = (picture.y + UNDER_TIMER.y * picture.height) * frame.source.height;
  if (x < shown.x || x > shown.x + shown.width || y < shown.y || y > shown.y + shown.height) return null;
  return { x: game.box.x + ((x - shown.x) * game.box.width) / shown.width, y: game.box.y + ((y - shown.y) * game.box.height) / shown.height };
}

/**
 * Where each kill goes: centred under the round timer, or at the gameplay's top when the crop leaves the timer
 * out, each new one in the highest row free when it comes in. `kills` are in order; their size gives the shape.
 */
export function killfeedBoxes(
  slots: Slot[],
  kills: { width: number; height: number; start: number; end: number }[],
  frame?: KillFrame,
  place?: KillPlace,
): KillBox[] {
  // Grown, the widest kill still fits across the frame.
  const widest = Math.max(1, ...kills.map((kill) => (KILL_HEIGHT * kill.width) / kill.height));
  const size = Math.min(place?.size ?? 1, Math.max(1, LAYOUT_WIDTH / widest));
  if (place && place.x !== null && place.y !== null) return placedBoxes(place.x, place.y, kills, Math.round(KILL_HEIGHT * size));
  const area = feedArea(slots);
  if (area) return feedBoxes(area, kills, size);
  const killHeight = Math.round(KILL_HEIGHT * size);
  const slot = slots.find((entry) => entry.crop === "gameplay" && !entry.blur);
  const game = slot?.box ?? { x: 0, y: 0, width: LAYOUT_WIDTH, height: LAYOUT_HEIGHT };
  const timer = slot && frame ? underTimer(slot, frame) : null;
  const middle = timer?.x ?? game.x + game.width / 2;
  const first = Math.max(KILL_TOP, timer ? Math.round(timer.y) : game.y + KILL_MARGIN);
  // A facecam lying on the gameplay keeps its face clear.
  const reach = (killHeight * widest) / KILL_HEIGHT / 2;
  const cams = slots.filter(({ crop, box }) => (crop === "facecam" || crop === "facecam2") && box.y < first + killHeight && box.y + box.height > first && box.x < middle + reach && box.x + box.width > middle - reach);
  const foot = Math.max(0, ...cams.map(({ box }) => box.y + box.height));
  const top = foot && foot < game.y + game.height / 2 ? foot + KILL_MARGIN : first;
  const step = killHeight + KILL_GAP;
  const rowY = (row: number) => top + row * step;
  return stacked(kills, (row) => Math.round(rowY(row)), (i) => {
    const width = Math.round((killHeight * kills[i]!.width) / kills[i]!.height);
    const x = Math.min(LAYOUT_WIDTH - KILL_MARGIN - width, Math.max(KILL_MARGIN, middle - width / 2));
    return { x: Math.round(x), width, height: killHeight };
  });
}

/** How long the hook shows: as set, but gone as the first kill placed by itself lands on it, so the feed keeps its spot. */
export function hookSecondsBeside(slots: Slot[], hook: PostHook, boxes: KillBox[], place?: KillPlace): number {
  if (place && place.x !== null && place.y !== null) return hook.seconds;
  const top = hookMiddle(slots, hook) - hookHalf(hook);
  const foot = hookBottom(slots, hook);
  const over = (y: number, box: KillBox) => top < y + box.height && foot > y;
  const lands = boxes.flatMap((box) => [...(over(box.y, box) ? [box.start] : []), ...(box.rises ?? []).filter((rise) => over(rise.y, box)).map((rise) => rise.at)]);
  return Math.max(0, Math.min(hook.seconds, ...lands));
}

/**
 * Where captions placed by Auto go so the kills never cover them: unchanged when no kill reaches them, under the
 * deepest kill when the feed starts above them, else over its top. `middle` and `size` (half their height) in layout px, as is
 * `over`, what they take above their middle with a name tag on top.
 */
export function captionsClearOfKills(middle: number, size: number, boxes: Box[], over = size): number {
  if (!boxes.some((box) => box.y < middle + size + KILL_GAP && box.y + box.height > middle - over - KILL_GAP)) return middle;
  const top = Math.min(...boxes.map((box) => box.y));
  if (top < middle) return Math.round(Math.min(SAFE_BOTTOM - size, Math.max(...boxes.map((box) => box.y + box.height)) + KILL_MARGIN + over));
  return Math.round(top - KILL_MARGIN - size);
}

/** Most a kill grows to in a layout's own killfeed, and how much of the width it may take. */
const FEED_KILL_HEIGHT = 80;
const FEED_KILL_WIDTH = 0.8;

/** In a layout's own killfeed: centred, stacked down from its top, as big as the most kills shown at once allow. */
function feedBoxes(area: Box, kills: { width: number; height: number; start: number; end: number }[], size: number): KillBox[] {
  const top = Math.max(area.y, KILL_TOP);
  const room = area.y + area.height - top;
  const count = Math.max(1, ...stackRows(kills).map(([first]) => first!.row + 1));
  const height = Math.min(Math.round(FEED_KILL_HEIGHT * size), Math.floor((room - (count - 1) * KILL_GAP) / count));
  const shown = kills.map((kill) => Math.min(height, (area.width * FEED_KILL_WIDTH * kill.height) / kill.width));
  return stacked(
    kills,
    (row, i) => Math.round(top + row * (height + KILL_GAP) + (height - shown[i]!) / 2),
    (i) => {
      const width = Math.round((shown[i]! * kills[i]!.width) / kills[i]!.height);
      return { x: Math.round(area.x + (area.width - width) / 2), width, height: Math.round(shown[i]!) };
    },
  );
}

/** Where the person put the killfeed: the middle of its top as shares of the frame (null where it goes by itself), and its size against the usual. */
export type KillPlace = { x: number | null; y: number | null; size: number };

/** Stacked down from (x, y) as the game stacks them, every one whole on the frame. */
function placedBoxes(x: number, y: number, kills: { width: number; height: number; start: number; end: number }[], height: number): KillBox[] {
  return stacked(
    kills,
    (row) => Math.round(Math.min(LAYOUT_HEIGHT - height, Math.max(0, y * LAYOUT_HEIGHT + row * (height + KILL_GAP)))),
    (i) => {
      const width = Math.round((height * kills[i]!.width) / kills[i]!.height);
      return { x: Math.round(Math.min(LAYOUT_WIDTH - width, Math.max(0, x * LAYOUT_WIDTH - width / 2))), width, height };
    },
  );
}

/** Half the hook's height at two lines, its box included. */
export function hookHalf(hook: PostHook): number {
  const look = getTextLook(hook.look) ?? getTextLook("hook")!;
  const size = (hook.size ?? HOOK_SIZE) * look.size;
  return (look.leading ?? 1.05) * 1.2 * size + (look.box ? 0.16 * size : 0);
}

/** How far down the hook's words reach, at two lines. */
function hookBottom(slots: Slot[], hook: PostHook): number {
  return hookMiddle(slots, hook) + hookHalf(hook);
}

/** Under the feeds' own buttons up top, over their caption and buttons at the foot. */
/** Under the feeds' own buttons at the top: the hook, captions and Clip Studio's words never start above it. */
export const SAFE_TOP = 200;
const SAFE_BOTTOM = 1500;
const HOOK_GAP = 56;
const KEEP_CLEAR = new Set(["facecam", "facecam2", "ui", "hud"]);

/** Faces, the game's UI, its HUD and the killfeed's band: words never go over them. */
const keepClear = (slots: Slot[]): Box[] => {
  const boxes = slots.filter((slot) => !slot.blur && KEEP_CLEAR.has(slot.crop)).map((slot) => slot.box);
  const feed = feedArea(slots);
  return feed ? [...boxes, feed] : boxes;
};

const covers = (top: number, bottom: number, box: Box) => top < box.y + box.height && bottom > box.y && box.x < LAYOUT_WIDTH - 70 && box.x + box.width > 70;

/**
 * Where the hook's middle goes, in px: where it was put, else its spot up top, else the nearest spot
 * above or below what it would cover, so it never sits on a face or the game's UI.
 */
export function hookMiddle(slots: Slot[], hook: PostHook): number {
  if (hook.y !== undefined) return hook.y * LAYOUT_HEIGHT;
  const half = hookHalf(hook);
  const zones = keepClear(slots);
  const clear = (middle: number) => middle - half >= SAFE_TOP && middle + half <= SAFE_BOTTOM && !zones.some((box) => covers(middle - half, middle + half, box));
  // A drop lands in the middle of the frame; the rest sit up top.
  const preferred = hook.motion === "drop" ? LAYOUT_HEIGHT / 2 : HOOK_Y * LAYOUT_HEIGHT;
  if (clear(preferred)) return preferred;
  const spots = zones.flatMap((box) => [box.y - HOOK_GAP - half, box.y + box.height + HOOK_GAP + half]).filter(clear);
  return Math.round(spots.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred))[0] ?? preferred);
}

/** The hook's middle as a share of the frame's height. */
export function hookPlace(slots: Slot[], hook: PostHook): number {
  return hookMiddle(slots, hook) / LAYOUT_HEIGHT;
}

/** As the editor places a kill: the picture and its shine, its way in and out, then the vibrate riding on them. */
export function killNode(kill: PostKill, box: KillBox, n: number, motion: PostKillMotion): PostNode {
  return node(
    "rect",
    { name: `${t("Killfeed")} ${n}`, keepAspectRatio: true, x: box.x, y: box.y, width: box.width, height: box.height, start: box.start, end: box.end },
    [
      node("imagePaint", { src: kill.src, objectFit: "fill" }),
      ...(motion.shine ? [node("shaderPaint", { wgsl: KILL_SHINE_WGSL })] : []),
      ...(motion.animation === "slide" ? [node("animation", { type: "slideRight", duration: KILL_IN_SECONDS })] : []),
      ...(motion.animation === "fade" ? [node("animation", { type: "fade", duration: KILL_IN_SECONDS })] : []),
      ...(motion.animation !== "none" ? [node("animation", { type: "fade", phase: "out", duration: KILL_OUT_SECONDS })] : []),
      ...(motion.vibrate ? [node("animation", { type: "vibrate", phase: "loop", duration: VIBRATE_SECONDS })] : []),
      ...(box.rises?.length ? [keyNodes("offsetY", riseKeys(box))] : []),
    ],
  );
}

const EASE_OUT_CUBIC = "cubicBezier(0.33,1,0.68,1)";

/** The kill's slides up as offsets from where it came in, on its own clock, eased as `killYAt` eases them. */
function riseKeys(box: KillBox): EffectKey[] {
  const keys: EffectKey[] = [];
  let from = 0;
  let free = 0;
  for (const rise of box.rises ?? []) {
    const at = Math.max(free, Math.round((rise.at - box.start) * 1000) / 1000);
    free = Math.round((at + KILL_RISE_SECONDS) * 1000) / 1000;
    keys.push({ time: at, value: from, easing: EASE_OUT_CUBIC }, { time: free, value: rise.y - box.y });
    from = rise.y - box.y;
  }
  return keys;
}

/** Where the captions' middle goes on a layout, as a share of the frame's height. */
export function captionsPlace(slots: Slot[], hook: PostHook | null = null): number {
  return (captionsAt(slots, hook) ?? LAYOUT_HEIGHT / 2) / LAYOUT_HEIGHT;
}

/** From the hook's foot to the captions' middle: half a two-line caption and a gap. */
const HOOK_CLEARANCE = 150;

/** Where the captions' middle goes: on the seam with a facecam band or between two people, just under a game band, or low on a full frame; clear of the hook and of boxes floating over the game. */
export function captionsAt(slots: Slot[], hook: PostHook | null = null): number | null {
  let at = layoutCaptionsAt(slots);
  if (at === null) return null;
  // Off the seam when the killfeed hangs from it.
  const feed = feedArea(slots);
  if (feed && covers(at - CAPTION_HALF, at + CAPTION_HALF, feed)) at = Math.max(feed.y + feed.height + HOOK_GAP + CAPTION_HALF, Math.round(LAYOUT_HEIGHT * 0.72));
  if (hook) {
    const middle = hookMiddle(slots, hook);
    const half = hookHalf(hook);
    const near = HOOK_CLEARANCE - CAPTION_HALF;
    if (at + CAPTION_HALF + near > middle - half && at - CAPTION_HALF - near < middle + half) at = Math.round(middle + half + HOOK_CLEARANCE);
  }
  // A box floating over the game (a corner cam, the HUD) moves them up above it.
  const floating = slots.filter((slot) => !slot.blur && KEEP_CLEAR.has(slot.crop) && (slot.float || slot.crop === "hud")).map((slot) => slot.box);
  for (const box of floating.sort((a, b) => b.y - a.y)) {
    if (covers(at - CAPTION_HALF, at + CAPTION_HALF, box)) at = Math.round(box.y - HOOK_GAP - CAPTION_HALF);
  }
  return at;
}

/** Half a two-line caption. */
const CAPTION_HALF = 90;

function layoutCaptionsAt(slots: Slot[]): number | null {
  const shown = slots.filter((slot) => !slot.blur);
  const main = shown.find((slot) => slot.crop === "gameplay") ?? shown[0];
  if (!main) return null;
  const { y, width, height } = main.box;
  // A wide video has nothing of an app's over its foot.
  if (width > LAYOUT_WIDTH) return Math.round(LAYOUT_HEIGHT * 0.86);
  if (height >= LAYOUT_HEIGHT - 40) return Math.round(LAYOUT_HEIGHT * 0.72);
  const band = (edge: (box: Box) => number, at: number) => slots.some((slot) => slot.crop.startsWith("facecam") && !slot.float && Math.abs(edge(slot.box) - at) < 2);
  if (band((box) => box.y + box.height, y)) return y;
  if (band((box) => box.y, y + height)) return y + height;
  const under = y + height + 150;
  return under < LAYOUT_HEIGHT - 300 ? under : Math.round(LAYOUT_HEIGHT * 0.72);
}

/** Words on a light box go dark, on a dark one white. */
const inkOn = (box: string) => {
  const n = Number.parseInt(box.replace("#", "").slice(0, 6), 16);
  const lightness = (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lightness > 0.6 ? "#111111" : "#FFFFFF";
};

/** A picked colour paints the words, or on a boxed look the box, its words staying readable. */
export function hookColors(look: TextLook, picked: string | null | undefined): { fill: string; box?: string } {
  const own = typeof look.fill === "string" ? look.fill : look.fill.from;
  if (!look.box) return { fill: picked ?? own };
  return picked ? { fill: inkOn(picked), box: picked } : { fill: own, box: look.box };
}

/** `span`: the share of the box's height the words take, about its middle, for the colours to run over. */
const gradientNode = ({ from, to }: { from: string; to: string }, span: number): PostNode => {
  const edge = Math.round(Math.max(0, (1 - span) / 2) * 100) / 100;
  return node("linearGradientPaint", { rotation: 90 }, [node("colorStop", { offset: edge, color: from }), node("colorStop", { offset: 1 - edge, color: to })]);
};

/** Words in a look, in a box `box` px on the frame, from `start` to `end` seconds into the post. */
function lookText(name: string, text: string, look: TextLook, size: number, fill: string, boxColor: string | undefined, box: Box & { start: number; end: number; align: string }, motion: PostNode[]): PostNode {
  const em = (value: number) => Math.round(value * size);
  return {
    tag: "text",
    props: {
      name,
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.round(box.width),
      height: Math.round(box.height),
      start: box.start,
      end: box.end,
      fontFamily: look.font,
      fontWeight: look.weight,
      ...(look.italic ? { fontStyle: "italic" } : {}),
      fontSize: size,
      ...(look.letterSpacing ? { letterSpacing: em(look.letterSpacing) } : {}),
      ...(look.textCase ? { textCase: look.textCase } : {}),
      textAlign: box.align,
      textBaseline: "middle",
      leading: look.leading ?? 1.05,
      color: fill,
      ...(boxColor ? { box: boxColor } : {}),
    },
    text,
    children: [
      ...(typeof look.fill !== "string" && fill === look.fill.from ? [gradientNode(look.fill, (1.6 * size) / box.height)] : []),
      ...(look.strokes ?? []).map((stroke) => node("stroke", { color: stroke.color, width: em(stroke.width), join: "round" })),
      ...(look.shadows ?? []).map((shadow) =>
        node("shadow", {
          color: shadow.color,
          opacity: shadow.opacity ?? 1,
          blur: em(shadow.blur),
          ...(shadow.x ? { offsetX: em(shadow.x) } : {}),
          ...(shadow.y ? { offsetY: em(shadow.y) } : {}),
        }),
      ),
      ...motion,
    ],
  };
}

/** Where the accent is in the words, as whole words; null once they were changed to go without it, or on a look whose colours it would fight. */
export function hookAccentRange(look: TextLook, { text, accent }: Pick<PostHook, "text" | "accent">): { start: number; end: number } | null {
  if (!accent?.text || look.box || typeof look.fill !== "string") return null;
  const start = text.indexOf(accent.text);
  const end = start + accent.text.length;
  return start < 0 || /\S/.test(text.charAt(start - 1) + text.charAt(end)) ? null : { start, end };
}

/** Every part of the words in a colour of its own. */
export const hookAccents = (look: TextLook, { text, accent, lead }: Pick<PostHook, "text" | "accent" | "lead">): { start: number; end: number; color: string }[] =>
  [lead, accent].flatMap((part) => {
    const range = hookAccentRange(look, { text, accent: part });
    return range ? [{ ...range, color: part!.color }] : [];
  });

/** The hook in its look, its box wide enough for two lines. */
export function hookText(hook: PostHook): PostNode {
  const look = getTextLook(hook.look) ?? getTextLook("hook")!;
  const size = Math.round((hook.size ?? HOOK_SIZE) * look.size);
  const height = Math.round(size * 3.9);
  const middle = (hook.y ?? HOOK_Y) * LAYOUT_HEIGHT;
  const { fill, box } = hookColors(look, hook.fill);
  const placed = { x: 70, y: middle - height / 2, width: LAYOUT_WIDTH - 140, height, start: 0, end: Math.round(hook.seconds * 1000) / 1000, align: "center" };
  return lookText(t("Hook"), hook.text, look, size, fill, box, placed, [...hookAccents(look, hook).map((accent) => node("textRange", accent)), ...hookMotionNodes(hook.motion ?? "pop", hook)]);
}

/** Lines a text breaks into at `width` px, roughly: enough to size its box, never to lay it out. */
function textLines(text: string, size: number, width: number): number {
  const perLine = Math.max(1, Math.floor(width / (size * 0.55)));
  return text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0);
}

/** Text put anywhere, in its look, from its `start`. */
function placedText(text: PostText): PostNode {
  const look = restyledLook(getTextLook(text.look) ?? getTextLook("hook")!, text);
  const size = Math.round(text.size * look.size);
  const width = Math.round(text.width * LAYOUT_WIDTH);
  const height = Math.round(size * (look.leading ?? 1.05) * (textLines(text.text, size, width) + 1));
  const { fill, box } = hookColors(look, text.fill);
  const placed = { x: text.x * LAYOUT_WIDTH - width / 2, y: text.y * LAYOUT_HEIGHT - height / 2, width, height, start: text.start, end: Math.round(text.end * 1000) / 1000, align: text.align };
  const seconds = text.end - text.start;
  const motion =
    text.motion === "none"
      ? []
      : [
          node("animation", { type: text.motion === "words" ? "appearWord" : HOOK_IN[text.motion].type, duration: Math.min(seconds / 2, hookInSeconds(text.motion, text.text, seconds)) }),
          node("animation", { type: "fade", phase: "out", duration: Math.min(seconds / 2, HOOK_OUT_SECONDS) }),
        ];
  const picture = text.picture ? [node("imagePaint", { src: text.picture, objectFit: "cover" })] : [];
  return lookText(t("Text"), text.text, look, size, fill, box, placed, [...picture, ...motion]);
}

/** How the hook, or its picture, comes in and goes. */
function hookMotionNodes(motion: HookMotion, hook: PostHook, picture = false): PostNode[] {
  if (motion === "none") return [];
  if (motion === "drop") {
    return [
      ...Object.entries(dropKeys(hook.seconds)).map(([property, keys]) =>
        node(
          "keyframeTrack",
          { property },
          keys.map((key) => node("keyframe", { time: key.time, value: key.value, ...(key.easing ? { easing: key.easing } : {}) })),
        ),
      ),
      ...(picture ? [node("animation", { type: "pop", duration: IMAGE_POP_SECONDS, delay: HOOK_IMAGE_DELAY })] : []),
    ];
  }
  const comeIn = picture && motion === "words" ? "pop" : motion === "words" ? "appearWord" : HOOK_IN[motion].type;
  return [
    node("animation", { type: comeIn, duration: picture && motion === "words" ? IMAGE_POP_SECONDS : hookInSeconds(motion, hook.text, hook.seconds) }),
    node("animation", { type: "fade", phase: "out", duration: HOOK_OUT_SECONDS }),
  ];
}

/** How a caption's picture comes in, goes, and moves while it's up: runtime animation types, or none. */
export type PictureIn = "none" | "pop" | "bounce" | "fade" | "slideUp" | "slideDown" | "slideLeft" | "slideRight" | "grow" | "spin" | "blur";
export type PictureOut = "none" | "fade" | "pop" | "slideUp" | "slideDown" | "slideLeft" | "slideRight" | "spin" | "blur";
export type PictureLoop = "none" | "float" | "pulse" | "wiggle" | "shake" | "breathe";

/** Where a caption's picture sits (its middle, as shares of the frame; null = above the captions) and how it moves. */
export type PictureMotion = { x: number | null; y: number | null; in: PictureIn; out: PictureOut; loop: PictureLoop };

/**
 * A picture on the post: riding the hook, or up over the captions from `start` to `end`.
 * A caption's picture comes already styled, at its size in px on the 1080-wide frame.
 */
export type PostImage = { src: string; width: number; height: number } & ({ on: "hook" } | ({ on: "captions"; start: number; end: number; moving?: PostMoving; row?: string } & PictureMotion) | PostTag);

/** A GIF, as numbered frames played at `frameRate`, or a video, from its start; `muted` leaves its sound out. */
export type PostMoving = { frameRate?: number; muted?: boolean };

/** The channel tag over the whole post, drawn already; its middle at x and y as shares of the frame, null in the top left. */
export type PostTag = { on: "tag"; x: number | null; y: number | null; in: PictureIn; start?: number; end?: number; out?: PictureOut };

/** Px of each hook picture's longer side on the 1080-wide frame, by how many share the row. */
const HOOK_IMAGE_SIZES = [300, 260, 220];
/** The most pictures a hook carries. */
export const HOOK_PICTURES = HOOK_IMAGE_SIZES.length;
const HOOK_ROW_WIDTH = LAYOUT_WIDTH - 160;
const IMAGE_GAP = 24;
/** A name tag belongs to the words under it: the room round its name goes into the room over theirs. */
const TAG_GAP = -6;
/** Half the height of captions of this size over two lines, which is as tall as they're taken to be where that isn't known. */
export const captionHalf = (size: number): number => Math.max(CAPTION_HALF, Math.round(size * 1.05));
/** From the captions' middle to the top of a name tag over them. */
export const tagRoom = (half: number, height: number): number => half + TAG_GAP + height;
export const IMAGE_POP_SECONDS = 0.35;
export const IMAGE_OUT_SECONDS = 0.25;
/** One cycle of each loop, in seconds. */
export const PICTURE_LOOP_SECONDS: Record<Exclude<PictureLoop, "none">, number> = { float: 2.4, pulse: 1.2, wiggle: 1, shake: 0.6, breathe: 2 };
/** The hook's picture pops a beat after its words. */
export const HOOK_IMAGE_DELAY = 0.08;

function fitImage(image: { width: number; height: number }, most: number) {
  const scale = most / Math.max(image.width, image.height, 1);
  return { width: Math.round(image.width * scale), height: Math.round(image.height * scale) };
}

/** The hook's pictures in one centred row where the hook rests: above its words when there's room, else under them. */
export function hookImageBoxes(slots: Slot[], hook: PostHook, images: { width: number; height: number }[]): Box[] {
  if (!images.length) return [];
  const most = HOOK_IMAGE_SIZES[Math.min(images.length, HOOK_PICTURES) - 1]!;
  let sizes = images.map((image) => fitImage(image, most));
  const wide = sizes.reduce((sum, size) => sum + size.width, 0) + IMAGE_GAP * (images.length - 1);
  if (wide > HOOK_ROW_WIDTH) {
    const shrink = (HOOK_ROW_WIDTH - IMAGE_GAP * (images.length - 1)) / (wide - IMAGE_GAP * (images.length - 1));
    sizes = sizes.map(({ width, height }) => ({ width: Math.round(width * shrink), height: Math.round(height * shrink) }));
  }
  const row = Math.max(...sizes.map((size) => size.height));
  const middle = hookMiddle(slots, hook);
  const half = hookHalf(hook);
  const above = middle - half - IMAGE_GAP - row;
  const top = above >= SAFE_TOP - 80 ? above : middle + half + IMAGE_GAP;
  let x = (LAYOUT_WIDTH - (sizes.reduce((sum, size) => sum + size.width, 0) + IMAGE_GAP * (sizes.length - 1))) / 2;
  return sizes.map(({ width, height }) => {
    const box = { x: Math.round(x), y: Math.round(top + (row - height) / 2), width, height };
    x += width + IMAGE_GAP;
    return box;
  });
}

/**
 * A caption's picture, at its own size: where it was put, else centred just above the captions,
 * under them when they sit high, or mid-frame without captions. A name tag (one with a `row`) sits closer, over captions
 * whose half is `half`.
 */
export function captionImageBox(captionsMiddle: number | null, image: { width: number; height: number; x: number | null; y: number | null; row?: string }, half = CAPTION_HALF): Box {
  const { width, height } = image;
  const at = captionsMiddle ?? LAYOUT_HEIGHT / 2;
  const above = at - (image.row ? tagRoom(half, height) : CAPTION_HALF + IMAGE_GAP + height);
  const top = image.y !== null ? image.y * LAYOUT_HEIGHT - height / 2 : above >= SAFE_TOP ? above : at + (image.row ? half + TAG_GAP : CAPTION_HALF + IMAGE_GAP);
  const left = image.x !== null ? image.x * LAYOUT_WIDTH - width / 2 : (LAYOUT_WIDTH - width) / 2;
  return { x: Math.round(left), y: Math.round(top), width, height };
}

/** Where the channel tag goes, at its drawn size: where it was put, else in the top left. */
export function tagBox(tag: { width: number; height: number; x: number | null; y: number | null }): Box {
  const left = tag.x !== null ? tag.x * LAYOUT_WIDTH - tag.width / 2 : TAG_LEFT;
  const top = (tag.y ?? TAG_Y) * LAYOUT_HEIGHT - tag.height / 2;
  return { x: Math.round(left), y: Math.round(top), width: tag.width, height: tag.height };
}

/** A caption picture's in, out and loop, as the project plays them. */
export function pictureMotionNodes(motion: Pick<PictureMotion, "in" | "out" | "loop">): PostNode[] {
  return [
    ...(motion.in !== "none" ? [node("animation", { type: motion.in, duration: IMAGE_POP_SECONDS })] : []),
    ...(motion.out !== "none" ? [node("animation", { type: motion.out, phase: "out", duration: IMAGE_OUT_SECONDS })] : []),
    ...(motion.loop !== "none" ? [node("animation", { type: motion.loop, phase: "loop", duration: PICTURE_LOOP_SECONDS[motion.loop] })] : []),
  ];
}

export function imageNode(name: string, image: PostImage, box: Box, start: number, end: number, motion: PostNode[]): PostNode {
  return node("rect", { name, keepAspectRatio: true, ...box, start, end }, [node("imagePaint", { src: image.src, objectFit: "contain" }), ...motion]);
}

function movingNode(image: PostImage, moving: PostMoving, box: Box, start: number, end: number, motion: PostNode[]): PostNode {
  return node(
    "video",
    { name: moving.frameRate ? "GIF" : t("Video"), src: image.src, ...box, objectFit: "contain", start, end, ...(moving.frameRate ? { frameRate: moving.frameRate } : {}), ...(moving.muted ? { muted: true } : {}) },
    motion,
  );
}

/** A share of a file's own loudness as the decibels the project plays it at. */
const decibels = (share: number) => Math.round(20 * Math.log10(share) * 10) / 10;

/** The music until the post or the file ends, whichever is first. Fades come baked into the file: exports set volume a frame at a time, behind the sound. */
function musicNodes(music: PostMusic, length: number): PostNode[] {
  const start = Math.round(Math.max(0, music.start ?? 0) * 1000) / 1000;
  const end = Math.round(Math.min(length, start + music.seconds) * 1000) / 1000;
  if (music.volume <= 0 || end <= start) return [];
  return [node("audio", { name: t("Music"), src: music.src, start, end, volume: decibels(music.volume) })];
}

/** The drop's swish as the hook starts, and its whoosh timed to end as the hook leaves. */
export function hookSoundNodes(hook: PostHook, sounds: HookSounds): PostNode[] {
  const share = hook.volume ?? HOOK_SOUND_VOLUME;
  if (share <= 0) return [];
  const volume = decibels(share);
  const leave = Math.max(0, hook.seconds - HOOK_SOUND_SECONDS.out);
  const at = (value: number) => Math.round(value * 1000) / 1000;
  return [
    node("audio", { name: t("Hook sound"), src: sounds.in, start: 0, end: at(HOOK_SOUND_SECONDS.in), volume }),
    node("audio", { name: t("Hook sound"), src: sounds.out, start: at(leave), end: at(leave + HOOK_SOUND_SECONDS.out), volume }),
  ];
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function jsxProp(key: string, value: unknown): string {
  if (!IDENTIFIER.test(key)) throw new Error(`Not a prop name: ${key}`);
  if (value === true) return key;
  if (typeof value === "string") return `${key}=${JSON.stringify(value)}`;
  return `${key}={${JSON.stringify(value)}}`;
}

function jsxNode(entry: PostNode, indent: string): string {
  const props = Object.entries(entry.props).map(([key, value]) => jsxProp(key, value)).join(" ");
  const open = props ? `<${entry.tag} ${props}` : `<${entry.tag}`;
  if (!entry.children.length && entry.text === undefined) return `${indent}${open} />`;
  const words = entry.text === undefined ? [] : [`${indent}  {${JSON.stringify(entry.text)}}`];
  const inner = [...words, ...entry.children.map((child) => jsxNode(child, `${indent}  `))].join("\n");
  return `${indent}${open}>\n${inner}\n${indent}</${entry.tag}>`;
}

export function postSource(scene: PostNode): string {
  return `export default function Project() {
  return (
    <stage background="#161616" camera={${JSON.stringify(POST_CAMERA)}}>
${jsxNode(scene, "      ")}
    </stage>
  );
}
`;
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Stream Clipper's templates: looks saved from a clip, put on others in one click, and the one new clips start with.
// They're the person's, like clip words, and sync with the account; a guest keeps theirs on this device.
// The account copy loads this on every dashboard page, so it stays clear of the editor's runtime.

import { createSignal } from "solid-js";

import { queueAccountSync } from "@/lib/account-sync-bus";
import { ownerOf } from "@/lib/guest";
import { findStreamLayout } from "@/lib/stream-layouts";
import { PICTURE_ANIMATIONS, PICTURE_LOOKS, pictureStyleOf, type PictureStyle } from "@/lib/clip-pictures";
import { TAG_ANIMATIONS, TAG_LOGOS, TAG_LOOKS, type ClipTag } from "@/lib/clip-tag";

import type { KillfeedAnimation } from "@/engine/killfeed";
import type { ChatIn, ClipChatLook } from "@/lib/clip-chat-messages";
import { KILL_SIZE, killPlace, placedKills, type ClipEdit, type ClipLines, type KillNames } from "@/lib/clip-studio";
import type { ChatPlatform } from "@/lib/live-chat";
import type { HookMotion, PictureLoop } from "@/lib/post-builder";
import type { SoundFxId } from "@/lib/sound-fx";
import type { Box, CropId, Crops } from "@/lib/stream-layouts";

/** How a clip looks, without what's that clip's own: words, title, times, where the facecam is. */
export type ClipLook = {
  /** A layout with a facecam, used whenever a clip's facecam is found. Null lets the finder choose. */
  layout: string | null;
  /** Where the layout's other boxes sit (game UI, second camera…), as shares of the source. */
  crops: Crops;
  captions: Omit<ClipEdit["captions"], "off" | "track" | "tracks">;
  hook: Omit<ClipEdit["hook"], "text">;
  /** Where the kills were put and their size, when moved; left out, the clip keeps its own. */
  killfeed: { names: KillNames; animation: KillfeedAnimation; vibrate: boolean; shine: boolean; flash?: boolean; x?: number | null; y?: number | null; size?: number };
  /** Saved before lines were, templates have none: they leave the clip's own. */
  lines?: ClipLines;
  /** The channel tag without its name, which is each clip's own; left out, the clip keeps its own. */
  tag?: Omit<ClipTag, "name">;
  /** How caption pictures look and sit; the pictures are each clip's own. Left out, the clip keeps its own. */
  pictureStyle?: PictureStyle;
  /** How typed chat messages look and sound; the messages are each clip's own. Left out, the clip keeps its own. */
  chatLook?: Partial<ClipChatLook>;
};

export type ClipTemplate = ClipLook & { id: string; name: string; createdAt: string; updatedAt: string };

/** Which template new clips start with: one of the person's, or one of plan.video's. */
type NewClipsRow = { id: typeof NEW_CLIPS; template: string; updatedAt: string };

/** Kept as rows so the account merges them like the rest. */
export type ClipTemplateRow = ClipTemplate | NewClipsRow;

const NEW_CLIPS = "new-clips";
export const MOST_CLIP_TEMPLATES = 24;
export const MOST_TEMPLATE_LETTERS = 40;

export const clipTemplatesKey = (owner: string) => `plan.video.clip-templates.${owner}`;

const usesFacecam = (layout: string) => !!findStreamLayout(layout)?.crops.some((crop) => crop.id === "facecam");

/** The boxes a layout has besides the facecam, which is looked for in every clip. */
function otherCrops(layout: string, crops: Crops): Crops {
  const ids = findStreamLayout(layout)?.crops.map((crop) => crop.id) ?? [];
  const kept: Crops = {};
  for (const id of ids) if (id !== "facecam" && crops[id]) kept[id] = { ...crops[id] };
  return kept;
}

export function lookOf(clip: ClipEdit): ClipLook {
  const layout = usesFacecam(clip.layout) ? clip.layout : null;
  const { off: _off, track: _track, tracks: _tracks, ...captions } = clip.captions;
  const { text: _text, ...hook } = clip.hook;
  // Set by "use on all"; otherwise the latest caption picture's own.
  const pictureStyle = clip.pictureStyle ?? clip.images?.findLast((image) => image.on === "captions" && image.style)?.style;
  return {
    layout,
    crops: layout ? otherCrops(layout, clip.crops) : {},
    captions: { ...captions },
    hook: { ...hook },
    killfeed: {
      names: clip.killfeed?.names ?? "players",
      animation: clip.killfeed?.animation ?? "slide",
      vibrate: !!clip.killfeed?.vibrate,
      shine: !!clip.killfeed?.shine,
      flash: !!clip.killfeed?.flash,
      ...(placedKills(clip) ? killPlace(clip) : {}),
    },
    ...(clip.lines ? { lines: { ...clip.lines } } : {}),
    ...(clip.tag ? { tag: tagLook(clip.tag) } : {}),
    ...(pictureStyle ? { pictureStyle: pictureStyleOf(pictureStyle) } : {}),
    ...(clip.chatLook ? { chatLook: { ...clip.chatLook, ...(clip.chatLook.badges ? { badges: [...clip.chatLook.badges] } : {}) } } : {}),
  };
}

function tagLook(tag: ClipTag): Omit<ClipTag, "name"> {
  const { name: _name, ...look } = tag;
  return { ...look };
}

/**
 * Gives `clip` the look, in place. A hook only shows on clips with a title worth showing. The layout goes
 * only on clips whose facecam was found, unless `anyLayout` (picked for this one clip, where the facecam
 * box can then be dragged into place); clips not looked at yet get it when their facecam is.
 */
export function applyLook(clip: ClipEdit, look: ClipLook, anyLayout = false): ClipEdit {
  const { off, track, tracks } = clip.captions;
  // Looks saved while the track went with them still carry one.
  const { track: _track, tracks: _tracks, ...style } = look.captions as ClipEdit["captions"];
  clip.captions = { ...style, ...(off ? { off } : {}), ...(track !== undefined ? { track } : {}), ...(tracks ? { tracks } : {}) };
  clip.hook = { ...look.hook, text: clip.hook.text, on: look.hook.on && (clip.hook.on || clip.from === "found") };
  clip.killfeed = { on: false, looked: false, kills: [], ...clip.killfeed, ...look.killfeed };
  if (look.lines) clip.lines = { ...look.lines };
  if (look.tag) clip.tag = { ...look.tag, ...(clip.tag?.name !== undefined ? { name: clip.tag.name } : {}) };
  if (look.pictureStyle) {
    clip.pictureStyle = { ...look.pictureStyle };
    for (const image of clip.images ?? []) if (image.on === "captions") image.style = { ...look.pictureStyle };
  }
  if (look.chatLook) clip.chatLook = { ...look.chatLook, ...(look.chatLook.badges ? { badges: [...look.chatLook.badges] } : {}) };
  const facecam = clip.crops.facecam;
  if (look.layout && ((clip.looked && facecam) || anyLayout)) {
    clip.layout = look.layout;
    clip.crops = { ...otherCrops(look.layout, look.crops), ...(facecam ? { facecam: { ...facecam } } : {}) };
  }
  return clip;
}

/** Whether the clip already looks like this. A look that leaves the layout to the finder fits any layout. */
export function hasLook(clip: ClipEdit, look: ClipLook): boolean {
  const mine = lookOf(clip);
  const same = (a: ClipLook) =>
    JSON.stringify([a.captions.on, a.captions.style, a.captions.size, a.captions.color ?? null, a.captions.words, a.captions.y, a.hook.look ?? "hook", a.hook.motion ?? "pop", a.hook.color ?? null, a.hook.size, a.hook.y, a.hook.seconds]);
  const lines = (a: ClipLook) => JSON.stringify(a.lines && (a.lines.on ?? true) && a.lines.width > 0 ? [a.lines.width, a.lines.color, a.lines.opacity ?? 1, a.lines.places ?? "both"] : null);
  const tag = (a: ClipLook) => JSON.stringify(a.tag?.on ? a.tag : null);
  const json = (value: unknown) => JSON.stringify(value ?? null);
  return (
    same(mine) === same(look) &&
    (look.lines === undefined || lines(mine) === lines(look)) &&
    (look.tag === undefined || tag(mine) === tag(look)) &&
    (look.pictureStyle === undefined || json(mine.pictureStyle) === json(look.pictureStyle)) &&
    (look.chatLook === undefined || json(mine.chatLook) === json(look.chatLook)) &&
    (look.layout === null || look.layout === clip.layout)
  );
}

/**
 * The finder's look with the preferred layout put in when it found a facecam. `crops` are where that
 * layout's other boxes go.
 */
export function styledLook<Look extends { layout: string; crops: Crops; picture?: Box }>(look: Look, layout: string | null | undefined, crops: Crops = {}): Omit<Look, "layout"> & { layout: string } {
  const facecam = look.crops.facecam;
  if (!facecam || !layout || !usesFacecam(layout)) return look;
  return { ...look, layout, crops: { ...otherCrops(layout, crops), facecam } };
}

/** The layout and crops to keep when someone looks for the facecam again: theirs if it has one, else the template's. */
export function preferredLayout(clip: ClipEdit, look: ClipLook | undefined): { layout: string | null; crops: Crops } {
  if (usesFacecam(clip.layout)) return { layout: clip.layout, crops: clip.crops };
  return { layout: look?.layout ?? null, crops: look?.crops ?? {} };
}

const CROP_IDS: CropId[] = ["facecam", "facecam2", "gameplay", "ui", "hud"];
const isShare = (value: unknown) => typeof value === "number" && Number.isFinite(value);
const isBox = (value: unknown): value is Box =>
  !!value && typeof value === "object" && ["x", "y", "width", "height"].every((key) => isShare((value as Record<string, unknown>)[key]));
const isText = (value: unknown, most = 40) => typeof value === "string" && value.length <= most;
const isColor = (value: unknown) => value === null || value === undefined || (isText(value, 32) && /^#[0-9a-f]{3,8}$/i.test(value as string));

const isLines = (lines: ClipLines) =>
  !!lines &&
  typeof lines === "object" &&
  isShare(lines.width) &&
  lines.width >= 0 &&
  lines.width <= 40 &&
  isColor(lines.color) &&
  (lines.on === undefined || typeof lines.on === "boolean") &&
  (lines.opacity === undefined || (isShare(lines.opacity) && lines.opacity >= 0 && lines.opacity <= 1)) &&
  (lines.places === undefined || ["both", "between", "around"].includes(lines.places));

const isTag = (tag: Omit<ClipTag, "name">) =>
  !!tag &&
  typeof tag === "object" &&
  typeof tag.on === "boolean" &&
  (tag.logo === undefined || TAG_LOGOS.some((entry) => entry.id === tag.logo)) &&
  TAG_LOOKS.some((entry) => entry.id === tag.look) &&
  isShare(tag.size) &&
  (tag.show === undefined || (!!tag.show && (tag.show.at === "start" || tag.show.at === "end") && isShare(tag.show.seconds) && tag.show.seconds > 0 && tag.show.seconds <= 60)) &&
  (tag.opacity === undefined || (isShare(tag.opacity) && tag.opacity > 0 && tag.opacity <= 1)) &&
  (tag.x === null || isShare(tag.x)) &&
  (tag.y === null || isShare(tag.y)) &&
  TAG_ANIMATIONS.some((entry) => entry.id === tag.animation);

const isPictureStyle = (style: PictureStyle) =>
  !!style &&
  typeof style === "object" &&
  (style.x === null || isShare(style.x)) &&
  (style.y === null || isShare(style.y)) &&
  isShare(style.size) &&
  style.size > 0 &&
  Object.hasOwn(PICTURE_LOOKS, style.look) &&
  Object.hasOwn(PICTURE_ANIMATIONS, style.animation);

// Records so a choice added to or taken from the chat tab fails the type check until it's here too.
const CHAT_PLATFORMS: Record<ChatPlatform, true> = { twitch: true, tiktok: true };
const CHAT_INS: Record<ChatIn, true> = { slide: true, pop: true, bounce: true, fade: true, none: true };
const CHAT_LOOPS: Record<PictureLoop, true> = { none: true, float: true, pulse: true, wiggle: true, shake: true, breathe: true };
const SOUNDS: Record<SoundFxId, true> = {
  whoosh: true,
  swipe: true,
  pop: true,
  bubble: true,
  click: true,
  shutter: true,
  ding: true,
  chime: true,
  notification: true,
  wrong: true,
  impact: true,
  riser: true,
  bassDrop: true,
  glitch: true,
  heartbeat: true,
  crickets: true,
  typing: true,
};

const isChatLook = (look: Partial<ClipChatLook>) =>
  !!look &&
  typeof look === "object" &&
  (look.platform === undefined || Object.hasOwn(CHAT_PLATFORMS, look.platform)) &&
  (look.name === undefined || isText(look.name, 25)) &&
  (look.color === undefined || (typeof look.color === "string" && isColor(look.color))) &&
  (look.badges === undefined || (Array.isArray(look.badges) && look.badges.length <= 12 && look.badges.every((badge) => isText(badge)))) &&
  (look.seconds === undefined || (isShare(look.seconds) && look.seconds > 0 && look.seconds <= 60)) &&
  (look.comeIn === undefined || Object.hasOwn(CHAT_INS, look.comeIn)) &&
  (look.loop === undefined || Object.hasOwn(CHAT_LOOPS, look.loop)) &&
  (look.sound === undefined || look.sound === null || Object.hasOwn(SOUNDS, look.sound)) &&
  (look.volume === undefined || (isShare(look.volume) && look.volume >= 0 && look.volume <= 1));

export function isClipLook(value: unknown): value is ClipLook {
  if (!value || typeof value !== "object") return false;
  const row = value as ClipLook;
  const { captions, hook, killfeed, crops } = row;
  return (
    (row.layout === null || !!findStreamLayout(row.layout)) &&
    !!crops &&
    typeof crops === "object" &&
    Object.entries(crops).every(([id, box]) => CROP_IDS.includes(id as CropId) && isBox(box)) &&
    !!captions &&
    typeof captions.on === "boolean" &&
    isText(captions.style) &&
    isShare(captions.size) &&
    isColor(captions.color) &&
    isShare(captions.words) &&
    (captions.y === null || isShare(captions.y)) &&
    !!hook &&
    typeof hook.on === "boolean" &&
    isShare(hook.seconds) &&
    isShare(hook.size) &&
    (hook.y === null || isShare(hook.y)) &&
    (hook.look === undefined || isText(hook.look)) &&
    isColor(hook.color) &&
    (hook.motion === undefined || (["drop", "pop", "slide", "words", "fade"] satisfies HookMotion[]).includes(hook.motion)) &&
    (hook.sounds === undefined || typeof hook.sounds === "boolean") &&
    (hook.volume === undefined || (isShare(hook.volume) && hook.volume >= 0 && hook.volume <= 1)) &&
    !!killfeed &&
    (killfeed.names === "players" || killfeed.names === "agents") &&
    (["none", "slide", "fade"] satisfies KillfeedAnimation[]).includes(killfeed.animation) &&
    typeof killfeed.vibrate === "boolean" &&
    typeof killfeed.shine === "boolean" &&
    (killfeed.flash === undefined || typeof killfeed.flash === "boolean") &&
    (killfeed.x === undefined || killfeed.x === null || (isShare(killfeed.x) && killfeed.x >= 0 && killfeed.x <= 1)) &&
    (killfeed.y === undefined || killfeed.y === null || (isShare(killfeed.y) && killfeed.y >= 0 && killfeed.y <= 1)) &&
    (killfeed.size === undefined || (isShare(killfeed.size) && killfeed.size >= KILL_SIZE.min && killfeed.size <= KILL_SIZE.max)) &&
    (row.lines === undefined || isLines(row.lines)) &&
    (row.tag === undefined || isTag(row.tag)) &&
    (row.pictureStyle === undefined || isPictureStyle(row.pictureStyle)) &&
    (row.chatLook === undefined || isChatLook(row.chatLook))
  );
}

export function isClipTemplateRow(value: unknown): value is ClipTemplateRow {
  if (!value || typeof value !== "object") return false;
  const row = value as ClipTemplateRow;
  if (typeof row.id !== "string" || !row.id || typeof row.updatedAt !== "string") return false;
  if (row.id === NEW_CLIPS) return isText((row as NewClipsRow).template, 80);
  const template = row as ClipTemplate;
  return isText(template.name, MOST_TEMPLATE_LETTERS) && !!template.name.trim() && typeof template.createdAt === "string" && isClipLook(template);
}

const [rows, setRows] = createSignal<ClipTemplateRow[]>([]);
let loadedKey: string | undefined;

const isTemplate = (row: ClipTemplateRow): row is ClipTemplate => row.id !== NEW_CLIPS;

/** Oldest first, so a new one lands at the end. */
export const myClipTemplates = (): ClipTemplate[] =>
  rows()
    .filter(isTemplate)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

/** The id of the template new clips start with, when one was picked. */
export const newClipsTemplate = (): string | undefined => rows().find((row): row is NewClipsRow => row.id === NEW_CLIPS)?.template;

/** Signed in, or a guest with a store. */
export const canSaveClipTemplates = () => loadedKey !== undefined;

/** `loadClipTemplates` does nothing when this person's are already loaded. */
export function reloadClipTemplates(userId: string | undefined) {
  loadedKey = undefined;
  loadClipTemplates(userId);
}

export function loadClipTemplates(userId: string | undefined) {
  const owner = ownerOf(userId);
  if (!owner) {
    loadedKey = undefined;
    setRows([]);
    return;
  }
  const key = clipTemplatesKey(owner);
  if (loadedKey === key) return;
  loadedKey = key;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    setRows(Array.isArray(parsed) ? parsed.filter(isClipTemplateRow) : []);
  } catch {
    setRows([]);
  }
}

function write(update: (current: ClipTemplateRow[]) => ClipTemplateRow[]) {
  if (!loadedKey) return;
  setRows(update);
  try {
    localStorage.setItem(loadedKey, JSON.stringify(rows()));
  } catch {
    // Storage full or blocked: the change holds until the page reloads.
    return;
  }
  queueAccountSync();
}

const cleanName = (name: string) => name.trim().replace(/\s+/g, " ").slice(0, MOST_TEMPLATE_LETTERS);

/** Undefined when the name is empty, there are too many, or nothing is loaded to save it to. */
export function saveClipTemplate(name: string, clip: ClipEdit): ClipTemplate | undefined {
  const clean = cleanName(name);
  if (!loadedKey || !clean || myClipTemplates().length >= MOST_CLIP_TEMPLATES) return;
  const now = new Date().toISOString();
  const template: ClipTemplate = { id: crypto.randomUUID(), name: clean, ...structuredClone(lookOf(clip)), createdAt: now, updatedAt: now };
  write((current) => [...current, template]);
  return template;
}

/** Saves the clip's look over the template's, keeping its name. */
export function updateClipTemplate(id: string, clip: ClipEdit) {
  const look = structuredClone(lookOf(clip));
  write((current) => current.map((row) => (row.id === id && isTemplate(row) ? { ...row, ...look, updatedAt: new Date().toISOString() } : row)));
}

/** False when the name is empty, which keeps the old one. */
export function renameClipTemplate(id: string, name: string): boolean {
  const clean = cleanName(name);
  if (!clean) return false;
  write((current) => current.map((row) => (row.id === id && isTemplate(row) && row.name !== clean ? { ...row, name: clean, updatedAt: new Date().toISOString() } : row)));
  return true;
}

/** Deleting the one new clips start with sends them back to plan.video's. Returns what it took away, for undo. */
export function deleteClipTemplate(id: string): ClipTemplateRow[] {
  const gone = rows().filter((row) => row.id === id || (row.id === NEW_CLIPS && (row as NewClipsRow).template === id));
  write((current) => current.filter((row) => !gone.includes(row)));
  return gone;
}

export function restoreClipTemplateRows(gone: ClipTemplateRow[]) {
  const ids = new Set(gone.map((row) => row.id));
  write((current) => [...current.filter((row) => !ids.has(row.id)), ...gone.filter(isClipTemplateRow)]);
}

/** Undefined goes back to plan.video's own. */
export function startNewClipsWith(template: string | undefined) {
  write((current) => [
    ...current.filter((row) => row.id !== NEW_CLIPS),
    ...(template ? [{ id: NEW_CLIPS, template, updatedAt: new Date().toISOString() } satisfies NewClipsRow] : []),
  ]);
}

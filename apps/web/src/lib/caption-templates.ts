/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { SUBTLE_STYLE_NAMES } from "@plan.video/runtime";

import { msg } from "@/lib/i18n";

import type { CaptionPreset, TextLookName, WrittenLook } from "@plan.video/jsx";
import type { Entity } from "koota";
import type { DocumentEditor } from "@/engine/editor";

/** A look worn over a motion, as `<Captions look preset colors>`; `colors` fills the motion's slots. A style that draws itself has no look. */
export type CaptionTemplate = {
  look?: TextLookName | WrittenLook;
  preset: CaptionPreset;
  colors?: string[];
};

type CaptionKind = "professional" | "gaming" | "funny";
export type CaptionFilter = CaptionKind | "all" | "popular";

export const CAPTION_FILTERS: { id: CaptionFilter; label: string }[] = [
  { id: "all", label: msg("All") },
  { id: "popular", label: msg("Popular") },
  { id: "professional", label: msg("Professional") },
  { id: "gaming", label: msg("Gaming") },
  { id: "funny", label: msg("Funny") },
];

type CaptionTile = CaptionTemplate & { kind: CaptionKind };

/** What new captions wear until someone picks or saves a style. */
export const DEFAULT_CAPTION_TEMPLATE: CaptionTile = { preset: "violet", kind: "gaming" };

const LOOKS: CaptionTile[] = [
  { look: "commentary", preset: "classic", kind: "professional" },
  { look: "streamer", preset: "classic", kind: "gaming" },
  { look: "yellow-caps", preset: "classic", kind: "gaming" },
  { look: "commentary", preset: "spotlight", colors: ["#FFE14D"], kind: "professional" },
  { look: "plain", preset: "box", colors: ["#000000"], kind: "professional" },
  { look: "hook", preset: "pop", kind: "gaming" },
  { look: "commentary", preset: "deep", kind: "professional" },
  { look: "commentary", preset: "box", colors: ["#FF2D87"], kind: "gaming" },
  { look: "cinema", preset: "box", colors: ["#7C3AED"], kind: "gaming" },
  { look: "punch", preset: "rise", kind: "gaming" },
  { look: "commentary", preset: "marker", colors: ["#D946EF"], kind: "gaming" },
  { look: "yellow", preset: "pop", kind: "gaming" },
  { look: "neon", preset: "focus", kind: "gaming" },
  { look: "comic", preset: "classic", kind: "funny" },
  { look: "sticker", preset: "rise", kind: "funny" },
  { look: "gold", preset: "deep", kind: "gaming" },
  { look: "handwritten", preset: "focus", kind: "funny" },
  { look: "bubblegum", preset: "rise", kind: "funny" },
];

/** The styles that draw themselves, in the tab's order. One left out here shows as professional, last. */
const DRAWN: [CaptionKind, CaptionPreset[]][] = [
  ["professional", ["keynote", "interview", "documentary", "lower", "money", "luxe", "poster", "underline"]],
  ["gaming", ["arcade", "dialogue", "boss", "victory", "glitch", "hud", "combo", "health", "achievement"]],
  ["gaming", ["chat", "live", "alert", "train", "neonsign", "voice"]],
  ["funny", ["meme", "jelly", "wobbly", "ransom", "burst", "bubble", "rage"]],
  ["gaming", ["hype", "impact", "punch", "terminal"]],
  ["funny", ["hop", "stack", "sticker"]],
];
/** The rest of the looks, plain: titles wear them too, so no tab has one the others miss. */
const MORE_LOOKS: [CaptionKind, TextLookName[]][] = [
  ["professional", ["italic", "headline", "social", "modern", "wide", "editorial", "story", "magazine", "elegant", "note", "trailer", "documentary", "poster", "cinema", "block", "heavy", "plain", "soft", "chrome", "ink"]],
  ["professional", ["white-box", "black-box", "blue-box", "news-box", "cream-box", "typewriter-box"]],
  ["gaming", ["sport", "yellow-poster", "red-box", "yellow-box", "green-box", "glow", "teal", "fire", "alert", "slime", "magenta", "lime", "retro"]],
  ["funny", ["pink-box", "cute"]],
  ["gaming", ["synthwave", "letterpress", "scorcher", "goo", "splash", "electric", "fizz", "fuzzy", "after-hours", "blue-note", "metal", "static", "spooky", "tabloid"]],
  ["funny", ["doodle", "rough-draft", "puffy", "heartbeat", "roller", "cupid", "bloom", "bubble", "squish", "dance-floor"]],
  ["professional", ["slow-morning", "bronze", "stardust", "memo", "invitation", "scholar", "royal", "serious"]],
];
const PLACED = new Set([DEFAULT_CAPTION_TEMPLATE.preset, ...DRAWN.flatMap(([, presets]) => presets)]);

/** Each look + motion pair appears once, which is how a caption finds its tile. */
export const CAPTION_TEMPLATES: CaptionTile[] = [
  DEFAULT_CAPTION_TEMPLATE,
  ...LOOKS,
  ...DRAWN.flatMap(([kind, presets]) => presets.map((preset): CaptionTile => ({ preset, kind }))),
  ...SUBTLE_STYLE_NAMES.filter((name) => !PLACED.has(name)).map((preset): CaptionTile => ({ preset, kind: "professional" })),
  ...MORE_LOOKS.flatMap(([kind, looks]) => looks.map((look): CaptionTile => ({ look, preset: "classic", kind }))),
];

export function captionTemplateOf(look: string | undefined, preset: string): CaptionTemplate | null {
  return CAPTION_TEMPLATES.find((template) => template.look === look && template.preset === preset) ?? null;
}

/** Picked by hand: the looks short videos wear most. Each is under its own kind too. */
const POPULAR: [look: TextLookName | undefined, preset: CaptionPreset][] = [
  [undefined, "violet"],
  ["commentary", "spotlight"],
  ["hook", "pop"],
  ["commentary", "box"],
  ["yellow-caps", "classic"],
  ["plain", "box"],
  ["commentary", "classic"],
  ["comic", "classic"],
  ["neon", "focus"],
  [undefined, "impact"],
  [undefined, "underline"],
  [undefined, "meme"],
  ["commentary", "marker"],
];

export function captionTemplatesFor(filter: CaptionFilter): CaptionTemplate[] {
  if (filter === "all") return CAPTION_TEMPLATES;
  if (filter === "popular") return POPULAR.flatMap(([look, preset]) => captionTemplateOf(look, preset) ?? []);
  return CAPTION_TEMPLATES.filter((template) => template.kind === filter);
}

/** In one task, so one undo step. */
export function wearCaptionTemplate(editor: DocumentEditor, captions: Entity, template: CaptionTemplate): void {
  editor.editProperty(captions, "look", template.look ?? false);
  editor.editProperty(captions, "preset", template.preset === "classic" ? false : template.preset);
  editor.editProperty(captions, "colors", template.colors ?? false);
}

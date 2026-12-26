/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { CAPTION_PRESETS } from "@plan.video/reconciler";

import { msg } from "@/lib/i18n";

import type { CaptionPreset as CaptionPresetName } from "@plan.video/jsx";
import type { CaptionType } from "@plan.video/runtime";

// In the order the preset's decoder reads `colors`; the runtime constants are the source of truth for `defaultColor`.
export type CaptionColorSlot = {
  label: string;
  defaultColor: number;
};

export type CaptionPresetOption = {
  name: CaptionPresetName;
  label: string;
  slots: CaptionColorSlot[];
};

/** In the style grid's order: the first six show before "All styles". */
export const CAPTION_PRESET_OPTIONS: CaptionPresetOption[] = [
  { name: "classic", label: msg("Classic"), slots: [] },
  {
    name: "spotlight",
    label: msg("Spotlight"),
    slots: [{ label: msg("Highlight"), defaultColor: 0x24D5FF }],
  },
  {
    name: "pop",
    label: msg("Pop"),
    slots: [{ label: msg("Fill"), defaultColor: 0xFFCC00 }],
  },
  { name: "box", label: msg("Box"), slots: [{ label: msg("Box"), defaultColor: 0xFFD60A }] },
  { name: "deep", label: msg("Deep"), slots: [{ label: msg("Highlight"), defaultColor: 0xFFFFFF }] },
  { name: "marker", label: msg("Highlighter"), slots: [{ label: msg("Highlighter"), defaultColor: 0x4ADE80 }] },
  { name: "rise", label: msg("Rise"), slots: [] },
  { name: "focus", label: msg("Focus"), slots: [] },
  { name: "cascade", label: msg("Cascade"), slots: [] },
  { name: "whisper", label: msg("Whisper"), slots: [] },
  { name: "paper", label: msg("Paper"), slots: [] },
  {
    name: "guinea",
    label: msg("Guinea"),
    slots: [
      { label: msg("Color 1"), defaultColor: 0xF55353 },
      { label: msg("Color 2"), defaultColor: 0xFEB139 },
      { label: msg("Color 3"), defaultColor: 0xF6F54D },
    ],
  },
  { name: "stark", label: msg("Stark"), slots: [] },
  // Subtle's styles: each brings its own face, colours and motion.
  { name: "accent", label: msg({ message: "Accent", context: "caption style" }), slots: [] },
  { name: "block", label: msg({ message: "Block", context: "caption style" }), slots: [] },
  { name: "bottom", label: msg({ message: "Big caps", context: "caption style" }), slots: [] },
  { name: "cards", label: msg({ message: "Cards", context: "caption style" }), slots: [] },
  { name: "chip", label: msg({ message: "Chip", context: "caption style" }), slots: [] },
  { name: "cinema", label: msg({ message: "Arthouse", context: "caption style" }), slots: [] },
  { name: "duo", label: msg({ message: "Duo", context: "caption style" }), slots: [] },
  { name: "editorial", label: msg({ message: "Editorial", context: "caption style" }), slots: [] },
  { name: "flip", label: msg({ message: "Flap", context: "caption style" }), slots: [] },
  { name: "glass", label: msg({ message: "Glass", context: "caption style" }), slots: [] },
  { name: "glide", label: msg({ message: "Glide", context: "caption style" }), slots: [] },
  { name: "haiku", label: msg({ message: "Haiku", context: "caption style" }), slots: [] },
  { name: "hop", label: msg({ message: "Hop", context: "caption style" }), slots: [] },
  { name: "hype", label: msg({ message: "Hype", context: "caption style" }), slots: [] },
  { name: "impact", label: msg({ message: "Impact", context: "caption style" }), slots: [] },
  { name: "karaoke", label: msg({ message: "Karaoke", context: "caption style" }), slots: [] },
  { name: "magazine", label: msg({ message: "Magazine", context: "caption style" }), slots: [] },
  { name: "newsroom", label: msg({ message: "Newsroom", context: "caption style" }), slots: [] },
  { name: "punch", label: msg({ message: "Swell", context: "caption style" }), slots: [] },
  { name: "quiet", label: msg({ message: "Quiet", context: "caption style" }), slots: [] },
  { name: "serif", label: msg({ message: "Serif", context: "caption style" }), slots: [] },
  { name: "shine", label: msg({ message: "Gleam", context: "caption style" }), slots: [] },
  { name: "stack", label: msg({ message: "Stack", context: "caption style" }), slots: [] },
  { name: "sticker", label: msg({ message: "Bubbles", context: "caption style" }), slots: [] },
  { name: "terminal", label: msg({ message: "Terminal", context: "caption style" }), slots: [] },
  { name: "ticket", label: msg({ message: "Ticket", context: "caption style" }), slots: [] },
  { name: "title", label: msg({ message: "Title", context: "caption style" }), slots: [] },
  { name: "wipe", label: msg({ message: "Wipe", context: "caption style" }), slots: [] },
  // plan.video's own, drawn the same way.
  { name: "keynote", label: msg({ message: "Keynote", context: "caption style" }), slots: [] },
  { name: "interview", label: msg({ message: "Interview", context: "caption style" }), slots: [] },
  { name: "documentary", label: msg({ message: "Documentary", context: "caption style" }), slots: [] },
  { name: "lower", label: msg({ message: "Lower third", context: "caption style" }), slots: [] },
  { name: "money", label: msg({ message: "Money", context: "caption style" }), slots: [] },
  { name: "luxe", label: msg({ message: "Luxe", context: "caption style" }), slots: [] },
  { name: "poster", label: msg({ message: "Poster", context: "caption style" }), slots: [] },
  { name: "underline", label: msg({ message: "Underline", context: "caption style" }), slots: [] },
  { name: "arcade", label: msg({ message: "Arcade", context: "caption style" }), slots: [] },
  { name: "dialogue", label: msg({ message: "Dialogue box", context: "caption style" }), slots: [] },
  { name: "boss", label: msg({ message: "Boss fight", context: "caption style" }), slots: [] },
  { name: "victory", label: msg({ message: "Victory", context: "caption style" }), slots: [] },
  { name: "glitch", label: msg({ message: "Glitch", context: "caption style" }), slots: [] },
  { name: "hud", label: msg({ message: "HUD", context: "caption style" }), slots: [] },
  { name: "combo", label: msg({ message: "Combo", context: "caption style" }), slots: [] },
  { name: "health", label: msg({ message: "Health bar", context: "caption style" }), slots: [] },
  { name: "achievement", label: msg({ message: "Achievement", context: "caption style" }), slots: [] },
  { name: "chat", label: msg({ message: "Stream chat", context: "caption style" }), slots: [] },
  { name: "live", label: msg({ message: "Live", context: "caption style" }), slots: [] },
  { name: "alert", label: msg({ message: "Stream alert", context: "caption style" }), slots: [] },
  { name: "train", label: msg({ message: "Hype train", context: "caption style" }), slots: [] },
  { name: "neonsign", label: msg({ message: "Neon sign", context: "caption style" }), slots: [] },
  { name: "voice", label: msg({ message: "Voice chat", context: "caption style" }), slots: [] },
  { name: "meme", label: msg({ message: "Meme", context: "caption style" }), slots: [] },
  { name: "jelly", label: msg({ message: "Jelly", context: "caption style" }), slots: [] },
  { name: "wobbly", label: msg({ message: "Wobbly", context: "caption style" }), slots: [] },
  { name: "ransom", label: msg({ message: "Ransom note", context: "caption style" }), slots: [] },
  { name: "burst", label: msg({ message: "Comic burst", context: "caption style" }), slots: [] },
  { name: "bubble", label: msg({ message: "Speech bubble", context: "caption style" }), slots: [] },
  { name: "rage", label: msg({ message: "Rage", context: "caption style" }), slots: [] },
  { name: "violet", label: msg({ message: "Violet", context: "caption style" }), slots: [] },
];

// The rest are older self-styled presets, still drawn for the captions that have them, and the styles that draw themselves.
export const CAPTION_MOTIONS: CaptionPresetOption[] = CAPTION_PRESET_OPTIONS.slice(0, 8);

export const DEFAULT_CAPTION_PRESET: CaptionPresetOption = CAPTION_PRESET_OPTIONS[0]!;

const BY_TYPE = new Map<CaptionType, CaptionPresetOption>(
  CAPTION_PRESET_OPTIONS.map((option) => [CAPTION_PRESETS[option.name]!, option]),
);

// Identity matters: the select compares against the options it was given, so this returns the option itself, not a copy.
export function captionPresetOption(type: CaptionType | undefined): CaptionPresetOption {
  return (type === undefined ? undefined : BY_TYPE.get(type)) ?? DEFAULT_CAPTION_PRESET;
}

/** Unless told otherwise, these show one word at a time, which flickers; new captions show a few. */
const ONE_WORD_MOTIONS = new Set<string>(["classic", "pop", "stark"]);
export const NEW_CAPTION_WORDS = 3;

/** The `words` new captions with this preset get; Subtle styles and line motions keep their own grouping. */
export const newCaptionWords = (preset: string | undefined): number | undefined =>
  ONE_WORD_MOTIONS.has(preset ?? DEFAULT_CAPTION_PRESET.name) ? NEW_CAPTION_WORDS : undefined;

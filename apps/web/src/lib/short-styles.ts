/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Auto-edit's finished styles: everything that gives a video its look, picked to go together.

import { SHORT_PARTS, USUAL_PARTS, type ShortPart, type ShortParts } from "@/lib/clip-short";
import { editorCaptionStyle } from "@/lib/clip-studio";
import { msg } from "@/lib/i18n";
import { isSiteSound } from "@/lib/sound-fx";

import type { CaptionTemplate } from "@/lib/caption-templates";
import type { StylePicks } from "@/lib/short-choice";

export type ShortStyle = { id: string; label: string; picks: StylePicks; off?: readonly ShortPart[] };

const captions = (preset: CaptionTemplate["preset"], look?: CaptionTemplate["look"]) => editorCaptionStyle({ preset, ...(look ? { look } : {}) });

export const SHORT_STYLES: readonly ShortStyle[] = [
  // As new clips start.
  { id: "classic", label: msg("Classic"), picks: {} },
  { id: "pink", label: msg("Pink"), picks: { captions: captions("box", "commentary"), title: "heavy", titleColor: "#FF2D87", titleMotion: "pop", opening: "cleanPunch" } },
  // As @hiroaims' clips wear them: one word at a time, and none of them move.
  { id: "yellow", label: msg("Yellow"), picks: { captions: captions("classic", "yellow-caps"), words: 1, title: "yellow-caps", titleSize: "small", titleMotion: "snap", opening: "cleanPunch" }, off: ["shake"] },
  { id: "simple", label: msg("Simple"), picks: { captions: captions("classic", "commentary"), title: "commentary", titleColor: "#FFFFFF", titleMotion: "fade", opening: "silentPunch", hit: "glow" }, off: ["shake"] },
  { id: "handwritten", label: msg("Handwritten"), picks: { captions: captions("focus", "handwritten"), title: "note", titleColor: "#FFE14D", titleMotion: "fade", opening: "silentPunch", hit: "glow" } },
  { id: "comic", label: msg("Comic"), picks: { captions: captions("classic", "comic"), title: "comic", titleMotion: "pop", opening: "cleanPunch" } },
  { id: "neon", label: msg("Neon"), picks: { captions: captions("focus", "neon"), title: "neon", titleColor: "#FFFFFF", titleMotion: "fade", opening: "swoosh", hit: "glow" } },
  { id: "movie", label: msg("Movie"), picks: { captions: captions("documentary"), title: "trailer", titleColor: "#FFFFFF", titleMotion: "fade", opening: "pushIn", grade: "film" }, off: ["shake", "zoom"] },
  { id: "meme", label: msg("Meme"), picks: { captions: captions("meme"), title: "white-box", titleMotion: "pop", opening: "flash", killSound: isSiteSound("boom") ? "boom" : "impact" } },
];

/** What a person wants whatever the style is. */
const THEIRS: readonly (keyof StylePicks)[] = ["pace", "killNames", "tag"];
const THEIR_PARTS: readonly ShortPart[] = ["layout", "cuts", "teammates"];

export type Choice = { picks: StylePicks; parts: ShortParts };

/** The choices with a style's in place of all that makes a look. */
export function inStyle({ picks, off = [] }: Pick<ShortStyle, "picks" | "off">, now: Choice): Choice {
  const kept = Object.fromEntries(THEIRS.flatMap((name) => (now.picks[name] === undefined ? [] : [[name, now.picks[name]]])));
  return {
    picks: { ...picks, ...kept },
    parts: Object.fromEntries(SHORT_PARTS.map((part) => [part, THEIR_PARTS.includes(part) ? now.parts[part] : USUAL_PARTS[part] && !off.includes(part)])) as ShortParts,
  };
}

/** The style these choices are, if nothing in them was changed. `unasked`: parts there was no say in. */
export function styleOf(now: Choice, unasked: readonly ShortPart[] = []): ShortStyle | undefined {
  const same = (style: ShortStyle) => {
    const { picks, parts } = inStyle(style, now);
    const names = new Set([...Object.keys(picks), ...Object.keys(now.picks)] as (keyof StylePicks)[]);
    return [...names].every((name) => (picks[name] || undefined) === (now.picks[name] || undefined)) && SHORT_PARTS.every((part) => unasked.includes(part) || parts[part] === now.parts[part]);
  };
  return SHORT_STYLES.find(same);
}

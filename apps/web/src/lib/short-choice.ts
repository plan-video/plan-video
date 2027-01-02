/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What someone chose for their last auto-edit, remembered on this device. Of the parts only those left out, so a new one starts on.

import { SHORT_PARTS, TALKER_TAGS, USUAL_PARTS, type ShortPart, type ShortParts } from "@/lib/clip-short";

const KEY = "plan.video.auto-edit.off";
const STYLES_KEY = "plan.video.auto-edit.styles";
const OWN_KEY = "plan.video.auto-edit.own";

/** Each as its tile or control names it: none for how it's done anyway, and an empty one for going without. */
export type StylePicks = Partial<Record<(typeof WORDED)[number], string>> & { words?: number };
const WORDED = ["captions", "captionSize", "captionColor", "title", "titleSize", "titleColor", "titleMotion", "opening", "grade", "pace", "hit", "killMotion", "killNames", "killSize", "killShine", "killSound", "tag"] as const;

function readPicks(from: unknown): StylePicks {
  const saved = (from ?? {}) as Record<string, unknown>;
  const { words } = saved;
  return { ...Object.fromEntries(WORDED.flatMap((name) => (typeof saved[name] === "string" ? [[name, saved[name]]] : []))), ...(typeof words === "number" ? { words } : {}) };
}

/** Teammates are named only once a way to is picked. */
const partsOf = (off: readonly unknown[], { tag }: StylePicks) =>
  Object.fromEntries(SHORT_PARTS.map((part) => [part, part === "teammates" ? !!tag : !off.includes(part)])) as ShortParts;

export function lastStyles(): StylePicks {
  try {
    return readPicks(JSON.parse(localStorage.getItem(STYLES_KEY) ?? "{}"));
  } catch {
    return {};
  }
}

/** The last style someone put together themselves, kept while they use the ready ones. */
export function ownStyle(): { picks: StylePicks; parts: ShortParts } | null {
  try {
    const saved = JSON.parse(localStorage.getItem(OWN_KEY) ?? "null") as { picks?: unknown; off?: unknown } | null;
    if (!saved) return null;
    const off = Array.isArray(saved.off) ? saved.off : [];
    const picks = readPicks(saved.picks);
    return { picks, parts: partsOf(off, picks) };
  } catch {
    return null;
  }
}

export function rememberOwnStyle({ picks, parts }: { picks: StylePicks; parts: ShortParts }): void {
  try {
    localStorage.setItem(OWN_KEY, JSON.stringify({ picks, off: SHORT_PARTS.filter((part) => !parts[part]) }));
  } catch {
    // Kept for this visit only.
  }
}

export function rememberStyles(picks: StylePicks): void {
  try {
    localStorage.setItem(STYLES_KEY, JSON.stringify(picks));
  } catch {
    // Kept for this visit only.
  }
}

function savedOff(): ShortPart[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? SHORT_PARTS.filter((part) => saved.includes(part)) : [];
  } catch {
    return [];
  }
}

export const lastParts = (): ShortParts => partsOf(savedOff(), lastStyles());

/** `asked`: the parts there was a choice about; the others keep what was last said of them. */
export function rememberParts(parts: ShortParts, asked: readonly ShortPart[]): void {
  const off = savedOff().filter((part) => !asked.includes(part));
  const { tag, ...picks } = lastStyles();
  if (asked.includes("teammates")) rememberStyles({ ...picks, ...(parts.teammates ? { tag: tag || TALKER_TAGS[0] } : {}) });
  try {
    localStorage.setItem(KEY, JSON.stringify([...off, ...asked.filter((part) => !parts[part])]));
  } catch {
    // Kept for this visit only.
  }
}

/** The parts to go with: those it wasn't asked about are in, and what can't be done is out. */
export const chosenParts = (shown: ShortParts, asked: readonly ShortPart[], locked: readonly ShortPart[]): ShortParts =>
  Object.fromEntries(SHORT_PARTS.map((part) => [part, !locked.includes(part) && (asked.includes(part) ? shown[part] : USUAL_PARTS[part])])) as ShortParts;

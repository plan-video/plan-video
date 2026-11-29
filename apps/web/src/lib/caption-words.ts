/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { activeWorkspaceId, storageKeyFor, workspaceOwner } from "@/lib/workspaces";

const BASE = "plan.video.caption-words";
/** The server sends at most this many to ElevenLabs. */
const MAX_WORDS = 100;
const MAX_CHARS = 50;

const bare = (text: string) => text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replace(/\s+/g, " ");

function storageKey(): string | null {
  const owner = workspaceOwner();
  return owner ? storageKeyFor(BASE, owner, activeWorkspaceId()) : null;
}

/** Words fixed by hand in this workspace, newest first: auto-captions listen for them. Kept on this device. */
export function learnedCaptionWords(): string[] {
  const key = storageKey();
  if (!key) return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((word): word is string => typeof word === "string").slice(0, MAX_WORDS) : [];
  } catch {
    return [];
  }
}

/** A fix of more than case or punctuation, to a word of 3 letters or more. */
export function fixedWord(heard: string, typed: string): string | null {
  const word = bare(typed);
  if (!word || word.length > MAX_CHARS || word.replace(/[^\p{L}\p{N}]/gu, "").length < 3) return null;
  return word.toLowerCase() === bare(heard).toLowerCase() ? null : word;
}

export function learnCaptionWord(heard: string, typed: string): void {
  const word = fixedWord(heard, typed);
  const key = storageKey();
  if (!word || !key) return;
  const rest = learnedCaptionWords().filter((known) => known.toLowerCase() !== word.toLowerCase());
  try {
    localStorage.setItem(key, JSON.stringify([word, ...rest].slice(0, MAX_WORDS)));
  } catch {
    // A full or blocked storage only means the word isn't remembered.
  }
}

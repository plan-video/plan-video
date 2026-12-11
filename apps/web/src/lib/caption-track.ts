/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";

import { inGuestMode } from "@/lib/guest";
import { activeWorkspaceId, storageKeyFor, workspaceOwner } from "@/lib/workspaces";

const BASE = "plan.video.caption-track";

function storageKey(): string | null {
  const owner = workspaceOwner();
  return owner ? storageKeyFor(BASE, owner, activeWorkspaceId()) : null;
}

/** The audio tracks captions were last made from in this workspace, from 1: a streamer's recordings keep their mic on the same one. Kept on this device. */
export function rememberedCaptionTracks(): number[] | undefined {
  const key = storageKey();
  if (!key) return undefined;
  try {
    const tracks = (localStorage.getItem(key) ?? "").split(",").filter(Boolean).map(Number);
    return tracks.length && tracks.every((track) => Number.isInteger(track) && track >= 1) ? tracks : undefined;
  } catch {
    return undefined;
  }
}

export function rememberCaptionTracks(tracks: readonly number[]): void {
  const key = storageKey();
  if (!key || !tracks.length) return;
  try {
    localStorage.setItem(key, tracks.join(","));
  } catch {
    // A full or blocked storage only means it's asked again next time.
  }
}

/** The tracks to hear, or null when it's the person's to pick: there are several and this file has none of those picked before. */
export function captionTracksFor(trackCount: number, remembered: readonly number[] | undefined): number[] | null {
  if (trackCount <= 1) return [1];
  const there = (remembered ?? []).filter((track) => track <= trackCount);
  return there.length ? there : null;
}

export type CaptionTrackQuestion = { names: (string | null)[]; answer(track: number | null): void };

const [question, setQuestion] = createSignal<CaptionTrackQuestion | null>(null);
export { question as captionTrackQuestion };

/**
 * The tracks captions are made from for a file with these audio tracks: the remembered ones, or the one
 * the person picks, which is remembered. More can be added after. Null when they closed the question without picking.
 */
export function chooseCaptionTracks(names: (string | null)[]): Promise<number[] | null> {
  const known = captionTracksFor(names.length, rememberedCaptionTracks());
  // A guest is asked to make an account before anything is heard.
  if (known !== null || inGuestMode()) return Promise.resolve(known ?? [1]);
  question()?.answer(null);
  return new Promise((resolve) => {
    setQuestion({
      names,
      answer: (track) => {
        setQuestion(null);
        if (track !== null) rememberCaptionTracks([track]);
        resolve(track === null ? null : [track]);
      },
    });
  });
}

/** Turns one track on or off among those heard, keeping one on at least. */
export function toggledTracks(tracks: readonly number[], track: number): number[] {
  if (!tracks.includes(track)) return [...tracks, track];
  return tracks.length > 1 ? tracks.filter((entry) => entry !== track) : [...tracks];
}

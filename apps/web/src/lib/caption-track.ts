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

/** The audio track captions were last made from in this workspace, from 1: a streamer's recordings keep their mic on the same one. Kept on this device. */
export function rememberedCaptionTrack(): number | undefined {
  const key = storageKey();
  if (!key) return undefined;
  try {
    const track = Number(localStorage.getItem(key));
    return Number.isInteger(track) && track >= 1 ? track : undefined;
  } catch {
    return undefined;
  }
}

export function rememberCaptionTrack(track: number): void {
  const key = storageKey();
  if (!key) return;
  try {
    localStorage.setItem(key, String(track));
  } catch {
    // A full or blocked storage only means it's asked again next time.
  }
}

/** The track to hear, or null when it's the person's to pick: there are several and none was picked before that this file has. */
export function captionTrackFor(trackCount: number, remembered: number | undefined): number | null {
  if (trackCount <= 1) return 1;
  return remembered !== undefined && remembered <= trackCount ? remembered : null;
}

export type CaptionTrackQuestion = { names: (string | null)[]; answer(track: number | null): void };

const [question, setQuestion] = createSignal<CaptionTrackQuestion | null>(null);
export { question as captionTrackQuestion };

/**
 * The track captions are made from for a file with these audio tracks: the remembered one, or the one
 * the person picks, which is remembered. Null when they closed the question without picking.
 */
export function chooseCaptionTrack(names: (string | null)[]): Promise<number | null> {
  const known = captionTrackFor(names.length, rememberedCaptionTrack());
  // A guest is asked to make an account before anything is heard.
  if (known !== null || inGuestMode()) return Promise.resolve(known ?? 1);
  question()?.answer(null);
  return new Promise((resolve) => {
    setQuestion({
      names,
      answer: (track) => {
        setQuestion(null);
        if (track !== null) rememberCaptionTrack(track);
        resolve(track);
      },
    });
  });
}

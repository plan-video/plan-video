/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// "Why didn't these clips work for you?": asked once per person, when they leave a stream they looked at
// without taking any of its clips. Kept out of Clip Studio, so it can still be asked once that page has gone.

import { createSignal } from "solid-js";

import { track } from "@/lib/analytics";
import type { ClipWhy } from "@/lib/clip-feedback";
import type { ClipStream } from "@/lib/clip-studio";

export type WhyAsk = {
  userId: string;
  stream: ClipStream;
  /** When they looked at it, if that was on an earlier visit. */
  lookedAt?: number;
};

const ASKED_KEY = "clips-why-asked:";
const LOOKED_KEY = "clips-why-looked:";

const [asking, setAsking] = createSignal<WhyAsk | null>(null);
export const whyAsking = asking;
const answered = new Set<(stream: ClipStream) => void>();

/** Once per person on this device, answered or not. */
export function whyAsked(userId: string) {
  try {
    return localStorage.getItem(ASKED_KEY + userId) === "1";
  } catch {
    return true;
  }
}

export function askWhy(ask: WhyAsk) {
  if (whyAsked(ask.userId)) return;
  try {
    localStorage.setItem(ASKED_KEY + ask.userId, "1");
  } catch {
    // Private windows can refuse storage; it isn't asked again this visit either way.
  }
  setAsking(ask);
  track("clips_why_shown", { when: ask.lookedAt ? "later" : "leaving" });
}

/** A stream looked at long enough to ask about, so a closed tab can still be asked about on the next visit. */
export function noteLooked(userId: string, id: string) {
  try {
    localStorage.setItem(LOOKED_KEY + userId, JSON.stringify({ id, at: Date.now() }));
  } catch {
    // Without storage, only leaving within the dashboard asks.
  }
}

export function lookedBefore(userId: string): { id: string; at: number } | null {
  try {
    const looked: unknown = JSON.parse(localStorage.getItem(LOOKED_KEY + userId) ?? "null");
    if (looked && typeof looked === "object" && "id" in looked && "at" in looked && typeof looked.id === "string" && typeof looked.at === "number") return { id: looked.id, at: looked.at };
  } catch {
    // Unreadable is the same as none.
  }
  return null;
}

export function forgetLooked(userId: string) {
  try {
    localStorage.removeItem(LOOKED_KEY + userId);
  } catch {
    // Nothing to forget.
  }
}

/** Clip Studio's list hears each answer, so it doesn't save over it later. */
export function onWhyAnswered(heard: (stream: ClipStream) => void) {
  answered.add(heard);
  return () => answered.delete(heard);
}

/** `null` when they close it. */
export async function answerWhy(why: ClipWhy | null) {
  const ask = asking();
  setAsking(null);
  if (!ask) return;
  track("clips_why_answered", { answer: why ?? "skipped" });
  if (!why) return;
  try {
    const { loadStreams, saveStream } = await import("@/lib/clip-studio");
    const saved = (await loadStreams(ask.userId)).find((stream) => stream.video.id === ask.stream.video.id);
    if (!saved) return;
    const stream: ClipStream = { ...saved, why };
    await saveStream(ask.userId, stream);
    for (const heard of answered) heard(stream);
  } catch (failure) {
    console.error("[clips] couldn't save why", failure);
  }
}

export function dropWhy() {
  setAsking(null);
}

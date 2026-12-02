/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Chat messages typed onto a clip, drawn as the editor's Chat extension draws them.

import { clipCuts, clipLength, toClipTime, type CutClip } from "@/lib/clip-cuts";
import { msg } from "@/lib/i18n";
import { renderChatMessage, type ChatPlatform } from "@/lib/live-chat";
import { LAYOUT_HEIGHT } from "@/lib/stream-layouts";

import type { SoundFxId } from "@/lib/sound-fx";

import type { PictureIn, PictureLoop, PictureMotion, PictureOut } from "@/lib/post-builder";

export type ChatIn = "slide" | "pop" | "bounce" | "fade" | "none";

/**
 * How every message on a clip looks, how long each stays up, how it comes in and moves while up,
 * and the sound each comes in with (`volume` a share of its own loudness).
 */
export type ClipChatLook = { platform: ChatPlatform; name: string; color: string; badges: string[]; seconds: number; comeIn: ChatIn; loop: PictureLoop; sound: SoundFxId | null; volume: number };

/** `at`: broadcast seconds it comes in. `x`, `y`: its middle as shares of the frame; null where messages start. */
export type ClipChat = { id: string; text: string; at: number; x: number | null; y: number | null };

/** The "chat: …" line streamers' editors put on clips. */
export const CHAT_LOOK: ClipChatLook = { platform: "twitch", name: "chat", color: "#A970FF", badges: [], seconds: 2.5, comeIn: "slide", loop: "none", sound: "pop", volume: 0.8 };

/** Each way in, with the way out that suits it. Slide comes in from the left, as chat scrolls. */
export const CHAT_INS: { id: ChatIn; label: string; in: PictureIn; out: PictureOut }[] = [
  { id: "slide", label: msg("Slide"), in: "slideRight", out: "fade" },
  { id: "pop", label: msg("Pop"), in: "pop", out: "fade" },
  { id: "bounce", label: msg("Bounce"), in: "bounce", out: "pop" },
  { id: "fade", label: msg("Fade"), in: "fade", out: "fade" },
  { id: "none", label: msg("None"), in: "none", out: "none" },
];

export const CHAT_LOOPS: { id: PictureLoop; label: string }[] = [
  { id: "none", label: msg("None") },
  { id: "float", label: msg("Float") },
  { id: "pulse", label: msg("Pulse") },
  { id: "wiggle", label: msg("Wiggle") },
  { id: "shake", label: msg("Shake") },
  { id: "breathe", label: msg("Breathe") },
];

/** The sounds that fit a message popping up. */
export const CHAT_SOUNDS: SoundFxId[] = ["pop", "bubble", "notification", "ding", "click", "swipe", "whoosh", "typing"];

export const CHAT_SECONDS = { least: 1, most: 8 };

/** Chat's own px, times this, is its size on the 1080-wide frame: as big as streamers' editors make it, to read on a phone. */
export const CHAT_SCALE = 5;

/** Lines wrap here, in chat's own px: 900 px on the frame. */
const CHAT_WRAP = 180;

/** Where messages left in place start, as a share of the frame: above the captions and under the hook. */
const CHAT_TOP = 0.26;

/** Px between messages up at once. */
const CHAT_GAP = 16;

/** How the clip's messages come in, go and move while up; anything unknown falls back to the default. */
export function chatMotion(look: ClipChatLook): Pick<PictureMotion, "in" | "out" | "loop"> {
  const way = CHAT_INS.find((entry) => entry.id === look.comeIn) ?? CHAT_INS[0]!;
  const loop = CHAT_LOOPS.find((entry) => entry.id === look.loop)?.id ?? CHAT_LOOK.loop;
  return { in: way.in, out: way.out, loop };
}

type ChatClip = CutClip & { chats?: ClipChat[]; chatLook?: Partial<ClipChatLook> };

const round = (value: number) => Math.round(value * 1000) / 1000;

export const chatLookOf = (clip: { chatLook?: Partial<ClipChatLook> }): ClipChatLook => ({ ...CHAT_LOOK, ...clip.chatLook });

/** The messages the post shows, on its own clock and in order; ones coming in during a cut or outside the trim are left out. */
export function clipChats(clip: ChatClip): { chat: ClipChat; start: number; end: number }[] {
  const cuts = clipCuts(clip);
  const length = clipLength(clip);
  const { seconds } = chatLookOf(clip);
  return (clip.chats ?? [])
    .filter((chat) => chat.text.trim() && chat.at >= clip.start && chat.at < clip.end && !cuts.some(([from, to]) => chat.at >= from && chat.at < to))
    .map((chat) => {
      const start = toClipTime(clip, chat.at);
      return { chat, start, end: round(Math.min(length, start + seconds)) };
    })
    .filter((entry) => entry.end > entry.start)
    .sort((a, b) => a.start - b.start);
}

/**
 * Each message's middle as shares of the frame, given in start order with its drawn height in px:
 * a dragged one where it was put, the rest down from the top, each under those still up as it comes in.
 */
export function chatPlaces(shown: { chat: ClipChat; start: number; end: number; height: number }[]): { x: number; y: number }[] {
  const stacked: { end: number; bottom: number }[] = [];
  return shown.map(({ chat, start, end, height }) => {
    if (chat.x !== null && chat.y !== null) return { x: chat.x, y: chat.y };
    const top = Math.max(CHAT_TOP * LAYOUT_HEIGHT, ...stacked.filter((entry) => entry.end > start).map((entry) => entry.bottom + CHAT_GAP));
    stacked.push({ end, bottom: top + height });
    return { x: 0.5, y: round((top + height / 2) / LAYOUT_HEIGHT) };
  });
}

/** What a message's drawing depends on. */
export const chatKey = (look: ClipChatLook, chat: ClipChat) => JSON.stringify([chat.id, look.platform, look.name, look.color, look.badges, chat.text]);

/** The message at its size on the post's 1080-wide frame. */
export const drawChat = (look: ClipChatLook, text: string): Promise<HTMLCanvasElement> =>
  renderChatMessage(look.platform, { name: look.name, color: look.color, text: text.trim(), badges: look.badges }, "bubble", CHAT_SCALE, CHAT_WRAP);

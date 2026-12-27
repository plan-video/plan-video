/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Chat messages typed onto a clip, drawn as the editor's Chat extension draws them.

import { clipCuts, clipLength, toClipTime, type CutClip } from "@/lib/clip-cuts";
import { msg } from "@/lib/i18n";
import { renderChatMessage, type ChatPlatform } from "@/lib/live-chat";
import { LAYOUT_HEIGHT, LAYOUT_WIDTH } from "@/lib/stream-layouts";

import { soundFx, type SavedSoundFxId, type SoundFxId } from "@/lib/sound-fx";

import type { PictureIn, PictureLoop, PictureMotion, PictureOut } from "@/lib/post-builder";

export type ChatIn = "slide" | "pop" | "bounce" | "fade" | "none";

/** One message popping up at a time, or a chat box where new messages push the older ones up. */
export type ChatStyle = "pops" | "box";

/**
 * How every message on a clip looks, how long each stays up, how it comes in and moves while up,
 * and the sound each comes in with (`volume` a share of its own loudness).
 * `box`: in a chat box, its left edge and its bottom as shares of the frame.
 */
export type ClipChatLook = {
  platform: ChatPlatform;
  name: string;
  color: string;
  badges: string[];
  seconds: number;
  comeIn: ChatIn;
  loop: PictureLoop;
  sound: SavedSoundFxId | null;
  volume: number;
  style: ChatStyle;
  box: { x: number; y: number };
};

/**
 * `at`: broadcast seconds it comes in. `x`, `y`: its middle as shares of the frame; null where messages start.
 * `name`, `color`, `badges`: who wrote it, for one read from the stream's chat; else the look's.
 */
export type ClipChat = { id: string; text: string; at: number; x: number | null; y: number | null; name?: string; color?: string; badges?: string[]; emotes?: Record<string, string> };

/** The "chat: …" line streamers' editors put on clips. */
export const CHAT_LOOK: ClipChatLook = { platform: "twitch", name: "chat", color: "#A970FF", badges: [], seconds: 2.5, comeIn: "slide", loop: "none", sound: null, volume: 0.8, style: "pops", box: { x: 0.06, y: 0.7 } };

export const CHAT_STYLES: { id: ChatStyle; label: string }[] = [
  { id: "pops", label: msg("Pop-ups") },
  { id: "box", label: msg("Chat box") },
];

/** In a chat box messages stay up longer: long enough to read as the next ones push them up. */
export const CHAT_BOX_SECONDS = 6;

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
export const CHAT_SOUNDS: SoundFxId[] = ["pop", "notification", "ding", "click", "typing", "swipe", "whoosh", "cash"];

export const CHAT_SECONDS = { least: 1, most: 8, boxMost: 20 };

/** Chat's own px, times this, is its size on the 1080-wide frame: as big as streamers' editors make it, to read on a phone. */
export const CHAT_SCALE = 5;

/** Lines wrap here, in chat's own px: 900 px on the frame. */
const CHAT_WRAP = 180;

/** Where messages left in place start, as a share of the frame: above the captions and under the hook. */
const CHAT_TOP = 0.26;

/** Messages left in place stay above this share of the frame, clear of the phone app's buttons. */
const CHAT_BOTTOM = 0.72;

/** Px between messages up at once. */
const CHAT_GAP = 16;

/** A chat box's messages are smaller, so several fit: chat's own px times this on the frame. */
const BOX_SCALE = 3.5;

/** How wide a chat box's messages run and how tall it is, in px on the frame. */
const BOX_WIDTH = 880;
const BOX_HEIGHT = 0.4 * LAYOUT_HEIGHT;
/** The furthest right a chat box's left edge goes, as a share of the frame, so its widest message stays on it. */
export const CHAT_BOX_LEFT_MOST = Math.floor((1 - BOX_WIDTH / LAYOUT_WIDTH) * 1000) / 1000;

/** Px between a chat box's messages. */
const BOX_GAP = 10;

/** Px above the box's top over which a message pushed out fades away. */
const BOX_FADE = 90;

/** How long a chat box takes to move its messages up for a new one, and a message to fade as it goes. */
export const CHAT_SCROLL_SECONDS = 0.22;
const BOX_OUT_SECONDS = 0.25;

/** How the clip's messages come in, go and move while up; anything unknown falls back to the default. */
export function chatMotion(look: ClipChatLook): Pick<PictureMotion, "in" | "out" | "loop"> {
  const way = CHAT_INS.find((entry) => entry.id === look.comeIn) ?? CHAT_INS[0]!;
  const loop = CHAT_LOOPS.find((entry) => entry.id === look.loop)?.id ?? CHAT_LOOK.loop;
  return { in: way.in, out: way.out, loop };
}

type ChatClip = CutClip & { chats?: ClipChat[]; chatLook?: Partial<ClipChatLook> };

const round = (value: number) => Math.round(value * 1000) / 1000;

export const chatLookOf = (clip: { chatLook?: Partial<ClipChatLook> }): ClipChatLook => {
  const look = { ...CHAT_LOOK, ...clip.chatLook };
  if (look.sound) look.sound = soundFx(look.sound).id;
  return CHAT_STYLES.some((style) => style.id === look.style) ? look : { ...look, style: CHAT_LOOK.style };
};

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
 * Each message's middle as shares of the frame and when it goes, given in start order with its drawn height in px:
 * a dragged one where it was put, the rest down from the top, each under those still up as it comes in.
 * One that would run past the bottom clears those still up and starts again at the top, as a full chat moves on.
 */
export function chatPlaces(shown: { chat: ClipChat; start: number; end: number; height: number }[]): { x: number; y: number; end: number }[] {
  const stacked: { end: number; bottom: number; index: number }[] = [];
  const places = shown.map(({ chat, start, end, height }, index) => {
    if (chat.x !== null && chat.y !== null) return { x: chat.x, y: chat.y, end };
    const up = stacked.filter((entry) => entry.end > start);
    let top = Math.max(CHAT_TOP * LAYOUT_HEIGHT, ...up.map((entry) => entry.bottom + CHAT_GAP));
    if (up.length && top + height > CHAT_BOTTOM * LAYOUT_HEIGHT) {
      for (const entry of up) entry.end = start;
      top = CHAT_TOP * LAYOUT_HEIGHT;
    }
    stacked.push({ end, bottom: top + height, index });
    return { x: 0.5, y: round((top + height / 2) / LAYOUT_HEIGHT), end };
  });
  for (const entry of stacked) places[entry.index]!.end = entry.end;
  return places;
}

type Stacked = { start: number; end: number; height: number };

const easeOut = (share: number) => 1 - (1 - share) ** 3;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * A chat box at `time`, given its messages in start order with their drawn heights: each one up, by its index,
 * with its top in px on the frame and how opaque it is. The newest sits on the box's bottom; each new one fades in
 * as it pushes the rest up, and those pushed past the top fade away.
 */
export function chatStack(shown: Stacked[], time: number, look: Pick<ClipChatLook, "box">): { index: number; top: number; opacity: number }[] {
  const bottom = look.box.y * LAYOUT_HEIGHT;
  const up = shown.map((entry, index) => ({ ...entry, index })).filter((entry) => entry.start <= time && time < entry.end);
  // Each recent arrival still has some way to go: the stack sits that much lower until it's done.
  const lift = up.reduce((sum, entry) => sum + (time - entry.start < CHAT_SCROLL_SECONDS ? (1 - easeOut((time - entry.start) / CHAT_SCROLL_SECONDS)) * (entry.height + BOX_GAP) : 0), 0);
  let below = bottom + lift;
  const placed: { index: number; top: number; opacity: number }[] = [];
  for (const entry of up.toReversed()) {
    const top = below - entry.height;
    below = top - BOX_GAP;
    const arriving = clamp01((time - entry.start) / CHAT_SCROLL_SECONDS);
    const going = clamp01((entry.end - time) / BOX_OUT_SECONDS);
    const pushed = clamp01(1 - (bottom - BOX_HEIGHT - top) / BOX_FADE);
    const opacity = Math.round(Math.min(easeOut(arriving), going, pushed) * 1000) / 1000;
    if (opacity > 0) placed.push({ index: entry.index, top: Math.round(top * 10) / 10, opacity });
  }
  return placed.toReversed();
}

/**
 * The stretches of a chat box's life, in order: `moving` while messages come in, scroll or fade, else still.
 * Stretches with nothing up are left out.
 */
export function chatStackSpans(shown: Stacked[]): { start: number; end: number; moving: boolean }[] {
  const windows = shown.flatMap(({ start, end }) => [
    [start, Math.min(end, start + CHAT_SCROLL_SECONDS)],
    [Math.max(start, end - BOX_OUT_SECONDS), end],
  ]);
  const points = [...new Set(windows.flat().map(round))].sort((a, b) => a - b);
  const spans: { start: number; end: number; moving: boolean }[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const start = points[i]!;
    const end = points[i + 1]!;
    const middle = (start + end) / 2;
    if (!shown.some((entry) => entry.start <= middle && middle < entry.end)) continue;
    const moving = windows.some(([from, to]) => from! <= middle && middle < to!);
    const last = spans.at(-1);
    if (last && last.end === start && last.moving === moving) last.end = end;
    else spans.push({ start, end, moving });
  }
  return spans;
}

/** Where the chat box can be, in px on the frame: as wide as its messages run, as tall as it holds. */
export function chatBoxArea(look: Pick<ClipChatLook, "box">): { x: number; y: number; width: number; height: number } {
  const bottom = look.box.y * LAYOUT_HEIGHT;
  return { x: Math.round(look.box.x * LAYOUT_WIDTH), y: Math.round(bottom - BOX_HEIGHT), width: BOX_WIDTH, height: Math.round(BOX_HEIGHT) };
}

/**
 * Paints the chat box at `time` onto `ctx`, whose px are frame px times `scale` with its top at frame px `top`.
 * `pictures` are the drawn messages by index of `shown`. Gives what it painted, in frame px, or null.
 */
export function paintChatBox(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, shown: Stacked[], pictures: (CanvasImageSource & { width: number; height: number })[], look: ClipChatLook, time: number, scale: number, top = 0): { x: number; y: number; width: number; height: number } | null {
  const left = look.box.x * LAYOUT_WIDTH;
  let painted: { x: number; y: number; width: number; height: number } | null = null;
  for (const { index, top: at, opacity } of chatStack(shown, time, look)) {
    const picture = pictures[index]!;
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(picture, left * scale, (at - top) * scale, picture.width * scale, picture.height * scale);
    ctx.restore();
    const box = { x: left, y: at, width: picture.width, height: picture.height };
    painted = painted ? { x: left, y: Math.min(painted.y, box.y), width: Math.max(painted.width, box.width), height: Math.max(painted.y + painted.height, box.y + box.height) - Math.min(painted.y, box.y) } : box;
  }
  return painted;
}

/** The frame px a chat box's pictures need, top and bottom: from its top's fade to the newest coming in under it. */
export function chatBoxBand(shown: Stacked[], look: Pick<ClipChatLook, "box">): { top: number; bottom: number } {
  const bottom = look.box.y * LAYOUT_HEIGHT;
  const tallest = Math.max(0, ...shown.map((entry) => entry.height));
  return { top: Math.max(0, Math.floor(bottom - BOX_HEIGHT - BOX_FADE)), bottom: Math.min(LAYOUT_HEIGHT, Math.ceil(bottom + tallest + BOX_GAP)) };
}

/** Who a message is from: its own writer for one read from the stream's chat, else the look's. */
const writer = (look: ClipChatLook, chat: Pick<ClipChat, "name" | "color" | "badges">) => ({ name: chat.name || look.name, color: chat.color || look.color, badges: chat.badges ?? look.badges });

/** What a message's drawing depends on. */
export const chatKey = (look: ClipChatLook, chat: ClipChat) => JSON.stringify([chat.id, look.platform, look.style, writer(look, chat), chat.text, chat.emotes ?? null]);

/** The message at its size on the post's 1080-wide frame: smaller in a chat box, so several fit. */
export const drawChat = (look: ClipChatLook, chat: Pick<ClipChat, "text" | "name" | "color" | "badges" | "emotes">): Promise<HTMLCanvasElement> => {
  const scale = look.style === "box" ? BOX_SCALE : CHAT_SCALE;
  const wrap = look.style === "box" ? BOX_WIDTH / BOX_SCALE - 20 : CHAT_WRAP;
  return renderChatMessage(look.platform, { ...writer(look, chat), text: chat.text.trim(), ...(chat.emotes ? { emotes: chat.emotes } : {}) }, "bubble", scale, wrap);
};

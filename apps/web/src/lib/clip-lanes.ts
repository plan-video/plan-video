/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What's on a clip, laid out in rows under its timeline, in broadcast seconds like the rest of the bar.

import { clipCuts, clipLength, keptPieces, toBroadcast, toClipTime } from "@/lib/clip-cuts";
import { FREE_PICTURE_SECONDS, captionImages, hookImages, shownKills, musicSeconds, type ClipEdit, type ClipImage, type ClipKill, type ClipMusic } from "@/lib/clip-studio";
import { chatLookOf, type ClipChat } from "@/lib/clip-chat-messages";
import type { ClipText } from "@/lib/clip-texts";
import { tagShown, tagWindow } from "@/lib/clip-tag";

import { effectPlays, type ClipSoundEffect } from "@/lib/clip-sound-effects";
import type { ClipVisualEffect } from "@/lib/clip-visual-effects";
import type { StreamVideo } from "@/lib/stream-clips";

export type LaneId = "text" | "pictures" | "effects" | "audio" | "killfeed";

/** `start`/`end` in broadcast seconds. `off`: placed where the post never shows it, in a cut or outside the trim. */
export type LaneItem = { key: string; start: number; end: number; off?: boolean } & (
  | { kind: "hook"; text: string }
  | { kind: "tag" }
  | { kind: "chat"; chat: ClipChat }
  | { kind: "text"; text: ClipText }
  | { kind: "picture"; image: ClipImage }
  | { kind: "visual"; effect: ClipVisualEffect }
  | { kind: "sound"; effect: ClipSoundEffect }
  | { kind: "music"; music: ClipMusic }
  | { kind: "kill"; kill: ClipKill; index: number }
);

export type LaneKind = LaneItem["kind"];

export type Lane = { id: LaneId; rows: LaneItem[][] };

export const LANE_OF: Record<LaneKind, LaneId> = { hook: "text", tag: "text", chat: "text", text: "text", picture: "pictures", visual: "effects", sound: "audio", music: "audio", kill: "killfeed" };
const LANES: LaneId[] = ["text", "pictures", "effects", "audio", "killfeed"];

const round = (value: number) => Math.round(value * 1000) / 1000;

/** The broadcast second the post's `time` ends on: before a cut, where `toBroadcast` gives the moment after it. */
function endAt(clip: ClipEdit, time: number): number {
  let left = Math.max(0, time);
  for (const [a, b] of keptPieces(clip)) {
    if (left <= b - a) return round(a + left);
    left -= b - a;
  }
  return clip.end;
}

/** Whether something placed at broadcast second `at` plays in the post. */
export const shownAt = (clip: ClipEdit, at: number) => at >= clip.start && at < clip.end && !clipCuts(clip).some(([from, to]) => at >= from && at < to);

/** Everything over the clip, each where it shows; ones placed at a moment show there even when the post leaves them out. */
export function laneItems(clip: ClipEdit, video: Pick<StreamVideo, "channel" | "source">): LaneItem[] {
  const length = clipLength(clip);
  /** Post seconds `start`–`end` on the broadcast. */
  const span = (start: number, end: number) => ({ start: toBroadcast(clip, start), end: endAt(clip, Math.min(length, end)) });
  /** Something placed at broadcast `at` that lasts `seconds` of the post. */
  const placed = (at: number, seconds: number) => (shownAt(clip, at) ? span(toClipTime(clip, at), toClipTime(clip, at) + seconds) : { start: at, end: round(at + seconds), off: true });
  const items: LaneItem[] = [];

  if (clip.hook.on && clip.hook.text.trim()) items.push({ key: "hook", kind: "hook", text: clip.hook.text.trim(), ...span(0, clip.hook.seconds) });
  if (tagShown(clip.tag, clip.video ?? video)) {
    const window = tagWindow(clip.tag!, length);
    items.push({ key: "tag", kind: "tag", ...span(window.start, window.end) });
  }
  const { seconds } = chatLookOf(clip);
  for (const chat of clip.chats ?? []) if (chat.text.trim()) items.push({ key: `chat:${chat.id}`, kind: "chat", chat, ...placed(chat.at, seconds) });
  for (const text of clip.texts ?? []) items.push({ key: `text:${text.id}`, kind: "text", text, ...placed(text.at, text.seconds) });

  for (const image of hookImages(clip)) items.push({ key: `picture:${image.id}`, kind: "picture", image, ...span(0, clip.hook.seconds) });
  for (const { image, start, end } of captionImages(clip)) items.push({ key: `picture:${image.id}`, kind: "picture", image, ...span(start, end) });
  for (const image of clip.images ?? []) if (image.on === "free") items.push({ key: `picture:${image.id}`, kind: "picture", image, ...placed(image.at, image.seconds ?? FREE_PICTURE_SECONDS) });

  for (const effect of clip.visuals ?? []) items.push({ key: `visual:${effect.id}`, kind: "visual", effect, ...placed(effect.at, effect.seconds) });
  for (const effect of clip.effects ?? []) items.push({ key: `sound:${effect.id}`, kind: "sound", effect, ...placed(effect.at, effectPlays(effect)) });
  if (clip.music && musicSeconds(clip.music, length) > 0) items.push({ key: "music", kind: "music", music: clip.music, ...span(clip.music.at ?? 0, (clip.music.at ?? 0) + musicSeconds(clip.music, length)) });

  shownKills(clip).forEach(({ kill, start, end, index }) => items.push({ key: `kill:${index}`, kind: "kill", kill, index, ...span(start, end) }));
  return items;
}

/** The items in their lanes, each in as few rows as keep its blocks apart, up to `mostRows`; empty lanes left out. */
export function clipLanes(items: LaneItem[], mostRows = 1): Lane[] {
  return LANES.flatMap((id) => {
    const rows: LaneItem[][] = [];
    const ends: number[] = [];
    // Ones the post shows first, so ones it leaves out never push them down a row.
    const own = items.filter((item) => LANE_OF[item.kind] === id).sort((a, b) => Number(!!a.off) - Number(!!b.off) || a.start - b.start);
    for (const item of own) {
      let row = ends.findIndex((end) => end <= item.start + 1e-6);
      if (row < 0) row = rows.length < mostRows ? rows.length : ends.indexOf(Math.min(...ends));
      (rows[row] ??= []).push(item);
      ends[row] = Math.max(ends[row] ?? -Infinity, item.end);
    }
    return rows.length ? [{ id, rows }] : [];
  });
}

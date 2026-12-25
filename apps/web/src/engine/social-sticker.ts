/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { DEFAULT_SEQUENCE_FPS } from "@plan.video/assets";
import { Library } from "@plan.video/runtime";

import { fontReady } from "@/components/clips/clip-canvas";
import { t } from "@/lib/i18n";
import { LEAST_STICKER_SECONDS, STICKER_REST, STICKER_SECONDS, drawnSticker, stickerLanded, type SocialSticker, type StickerWords } from "@/lib/social-stickers";

import { sceneOf } from "./clip-sound";
import { keptAsset } from "./generated-asset";
import { insertAsset, stillTiming } from "./insert-asset";
import { keptFrames } from "./moving-asset";
import { insertTarget } from "./new-scene";

import type { Asset, AssetLibrary } from "@plan.video/assets";
import type { Entity, World } from "koota";

/** Of the frame, at most. */
const MOST_WIDTH = 0.88;
const MOST_HEIGHT = 0.7;
/** How far down the frame its middle goes: clear of the captions and the networks' own buttons. */
const PLACE = 0.2;
/** Drawn larger than placed so it can be scaled up, a moving one within what the preview keeps of a frame. */
const DETAIL = 2;
const MOST_PIXELS = 700 * 700;
const STILL_DETAIL = 3;
const MOST_STILL_PIXELS = 3000 * 1500;

export const stickerFontsReady = (sticker: SocialSticker): Promise<unknown> => Promise.all(sticker.fonts.map(({ family, weight }) => fontReady({ font: family, weight })));

const measure = () => new OffscreenCanvas(1, 1).getContext("2d")!;

/** A canvas for the sticker, and what draws it there at a time. */
function easel(drawn: ReturnType<typeof drawnSticker>, most: { detail: number; pixels: number }) {
  const detail = Math.min(most.detail, Math.sqrt(most.pixels / (drawn.width * drawn.height)));
  const canvas = new OffscreenCanvas(Math.round(drawn.width * detail), Math.round(drawn.height * detail));
  const ctx = canvas.getContext("2d")!;
  return {
    canvas,
    draw(time: number) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(canvas.width / drawn.width, 0, 0, canvas.height / drawn.height, 0, 0);
      drawn.draw(ctx, time);
    },
  };
}

async function stickerFrames(sticker: SocialSticker, words: StickerWords, seconds: number): Promise<File[]> {
  await stickerFontsReady(sticker);
  const { canvas, draw } = easel(drawnSticker(sticker, words, measure(), seconds), { detail: DETAIL, pixels: MOST_PIXELS });
  const count = Math.round(seconds * DEFAULT_SEQUENCE_FPS);
  const digits = String(count).length;
  const frames: Promise<File>[] = [];
  for (let i = 0; i < count; i++) {
    draw(i / DEFAULT_SEQUENCE_FPS);
    // Safari can't write WebP and gives a PNG.
    const name = `frame-${String(i + 1).padStart(digits, "0")}`;
    frames.push(canvas.convertToBlob({ type: "image/webp", quality: 0.9 }).then((blob) => new File([blob], `${name}.${blob.type.split("/")[1]}`, { type: blob.type })));
    // Lets the page draw while a long one is made.
    if (i % 15 === 14) await Promise.all(frames);
  }
  return Promise.all(frames);
}

async function stillSticker(sticker: SocialSticker, words: StickerWords, name: string): Promise<File> {
  await stickerFontsReady(sticker);
  const { canvas, draw } = easel(drawnSticker(sticker, words, measure()), { detail: STILL_DETAIL, pixels: MOST_STILL_PIXELS });
  draw(STICKER_REST);
  return new File([await canvas.convertToBlob({ type: "image/png" })], `${name}.png`, { type: "image/png" });
}

const shownWords = (sticker: SocialSticker, words: StickerWords): StickerWords => (sticker.nameless ? { ...words, name: "" } : words);

/** The sticker as a file of the project. `seconds` is how long a moving one runs. */
export async function stickerAsset(library: AssetLibrary, sticker: SocialSticker, words: StickerWords, { still, seconds }: { still?: boolean; seconds: number }): Promise<Asset | null> {
  const shown = shownWords(sticker, words);
  const name = `${shown.name} ${t(sticker.label)}`.replace(/[/\\:]/g, " ").trim();
  // The button's words are drawn in the app's language.
  const key = JSON.stringify({ type: "social-sticker", id: sticker.id, name: shown.name, networks: shown.networks, words: t("Follow"), ...(still ? { still: true } : { seconds }) });
  return still
    ? keptAsset(library, key, () => stillSticker(sticker, shown, name))
    : keptFrames(library, key, { id: `social-${sticker.id}-${crypto.randomUUID().slice(0, 8)}`, name, landed: stickerLanded(seconds) }, () => stickerFrames(sticker, shown, seconds));
}

export type DrawnAs = { id: string; name: string; networks: string[]; still: boolean };

/** What a sticker was made from; null for any other file. */
export function stickerMade(asset: Asset | null | undefined): DrawnAs | null {
  const key = asset && "generation" in asset ? asset.generation?.key : undefined;
  if (!key?.includes('"social-sticker"')) return null;
  const { id, name, networks, still } = JSON.parse(key) as DrawnAs;
  return { id, name, networks, still: still === true };
}

/** Starting at `start`, how long a moving sticker is made and how much of it there's room for before the video ends. */
export function stickerTiming(world: World, start: number): { seconds: number; room: number } {
  const open = sceneOf(world);
  // It ends where the video does rather than make it longer, so near the end it's made shorter.
  const end = open && stillTiming(world, open, start).end;
  const room = !end ? STICKER_SECONDS : Math.floor((end - start) * 10) / 10;
  return { seconds: Math.min(STICKER_SECONDS, Math.max(LEAST_STICKER_SECONDS, room)), room };
}

/** At the playhead, or `start` seconds in: moving for a few seconds, or `still` until the video ends. Null with no project open. */
export async function addSocialSticker(world: World, sticker: SocialSticker, words: StickerWords, options: { start?: number; still?: boolean } = {}): Promise<Entity | null> {
  const library = world.get(Library);
  if (!library) return null;
  const target = insertTarget(world);
  const start = options.start ?? target.start;
  const { seconds, room } = stickerTiming(world, start);
  const asset = await stickerAsset(library, sticker, words, { still: options.still, seconds });
  const scene = target.scene();
  if (!asset || !("width" in asset) || !scene) return null;

  const drawn = drawnSticker(sticker, shownWords(sticker, words), measure());
  const frame = target.size;
  const scale = Math.min(Math.min(frame.width, frame.height) / 1080, (frame.width * MOST_WIDTH) / drawn.width, (frame.height * MOST_HEIGHT) / drawn.height);
  const width = drawn.width * scale;
  const height = drawn.height * scale;
  const part = !options.still && room < seconds ? { from: 0, seconds: room } : undefined;
  return insertAsset(world, asset, { parent: scene, start, width, height, x: (frame.width - width) / 2, y: Math.max(0, frame.height * PLACE - height / 2), ...(part ? { part } : {}) });
}

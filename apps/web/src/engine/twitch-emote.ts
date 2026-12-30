/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The emotes in a Twitch channel's chat as files of the project, and on the video.

import { isPartialAsset } from "@plan.video/assets";
import { Library } from "@plan.video/runtime";

import { emoteFile, type TwitchEmote } from "@/lib/twitch-emotes";

import { keptAsset } from "./generated-asset";
import { insertAsset, stillTiming } from "./insert-asset";
import { keptSequence } from "./moving-asset";
import { insertTarget } from "./new-scene";

import type { Asset, AssetLibrary } from "@plan.video/assets";
import type { Entity, World } from "koota";

/** Of the frame's shorter side; an emoji's size. */
export const EMOTE_SHARE = 0.28;
/** The most a wide one takes. */
const WIDEST_SHARE = 0.6;

const emoteKey = (emote: TwitchEmote) => JSON.stringify({ type: "twitch-emote", from: emote.from, id: emote.id });
export const isEmoteAsset = (asset: Asset, emote: TwitchEmote): boolean => asset.generation?.key === emoteKey(emote);

async function pictureSize(file: Blob): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  bitmap.close();
  return { width, height };
}

export async function twitchEmoteAsset(library: AssetLibrary, emote: TwitchEmote): Promise<Asset> {
  const key = emoteKey(emote);
  const name = emote.name.replace(/[/\\:]/g, " ").trim() || emote.id;
  if (emote.moving) {
    const known = library.generated(key);
    if (known && !isPartialAsset(known)) return known;
    const file = await emoteFile(emote, true);
    const moving = await keptSequence(library, key, { id: `emote-${emote.from}-${emote.id}`, name, ...(await pictureSize(file)) }, async () => file);
    if (moving) return moving;
  }
  return keptAsset(library, key, async () => {
    const blob = await emoteFile(emote, false);
    return new File([blob], `${name}.${blob.type.split("/")[1] ?? "png"}`, { type: blob.type });
  });
}

/** At the playhead, or `start` seconds in: a moving one for a few seconds, a still one until the video ends. Null with no project open. */
export async function addTwitchEmote(world: World, emote: TwitchEmote, options: { start?: number } = {}): Promise<Entity | null> {
  const library = world.get(Library);
  if (!library) return null;
  const target = insertTarget(world);
  const start = options.start ?? target.start;
  const asset = await twitchEmoteAsset(library, emote);
  const scene = target.scene();
  if (!scene || !("width" in asset)) return null;
  // By area, so a wide one isn't a thin strip.
  const side = Math.min(target.size.width, target.size.height);
  const scale = Math.min((side * EMOTE_SHARE) / Math.sqrt(asset.width * asset.height), (side * WIDEST_SHARE) / Math.max(asset.width, asset.height));
  // Like a still, it stops where the video does rather than make it longer.
  const end = stillTiming(world, scene, start).end;
  const part = "duration" in asset && end !== undefined ? { from: 0, seconds: Math.min(asset.duration, end - start) } : undefined;
  return insertAsset(world, asset, { parent: scene, start, width: asset.width * scale, height: asset.height * scale, ...(part ? { part } : {}) });
}

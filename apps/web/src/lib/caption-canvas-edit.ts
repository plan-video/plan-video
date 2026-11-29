/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { isUrlSource } from "@plan.video/assets";
import {
  AssetId,
  Chars,
  Computed,
  FrameRate,
  Library,
  getSceneAncestor,
  getSourceFrameAt,
  resolveCaptionDecoder,
  resolveTranscript,
  setPlayhead,
  stopPlayback,
  store,
} from "@plan.video/runtime";

import { getEditHistory } from "@/engine/history";
import { mountTextInput } from "@/engine/hud/text-input";
import { findShownWords, listWords, replaceWords } from "@/lib/caption-edit";
import { saveCaptionTranscript } from "@/lib/caption-transcript";

import type { Asset, AssetLibrary, Transcript } from "@plan.video/assets";
import type { Point } from "@plan.video/runtime";
import type { Entity, World } from "koota";

const SAVE_DELAY_MS = 200;

/** Types over the words a caption shows on the canvas. False when there are none it can change, as with a subtitle file. */
export async function editShownCaptionWords(world: World, entity: Entity, point: Point): Promise<boolean> {
  const file = editableFile(world, entity);
  if (!file) return false;

  const scene = getSceneAncestor(entity);
  if (scene) stopPlayback(world, scene);

  const shown = entity.get(Chars)?.value ?? "";
  const frame = scene ? store(world, Computed).localTime[scene.id()] ?? 0 : 0;
  const time = getSourceFrameAt(entity, frame) / (world.get(FrameRate)?.value ?? 30);

  const base = await resolveTranscript(file.asset);
  const run = findShownWords(base, time, shown);
  if (!run || !entity.isAlive()) return false;
  mountWords(world, entity, file.library, file.asset, base, run, { point });
  return true;
}

/** Opens the canvas editor on the words shown with word `position` (the timeline's numbering), that word picked. */
export async function editCaptionWord(world: World, entity: Entity, position: number): Promise<boolean> {
  const file = editableFile(world, entity);
  const groups = resolveCaptionDecoder(world, entity)?.groups;
  if (!file || !groups) return false;

  let from = 0;
  const group = groups.find((words) => {
    if (position < from + words.length) return true;
    from += words.length;
    return false;
  });
  const word = group?.[position - from];
  if (!group || !word) return false;

  const scene = getSceneAncestor(entity);
  if (scene) {
    stopPlayback(world, scene);
    const origin = store(world, Computed).origin[entity.id()] ?? 0;
    setPlayhead(world, scene, origin + word.start * (world.get(FrameRate)?.value ?? 30));
  }

  const base = await resolveTranscript(file.asset);
  const words = listWords(base);
  const to = from + group.length;
  if (to > words.length || !entity.isAlive()) return false;

  const before = words.slice(from, position).map((listed) => `${listed.text} `).join("").length;
  const selection: [number, number] = [before, before + words[position]!.text.length];
  mountWords(world, entity, file.library, file.asset, base, [from, to], { selection });
  return true;
}

function editableFile(world: World, entity: Entity): { library: AssetLibrary; asset: Asset } | null {
  const library = world.get(Library);
  const asset = library?.get(entity.get(AssetId)?.value ?? "");
  if (!library || !asset || asset.type !== "TRANSCRIPT" || isUrlSource(asset.source)) return null;
  return { library, asset };
}

function mountWords(
  world: World,
  entity: Entity,
  library: AssetLibrary,
  asset: Asset,
  base: Transcript,
  [from, to]: [number, number],
  at: { point?: Point; selection?: [number, number] },
): void {
  let current = base;
  let timer = 0;
  const save = () => {
    window.clearTimeout(timer);
    timer = 0;
    void saveCaptionTranscript(world, library, asset, current);
  };

  mountTextInput(world, entity, at.point, {
    value: listWords(base).slice(from, to).map((word) => word.text).join(" "),
    selection: at.selection,
    apply: (text) => {
      const next = replaceWords(base, from, to, text);
      getEditHistory(world).recordTranscript(asset.id, current, next);
      current = next;
      // Shown at once; the caption's own words catch up when the save reloads them.
      entity.set(Chars, { value: text });
      window.clearTimeout(timer);
      timer = window.setTimeout(save, SAVE_DELAY_MS);
    },
    done: () => {
      if (timer) save();
    },
  });
}

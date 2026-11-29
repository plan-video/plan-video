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
  resolveTranscript,
  stopPlayback,
  store,
} from "@plan.video/runtime";

import { getEditHistory } from "@/engine/history";
import { mountTextInput } from "@/engine/hud/text-input";
import { findShownWords, listWords, replaceWords } from "@/lib/caption-edit";
import { saveCaptionTranscript } from "@/lib/caption-transcript";

import type { Point } from "@plan.video/runtime";
import type { Entity, World } from "koota";

const SAVE_DELAY_MS = 200;

/** Types over the words a caption shows on the canvas. False when there are none it can change, as with a subtitle file. */
export async function editShownCaptionWords(world: World, entity: Entity, point: Point): Promise<boolean> {
  const library = world.get(Library);
  const asset = library?.get(entity.get(AssetId)?.value ?? "");
  if (!library || !asset || asset.type !== "TRANSCRIPT" || isUrlSource(asset.source)) return false;

  const scene = getSceneAncestor(entity);
  if (scene) stopPlayback(world, scene);

  const shown = entity.get(Chars)?.value ?? "";
  const frame = scene ? store(world, Computed).localTime[scene.id()] ?? 0 : 0;
  const time = getSourceFrameAt(entity, frame) / (world.get(FrameRate)?.value ?? 30);

  const base = await resolveTranscript(asset);
  const run = findShownWords(base, time, shown);
  if (!run || !entity.isAlive()) return false;
  const [from, to] = run;

  let current = base;
  let timer = 0;
  const save = () => {
    window.clearTimeout(timer);
    timer = 0;
    void saveCaptionTranscript(world, library, asset, current);
  };

  mountTextInput(world, entity, point, {
    value: listWords(base).slice(from, to).map((word) => word.text).join(" "),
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
  return true;
}

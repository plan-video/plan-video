/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Captions for part of a video: one clip's, or a line typed by hand. They join the captions that are there.

import { GENERATED_DIR, isUrlSource, type Transcript, type TranscriptWord } from "@plan.video/assets";
import {
  AssetId, Caption, Computed, FrameRate, Library, getEntityTree, getSceneAncestor, isGroup, isPaintEntity, resolveTranscript, Selected, setTranscriptDuration, store,
} from "@plan.video/runtime";

import { getEditHistory } from "@/engine/history";
import { clipMakesSound } from "@/engine/timeline";
import { authoredTime, trimIn, trimOut } from "@/engine/timing";
import { addSegments, replaceStretches, saidIn, typedLine } from "@/lib/caption-add";
import { transcriptEnd, type TimeRange } from "@/lib/caption-edit";
import { captionWritesSettled, saveCaptionTranscript } from "@/lib/caption-transcript";

import type { Entity, World } from "koota";

export const captionsIn = (world: World, scene: Entity): Entity | null =>
  [...world.query(Caption)].find((entity) => getSceneAncestor(entity) === scene) ?? null;

/** The clips with sound among `layers` and inside them. */
export function clipsWithSound(world: World, layers: Iterable<Entity>): Entity[] {
  const clips = new Set<Entity>();
  for (const layer of layers) {
    for (const entity of getEntityTree(world, layer)) if (!isGroup(entity) && !isPaintEntity(entity) && clipMakesSound(world, entity)) clips.add(entity);
  }
  return [...clips];
}

/** Those selected in `scene`. With the whole scene selected, none are. */
export function selectedClips(world: World, scene: Entity): Entity[] {
  return clipsWithSound(world, [...world.query(Selected)].filter((entity) => getSceneAncestor(entity) === scene));
}

type Words = { transcript: Transcript; aside: TranscriptWord[] };

/**
 * Changes the scene's captions, or has `insert` add a layer for them when there are none. `change` gets the words so
 * far and the scene time they count from. False when nothing changed.
 */
async function writeCaptions(world: World, scene: Entity, change: (words: Words, offset: number) => Words | null, insert: (src: string) => Entity | null): Promise<boolean> {
  const library = world.get(Library);
  if (!library) return false;

  const caption = captionsIn(world, scene);
  if (!caption) {
    const words = change({ transcript: [], aside: [] }, 0);
    if (!words) return false;
    const asset = await library.store(new Blob([JSON.stringify(words.transcript)], { type: "application/json" }), { name: "Captions.json", folder: GENERATED_DIR });
    if (words.aside.length > 0 && asset.type === "TRANSCRIPT") library.update(asset, { aside: words.aside });
    await library.flush();
    setTranscriptDuration(asset, transcriptEnd(words.transcript));
    return scene.isAlive() && insert(asset.path) !== null;
  }

  const asset = library.get(caption.get(AssetId)?.value ?? "");
  if (asset?.type !== "TRANSCRIPT" || isUrlSource(asset.source)) return false;
  await captionWritesSettled(asset.id);
  const before = await resolveTranscript(asset);
  if (!caption.isAlive()) return false;
  const fps = world.get(FrameRate)?.value ?? 30;
  const offset = (store(world, Computed).origin[caption.id()] ?? 0) / fps;
  const words = change({ transcript: before, aside: asset.aside ?? [] }, offset);
  if (!words) return false;

  // Synchronous up to the save: one step of the history.
  const added = words.transcript.filter((segment) => !before.includes(segment)).flatMap((segment) => segment.words);
  if (added.length > 0) showBetween(world, caption, Math.floor((added[0]!.start + offset) * fps), Math.ceil((transcriptEnd([{ text: "", words: added }]) + offset) * fps));
  getEditHistory(world).recordTranscript(asset.id, before, words.transcript);
  library.update(asset, { aside: words.aside });
  await saveCaptionTranscript(world, library, asset, words.transcript, "timeline");
  return true;
}

/** Captions trimmed shorter would hide words added past their ends. */
function showBetween(world: World, caption: Entity, from: number, to: number): void {
  const computed = store(world, Computed);
  if (from < (computed.start[caption.id()] ?? 0)) trimIn(world, caption, Math.max(from, computed.origin[caption.id()] ?? 0));
  const trimmed = authoredTime(world, caption, "end") !== undefined || authoredTime(world, caption, "sourceOut") !== undefined;
  if (trimmed && to > (computed.end[caption.id()] ?? 0)) trimOut(world, caption, to);
}

/** Puts what was heard in part of the scene in place of the words there. Everything is in seconds of the scene. */
export function writeHeard(world: World, scene: Entity, heard: Words, spans: readonly TimeRange[], insert: (src: string) => Entity | null): Promise<boolean> {
  return writeCaptions(world, scene, ({ transcript, aside }, offset) => {
    const moved = (word: TranscriptWord) => ({ ...word, start: word.start - offset, end: word.end - offset });
    const ranges = spans.map(([from, to]): TimeRange => [from - offset, to - offset]);
    // Captions that start later in the video have no place for words from before that.
    const fresh = heard.transcript.map((segment) => ({ ...segment, words: segment.words.map(moved).filter((word) => word.start >= 0) })).filter((segment) => segment.words.length > 0);
    return {
      transcript: replaceStretches(transcript, ranges, fresh),
      aside: [...aside.filter((word) => !saidIn(word, ranges)), ...heard.aside.map(moved)],
    };
  }, insert);
}

/** Adds a typed line where the playhead is, or the first free moment after. Gives when it ends, in seconds of the scene, or null when it wasn't added. */
export async function writeLine(world: World, scene: Entity, text: string, insert: (src: string) => Entity | null): Promise<number | null> {
  const fps = world.get(FrameRate)?.value ?? 30;
  const computed = store(world, Computed);
  const at = (computed.localTime[scene.id()] ?? 0) / fps;
  const end = (computed.end[scene.id()] ?? 0) / fps;
  let ends: number | null = null;
  const written = await writeCaptions(world, scene, ({ transcript, aside }, offset) => {
    const line = typedLine(transcript, at - offset, text, end - offset);
    if (!line) return null;
    ends = line.words.at(-1)!.end + offset;
    return { transcript: addSegments(transcript, [line]), aside };
  }, insert);
  return written ? ends : null;
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createRoot } from "solid-js";
import { SOURCE_ATTR } from "@plan.video/jsx";
import { Captions, Rect, Scene, SolidPaint, VideoPaint, getRuntimeDocument, insert, isSceneNode, renderAuthored, withDocument } from "@plan.video/reconciler";
import { Computed, FrameRate, Library, Playback, getActiveEntity, getParentEntity, setActive, setPlayhead, stopPlayback, store } from "@plan.video/runtime";

import { newCaptionWords } from "@/components/sidebar-right/inspector/caption-types";
import { getDocumentEditor } from "@/engine/editor";
import { NEW_HOOK, newHook } from "@/engine/hook";
import { DEFAULT_SCENE_FORMAT, emptyFormat, sceneFrame } from "@/engine/new-scene";
import { Unsaved } from "@/engine/traits";
import { t } from "@/lib/i18n";
import { prefersLessMotion } from "@/lib/motion";

import type { Entity, World } from "koota";
import type { ProjectDocument } from "@plan.video/reconciler";
import type { SceneNode } from "@plan.video/runtime";
import type { Size } from "@/engine/new-scene";

// Shipped with the app and silent: no sound means no waveform is written into the project's cache.
const CLIPS = {
  wide: { path: "/site/sunset.mp4", name: "sunset", width: 960, height: 540, seconds: 10, talks: false },
  tall: { path: "/site/stream-clip.mp4", name: "stream clip", width: 540, height: 960, seconds: 10, talks: true },
};
const CAPTIONS = "/tour/captions.json";
/** How far down the upright clip the hook sits: under the face, over the game's own bar. */
const HOOK_AT = 0.282;
/** Seconds in: the hook has landed and the first words are up. */
const SHOWN_AT = 2.2;

export type TourSample = { play: () => void; pause: () => void; remove: () => void };

function sceneSize(world: World, scene: Entity | null): Size {
  if (!scene) return emptyFormat();
  const computed = store(world, Computed);
  return {
    width: computed.width[scene.id()] ?? DEFAULT_SCENE_FORMAT.width,
    height: computed.height[scene.id()] ?? DEFAULT_SCENE_FORMAT.height,
  };
}

function clipFor(size: Size) {
  const clip = size.width >= size.height ? CLIPS.wide : CLIPS.tall;
  const scale = Math.min(size.width / clip.width, size.height / clip.height);
  const width = Math.round(clip.width * scale);
  const height = Math.round(clip.height * scale);
  return {
    name: clip.name,
    seconds: clip.seconds,
    talks: clip.talks,
    width,
    height,
    x: Math.round((size.width - width) / 2),
    y: Math.round((size.height - height) / 2),
    // A URL is resolved as a transient asset: kept in memory, never added to the project's library.
    src: new URL(clip.path, location.origin).href,
  };
}

/** Resolves the clip early (in memory, as `placeTourSample` will), so it is ready by the step that shows it. */
export function warmTourSample(world: World, scene: Entity | null): void {
  world.get(Library)?.resolve(clipFor(sceneSize(world, scene)).src).catch(() => undefined);
}

/**
 * Puts a clip, with captions and a hook, on `scene`, or on a new scene where the project has none, without touching the project:
 * built straight on the runtime document so the file and the history never hear of it, marked `Unsaved`
 * so no save writes it, and its own edits set aside.
 */
export function placeTourSample(world: World, scene: Entity | null): TourSample | null {
  const runtime = getRuntimeDocument(world);
  const size = sceneSize(world, scene);
  const clip = clipFor(size);
  const target = scene ? runtime.node(scene) : runtime.stage;
  let made = 0;
  const tops: Entity[] = [];
  const document: ProjectDocument<SceneNode> = {
    stage: runtime.stage,
    createElement: (tag) => {
      const node = runtime.createElement(tag);
      if (isSceneNode(node) && node !== runtime.stage) {
        runtime.setProperty(node, SOURCE_ATTR, `tour-sample:${++made}`);
        node.entity.add(Unsaved);
      }
      return node;
    },
    setProperty: (node, name, value) => runtime.setProperty(node, name, value),
    createTextNode: (text) => runtime.createTextNode(text),
    replaceText: (node, text) => runtime.replaceText(node, text),
    isTextNode: (node) => runtime.isTextNode(node),
    insertNode: (parent, node, anchor) => {
      runtime.insertNode(parent, node, anchor);
      if (parent === target && isSceneNode(node)) tops.push(node.entity);
    },
    removeNode: (parent, node) => runtime.removeNode(parent, node),
    getParentNode: (node) => runtime.getParentNode(node),
    getFirstChild: (node) => runtime.getFirstChild(node),
    getNextSibling: (node) => runtime.getNextSibling(node),
  };

  const hook = () => {
    const node = newHook(t("Wait for it"), NEW_HOOK.look, size, clip.seconds);
    node.props.y = Math.round(clip.y + clip.height * HOOK_AT - (node.props.height as number) / 2);
    return node;
  };
  const video = () => (
    <>
      <Rect name={clip.name} keepAspectRatio x={clip.x} y={clip.y} width={clip.width} height={clip.height}>
        <VideoPaint src={clip.src} />
      </Rect>
      {clip.talks && (
        <>
          <Captions src={new URL(CAPTIONS, location.origin).href} look="commentary" words={newCaptionWords(undefined)} />
          {renderAuthored(hook())}
        </>
      )}
    </>
  );
  // Where the empty project's placeholder frame stands, so the canvas doesn't move.
  const frame = sceneFrame(size);

  const dispose = createRoot((dispose) => {
    withDocument(document, () =>
      insert(
        target,
        scene ? video : () => (
          <Scene name={t("Scene")} x={frame.x} y={frame.y} width={frame.width} height={frame.height}>
            <SolidPaint color="#000000" />
            {video()}
          </Scene>
        ),
        null,
      ),
    );
    return dispose;
  });
  dispose();

  const [first] = tops;
  if (!first) return null;
  if (!scene) setActive(world, first);
  const playhead = scene ? (scene.get(Computed)?.localTime ?? 0) : 0;
  const playing = scene ?? first;
  const pause = () => {
    stopPlayback(world, playing);
    setPlayhead(world, playing, SHOWN_AT * (world.get(FrameRate)?.value ?? 30));
  };
  pause();
  const editor = getDocumentEditor(world);
  const releases = tops.map((top) => editor.aside(top, () => undefined));

  return {
    play: () => {
      if (!prefersLessMotion() && playing.has(Playback)) playing.set(Playback, { playing: true, speed: 1 });
    },
    pause,
    remove: () => {
      for (const release of releases) release();
      if (scene?.isAlive()) {
        stopPlayback(world, scene);
        setPlayhead(world, scene, playhead);
      }
      for (const top of tops) {
        if (!top.isAlive()) continue;
        if (getActiveEntity(world) === top) setActive(world, null);
        const parent = getParentEntity(top) ?? runtime.stage.entity;
        runtime.removeNode(runtime.node(parent), runtime.node(top));
      }
    },
  };
}

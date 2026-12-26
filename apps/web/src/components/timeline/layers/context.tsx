/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createContext, createEffect, createSignal, onCleanup, useContext, type JSX, type Signal } from "solid-js";
import { useQuery, useWorld } from "@plan.video/koota-solid";
import { ClipDragOrigin, Computed, Expanded, getEntityTree, getTimelineOrigin, isMask, isSequence } from "@plan.video/runtime";

import { clearEmptiedRows } from "@/engine/emptied-rows";
import { useEditor, useTimelineIndex } from "@/engine/hooks";
import { useTimeline } from "@/context/timeline";
import { makeRoomInSequences } from "@/engine/overlap";
import { authoredTime, moveEntityTo } from "@/engine/timing";
import { TimelineSurface } from "@/engine/timeline/surface";
import { assert, clamp } from "@/utils";
import { clipDropTarget, flattenRows, getListBottom, hitRows, homeRow, movingBottomFirst, resolveGap } from "./drag";

import type { Entity } from "koota";
import type { DropTarget, FlatRow, GapContext, LayerDrag } from "./drag";

const DRAG_THRESHOLD_PX = 4;
const AUTO_SCROLL_ZONE_PX = 28;
const AUTO_SCROLL_MAX_STEP_PX = 8;
const EXPAND_DWELL_MS = 600;

type LayerContextValue = {
  resized: Signal<Entity | null>;
  drag: LayerDrag;
}

const LayerContext = createContext<LayerContextValue>();

type Held = { entity: Entity; forbidden: Set<Entity>; isMask: boolean };

// Rows never move while the pointer is down; the document is only written on release, through
// `editor.reparent`, so the drop is one undo step.
export function LayerContextProvider(props: { children: JSX.Element }) {
  const world = useWorld();
  const editor = useEditor();
  const timeline = useTimeline();
  const index = useTimelineIndex();

  const resized = createSignal<Entity | null>(null);
  const [dragging, setDragging] = createSignal<Entity | null>(null);
  const [target, setTarget] = createSignal<DropTarget | null>(null);

  let pending: { entity: Entity; startX: number; startY: number } | null = null;
  let active: Held | null = null;
  let dwell: { entity: Entity; since: number } | null = null;
  let pointerX = 0;
  let pointerY = 0;
  let dirty = false;
  let raf = 0;

  const begin = (event: PointerEvent, entity: Entity): void => {
    if (pending !== null || active !== null) return;

    pending = { entity, startX: event.clientX, startY: event.clientY };
    pointerX = event.clientX;
    pointerY = event.clientY;

    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp);
    document.addEventListener('keydown', handleKey, true);
  };

  const activate = (entity: Entity): void => {
    active = {
      entity,
      forbidden: new Set(getEntityTree(world, entity)),
      isMask: isMask(entity),
    };
    dirty = true;
    setDragging(entity);
    raf = requestAnimationFrame(tick);
  };

  const handleMove = (event: PointerEvent): void => {
    if ((event.buttons & 1) === 0) return handleUp();

    pointerX = event.clientX;
    pointerY = event.clientY;
    dirty = true;

    if (pending !== null && active === null) {
      const distance = Math.hypot(pointerX - pending.startX, pointerY - pending.startY);
      if (distance >= DRAG_THRESHOLD_PX) activate(pending.entity);
    }
  };

  const handleUp = (): void => {
    const held = active;
    const drop = target();
    cleanup();
    if (held !== null && drop !== null) clearEmptiedRows(world, () => performDrop(held.entity, drop));
  };

  const handleKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || active === null) return;
    event.stopPropagation();
    cleanup();
  };

  const cleanup = (): void => {
    document.removeEventListener('pointermove', handleMove);
    document.removeEventListener('pointerup', handleUp);
    document.removeEventListener('keydown', handleKey, true);
    cancelAnimationFrame(raf);

    pending = null;
    active = null;
    dwell = null;
    dirty = false;
    setDragging(null);
    setTarget(null);
  };

  const tick = (): void => {
    raf = requestAnimationFrame(tick);
    if (active === null) return;

    autoScroll();

    // The dwell fires on quiet frames too — holding still is the gesture.
    if (dwell !== null && performance.now() - dwell.since >= EXPAND_DWELL_MS) {
      const entity = dwell.entity;
      dwell = null;
      dirty = true;
      editor.editProperty(entity, 'expanded', true);
    }

    if (!dirty) return;
    dirty = false;
    updateTarget();
  };

  const autoScroll = (): void => {
    const viewport = document.querySelector<HTMLElement>('[data-timeline-layers-viewport]');
    if (!viewport) return;

    const rect = viewport.getBoundingClientRect();
    let step = 0;

    if (pointerY < rect.top + AUTO_SCROLL_ZONE_PX) {
      step = -Math.min(AUTO_SCROLL_MAX_STEP_PX, (rect.top + AUTO_SCROLL_ZONE_PX - pointerY) * 0.2);
    } else if (pointerY > rect.bottom - AUTO_SCROLL_ZONE_PX) {
      step = Math.min(AUTO_SCROLL_MAX_STEP_PX, (pointerY - (rect.bottom - AUTO_SCROLL_ZONE_PX)) * 0.2);
    }

    if (step !== 0) {
      timeline.scrollBy(step);
      dirty = true;
    }
  };

  const measure = (held: Held) => {
    const layersEl = document.querySelector<HTMLElement>('[data-timeline-layers]');
    const viewportEl = document.querySelector<HTMLElement>('[data-timeline-layers-viewport]');
    const { root, layers } = index();
    if (!layersEl || !viewportEl || root === null) return null;

    const rowEls = layersEl.querySelectorAll<HTMLElement>('[data-layer-row]');
    const flat = flattenRows(layers, root);

    // The index rebuilding mid-frame can briefly disagree with the DOM: skip the frame rather than mis-pair rows and rects.
    if (rowEls.length !== flat.length || flat.length === 0) return null;

    const rows: FlatRow[] = flat.map((row, i) => ({ ...row, rect: rowEls[i]!.getBoundingClientRect() }));
    const containerRect = layersEl.getBoundingClientRect();
    const viewportRect = viewportEl.getBoundingClientRect();
    const context: GapContext = {
      root,
      dragged: held.entity,
      forbidden: held.forbidden,
      draggedIsMask: held.isMask,
      containerRect,
      listBottom: getListBottom(layersEl, containerRect),
    };
    return { rows, context, y: clamp(pointerY, viewportRect.top, viewportRect.bottom - 1) };
  };

  const updateTarget = (): void => {
    const measured = active === null ? null : measure(active);
    if (measured === null) {
      dwell = null;
      setTarget(null);
      return;
    }
    const { rows, context, y } = measured;
    const { containerRect } = context;

    const hit = hitRows(rows, y, context.forbidden);

    if (hit.kind === 'inside') {
      const { node, rect } = hit.row;

      // Dropping into a collapsed container is blind, so hovering long enough opens it.
      if (node.expandable && !node.expanded) {
        if (dwell?.entity !== node.entity) dwell = { entity: node.entity, since: performance.now() };
      } else {
        dwell = null;
      }

      setTarget({
        kind: 'inside',
        parent: node.entity,
        top: rect.top - containerRect.top,
        height: rect.height,
      });
      return;
    }

    dwell = null;
    setTarget(resolveGap(hit.index, rows, pointerX, context));
  };

  const performDrop = (entity: Entity, drop: DropTarget): void => {
    if (drop.kind === 'line') {
      editor.reparent(entity, drop.parent, drop.anchor);
      return;
    }

    if (!editor.reparent(entity, drop.parent)) return;
    // A sequence keeps its clips on one line, so the ones the drop lands on make room.
    if (isSequence(drop.parent)) makeRoomInSequences(world, [entity]);
    if (!drop.parent.has(Expanded)) editor.editProperty(drop.parent, 'expanded', true);
  };

  // Clips dragged along the timeline itself also go to the row they are let go over, as in other editors.
  const clipDrags = useQuery(ClipDragOrigin);
  const [wide, setWide] = createSignal(false);
  let follow: Held | null = null;
  let followRaf = 0;

  createEffect(() => {
    if (clipDrags().length === 0 || follow !== null || active !== null) return;
    const entity = world.get(TimelineSurface)?.press?.clip;
    if (!entity?.isAlive()) return;

    follow = { entity, forbidden: new Set(), isMask: isMask(entity) };
    setWide(true);
    document.addEventListener('pointermove', handleFollowMove);
    document.addEventListener('pointerup', handleFollowUp);
    document.addEventListener('keydown', handleFollowKey, true);
  });

  const handleFollowMove = (event: PointerEvent): void => {
    pointerX = event.clientX;
    pointerY = event.clientY;
    dirty = true;
    if (followRaf === 0) followRaf = requestAnimationFrame(followTick);
  };

  const followTick = (): void => {
    followRaf = requestAnimationFrame(followTick);
    if (follow === null) return;
    if (target() !== null) autoScroll();
    if (!dirty) return;
    dirty = false;

    const held = heldClips(follow);
    const measured = held === null ? null : measure(held);
    if (measured === null) return void setTarget(null);
    const { rows, context, y } = measured;
    setTarget(clipDropTarget(rows, y, homeRow(rows, follow.entity), context));
  };

  // Masks stack apart from other clips, so a selection mixing the two has no one place to go.
  const heldClips = (pressed: Held): Held | null => {
    const clips = [...world.query(ClipDragOrigin)];
    if (clips.some((clip) => isMask(clip) !== pressed.isMask)) return null;
    return { ...pressed, forbidden: new Set(clips.flatMap((clip) => getEntityTree(world, clip))) };
  };

  const handleFollowUp = (): void => {
    const pressed = follow;
    const drop = target();
    endFollow();
    if (pressed === null || drop === null || heldClips(pressed) === null) return;

    const clips = [...world.query(ClipDragOrigin)];
    const moving = movingBottomFirst(measure(pressed)?.rows ?? [], clips);
    // Where the drag left each in time, read before any moves, so going to another row keeps them there.
    const times = moving.map((clip) => {
      const authored = authoredTime(world, clip, 'start');
      return authored === undefined ? (clip.get(Computed)?.start ?? 0) : getTimelineOrigin(clip) + authored;
    });

    clearEmptiedRows(world, () => moving.forEach((clip, i) => {
      performDrop(clip, drop);
      if (!isSequence(drop.parent)) moveEntityTo(world, clip, times[i]!);
    }));
  };

  const handleFollowKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') endFollow();
  };

  const endFollow = (): void => {
    document.removeEventListener('pointermove', handleFollowMove);
    document.removeEventListener('pointerup', handleFollowUp);
    document.removeEventListener('keydown', handleFollowKey, true);
    cancelAnimationFrame(followRaf);
    followRaf = 0;
    follow = null;
    dirty = false;
    setWide(false);
    setTarget(null);
  };

  onCleanup(cleanup);
  onCleanup(endFollow);

  return (
    <LayerContext.Provider value={{ resized, drag: { dragging, target, begin, wide } }}>
      {props.children}
    </LayerContext.Provider>
  );
}

export function useLayerContext() {
  const context = useContext(LayerContext);
  assert(context, 'useLayerContext must be used within a LayerContextProvider');
  return context;
}

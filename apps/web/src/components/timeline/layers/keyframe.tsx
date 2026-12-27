/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createMemo, Show } from 'solid-js';
import { useTag, useTrait, useWorld } from '@plan.video/koota-solid';
import { trackProperty } from '@plan.video/reconciler';
import {
  Cache,
  Computed,
  Hovering,
  Keyframe as KeyframeTrait,
  KeyframeTrack,
  Selected,
  findClosestParentGeometry,
  getActiveEntity,
  setPlayhead,
  timelineFrameAtSource,
  readSpeedCurve,
} from '@plan.video/runtime';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Keyframe } from '@/components/ui/keyframe';
import { Tooltip, TooltipContent, TooltipPortal, TooltipTrigger } from '@/components/ui/tooltip';
import { useDerived, useEditor } from '@/engine/hooks';
import { selectKeyframeTrack } from '@/engine/keyframes';
import { KEYFRAME_TRACK_HEIGHT } from '@/engine/timeline';
import { msg, t } from '@/lib/i18n';
import { setRowHover } from './hover';
import { Lane } from './lane';
import { RowLabel } from './row-label';

import type { Entity } from 'koota';
import type { PropertyPath } from '@plan.video/runtime';
import type { LayerRowProps } from './layer';

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

export function KeyframeLayer(props: LayerRowProps) {
  const world = useWorld();
  const editor = useEditor();

  const entity = () => props.layer.entity;

  const track = useTrait(entity, KeyframeTrack);
  const path = () => (track()?.property ?? '') as PropertyPath;
  const property = () => trackProperty(path());
  const target = () => track()?.target ?? null;

  const hovering = useTag(entity, Hovering);
  const selected = useTag(entity, Selected);

  // Authored in the clip's own time, so they move with it and run at its speed; put back on the scene's
  // the way `getNodeLocalFrame` takes them off it.
  const frames = useDerived(
    () => {
      const clip = findClosestParentGeometry(entity());
      if (!clip) return [];
      const computed = clip.get(Computed);
      if (!computed) return [];

      const rate = computed.playbackRate || 1;
      const curve = readSpeedCurve(clip);

      return (entity().get(Cache)?.keyframes ?? [])
        .map((keyframe) => {
          const time = keyframe.get(KeyframeTrait)?.time ?? 0;
          return curve.keys.length > 0 ? timelineFrameAtSource(clip, time) : computed.origin + time / rate;
        })
        .sort((a, b) => a - b);
    },
    (prev, next) => prev.length === next.length && prev.every((frame, i) => frame === next[i]),
  );

  const now = useDerived(() => {
    const scene = getActiveEntity(world);
    return scene === null ? 0 : (scene.get(Computed)?.localTime ?? 0);
  });

  const previous = createMemo(() => [...frames()].reverse().find((frame) => frame < now()));
  const next = createMemo(() => frames().find((frame) => frame > now()));

  const goTo = (frame: number | undefined) => {
    const scene = getActiveEntity(world);
    if (scene === null || frame === undefined) return;
    setPlayhead(world, scene, frame);
  };

  const handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    selectKeyframeTrack(editor, entity(), e.shiftKey || (MAC ? e.metaKey : e.ctrlKey));
  };

  return (
    <div
      class="relative w-full select-none flex items-center text-muted-foreground justify-end pr-0.5"
      onPointerEnter={() => setRowHover(world, entity())}
      onPointerLeave={() => setRowHover(world, null)}
      onPointerDown={handlePointerDown}
      style={{ height: KEYFRAME_TRACK_HEIGHT + 'px' }}
    >
      <Lane selected={selected()} hovered={hovering()} nested={props.ancestorSelected} />
      <RowLabel>{t(formatProperty(path()))}</RowLabel>
      <div class="relative flex items-center shrink-0">
        <Tooltip placement="top">
          <TooltipTrigger
            as={Button}
            variant="ghost"
            size="icon"
            disabled={previous() === undefined}
            onClick={() => goTo(previous())}
          >
            <Icon name="caret-left" class="size-6" />
          </TooltipTrigger>
          <TooltipPortal>
            <TooltipContent>{t("Previous keyframe")}</TooltipContent>
          </TooltipPortal>
        </Tooltip>
        <Show when={property() && target()}>
          {(holder) => <Keyframe property={property()!} target={holder() as Entity} />}
        </Show>
        <Tooltip placement="top">
          <TooltipTrigger
            as={Button}
            variant="ghost"
            size="icon"
            disabled={next() === undefined}
            onClick={() => goTo(next())}
          >
            <Icon name="caret-right" class="size-6" />
          </TooltipTrigger>
          <TooltipPortal>
            <TooltipContent>{t("Next keyframe")}</TooltipContent>
          </TooltipPortal>
        </Tooltip>
      </div>
    </div>
  )
}

/** The same names the inspector puts on these controls, so the two agree. */
const PROPERTY_NAMES: Partial<Record<PropertyPath, string>> = {
  'position.x': msg('Position X'),
  'position.y': msg('Position Y'),
  'offset.x': msg('Offset X'),
  'offset.y': msg('Offset Y'),
  'scale': msg('Scale'),
  'scale.x': msg('Scale X'),
  'scale.y': msg('Scale Y'),
  'skew.x': msg('Skew X'),
  'skew.y': msg('Skew Y'),
  'rotation': msg('Rotation'),
  'width': msg('Width'),
  'height': msg('Height'),
  'opacity': msg('Opacity'),
  'color': msg('Color'),
  'blur': msg('Blur'),
  'volume': msg('Volume'),
  'playbackRate': msg('Speed'),
  'stroke.width': msg('Stroke Width'),
  'vertexRadius': msg('Radius'),
  'mixedVertexRadius.topLeft': msg('Radius TL'),
  'mixedVertexRadius.topRight': msg('Radius TR'),
  'mixedVertexRadius.bottomRight': msg('Radius BR'),
  'mixedVertexRadius.bottomLeft': msg('Radius BL'),
  'stop.offset': msg('Offset'),
  'effect.value': msg('Value'),
  'chars': msg('Text'),
};

// In English (show it through t()). A path with no name of its own falls back to its last segment as words.
export function formatProperty(path: string): string {
  if (!path) return '';

  return PROPERTY_NAMES[path as PropertyPath] ?? path
    .split('.')
    .pop()!
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (first) => first.toUpperCase())
    .trim();
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createEffect, createMemo, Index, on, onCleanup, onMount, Show } from 'solid-js';
import { RULER_HEIGHT, SCROLLBAR_LANE } from '@/engine/timeline';
import { useEditor, useTimelineIndex } from '@/engine/hooks';
import { useTimeline } from '@/context/timeline';
import { useLayout } from '@/context/layout';
import { PANELS_MOVE_MS } from '@/lib/motion';
import { Layer } from './layer';
import { LayerContextProvider } from './context';
import { DropIndicator } from './drop-indicator';
import { EmptyRowNames, useTimelineEmpty } from '../empty-rows';

export function Layers() {
  const editor = useEditor();
  const timeline = useTimeline();
  const index = useTimelineIndex();
  const { timelineMinimized } = useLayout();

  const layers = createMemo(() => index().layers);
  const empty = useTimelineEmpty();

  const handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    editor.clearSelection();
  };

  // The rows are still there while the panel slides shut over them.
  createEffect(on(timelineMinimized, (minimized, before) => {
    if (!minimized || before === undefined) return timeline.setMinimized(minimized);
    const timer = setTimeout(() => timeline.setMinimized(true), PANELS_MOVE_MS);
    onCleanup(() => clearTimeout(timer));
  }));

  onMount(timeline.mount);
  onCleanup(timeline.unmount);

  return (
    <div class="relative z-10 size-full" data-tour="timeline">
      {/* Sideways overflow stays visible so row labels and the rename field can reach over the tracks. */}
      <div
        class="grid grid-cols-1 h-full absolute inset-0 overflow-x-visible overflow-y-clip"
        on:wheel={timeline.scroll}
        // minmax(0, …): a bare 1fr row grows to fit every layer, so the rows would never overflow and scroll.
        style={{ 'grid-template-rows': `${RULER_HEIGHT}px minmax(0, 1fr)` }}
        data-timeline-layers-container
      >
        <div />
        <div data-timeline-layers-viewport class="relative h-full z-0 overflow-x-visible overflow-y-clip">
          <Show when={empty()}>
            <EmptyRowNames />
          </Show>
          <div
            data-timeline-layers
            class="min-h-full group/layers flex flex-col"
            // The scrollbar's lane, so the last row can be scrolled clear of it.
            style={{ 'padding-bottom': `${SCROLLBAR_LANE}px` }}
            onPointerDown={handlePointerDown}
          >
            <LayerContextProvider>
              <Index each={layers()}>
                {(layer) => <Layer layer={layer()} />}
              </Index>
              <DropIndicator />
            </LayerContextProvider>
          </div>
        </div>
      </div>
    </div>
  );
}

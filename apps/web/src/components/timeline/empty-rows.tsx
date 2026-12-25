/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** Stand-in rows for a timeline with nothing in it, the size and colour of the layers that replace them. */

import { For, Show } from 'solid-js';
import FilmIcon from 'lucide-solid/icons/film';
import { useTrait, useWorld } from '@plan.video/koota-solid';
import { Root, Source } from '@plan.video/runtime';
import { useTimelineIndex } from '@/engine/hooks';
import { CLIP_INSET, DEFAULT_CLIP_HEIGHT, DEFAULT_VIDEO_HEIGHT, LANE_OPACITY, RULER_HEIGHT, TIMELINE_GUTTER_WIDTH } from '@/engine/timeline';
import { useLayout } from '@/context/layout';
import { msg, t } from '@/lib/i18n';
import { Lane } from './layers/lane';

const VIDEO = msg('Video');

const ROWS = [
  { name: msg('Text'), height: DEFAULT_CLIP_HEIGHT },
  { name: VIDEO, height: DEFAULT_VIDEO_HEIGHT },
  { name: msg('Audio'), height: DEFAULT_CLIP_HEIGHT },
];

export function useTimelineEmpty(): () => boolean {
  const world = useWorld();
  const index = useTimelineIndex();
  const { timelineMinimized } = useLayout();
  // No source yet means the project is still opening, and its layers are on their way.
  const source = useTrait(world.get(Root)!, Source);
  return () => !!source()?.value && index().layers.length === 0 && !timelineMinimized();
}

export function EmptyRowNames() {
  return (
    <div class="pointer-events-none absolute inset-x-0 top-0 select-none">
      <For each={ROWS}>
        {(row) => (
          <div class="relative flex items-center pl-4 text-[11px] text-muted-foreground" style={{ height: `${row.height}px` }}>
            <Lane selected={false} hovered={false} nested={false} />
            <span class="relative truncate">{t(row.name)}</span>
          </div>
        )}
      </For>
    </div>
  );
}

export function EmptyRows(props: { hint: boolean }) {
  return (
    <div class="pointer-events-none absolute inset-0 overflow-hidden select-none" style={{ top: `${RULER_HEIGHT}px` }}>
      <For each={ROWS}>
        {(row) => (
          <div class="relative" style={{ height: `${row.height}px` }}>
            <div class="absolute inset-x-0 bg-accent" style={{ top: `${CLIP_INSET}px`, bottom: `${CLIP_INSET}px`, opacity: LANE_OPACITY.rest }} />
            <Show when={props.hint && row.name === VIDEO}>
              {/* Pulled left by half the layer column, so it sits in the middle of the whole timeline. */}
              <div
                class="absolute inset-0 flex items-center justify-center gap-2 text-xs text-muted-foreground"
                style={{ translate: `-${TIMELINE_GUTTER_WIDTH / 2}px` }}
              >
                <FilmIcon class="size-4" stroke-width={1.75} />
                {t('Drop media here')}
              </div>
            </Show>
          </div>
        )}
      </For>
    </div>
  );
}

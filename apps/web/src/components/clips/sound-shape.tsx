/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For } from "solid-js";

import { renderSoundFx, type SoundFxId } from "@/lib/sound-fx";

const BARS = 28;
const shapes = new Map<SoundFxId, number[]>();

/** The loudest moment in each of `BARS` stretches of a made sound, 0–1. */
function soundShape(id: SoundFxId): number[] {
  let shape = shapes.get(id);
  if (!shape) {
    const [left] = renderSoundFx(id);
    const size = left.length / BARS;
    shape = Array.from({ length: BARS }, (_, bar) => {
      let peak = 0;
      for (let i = Math.floor(bar * size); i < Math.floor((bar + 1) * size); i++) peak = Math.max(peak, Math.abs(left[i]!));
      return peak;
    });
    const most = Math.max(...shape) || 1;
    shape = shape.map((peak) => peak / most);
    shapes.set(id, shape);
  }
  return shape;
}

export function SoundShape(props: { id: SoundFxId }) {
  return (
    <svg viewBox={`0 0 ${BARS} 20`} preserveAspectRatio="none" class="size-full" aria-hidden="true">
      <For each={soundShape(props.id)}>
        {(peak, bar) => {
          const height = Math.max(1, peak * 16);
          return <rect x={bar() + 0.25} width={0.5} y={10 - height / 2} height={height} rx={0.25} fill="currentColor" />;
        }}
      </For>
    </svg>
  );
}

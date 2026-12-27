/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For } from "solid-js";

import type { SoundFx } from "@/lib/sound-fx";

export function SoundShape(props: { sound: SoundFx }) {
  return (
    <svg viewBox={`0 0 ${props.sound.shape.length} 20`} preserveAspectRatio="none" class="size-full" aria-hidden="true">
      <For each={props.sound.shape}>
        {(peak, bar) => {
          const height = Math.max(1, peak * 0.16);
          return <rect x={bar() + 0.25} width={0.5} y={10 - height / 2} height={height} rx={0.25} fill="currentColor" />;
        }}
      </For>
    </svg>
  );
}

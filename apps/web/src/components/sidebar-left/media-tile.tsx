/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import type FolderIcon from "lucide-solid/icons/folder";

/** In place of the tiles: why there are none, and what to do about it. */
export function MediaNotice(props: { icon: typeof FolderIcon; title: string; text?: string; alert?: boolean; children?: JSX.Element }) {
  return (
    <div class="flex h-full min-h-64 flex-col items-center justify-center gap-5 px-6 pb-8 text-center">
      <span class="grid size-12 place-items-center rounded-xl bg-secondary text-foreground inset-ring-1 inset-ring-white/6" aria-hidden="true">
        <Dynamic component={props.icon} class="size-5.5" stroke-width={1.6} />
      </span>
      <div class="flex max-w-72 flex-col gap-1.5" role={props.alert ? "alert" : undefined}>
        <p class="text-xs leading-4 font-450 text-balance text-foreground">{props.title}</p>
        <Show when={props.text}>
          <p class="text-xs leading-4 text-balance text-muted-foreground">{props.text}</p>
        </Show>
      </div>
      {props.children}
    </div>
  );
}

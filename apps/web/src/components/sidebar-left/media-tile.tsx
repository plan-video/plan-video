/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// One look for everything in Media that can go on the timeline: the project's files, and clips to add to it.

import { Show, type Component, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import CheckIcon from "lucide-solid/icons/check";
import PauseIcon from "lucide-solid/icons/pause";
import PlayIcon from "lucide-solid/icons/play";
import PlusIcon from "lucide-solid/icons/plus";

import { Icon } from "@/components/ui/icon";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { tw } from "@/lib/tw";

/** Two across in the narrowest panel, and bigger pictures before more of them. */
export const MEDIA_GRID = { "grid-template-columns": "repeat(auto-fill, minmax(max(min(188px, 45%), 18%), 1fr))" };
/** For a handful, so they fill the panel. */
export const MEDIA_GRID_FEW = { "grid-template-columns": "repeat(2, minmax(0, 1fr))" };
export const MEDIA_GRID_CLASS = "grid gap-x-3 gap-y-4";

/** `data-selected` and `data-drop-target` draw the ring. */
export const TILE_PICTURE = tw`relative aspect-video w-full overflow-clip rounded-lg bg-muted before:pointer-events-none before:absolute before:inset-0 before:z-10 before:rounded-lg before:inset-ring-1 before:inset-ring-white/8 after:pointer-events-none after:absolute after:inset-0 after:z-10 after:rounded-lg after:opacity-0 after:ring-2 after:ring-inset after:ring-ring data-[drop-target=true]:after:opacity-100 data-[selected=true]:after:opacity-100`;
export const TILE_NAME = "text-xs leading-4 text-foreground";

export const FIELD = "flex h-7 min-w-0 items-center gap-1 rounded-md bg-input px-1 transition-colors has-[input:focus]:ring-1 has-[input:focus]:ring-ring hover:bg-secondary";
export const FIELD_INPUT = "h-full min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground";

/** How long it is, or how many are in it. */
export function TileCorner(props: { children: JSX.Element }) {
  return (
    <span class="pointer-events-none absolute right-1.5 bottom-1.5 z-20 flex h-4.5 items-center rounded bg-black/75 px-1.25 text-xxs font-medium text-white tabular-nums">
      {props.children}
    </span>
  );
}

/** It's somewhere in the video already. */
export function TileUsed() {
  return (
    <span class="absolute bottom-1.5 left-1.5 z-20 grid size-4.5 place-items-center rounded bg-black/75 text-white" role="img" aria-label={t("In your video")} title={t("In your video")}>
      <CheckIcon class="size-3" stroke-width={3} />
    </span>
  );
}

export function TilePlay(props: { class?: string; playing?: boolean }) {
  return (
    <span class={cx("pointer-events-none absolute inset-0 z-10 m-auto grid size-9 place-items-center rounded-full bg-white text-black opacity-0 transition-opacity motion-reduce:transition-none pointer-coarse:hidden", props.class, props.playing && "opacity-100 pointer-coarse:grid")} aria-hidden="true">
      <Show when={props.playing} fallback={<PlayIcon class="size-4 translate-x-px fill-current" stroke-width={0} />}>
        <PauseIcon class="size-4 fill-current" stroke-width={0} />
      </Show>
    </span>
  );
}

/** `class` says when it shows; always on a touch screen, and while it's being added. */
export function TileAdd(props: { name: string; adding?: boolean; class?: string; onAdd(event: MouseEvent): void }) {
  return (
    <button
      type="button"
      disabled={props.adding}
      aria-label={`${t("Insert at playhead")}: ${props.name}`}
      title={t("Insert at playhead")}
      class={cx(
        "absolute top-1.5 right-1.5 z-20 grid size-7 place-items-center rounded-md bg-black/75 text-white outline-none transition-[opacity,background-color] hover:bg-primary focus-visible:opacity-100 focus-ring motion-reduce:transition-none pointer-coarse:opacity-100",
        !props.adding && cx("opacity-0", props.class),
      )}
      onClick={(event) => props.onAdd(event)}
    >
      <Show when={props.adding} fallback={<PlusIcon class="size-4" stroke-width={2} />}>
        <Icon name="spinner-loader" class="size-4.5 animate-spin" />
      </Show>
    </button>
  );
}

/** In place of the tiles: why there are none, and what to do about it. */
export function MediaNotice(props: { icon: Component<{ class?: string; "stroke-width"?: string | number }>; title: string; text?: string; alert?: boolean; children?: JSX.Element }) {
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

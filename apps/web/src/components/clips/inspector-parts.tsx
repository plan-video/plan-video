/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Pieces the clip inspector's tabs share.

import { For, Show, createEffect, createSignal, onCleanup, type JSX } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { SliderRow } from "@/components/ui/slider-row";
import { LINE_COLORS } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";

/** A small still of the clip's video for the style tiles to sit on; null until the video has a frame, or if it can't be read. */
export function useStill(source: () => HTMLVideoElement | null) {
  const [still, setStill] = createSignal<string | null>(null);
  createEffect(() => {
    const video = source();
    if (!video) return;
    let done = false;
    const grab = () => {
      if (done || video.readyState < 2 || !video.videoWidth) return;
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = Math.round((320 * video.videoHeight) / video.videoWidth);
      try {
        canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
        setStill(canvas.toDataURL("image/jpeg", 0.75));
        done = true;
      } catch {
        setStill(null);
      }
    };
    grab();
    for (const event of ["loadeddata", "seeked"]) video.addEventListener(event, grab);
    onCleanup(() => {
      for (const event of ["loadeddata", "seeked"]) video.removeEventListener(event, grab);
    });
  });
  return still;
}

/** The backdrop of a style tile: the clip's own picture, a little dimmed as a feed under captions reads, else a plain dark one. */
export const tileBackdrop = (still: string | null | undefined): JSX.CSSProperties =>
  still ? { "background-image": `linear-gradient(rgba(0,0,0,0.3), rgba(0,0,0,0.3)), url(${still})`, "background-size": "cover", "background-position": "center" } : {};

/** A look on a plain backdrop, its name under it: one choice among several, or with no `active` a button that adds it. */
export function Tile(props: { label: string; active?: boolean; class?: string; labelClass?: string; backdrop?: string | null; onHover?(on: boolean): void; onPick(): void; children: JSX.Element }) {
  return (
    <button
      type="button"
      role={props.active === undefined ? undefined : "radio"}
      aria-checked={props.active}
      class="group flex min-w-0 flex-col items-center gap-1.5 rounded-lg text-xxs outline-none focus-ring"
      onPointerEnter={() => props.onHover?.(true)}
      onPointerLeave={() => props.onHover?.(false)}
      onClick={props.onPick}
    >
      <span
        class={cx("relative isolate grid w-full place-items-center overflow-hidden rounded-md bg-[#26272a] ring-offset-2 ring-offset-(--plane-surface-1) transition-shadow", props.class ?? "h-12")}
        classList={{ "ring-2 ring-primary": props.active, "group-hover:ring-1 group-hover:ring-(--plane-border-strong)": !props.active }}
      >
        <Show when={props.backdrop}>{(src) => <img src={src()} alt="" class="absolute inset-0 -z-10 size-full scale-110 object-cover blur-[3px] brightness-[0.6]" />}</Show>
        {props.children}
      </span>
      <span class={cx("w-full truncate text-center", props.labelClass, props.active ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")}>{props.label}</span>
    </button>
  );
}

export function Section(props: { title?: string; trailing?: JSX.Element; children: JSX.Element }) {
  return (
    <section class="flex flex-col gap-4 border-t border-(--plane-border-subtle) pt-4 first:border-t-0 first:pt-0">
      <Show when={props.title}>
        <div class="-mb-1 flex h-5 items-center justify-between gap-2">
          <h3 class="text-xs font-medium text-foreground">{props.title}</h3>
          {props.trailing}
        </div>
      </Show>
      {props.children}
    </section>
  );
}

/** A volume from 0 to 100%, for a share from 0 to 1. */
export function VolumeRow(props: { label: string; value: number; muted?: string; onChange(share: number): void }) {
  const percent = () => Math.round(props.value * 100);
  return (
    <SliderRow
      label={props.label}
      value={percent()}
      min={0}
      max={100}
      values={<span class="text-xs tabular-nums text-foreground">{percent() === 0 && props.muted ? props.muted : t("{percent}%", { percent: percent() })}</span>}
      onChange={(next) => props.onChange(Math.round(next) / 100)}
    />
  );
}

/** Round swatches, then one that opens the system's colour picker for any other. */
export function LineColors(props: { value: string; onChange(color: string): void }) {
  const preset = () => LINE_COLORS.some((entry) => entry.color.toLowerCase() === props.value.toLowerCase());
  const swatch = "size-6 shrink-0 rounded-full border border-(--plane-border-subtle) outline-none ring-offset-2 ring-offset-(--plane-surface-1) focus-ring";
  return (
    <div role="radiogroup" aria-label={t("Color")} class="flex items-center justify-between">
      <For each={LINE_COLORS}>
        {(entry) => (
          <button
            type="button"
            role="radio"
            aria-checked={props.value.toLowerCase() === entry.color.toLowerCase()}
            aria-label={t(entry.label)}
            title={t(entry.label)}
            class={swatch}
            classList={{ "ring-2 ring-primary": props.value.toLowerCase() === entry.color.toLowerCase() }}
            style={{ "background-color": entry.color }}
            onClick={() => props.onChange(entry.color)}
          />
        )}
      </For>
      <label
        title={t("Custom color")}
        class={cx(swatch, "relative grid cursor-pointer place-items-center overflow-hidden has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary")}
        classList={{ "ring-2 ring-primary": !preset() }}
        style={
          preset()
            ? { background: "conic-gradient(from 180deg, #E5484F, #C48A22, #3A9558, #2A8498, #5A5EC4, #A84A8E, #E5484F)" }
            : { "background-color": props.value }
        }
      >
        <input
          type="color"
          aria-label={t("Custom color")}
          class="absolute inset-0 size-full cursor-pointer opacity-0"
          value={props.value.toLowerCase()}
          onInput={(event) => props.onChange(event.currentTarget.value.toUpperCase())}
        />
        <Show when={preset()}>
          <Icon name="plus" class="pointer-events-none size-3.5 text-white drop-shadow" />
        </Show>
      </label>
    </div>
  );
}

export function AutoValue(props: { moved: boolean; value: string; onReset(): void }) {
  return (
    <>
      <span class={cx("text-xs tabular-nums", props.moved ? "text-foreground" : "text-muted-foreground")}>{props.value}</span>
      <Show when={props.moved}>
      <button
        type="button"
        class="-mr-1 grid size-6 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
        title={t("Reset")}
        aria-label={t("Reset")}
        onClick={() => props.onReset()}
      >
        <Icon name="rotate-left" class="size-3.5" />
      </button>
      </Show>
    </>
  );
}

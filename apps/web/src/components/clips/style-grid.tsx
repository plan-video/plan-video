/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The caption or title styles to pick from, the person's own before plan.video's, with the way to make, change and delete theirs.

import Pencil from "lucide-solid/icons/pencil";
import Plus from "lucide-solid/icons/plus";
import { For, Show, createEffect, onCleanup, onMount } from "solid-js";

import { getTextLook } from "@plan.video/runtime";

import { CLIP_CAPTION_STYLES, HOOK_LOOKS } from "@/lib/clip-studio";
import { OWN_PICK, myTextStyles } from "@/lib/clip-templates";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { ownLook, type OwnStyle } from "@/lib/text-styles";

import { drawTextSample, fontReady, useFont } from "./clip-canvas";
import { HookTile, StyleTile } from "./clip-inspector";
import { Tile } from "./inspector-parts";
import { createOwnStyleEditor, ownStyleName } from "./own-style-editor";
import type { StyleFor } from "./text-style-editor";

/** `picked` is a caption style's id or a title look's name, or `own:` and one of the person's styles. */
export function StyleGrid(props: { for: StyleFor; picked: string; class?: string; picture?: string | null; onPick(pick: string, own?: OwnStyle): void }) {
  onMount(() => {
    if (props.for === "captions") for (const style of CLIP_CAPTION_STYLES) style.look && useFont(getTextLook(style.look)!, () => {});
    else for (const entry of HOOK_LOOKS) useFont(getTextLook(entry.look)!, () => {});
  });
  const tileHeight = () => (props.for === "captions" ? "h-12" : "h-14");

  const editor = createOwnStyleEditor({
    for: props.for,
    picked: () => props.picked,
    picture: () => props.picture,
    onPick: (row) => props.onPick(OWN_PICK + row.id, row.style),
  });

  const create = (
    <Tile label={t("Create a style")} class={tileHeight()} onPick={editor.create}>
      <span class="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground">
        <Plus class="size-4" />
      </span>
    </Tile>
  );
  const yours = (
    <>
      <For each={myTextStyles()}>
        {(row) => (
          <div class="group/own relative grid min-w-0">
            <Tile label={ownStyleName(row)} active={props.picked === OWN_PICK + row.id} class={tileHeight()} onPick={() => props.onPick(OWN_PICK + row.id, row.style)}>
              <OwnSample style={row.style} for={props.for} />
            </Tile>
            <button
              type="button"
              aria-label={t("Edit style")}
              title={t("Edit style")}
              class="absolute top-1 right-1 grid size-6 place-items-center rounded-md bg-black/60 text-white opacity-0 outline-none group-hover/own:opacity-100 focus-visible:opacity-100 focus-ring"
              onClick={() => editor.edit(row)}
            >
              <Pencil class="size-3" />
            </button>
          </div>
        )}
      </For>
    </>
  );
  const builtIn = (
    <Show
      when={props.for === "captions"}
      fallback={
        <For each={HOOK_LOOKS}>
          {(entry) => <HookTile look={getTextLook(entry.look)!} label={entry.label} active={props.picked === entry.look} onPick={() => props.onPick(entry.look)} />}
        </For>
      }
    >
      <For each={CLIP_CAPTION_STYLES}>{(style) => <StyleTile style={style} active={props.picked === style.id} onPick={() => props.onPick(style.id)} />}</For>
    </Show>
  );
  return (
    <>
      <div role="radiogroup" aria-label={t("Style")} class={cx("grid gap-x-2 gap-y-3", props.class ?? "grid-cols-3")}>
        {create}
        {yours}
        {builtIn}
      </div>
      {editor.dialog()}
    </>
  );
}

/** One of the person's styles in a tile, drawn as the clip draws it. */
function OwnSample(props: { style: OwnStyle; for: StyleFor }) {
  let canvas!: HTMLCanvasElement;
  const draw = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const captions = props.for === "captions";
    drawTextSample(ctx, captions ? t("Best clip") : t("Wait for it"), ownLook(props.style), captions ? 13 : 15, width / 2, height / 2, width * 2, captions && props.style.lit ? { word: 1, color: props.style.lit } : undefined);
  };
  createEffect(() => {
    const look = ownLook(props.style);
    void fontReady(look).then(draw);
  });
  const observer = new ResizeObserver(draw);
  onMount(() => observer.observe(canvas));
  onCleanup(() => observer.disconnect());
  return (
    <span class="relative size-full">
      <canvas ref={canvas} class="absolute inset-0 size-full" aria-hidden="true" />
    </span>
  );
}

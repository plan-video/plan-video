/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The caption or title styles to pick from, the person's own before plan.video's, with the way to make, change and delete theirs.

import Pencil from "lucide-solid/icons/pencil";
import Plus from "lucide-solid/icons/plus";
import X from "lucide-solid/icons/x";
import { For, Show, createEffect, createSignal, onCleanup, onMount } from "solid-js";
import { toast } from "somoto";

import { getTextLook } from "@plan.video/runtime";

import { CLIP_CAPTION_STYLES, HOOK_LOOKS } from "@/lib/clip-studio";
import { MOST_TEXT_STYLES, OWN_PICK, deleteTextStyle, myTextStyles, restoreClipTemplateRows, saveTextStyle, type TextStyleRow } from "@/lib/clip-templates";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { ownLook, type OwnStyle } from "@/lib/text-styles";

import { drawTextSample, fontReady, useFont } from "./clip-canvas";
import { HookTile, StyleTile } from "./clip-inspector";
import { Tile } from "./inspector-parts";
import { TextStyleEditor, type StyleFor } from "./text-style-editor";

export const NO_STYLE = "none";

/**
 * `picked` is a caption style's id or a title look's name, `none`, or `own:` and one of the person's styles.
 * `none` offers no captions or title at all; `large` tiles show their words over `picture`.
 * `onTry` hears of the style pointed at, and `null` once the pointer leaves it.
 */
export function StyleGrid(props: { for: StyleFor; picked: string; none?: boolean; large?: boolean; class?: string; picture?: string | null; onPick(pick: string, own?: OwnStyle): void; onDeleted?(pick: string): void; onTry?(pick: string | null): void }) {
  const [editing, setEditing] = createSignal<{ row?: TextStyleRow } | null>(null);
  onMount(() => {
    if (props.for === "captions") for (const style of CLIP_CAPTION_STYLES) style.look && useFont(getTextLook(style.look)!, () => {});
    else for (const entry of HOOK_LOOKS) useFont(getTextLook(entry.look)!, () => {});
  });
  // Large, the rows share the height there is, and the words grow with their tile.
  let grid!: HTMLDivElement;
  const [tileWidth, setTileWidth] = createSignal(0);
  onMount(() => {
    if (!props.large) return;
    const observer = new ResizeObserver(() => setTileWidth(grid.firstElementChild?.clientWidth ?? 0));
    observer.observe(grid);
    onCleanup(() => observer.disconnect());
  });
  const tileHeight = () => (props.large ? "min-h-0 flex-1 ring-offset-(--plane-surface-1)" : props.for === "captions" ? "h-12" : "h-14");
  const hover = (pick: string) => (props.onTry ? (on: boolean) => props.onTry!(on ? pick : null) : undefined);
  const tile = () => (props.large ? { class: tileHeight(), size: Math.min(26, Math.max(13, tileWidth() * (props.for === "captions" ? 0.115 : 0.12))), backdrop: props.picture, label: "text-[13px]" } : undefined);

  const save = (style: OwnStyle, name: string) => {
    const id = editing()?.row?.id;
    const row = saveTextStyle(style, id, name);
    if (!row) {
      toast.error(t("You can keep up to {count} styles. Delete one to make another.", { count: MOST_TEXT_STYLES }));
      return;
    }
    setEditing(null);
    if (!id || props.picked === OWN_PICK + id) props.onPick(OWN_PICK + row.id, row.style);
  };
  const remove = () => {
    const row = editing()?.row;
    if (!row) return;
    setEditing(null);
    const gone = deleteTextStyle(row.id);
    props.onDeleted?.(OWN_PICK + row.id);
    toast(t("Style deleted"), { action: { label: t("Undo"), onClick: () => restoreClipTemplateRows(gone) } });
  };

  const numbered = (index: number) => t("Style {number}", { number: index + 1 });
  const create = (
    <Tile label={t("Create a style")} class={tileHeight()} labelClass={tile()?.label} onPick={() => setEditing({})}>
      <span class="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground">
        <Plus class="size-4" />
      </span>
    </Tile>
  );
  const yours = (
    <>
      <For each={myTextStyles()}>
        {(row, index) => (
          <div class="group/own relative grid min-w-0">
            <Tile label={row.name || numbered(index())} active={props.picked === OWN_PICK + row.id} class={tileHeight()} labelClass={tile()?.label} backdrop={tile()?.backdrop} onHover={hover(OWN_PICK + row.id)} onPick={() => props.onPick(OWN_PICK + row.id, row.style)}>
              <OwnSample style={row.style} for={props.for} size={tile()?.size} />
            </Tile>
            <button
              type="button"
              aria-label={t("Edit style")}
              title={t("Edit style")}
              class="absolute top-1 right-1 grid size-6 place-items-center rounded-md bg-black/60 text-white opacity-0 outline-none group-hover/own:opacity-100 focus-visible:opacity-100 focus-ring"
              onClick={() => setEditing({ row })}
            >
              <Pencil class="size-3" />
            </button>
          </div>
        )}
      </For>
    </>
  );
  const none = (
    <Show when={props.none}>
      <Tile label={t("None")} active={props.picked === NO_STYLE} class={tileHeight()} labelClass={tile()?.label} onHover={hover(NO_STYLE)} onPick={() => props.onPick(NO_STYLE)}>
        <X class="size-5 text-white/70" />
      </Tile>
    </Show>
  );
  const builtIn = (
    <Show
      when={props.for === "captions"}
      fallback={
        <For each={HOOK_LOOKS}>
          {(entry) => <HookTile look={getTextLook(entry.look)!} label={entry.label} active={props.picked === entry.look} tile={tile()} onHover={hover(entry.look)} onPick={() => props.onPick(entry.look)} />}
        </For>
      }
    >
      <For each={CLIP_CAPTION_STYLES}>{(style) => <StyleTile style={style} active={props.picked === style.id} tile={tile()} onHover={hover(style.id)} onPick={() => props.onPick(style.id)} />}</For>
    </Show>
  );
  return (
    <>
      <div ref={grid} role="radiogroup" aria-label={t("Style")} class={cx("grid gap-x-2 gap-y-3", props.large && "flex-1 auto-rows-[minmax(6.5rem,1fr)]", props.class ?? "grid-cols-3")}>
        {create}
        {none}
        {yours}
        {builtIn}
      </div>
      <TextStyleEditor
        open={!!editing()}
        for={props.for}
        style={editing()?.row?.style}
        name={editing()?.row?.name ?? ""}
        unnamed={numbered(editing()?.row ? myTextStyles().indexOf(editing()!.row!) : myTextStyles().length)}
        picture={props.picture}
        onSave={save}
        onDelete={editing()?.row ? remove : undefined}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

/** One of the person's styles in a tile, drawn as the clip draws it. */
function OwnSample(props: { style: OwnStyle; for: StyleFor; size?: number }) {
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
    drawTextSample(ctx, captions ? t("Best clip") : t("Wait for it"), ownLook(props.style), props.size ?? (captions ? 13 : 15), width / 2, height / 2, width * 2, captions && props.style.lit ? { word: 1, color: props.style.lit } : undefined);
  };
  createEffect(() => {
    const look = ownLook(props.style);
    props.size;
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

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Check from "lucide-solid/icons/check";
import ChevronDown from "lucide-solid/icons/chevron-down";
import { For, Show, createMemo } from "solid-js";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuItemDetail, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { layoutStrip, withLayout, type LayoutPiece } from "@/lib/clip-layouts";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { GAME_LAYOUTS, STREAM_LAYOUTS, findStreamLayout, getStreamLayout, type StreamLayout } from "@/lib/stream-layouts";

import { LayoutThumb } from "./clip-inspector";

import type { ClipEdit } from "@/lib/clip-studio";
import type { TrimView } from "./trim-bar";

type LayoutStripProps = {
  view: TrimView;
  clip: ClipEdit;
  splits: number[];
  /** The broadcast second under the playhead. */
  at: number;
  update(change: (clip: ClipEdit) => void): void;
  onSeek(at: number): void;
};

/** A row over the frames naming each part's layout, once there are parts; a part's menu shows it in another. */
export function LayoutStrip(props: LayoutStripProps) {
  const pieces = createMemo(() => layoutStrip(props.clip, props.splits));
  /** Killfeed layouts read the kills for the whole clip, so they stay in the Layout tab. */
  const choices = createMemo(() => {
    const game = findStreamLayout(props.clip.layout)?.game;
    return [...GAME_LAYOUTS.filter((layout) => game && layout.game === game), ...STREAM_LAYOUTS].filter((layout) => !layout.killfeed && layout.id !== props.clip.layout);
  });

  const pick = (piece: LayoutPiece, layout: StreamLayout) => {
    props.update((clip) => {
      const parts = withLayout(clip, piece.start, piece.end, layout.id);
      if (parts.length) clip.layoutParts = parts;
      else delete clip.layoutParts;
    });
    if (props.at < piece.start || props.at >= piece.end) props.onSeek(piece.start);
  };

  return (
    <Show when={pieces().length > 1}>
      <div class="relative mt-1 h-6">
        <For each={pieces()}>
          {(piece) => {
            const own = () => piece.layout === props.clip.layout;
            const item = (layout: StreamLayout, detail?: string) => (
              <DropdownMenuItem tone="neutral" class="gap-2" onSelect={() => pick(piece, layout)}>
                <LayoutThumb id={layout.id} class="w-3.5 rounded-[2px]" />
                <span class="flex-1">{t(layout.label)}</span>
                <Show when={detail}>
                  <DropdownMenuItemDetail>{detail}</DropdownMenuItemDetail>
                </Show>
                <Show when={layout.id === piece.layout}>
                  <Check class="size-3.5" aria-hidden="true" />
                </Show>
              </DropdownMenuItem>
            );
            const playing = () => props.at >= piece.start && props.at < piece.end;
            return (
              <div class="@container absolute inset-y-0 px-px" style={{ left: `${props.view.at(piece.start)}%`, width: `${props.view.at(piece.end) - props.view.at(piece.start)}%` }}>
                <DropdownMenu placement="bottom-start">
                  <DropdownMenuTrigger
                    class={cx(
                      "group flex size-full min-w-0 items-center gap-1.5 overflow-hidden rounded-md px-1.5 text-[11px] font-medium inset-ring-1 outline-none focus-ring @max-[28px]:px-0",
                      own()
                        ? "bg-(--plane-layer-1) inset-ring-transparent hover:bg-accent hover:text-foreground data-[expanded]:bg-accent data-[expanded]:text-foreground"
                        : "bg-primary/12 text-primary inset-ring-primary/35 hover:bg-primary/18 data-[expanded]:bg-primary/18",
                      own() && (playing() ? "text-foreground" : "text-muted-foreground"),
                    )}
                    title={t("This part's layout")}
                  >
                    <LayoutThumb id={piece.layout} class="w-2.5 shrink-0 rounded-[2px] bg-transparent @max-[28px]:mx-auto" active={!own()} />
                    <span class="truncate @max-[56px]:hidden">{t(getStreamLayout(piece.layout).label)}</span>
                    <ChevronDown class="ml-auto size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-60 group-data-[expanded]:opacity-60 @max-[88px]:hidden" aria-hidden="true" />
                  </DropdownMenuTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuContent class="max-h-80 min-w-52 overflow-y-auto">
                      {item(getStreamLayout(props.clip.layout), t("Same as the clip"))}
                      <DropdownMenuSeparator />
                      <For each={choices()}>{(layout) => item(layout)}</For>
                    </DropdownMenuContent>
                  </DropdownMenuPortal>
                </DropdownMenu>
              </div>
            );
          }}
        </For>
      </div>
    </Show>
  );
}

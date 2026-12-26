/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import XIcon from "lucide-solid/icons/x";
import { createSignal, onMount } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import { Computed, FrameRate } from "@plan.video/runtime";

import { ToolButton } from "@/components/canvas/toolbar";
import { useAutoCaptions } from "@/components/genai/use-auto-captions";
import { useDerived } from "@/engine/hooks";
import { lineSpot } from "@/lib/caption-add";
import { t } from "@/lib/i18n";

import { useSceneCaptions } from "./scene-captions";

import type { Transcript } from "@plan.video/assets";

/** Kept here, so it stays open as the first line brings in the list. */
export const [lineWriterOpen, setLineWriterOpen] = createSignal(false);

export const lineTime = (seconds: number) => `${Math.floor(seconds / 60)}:${(Math.floor((seconds % 60) * 10) / 10).toFixed(1).padStart(4, "0")}`;

/** Types captions in by hand, line by line, in the list's own columns. `offset`: the scene time the transcript counts from. `named`: the list has names beside its lines. */
export function LineWriter(props: { transcript: Transcript; offset: number; named?: boolean; onAdded?(start: number): void }) {
  const world = useWorld();
  const { scene } = useSceneCaptions();
  const { captionLine } = useAutoCaptions();
  const [text, setText] = createSignal("");
  const at = useDerived(() => (scene()?.get(Computed)?.localTime ?? 0) / (world.get(FrameRate)?.value ?? 30));
  const start = () => lineSpot(props.transcript, at() - props.offset).start;
  let input!: HTMLInputElement;
  let adding = false;
  onMount(() => input.focus());

  const add = async () => {
    const active = scene();
    const said = text().trim();
    if (!active || !said || adding) return;
    adding = true;
    const spot = start();
    try {
      if (await captionLine(active, said)) {
        setText("");
        props.onAdded?.(spot);
      } else toast.error(t("Could not add captions"));
    } catch (error) {
      toast.error(t("Could not add captions"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      adding = false;
    }
  };

  return (
    <div
      class="grid h-8.5 shrink-0 items-center gap-2 rounded-md bg-input pr-1 pl-2 ring-inset focus-within:ring-1 focus-within:ring-ring"
      classList={{ "grid-cols-[2.25rem_minmax(0,1fr)_1.75rem]": !props.named, "grid-cols-[minmax(0,1fr)_2.25rem_1.75rem]": props.named }}
    >
      <span class="text-xxs text-muted-foreground tabular-nums" classList={{ "order-1 text-right": props.named }}>{lineTime(start())}</span>
      <input
        ref={input}
        type="text"
        value={text()}
        placeholder={t("Type a line, then press Enter")}
        aria-label={t("Caption line")}
        autocomplete="off"
        class="h-full min-w-0 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
        onInput={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter" && !event.isComposing) void add();
          if (event.key === "Escape") setLineWriterOpen(false);
        }}
      />
      <span class="order-2">
        <ToolButton label={t("Close")} onClick={() => setLineWriterOpen(false)}>
          <XIcon class="size-3.5" stroke-width={2} />
        </ToolButton>
      </span>
    </div>
  );
}

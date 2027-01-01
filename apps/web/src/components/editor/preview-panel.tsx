/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useTrait, useWorld } from "@plan.video/koota-solid";
import { Computed, FrameRate, Playback, togglePlayback } from "@plan.video/runtime";
import PauseIcon from "lucide-solid/icons/pause";
import PlayIcon from "lucide-solid/icons/play";
import RepeatIcon from "lucide-solid/icons/repeat";
import SkipBackIcon from "lucide-solid/icons/skip-back";
import SkipForwardIcon from "lucide-solid/icons/skip-forward";
import { Show, createMemo } from "solid-js";

import { NetworkPreviewMenu } from "@/components/canvas/network-preview";
import { ToolButton } from "@/components/canvas/toolbar";
import { formatFrames, timeFormat } from "@/components/timeline/time-format";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDerived, useTimelineIndex } from "@/engine/hooks";
import { seekToTimelineEdge } from "@/engine/input/shortcuts";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";

import { ChatButton } from "./chat-button";

/** 0:04.6 */
const shortTime = (seconds: number) => {
  const tenths = Math.floor(Math.max(0, seconds) * 10 + 1e-6);
  return `${Math.floor(tenths / 600)}:${String(Math.floor((tenths % 600) / 10)).padStart(2, "0")}.${tenths % 10}`;
};

/** Both are there, one over the other, so one turns into the other. */
const PLAY_ICON = "col-start-1 row-start-1 size-3.5 transition-[scale,opacity] duration-150 ease-out motion-reduce:transition-none";

export function PlaybackBar() {
  const world = useWorld();
  const index = useTimelineIndex();
  const scene = createMemo(() => index().root);
  const playback = useTrait(scene, Playback);
  const frameRate = useTrait(world, FrameRate);
  const now = useDerived(() => scene()?.get(Computed)?.localTime ?? 0);
  const duration = useDerived(() => scene()?.get(Computed)?.duration ?? 0);
  const fps = () => frameRate()?.value ?? 30;
  const format = (frames: number) => (timeFormat() === "standard" ? shortTime(frames / fps()) : formatFrames(frames, fps(), timeFormat()));
  const clock = createMemo(() => format(now()));
  const total = createMemo(() => format(duration()));

  const play = () => {
    const entity = scene();
    if (entity) togglePlayback(world, entity);
  };
  const toggleLoop = () => scene()?.set(Playback, { loop: !playback()?.loop });

  return (
    <div class="@container shrink-0">
      {/* The canvas leaves 12px under a fitted video: with the 4px here, the row has 16px above and below. */}
      <div class="grid h-13 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 pt-1 pb-4 text-muted-foreground select-none">
        <div class="flex min-w-0 items-center gap-1.5">
          <span class="truncate text-xs tabular-nums">
            <span class="text-foreground">{clock()}</span>
            <span class="@max-[23rem]:hidden">
              <span class="mx-1 opacity-50">/</span>
              {total()}
            </span>
          </span>
          <ToolButton label={playback()?.loop ? t("Disable loop") : t("Enable loop")} on={!!playback()?.loop} onClick={toggleLoop}>
            <RepeatIcon class="size-3.5" stroke-width={2} />
          </ToolButton>
        </div>
        <div class="flex items-center gap-1.5">
          <ToolButton label={t("Go to the start")} shortcut="Home" onClick={() => seekToTimelineEdge(world, "start")}>
            <SkipBackIcon class="size-3.5" fill="currentColor" stroke-width={2} />
          </ToolButton>
          <Tooltip placement="top">
            <TooltipTrigger
              as="button"
              type="button"
              aria-label={playback()?.playing ? t("Pause") : t("Play")}
              class="grid size-8 shrink-0 place-items-center rounded-full bg-foreground text-background outline-none transition-opacity hover:opacity-85 focus-ring"
              onClick={play}
              data-play
            >
              {/* A triangle's weight sits left of its box, so it is nudged to look centred in the circle. */}
              <PlayIcon class={cx(PLAY_ICON, "translate-x-px", playback()?.playing && "scale-60 opacity-0")} fill="currentColor" stroke-width={1.5} />
              <PauseIcon class={cx(PLAY_ICON, !playback()?.playing && "scale-60 opacity-0")} fill="currentColor" stroke-width={1.5} />
            </TooltipTrigger>
            <TooltipContent shortcut="Space">{playback()?.playing ? t("Pause") : t("Play")}</TooltipContent>
          </Tooltip>
          <ToolButton label={t("Go to the end")} shortcut="End" onClick={() => seekToTimelineEdge(world, "end")}>
            <SkipForwardIcon class="size-3.5" fill="currentColor" stroke-width={2} />
          </ToolButton>
        </div>
        {/* Out by the buttons' own padding, so the last word ends where the video does. */}
        <div class="-mr-2 flex items-center justify-end gap-0.5">
          <Show when={scene()}>
            <NetworkPreviewMenu />
          </Show>
          <ChatButton />
        </div>
      </div>
    </div>
  );
}

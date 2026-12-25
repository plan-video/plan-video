/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show } from "solid-js";

import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { isChat, videoOf } from "@/lib/clip-chat";
import { clipLength } from "@/lib/clip-cuts";
import { clock, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { isUploads } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";
import { quietTitle } from "@/lib/stream-clips";

import { StoryboardThumb } from "./storyboard-thumb";

/** The clips found in each stream, best first, to pick one of. */
export function ClipPicker(props: {
  open: boolean;
  title: string;
  streams: ClipStream[];
  onClose(): void;
  onPick(clip: ClipEdit, stream: ClipStream): void;
}) {
  const clipsOf = (stream: ClipStream) => stream.clips.filter((clip) => !clip.hidden).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent class="flex max-h-[min(720px,calc(100dvh-2rem))] w-[min(760px,calc(100%-2rem))] flex-col gap-0 p-0 sm:max-w-none">
          <DialogTitle class="px-5 pt-5 pb-4 text-[15px] leading-5 font-medium">{props.title}</DialogTitle>
          <div class="flex min-h-0 flex-col gap-6 overflow-y-auto px-5 pb-5">
            <For each={props.streams}>
              {(stream) => (
                <section class="flex flex-col gap-2">
                  <h3 class="flex min-w-0 items-baseline gap-1.5 text-xs">
                    <span class="truncate font-medium text-foreground">{isChat(stream.video.id) ? t("Clips from chat") : isUploads(stream.video.id) ? t("Projects") : quietTitle(stream.video.title) || stream.video.channel}</span>
                    <Show when={!isChat(stream.video.id) && stream.video.title && stream.video.channel}>
                      <span class="shrink-0 text-muted-foreground">{stream.video.channel}</span>
                    </Show>
                  </h3>
                  <ul class="grid grid-cols-3 gap-x-2 gap-y-3 max-sm:grid-cols-2">
                    <For each={clipsOf(stream)}>
                      {(clip) => (
                        <li>
                          <button type="button" class="group block w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => props.onPick(clip, stream)}>
                            <span class="relative block aspect-video overflow-hidden rounded-lg bg-(--plane-layer-2)">
                              <StoryboardThumb board={videoOf(stream, clip).storyboard} seconds={(clip.start + clip.end) / 2} still={clip.thumb} class="absolute inset-0 size-full rounded-none" />
                              <span class="absolute right-1.5 bottom-1.5 rounded bg-black/70 px-1 text-[10px] leading-4 font-medium text-white tabular-nums">{clock(clipLength(clip))}</span>
                            </span>
                            <span class="mt-1.5 line-clamp-1 px-0.5 text-[11px] leading-4 font-medium text-(--plane-text-secondary) group-hover:text-foreground">{clip.title || t("Untitled clip")}</span>
                          </button>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              )}
            </For>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

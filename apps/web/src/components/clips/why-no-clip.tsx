/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, createEffect, createSignal } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Dialog, DialogContent, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import type { ClipWhy } from "@/lib/clip-feedback";
import type { ClipStream } from "@/lib/clip-studio";
import { msg, t } from "@/lib/i18n";

const ANSWERS: { why: ClipWhy; label: string }[] = [
  { why: "moments", label: msg("The moments weren't good") },
  { why: "cut", label: msg("They start or end in the wrong place") },
  { why: "not_mine", label: msg("It isn't my stream") },
  { why: "looking", label: msg("I was only looking around") },
];

const ASKED_KEY = "clips-why-asked:";

/** Once per person on this device, answered or not. */
export function whyAsked(userId: string) {
  try {
    return localStorage.getItem(ASKED_KEY + userId) === "1";
  } catch {
    return true;
  }
}

export function markWhyAsked(userId: string) {
  try {
    localStorage.setItem(ASKED_KEY + userId, "1");
  } catch {
    // Private windows can refuse storage; it isn't asked again this visit either way.
  }
}

/** On leaving a stream without taking any of its clips: why, in one tap. `null` when they close it. */
export function WhyNoClip(props: { stream: ClipStream | null; onAnswer(why: ClipWhy | null): void }) {
  // Kept while the window closes, so it doesn't empty as it fades.
  const [shown, setShown] = createSignal<ClipStream | null>(null);
  createEffect(() => props.stream && setShown(props.stream));
  const about = () => {
    const stream = shown();
    if (!stream) return "";
    const clips = t("{count, plural, one {# clip} other {# clips}} from {title}", { count: stream.clips.filter((clip) => clip.from === "found").length, title: stream.video.channel });
    return `${clips} · ${stream.video.title}`;
  };
  return (
    <Dialog open={!!props.stream} onOpenChange={(open) => !open && props.onAnswer(null)}>
      <DialogPortal>
        <DialogContent class="flex w-[min(420px,calc(100%-2rem))] flex-col gap-4 p-5 sm:max-w-none" onOpenAutoFocus={(event: Event) => event.preventDefault()}>
          <div class="flex min-w-0 flex-col gap-1.5 pr-8">
            <DialogTitle class="text-[15px] leading-5 font-medium">{t("Why didn't these clips work for you?")}</DialogTitle>
            <DialogDescription class="truncate text-[13px] leading-5">{about()}</DialogDescription>
          </div>
          <div class="flex flex-col divide-y overflow-hidden rounded-lg border">
            <For each={ANSWERS}>
              {(answer) => (
                <button type="button" class="flex h-11 w-full items-center gap-3 px-3.5 text-left text-[13px] font-medium outline-none hover:bg-accent focus-visible:bg-accent" onClick={() => props.onAnswer(answer.why)}>
                  <span class="min-w-0 flex-1">{t(answer.label)}</span>
                  <Icon name="chevron-right" class="size-4 shrink-0 text-muted-foreground" />
                </button>
              )}
            </For>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

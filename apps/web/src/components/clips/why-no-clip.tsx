/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, createEffect, createSignal, onCleanup } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Dialog, DialogContent, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/context/auth";
import type { ClipWhy } from "@/lib/clip-feedback";
import { answerWhy, dropWhy, whyAsking, type WhyAsk } from "@/lib/clip-why";
import { intlLocale, msg, t } from "@/lib/i18n";

const ANSWERS: { why: ClipWhy; label: string }[] = [
  { why: "moments", label: msg("The moments weren't good") },
  { why: "cut", label: msg("They start or end in the wrong place") },
  { why: "not_mine", label: msg("It isn't my stream") },
  { why: "looking", label: msg("I was only looking around") },
];

/** "Today", "Yesterday", or the day; 0 (no time known) shows nothing. */
export function dayLabel(at: number) {
  if (!at) return "";
  const day = (time: number) => new Date(time).toDateString();
  if (day(at) === day(Date.now())) return t("Today");
  if (day(at) === day(Date.now() - 86_400_000)) return t("Yesterday");
  return new Date(at).toLocaleDateString(intlLocale(), { weekday: "short", day: "numeric", month: "short" });
}

/** Shown over whichever dashboard page they're on, since leaving Clip Studio is one of the moments it asks. */
export function WhyNoClip() {
  const auth = useAuth();
  const ask = () => {
    const current = whyAsking();
    return current && current.userId === auth.user()?.id ? current : null;
  };
  onCleanup(dropWhy);
  // Kept while the window closes, so it doesn't empty as it fades.
  const [shown, setShown] = createSignal<WhyAsk | null>(null);
  createEffect(() => ask() && setShown(ask()));
  const about = () => {
    const current = shown();
    if (!current) return "";
    const { stream, lookedAt } = current;
    const clips = t("{count, plural, one {# clip} other {# clips}} from {title}", { count: stream.clips.filter((clip) => clip.from === "found").length, title: stream.video.channel });
    return [lookedAt ? dayLabel(lookedAt) : "", clips, stream.video.title].filter(Boolean).join(" · ");
  };
  const answer = (why: ClipWhy | null) => void answerWhy(why);
  return (
    <Dialog open={!!ask()} onOpenChange={(open) => !open && answer(null)}>
      <DialogPortal>
        <DialogContent class="flex w-[min(420px,calc(100%-2rem))] flex-col gap-4 p-5 sm:max-w-none" onOpenAutoFocus={(event: Event) => event.preventDefault()}>
          <div class="flex min-w-0 flex-col gap-1.5 pr-8">
            <DialogTitle class="text-[15px] leading-5 font-medium">{shown()?.lookedAt ? t("Why didn't last time's clips work for you?") : t("Why didn't these clips work for you?")}</DialogTitle>
            <DialogDescription class="truncate text-[13px] leading-5">{about()}</DialogDescription>
          </div>
          <div class="flex flex-col divide-y overflow-hidden rounded-lg border">
            <For each={ANSWERS}>
              {(choice) => (
                <button type="button" class="flex h-11 w-full items-center gap-3 px-3.5 text-left text-[13px] font-medium outline-none hover:bg-accent focus-visible:bg-accent" onClick={() => answer(choice.why)}>
                  <span class="min-w-0 flex-1">{t(choice.label)}</span>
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

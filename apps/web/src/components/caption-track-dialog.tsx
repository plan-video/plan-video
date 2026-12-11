/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Index, Show } from "solid-js";
import AudioLines from "lucide-solid/icons/audio-lines";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { captionTrackQuestion } from "@/lib/caption-track";
import { t } from "@/lib/i18n";

/** Asked once per workspace, the first time captions are made from a recording with several audio tracks. */
export function CaptionTrackDialog() {
  return (
    <Show when={captionTrackQuestion()}>
      {(question) => (
        <Dialog open preventScroll={false} onOpenChange={(open) => !open && question().answer(null)}>
          <DialogPortal>
            <DialogContent showCloseButton={false} class="w-[380px] gap-0 rounded-xl border-border-strong bg-popover p-5">
              <div class="flex items-start justify-between">
                <div class="grid size-9 place-items-center rounded-lg bg-accent text-foreground ring-1 ring-border-strong">
                  <AudioLines class="size-[18px]" stroke-width={1.75} />
                </div>
                <Button type="button" variant="ghost" size="icon-square" class="-mt-1 -mr-1" aria-label={t("Close")} onClick={() => question().answer(null)}>
                  <Icon name="close-remove" class="size-5" />
                </Button>
              </div>
              <DialogTitle class="mt-4 text-[15px] leading-5 font-medium text-foreground">{t("Which track is your voice on?")}</DialogTitle>
              <DialogDescription class="mt-1.5 text-[13px] leading-5 text-muted-foreground">
                {t("This video has {count, plural, one {# audio track} other {# audio tracks}}. Captions are made from the one you pick, and your next videos use it too.", { count: question().names.length })}
              </DialogDescription>
              <div class="mt-4 flex flex-col gap-1.5" role="group" aria-label={t("Audio track")}>
                <Index each={question().names}>
                  {(name, index) => (
                    <Button type="button" variant="secondary" class="w-full justify-start" onClick={() => question().answer(index + 1)}>
                      {name() ?? t("Track {number}", { number: index + 1 })}
                    </Button>
                  )}
                </Index>
              </div>
            </DialogContent>
          </DialogPortal>
        </Dialog>
      )}
    </Show>
  );
}

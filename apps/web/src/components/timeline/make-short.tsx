/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import RotateCcwIcon from "lucide-solid/icons/rotate-ccw";
import ZapIcon from "lucide-solid/icons/zap";
import { Show } from "solid-js";

import { useShort } from "@/components/editor/live-short";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

/** Edits the video into a finished short, or takes that back. */
export function MakeShortButton() {
  const short = useShort();
  const label = () => (short.made() ? t("Undo auto-edit") : t("Auto-edit"));
  return (
    <Button
      variant={short.made() ? "secondary" : "default"}
      class="h-6 shrink-0 gap-1.5 px-2.5"
      aria-label={label()}
      title={short.made() ? label() : t("Edits the whole video for you: layout, hook, captions, killfeed and cuts")}
      disabled={short.busy()}
      onClick={() => (short.made() ? short.undo() : short.make())}
      data-make-short
    >
      <Show when={short.made()} fallback={<ZapIcon class="size-3.5 fill-current" stroke-width={2} />}>
        <RotateCcwIcon class="size-3.5" stroke-width={2} />
      </Show>
      <span class="@max-2xl:hidden">{label()}</span>
    </Button>
  );
}

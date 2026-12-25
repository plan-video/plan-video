/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import PencilIcon from "lucide-solid/icons/pencil";
import PlusIcon from "lucide-solid/icons/plus";

import { PresetTile, type PresetTileProps } from "@/components/ui/preset-tile";
import { t } from "@/lib/i18n";

/** The first tile of a grid of styles: makes one of the person's own. */
export function CreateStyleTile(props: { onClick(): void }) {
  return (
    <PresetTile title={t("Create a style")} aspect="16 / 9" onClick={() => props.onClick()}>
      {() => (
        <span class="absolute inset-0 bg-background">
          <span class="flex size-full flex-col items-center justify-center gap-1 bg-accent px-1.5 text-center text-xs leading-tight text-foreground">
            <PlusIcon class="size-4 shrink-0" stroke-width={2} />
            {t("Create a style")}
          </span>
        </span>
      )}
    </PresetTile>
  );
}

/** One of the person's own styles, with the way to change or delete it. */
export function OwnStyleTile(props: PresetTileProps & { onEdit(): void }) {
  return (
    <div class="group/own relative min-w-0">
      <PresetTile {...props} />
      <button
        type="button"
        aria-label={t("Edit style")}
        title={t("Edit style")}
        class="absolute top-1 right-1 grid size-5 place-items-center rounded-md bg-black/60 text-white opacity-0 outline-none group-hover/own:opacity-100 focus-visible:opacity-100 focus-ring pointer-coarse:opacity-100"
        onClick={() => props.onEdit()}
      >
        <PencilIcon class="size-3" stroke-width={2} />
      </button>
    </div>
  );
}

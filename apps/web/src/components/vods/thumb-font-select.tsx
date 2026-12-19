/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createMemo } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { t } from "@/lib/i18n";
import { loadOwnFonts, ownFonts, pickOwnFont } from "@/lib/own-fonts";
import { THUMB_FONTS, showThumbFonts } from "@/lib/vod-thumbnail";

const ADD = "\u0000add";
const faceOf = (font: string) => ({ "font-family": `"${font in THUMB_FONTS ? `VOD ${font}` : font}", Inter`, "font-weight": String(THUMB_FONTS[font]?.weight ?? 400) });

/** A font for the thumbnail's words, each shown in itself: the person's own first, then the thumbnail fonts, under a row that adds one from a file. */
export function ThumbFontSelect(props: { label: string; value: string; onChange(font: string): void }) {
  // A font from another device that isn't here yet stays the one shown.
  const options = createMemo(() => [ADD, ...new Set([...ownFonts(), props.value, ...Object.keys(THUMB_FONTS)])]);
  const add = () =>
    void pickOwnFont((message) => toast.error(t("That font couldn't be added"), { description: message })).then((font) => {
      if (font) props.onChange(font);
    });
  showThumbFonts();
  return (
    <Select<string>
      options={options()}
      value={props.value}
      onChange={(font) => {
        if (font === ADD) add();
        else if (font && font !== props.value) props.onChange(font);
      }}
      onOpenChange={(open) => open && void loadOwnFonts()}
      gutter={4}
      itemComponent={(item) =>
        item.item.rawValue === ADD ? (
          <SelectItem item={item.item} class="text-muted-foreground">
            <span class="flex items-center gap-1.5 text-[13px]">
              <Icon name="plus-add" class="size-4" />
              {t("Add a font…")}
            </span>
          </SelectItem>
        ) : (
          <SelectItem item={item.item}>
            <span class="text-[15px]" style={faceOf(item.item.rawValue)}>
              {item.item.rawValue}
            </span>
          </SelectItem>
        )
      }
    >
      <SelectTrigger aria-label={props.label} title={props.label} class="rounded-lg border border-(--border-input) bg-transparent pl-3 text-[13px] hover:bg-(--plane-layer-transparent-hover) data-[size=default]:h-9">
        <SelectValue<string>>{(state) => <span class="truncate" style={faceOf(state.selectedOption())}>{state.selectedOption()}</span>}</SelectValue>
      </SelectTrigger>
      <SelectPortal>
        <SelectContent class="max-h-80" />
      </SelectPortal>
    </Select>
  );
}

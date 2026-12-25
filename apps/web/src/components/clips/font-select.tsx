/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createMemo } from "solid-js";
import { WebFonts, type TextLook } from "@plan.video/runtime";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { FieldGroup } from "@/components/publish/controls";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { t } from "@/lib/i18n";
import { loadOwnFonts, ownFonts, pickOwnFont } from "@/lib/own-fonts";
import { restyledLook } from "@/lib/post-builder";

import type { TextFont } from "@/lib/text-styles";

import { fontReady } from "./clip-canvas";

const WEB_FONTS = Object.keys(WebFonts);
const ADD = "\u0000add";

/** A face to set text in, each shown in itself: the person's own fonts first, then the web fonts, under a row that adds one from a file. */
export function FontSelect(props: { value: TextFont; weight(font: TextFont): number; italic?: boolean; class?: string; /** Without the outline, among the editor's filled controls. */ plain?: boolean; onChange(font: TextFont): void; onOpen?(): void }) {
  // A font from another device isn't in the list here, but stays the one shown.
  const options = createMemo(() => [ADD, ...new Set([...ownFonts(), props.value, ...WEB_FONTS])]);
  const face = (font: TextFont) => ({ "font-family": `"${font}", Inter`, "font-weight": String(props.weight(font)), "font-style": props.italic ? "italic" : "normal" });
  const add = () =>
    void pickOwnFont((message) => toast.error(t("That font couldn't be added"), { description: message })).then((font) => {
      if (font) props.onChange(font);
    });
  return (
    <Select<TextFont>
      class={props.class}
      options={options()}
      value={props.value}
      onChange={(font) => {
        if (font === ADD) add();
        else if (font && font !== props.value) props.onChange(font);
      }}
      onOpenChange={(open) => {
        if (!open) return;
        void loadOwnFonts();
        props.onOpen?.();
      }}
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
            <span class="text-[15px]" style={face(item.item.rawValue)}>
              {item.item.rawValue}
            </span>
          </SelectItem>
        )
      }
    >
      <SelectTrigger aria-label={t("Font")} class={props.plain ? undefined : "border border-(--border-input) focus-ring"}>
        <SelectValue<TextFont>>{(state) => <span style={face(state.selectedOption())}>{state.selectedOption()}</span>}</SelectValue>
      </SelectTrigger>
      <SelectPortal>
        <SelectContent class="max-h-80" />
      </SelectPortal>
    </Select>
  );
}

/** The face a text, caption or hook is set in: its look's own unless another is picked. */
export function FontField(props: { look: TextLook; font?: TextFont; onChange(font: TextFont | undefined): void }) {
  const restyled = (font: TextFont) => restyledLook(props.look, { font });
  const loadAll = () => {
    for (const font of Object.keys(WebFonts)) void fontReady(restyled(font));
  };
  return (
    <FieldGroup label={t("Font")}>
      <FontSelect
        value={props.font ?? props.look.font}
        weight={(font) => restyled(font).weight}
        italic={props.look.italic}
        onChange={(font) => props.onChange(font === props.look.font ? undefined : font)}
        onOpen={loadAll}
      />
    </FieldGroup>
  );
}

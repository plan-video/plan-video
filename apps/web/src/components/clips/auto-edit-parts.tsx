/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What Auto-edit puts on a clip that isn't open in the editor, as on phones: each part on or off.

import ZapIcon from "lucide-solid/icons/zap";
import { Show, createEffect, createSignal, on } from "solid-js";

import { Cards, PartCard, Section, type NamedPart } from "@/components/editor/auto-edit-controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { PART_NEEDS, USUAL_PARTS, type ShortPart, type ShortParts } from "@/lib/clip-short";
import { t } from "@/lib/i18n";
import { chosenParts, lastParts, rememberParts } from "@/lib/short-choice";

/** `locked`: offered, but only with an account. */
export type AutoEditPartsAsk = { offer: readonly ShortPart[]; locked?: readonly ShortPart[] };

export function AutoEditParts(props: { ask: AutoEditPartsAsk | null; onGo(parts: ShortParts): void; onClose(): void }) {
  // Still filled in as it fades out.
  const [ask, setAsk] = createSignal<AutoEditPartsAsk>({ offer: [] });
  const [parts, setParts] = createSignal<ShortParts>(USUAL_PARTS);
  createEffect(
    on(
      () => props.ask,
      (next) => {
        if (!next) return;
        setParts(lastParts());
        setAsk(next);
      },
    ),
  );

  const offered = (part: ShortPart) => ask().offer.includes(part);
  const locked = (part: ShortPart) => !!ask().locked?.includes(part);
  const possible = (part: ShortPart): boolean => !locked(part) && (!PART_NEEDS[part] || isOn(PART_NEEDS[part]!));
  const isOn = (part: ShortPart): boolean => parts()[part] && possible(part);

  const go = () => {
    const { offer, locked: withAccount = [] } = ask();
    rememberParts(parts(), offer.filter((part) => !locked(part)));
    props.onGo(chosenParts(parts(), offer, withAccount));
  };

  const row = (part: NamedPart) => (
    <Show when={offered(part)}>
      <PartCard part={part} on={isOn(part)} possible={possible(part)} locked={locked(part)} onTurn={(to) => setParts((now) => ({ ...now, [part]: to }))} />
    </Show>
  );

  return (
    <Dialog open={!!props.ask} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent class="flex max-h-[calc(100dvh-2rem)] w-[min(480px,calc(100%-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-none" onOpenAutoFocus={(event: Event) => event.preventDefault()}>
          <div class="flex h-13 shrink-0 items-center border-b border-border px-6">
            <DialogTitle class="text-[15px] font-semibold">{t("Auto-edit")}</DialogTitle>
          </div>
          <div class="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-6 py-5">
            <Section title={t("Text")}>
              <Cards>
                {row("captions")}
                {row("shake")}
                {row("teammates")}
                {row("title")}
              </Cards>
            </Section>
            <Show when={offered("kills")}>
              <Section title={t("Kills")}>
                <Cards>
                  {row("kills")}
                  {row("zoom")}
                </Cards>
              </Section>
            </Show>
            <Show when={offered("opening") || offered("cuts")}>
              <Section title={t("Video")}>
                <Cards>
                  {row("opening")}
                  {row("cuts")}
                </Cards>
              </Section>
            </Show>
          </div>
          <div class="flex h-16 shrink-0 items-center justify-between gap-3 border-t border-border px-6">
            <Button variant="ghost" class="-ml-3 h-9 px-3 text-muted-foreground hover:text-foreground" onClick={() => props.onClose()}>
              {t("Cancel")}
            </Button>
            <Button class="h-9 min-w-44 gap-1.5 px-5" disabled={!ask().offer.some(isOn)} onClick={go}>
              <ZapIcon class="size-3.5 fill-current" stroke-width={2} />
              {t("Auto-edit")}
            </Button>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

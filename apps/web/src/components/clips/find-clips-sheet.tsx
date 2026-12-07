/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createResource, createSignal, onCleanup } from "solid-js";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { Slider, SliderFill, SliderThumb, SliderTrack } from "@/components/ui/slider";
import { clock } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { findsHighlights, lookUpStream, type ScanFind, type ScanRange } from "@/lib/stream-clips";

/** What's known of a stream before finding clips in it: a channel's listing has it all, a pasted link nothing. */
export type StreamShown = { title: string; seconds: number; game: string; poster?: string | null; channel?: string };
export type FindAsk = { link: string; again?: boolean; video?: StreamShown; found?: string };
export type FindChoice = { find: ScanFind; range?: ScanRange };

const FINDS: { value: ScanFind; label: string }[] = [
  { value: "both", label: msg("Both") },
  { value: "viral", label: msg("Viral moments") },
  { value: "highlights", label: msg("Highlights") },
];

/** The range moves a minute at a time, and covers one at least, as the server asks. */
const STEP = 60;

/** Asks what to find in a stream, and where, before finding clips in it. */
export function FindClipsSheet(props: { ask: FindAsk | null; onClose(): void; onFind(ask: FindAsk, choice: FindChoice): void; onOpen(id: string): void }) {
  // Kept while the sheet closes, so it doesn't empty as it fades.
  const [shown, setShown] = createSignal<FindAsk | null>(null);
  createEffect(() => props.ask && setShown(props.ask));
  return (
    <Dialog open={!!props.ask} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent class="flex w-[min(480px,calc(100%-2rem))] flex-col gap-5 p-5 sm:max-w-none" onOpenAutoFocus={(event: Event) => event.preventDefault()}>
          <DialogTitle class="text-[15px] font-medium">{t("Find clips")}</DialogTitle>
          <Show when={shown()} keyed>
            {(ask) => <Choices ask={ask} onFind={(choice) => props.onFind(ask, choice)} onOpen={props.onOpen} />}
          </Show>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function Choices(props: { ask: FindAsk; onFind(choice: FindChoice): void; onOpen(id: string): void }) {
  const abort = new AbortController();
  onCleanup(() => abort.abort());
  const [video] = createResource(() => props.ask.video ?? lookUpStream(props.ask.link, { signal: abort.signal }));
  const seconds = () => (video.error ? 0 : (video()?.seconds ?? 0));
  const highlights = () => !video.error && !!video() && findsHighlights(video()!);
  const [find, setFind] = createSignal<ScanFind>("both");
  const [range, setRange] = createSignal<number[] | null>(null);
  const span = () => range() ?? [0, seconds()];

  // The last step can fall short of the stream's end.
  const shownEnd = () => (span()[1] >= seconds() - STEP ? seconds() : span()[1]);

  const start = () => {
    const from = span()[0];
    const end = shownEnd();
    const whole = !range() || (from <= 0 && end >= seconds());
    props.onFind({ find: highlights() ? find() : "both", ...(whole ? {} : { range: { from, to: end } }) });
  };

  return (
    <>
      <div class="flex flex-col gap-2.5">
        <Show
          when={!video.loading || props.ask.video}
          fallback={<div class="h-4 w-3/5 rounded bg-muted" />}
        >
          <div class="flex min-w-0 items-baseline justify-between gap-3 text-[13px]">
            <p class="truncate font-medium">{!video.error && video() ? video()!.title : props.ask.link}</p>
            <Show when={!video.error && video()}>
              {(known) => <p class="shrink-0 text-muted-foreground">{[known().channel, known().game].filter(Boolean).join(" · ")}</p>}
            </Show>
          </div>
        </Show>
        <div class="aspect-video w-full overflow-hidden rounded-lg bg-muted">
          <Show when={!video.error && video()?.poster}>{(poster) => <img src={poster()} alt="" class="size-full object-cover" />}</Show>
        </div>
      </div>

      <Show when={highlights()}>
        <section class="flex flex-col gap-2">
          <h3 class="text-[13px] font-medium">{t("What to find")}</h3>
          <div role="group" aria-label={t("What to find")} class="grid h-8 grid-cols-3 gap-0.5 rounded-md bg-(--plane-layer-3) p-[3px]">
            <For each={FINDS}>
              {(option) => (
                <button
                  type="button"
                  aria-pressed={find() === option.value}
                  onClick={() => setFind(option.value)}
                  class={cx(
                    "cap-trim h-full truncate rounded-sm px-2 text-[13px] font-medium outline-none focus-ring",
                    find() === option.value
                      ? "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)"
                      : "text-(--plane-text-secondary) hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary)",
                  )}
                >
                  {t(option.label)}
                </button>
              )}
            </For>
          </div>
        </section>
      </Show>

      <Show when={seconds() >= 2 * STEP}>
        <section class="flex flex-col gap-3">
          <div class="flex items-baseline justify-between gap-3">
            <h3 class="text-[13px] font-medium">{t("Where to look")}</h3>
            <span class="text-[12px] text-muted-foreground tabular-nums">
              {clock(span()[0])} – {clock(shownEnd())}
            </span>
          </div>
          <Slider value={span()} onChange={setRange} minValue={0} maxValue={seconds()} step={STEP} minStepsBetweenThumbs={1} class="px-1.5">
            <SliderTrack>
              <SliderFill />
              <SliderThumb aria-label={t("Start")} />
              <SliderThumb aria-label={t("End")} />
            </SliderTrack>
          </Slider>
        </section>
      </Show>

      <Show
        when={props.ask.found}
        fallback={
          <Button class="h-9 w-full text-[13px] font-medium" onClick={start}>
            {props.ask.again ? t("Find clips again") : t("Find clips")}
          </Button>
        }
      >
        {(id) => (
          <div class="grid grid-cols-2 gap-2">
            <Button variant="secondary" class="h-9 text-[13px] font-medium" onClick={() => props.onOpen(id())}>
              {t("Open clips")}
            </Button>
            <Button class="h-9 text-[13px] font-medium" onClick={start}>
              {t("Find clips again")}
            </Button>
          </div>
        )}
      </Show>
    </>
  );
}

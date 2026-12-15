/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createResource, createSignal, onCleanup, onMount } from "solid-js";

import { TrialChoice, type TrialPick } from "@/components/trial-choice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { Slider, SliderFill, SliderThumb, SliderTrack } from "@/components/ui/slider";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { useAuth } from "@/context/auth";
import { track } from "@/lib/analytics";
import { startCheckout } from "@/lib/billing";
import { clock } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { holdScan } from "@/lib/held-scan";
import { msg, t } from "@/lib/i18n";
import { PLANS, formatPrice } from "@/lib/plans";
import { MOST_CHANNELS, channelOfStream, saveStreamChannel, streamChannelId, streamChannels } from "@/lib/stream-channels";
import { findsHighlights, lookUpStream, type ScanFind, type ScanRange, type StreamVideo } from "@/lib/stream-clips";

/** What's known of a stream before finding clips in it: a channel's listing has it all, a pasted link nothing. */
export type StreamShown = { title: string; seconds: number; game: string; poster?: string | null; channel?: string };
export type FindAsk = { link: string; again?: boolean; video?: StreamShown; found?: string };
/** `shown` is the stream as the sheet showed it, for the scan to show until the server names it. */
export type FindChoice = { find: ScanFind; range?: ScanRange; shown?: StreamShown };
/** Free's one scan is used, so Creator is offered where the scan would be refused; `trialDays` is 0 once the trial is taken. */
export type FindSpent = { trialDays: number };

const CREATOR = PLANS.find((plan) => plan.id === "creator")!;

const FINDS: { value: ScanFind; label: string }[] = [
  { value: "both", label: msg("Both") },
  { value: "viral", label: msg("Viral moments") },
  { value: "highlights", label: msg("Highlights") },
];

/** The range moves a minute at a time, and covers one at least, as the server asks. */
const STEP = 60;

/** Asks what to find in a stream, and where, before finding clips in it. */
export function FindClipsSheet(props: { ask: FindAsk | null; spent?: FindSpent; onClose(): void; onFind(ask: FindAsk, choice: FindChoice): void; onOpen(id: string): void }) {
  // Kept while the sheet closes, so it doesn't empty as it fades.
  const [shown, setShown] = createSignal<FindAsk | null>(null);
  createEffect(() => props.ask && setShown(props.ask));
  return (
    <Dialog open={!!props.ask} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent class="flex w-[min(480px,calc(100%-2rem))] flex-col gap-5 p-5 sm:max-w-none" onOpenAutoFocus={(event: Event) => event.preventDefault()}>
          <DialogTitle class="text-[15px] font-medium">{t("Find clips")}</DialogTitle>
          <Show when={shown()} keyed>
            {(ask) => <Choices ask={ask} spent={props.spent} onFind={(choice) => props.onFind(ask, choice)} onOpen={props.onOpen} />}
          </Show>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function Choices(props: { ask: FindAsk; spent?: FindSpent; onFind(choice: FindChoice): void; onOpen(id: string): void }) {
  const abort = new AbortController();
  onCleanup(() => abort.abort());
  const [video] = createResource(() => props.ask.video ?? lookUpStream(props.ask.link, { signal: abort.signal }));
  const seconds = () => (video.error ? 0 : (video()?.seconds ?? 0));
  const highlights = () => !video.error && !!video() && findsHighlights(video()!);
  const [find, setFind] = createSignal<ScanFind>("both");
  const [range, setRange] = createSignal<number[] | null>(null);
  const span = () => range() ?? [0, seconds()];
  // A channel's listing shows the stream without its channel's login; that channel is in their tabs already.
  const channel = () => {
    const shown = video.error ? undefined : video();
    if (!shown || !("login" in shown) || props.spent) return null;
    const found = channelOfStream(shown as StreamVideo);
    if (!found || streamChannels().length >= MOST_CHANNELS) return null;
    return streamChannels().some((saved) => saved.id === streamChannelId(found.source, found.login)) ? null : found;
  };
  const [mine, setMine] = createSignal(false);

  // The last step can fall short of the stream's end.
  const shownEnd = () => (span()[1] >= seconds() - STEP ? seconds() : span()[1]);

  const choice = (): FindChoice => {
    const from = span()[0];
    const end = shownEnd();
    const whole = !range() || (from <= 0 && end >= seconds());
    return { find: highlights() ? find() : "both", ...(whole ? {} : { range: { from, to: end } }) };
  };
  const keepChannel = () => {
    const own = mine() && channel();
    if (own && saveStreamChannel(own)) track("clips_channel_added", { from: "find" });
  };
  const start = () => {
    keepChannel();
    const shown = video.error ? undefined : video();
    props.onFind({ ...choice(), ...(shown ? { shown } : {}) });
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
        <div class="grid aspect-video w-full place-items-center overflow-hidden rounded-lg bg-muted">
          <Show
            when={!video.error && video()?.poster}
            fallback={<Show when={video.error}><p class="max-w-[36ch] px-6 text-center text-[13px] text-muted-foreground">{video.error instanceof Error ? video.error.message : t("Couldn't reach plan.video. Try again in a moment.")}</p></Show>}
          >
            {(poster) => <img src={poster()} alt="" class="size-full object-cover" />}
          </Show>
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

      <Show when={channel()}>
        {(own) => (
          <Toggle class="flex items-center gap-4 rounded-lg border px-3.5 py-3" checked={mine()} onChange={setMine}>
            <SwitchInput />
            <SwitchLabel class="min-w-0 flex-1 cursor-pointer">
              <span class="block text-[13px] leading-5 font-medium">{t("This is my channel")}</span>
              <span class="block text-xs leading-[18px] text-muted-foreground">{t("{name}'s new streams will show up in Clip Studio", { name: own().name })}</span>
            </SwitchLabel>
            <SwitchControl variant="compact" class="shrink-0 cursor-pointer">
              <SwitchThumb variant="compact" />
            </SwitchControl>
          </Toggle>
        )}
      </Show>

      <Show when={props.spent}>
        {(spent) => <SpentOffer trialDays={spent().trialDays} link={props.ask.link} again={!!props.ask.again || !!props.ask.found} choice={choice} found={props.ask.found} onOpen={props.onOpen} />}
      </Show>
      <Show
        when={!props.spent && props.ask.found}
        fallback={
          <Show when={!props.spent}>
            <Button class="h-9 w-full text-[13px] font-medium" onClick={start}>
              {props.ask.again ? t("Find clips again") : t("Find clips")}
            </Button>
          </Show>
        }
      >
        {(id) => (
          <div class="grid grid-cols-2 gap-2">
            <Button variant="secondary" class="h-9 text-[13px] font-medium" onClick={() => (keepChannel(), props.onOpen(id()))}>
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

/** In place of the Find button: Creator, for this stream, before the server would refuse the scan. */
function SpentOffer(props: { trialDays: number; link: string; again: boolean; choice(): FindChoice; found?: string; onOpen(id: string): void }) {
  const auth = useAuth();
  const [opening, setOpening] = createSignal(false);
  const [pick, setPick] = createSignal<TrialPick>("trial");
  const trial = () => props.trialDays > 0;
  onMount(() => track("clips_limit_shown", { code: "clips_free_spent", at: "find" }));
  const start = async () => {
    const now = trial() && pick() === "now";
    track("clips_limit_chosen", { code: "clips_free_spent", choice: now ? "start_now" : trial() ? "start_trial" : "upgrade", at: "find" });
    setOpening(true);
    const userId = auth.user()?.id;
    if (userId) holdScan(userId, { link: props.link, again: props.again, trial: trial() && !now, ...props.choice() });
    await startCheckout("creator", "monthly", undefined, "clips_limit", "clips", now);
    setOpening(false);
  };
  return (
    <div class="flex flex-col gap-2.5">
      <p class="text-[13px] text-muted-foreground">
        {trial() ? t("Your free scan is used. Carry on with Creator:") : t("Your free scan is used. Creator is {price} a month.", { price: formatPrice(CREATOR.price.monthly) })}
      </p>
      <Show when={trial()}>
        <TrialChoice tone="panel" pick={pick()} onPick={setPick} twitch={/twitch\.tv/i.test(props.link)} />
      </Show>
      <div class={cx("grid gap-2", props.found && "grid-cols-2")}>
        <Show when={props.found}>
          {(id) => (
            <Button variant="secondary" class="h-9 text-[13px] font-medium" onClick={() => props.onOpen(id())}>
              {t("Open clips")}
            </Button>
          )}
        </Show>
        <Button class="h-9 w-full text-[13px] font-medium" disabled={opening()} onClick={() => void start()}>
          {trial() && pick() === "trial" ? t("Find clips with a free trial") : t("Find clips with {plan}", { plan: t(CREATOR.name) })}
        </Button>
      </div>
    </div>
  );
}

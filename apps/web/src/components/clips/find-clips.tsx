/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";
import ArrowRightIcon from "lucide-solid/icons/arrow-right";
import ScissorsIcon from "lucide-solid/icons/scissors";
import CloseIcon from "lucide-solid/icons/x";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { SwitchTabs } from "@/components/editor/panel-tabs";
import { MediaNotice } from "@/components/sidebar-left/media-tile";
import { TrialChoice, type TrialPick } from "@/components/trial-choice";
import { Button } from "@/components/ui/button";
import { Slider, SliderFill, SliderThumb, SliderTrack } from "@/components/ui/slider";
import { useAuth } from "@/context/auth";
import { track } from "@/lib/analytics";
import { startCheckout } from "@/lib/billing";
import { clock } from "@/lib/clip-studio";
import { loadClipTemplates, saveScanSettings, scanSettings } from "@/lib/clip-templates";
import { cx } from "@/lib/cva";
import { holdScan } from "@/lib/held-scan";
import { msg, t } from "@/lib/i18n";
import { PLANS, formatPrice } from "@/lib/plans";
import { isOwnStream, loadStreamChannels } from "@/lib/stream-channels";
import { findsHighlights, type ScanFind, type ScanRange, type StreamSource, type StreamVideo } from "@/lib/stream-clips";
import { lengthOf } from "@/lib/vod-studio";

import { sourceUrl } from "./sources";

/** What a page shows of a stream before the server has looked it up. */
export type StreamShown = { title: string; seconds: number; game: string; poster?: string | null; channel: string; source?: StreamSource; login?: string };
export type FindAsk = { link: string; again?: boolean };
/** `shown` is the stream as the page showed it, for the scan to show until the server names it; `own`, that it's on a channel they once marked as theirs. */
export type FindChoice = { find: ScanFind; range?: ScanRange; shown?: StreamShown; own?: boolean };
/** Free's one scan is used, so Creator is offered where the scan would be refused; `trialDays` is 0 once the trial is taken. */
export type FindSpent = { trialDays: number };

const CREATOR = PLANS.find((plan) => plan.id === "creator")!;

const PLACES = [
  { id: "whole", label: msg("Whole stream") },
  { id: "part", label: msg("Part of the stream") },
] as const;

const FINDS: { id: ScanFind; label: string; hint: string }[] = [
  { id: "both", label: msg("Everything"), hint: msg("Viral moments and highlights") },
  { id: "viral", label: msg("Viral"), hint: msg("Funny, hype or surprising moments") },
  { id: "highlights", label: msg({ message: "Highlights", context: "clips of multi-kills" }), hint: msg("Three or more kills in a row") },
];

/** The part moves a minute at a time, and covers one at least, as the server asks. */
const STEP = 60;
/** The press that opens the choices leaves the pointer on the button that starts the scan: a double-click mustn't start it. */
const SETTLE_MS = 400;
const FOLD_MS = 220;

/** On the frame itself, so only the picked choice stands out. */
const SWITCH = "bg-transparent! px-0! [&_button]:text-[11px]! pointer-coarse:[&_button]:h-8 pointer-coarse:[&>span]:h-8";

/** Slides open and shut; what's inside is there only while some of it shows. */
function Fold(props: { open: boolean; children: JSX.Element }) {
  const [filled, setFilled] = createSignal(props.open);
  createEffect(
    on(
      () => props.open,
      (open) => {
        if (open) return setFilled(true);
        const timer = setTimeout(() => setFilled(false), FOLD_MS);
        onCleanup(() => clearTimeout(timer));
      },
    ),
  );
  return (
    <div
      inert={!props.open}
      class={cx(
        "grid transition-[grid-template-rows,opacity] duration-220 ease-[cubic-bezier(0.3,0.8,0.3,1)] motion-reduce:transition-none",
        props.open ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0",
      )}
    >
      <div class="min-h-0 overflow-clip [overflow-clip-margin:4px]">
        <Show when={filled()}>{props.children}</Show>
      </div>
    </div>
  );
}

type FindClipsProps = {
  /** At the top of the empty panel, else under the list. */
  bare: boolean;
  video: StreamVideo;
  /** Clips were looked for in it before. */
  again: boolean;
  /** It's waiting its turn already. */
  queued: boolean;
  /** Sent, and not yet taken by the server. */
  starting: boolean;
  /** Its choices are out, and the next press starts the scan. */
  open: boolean;
  onOpen(): void;
  onClose(): void;
  /** The part to look in, while it isn't the whole stream. */
  part: ScanRange | null;
  onPart(part: ScanRange | null): void;
  spent?: FindSpent;
  /** A scan is under way, so this stream waits its turn behind it. */
  queueing: boolean;
  onFind(ask: FindAsk, choice: FindChoice): void;
};

/** One button: the first press slides out where to look and what for, the second starts the scan. */
export function FindClips(props: FindClipsProps) {
  const auth = useAuth();
  loadClipTemplates(auth.user()?.id);
  loadStreamChannels(auth.user()?.id);
  const [find, setFind] = createSignal<ScanFind>("both");
  let openedAt = 0;
  createEffect(
    on(
      () => props.open,
      (open) => {
        if (!open) return;
        openedAt = performance.now();
        setFind(scanSettings().find ?? "both");
        const onKeyDown = (event: KeyboardEvent) => {
          if (event.key !== "Escape" || event.defaultPrevented || (event.target as HTMLElement).closest('[role="menu"], [role="dialog"], [role="listbox"]')) return;
          event.preventDefault();
          props.onClose();
        };
        window.addEventListener("keydown", onKeyDown);
        onCleanup(() => window.removeEventListener("keydown", onKeyDown));
      },
    ),
  );

  const seconds = () => props.video.seconds;
  const highlights = () => findsHighlights(props.video);
  const save = () => {
    const channel = props.video.channel;
    // The choice isn't offered for other games, so it stays as it was.
    saveScanSettings({ ...scanSettings(), streamer: channel, channel, ...(highlights() ? { find: find() } : {}) });
  };

  // The last step can fall short of the stream's end.
  const setPart = ([from, to]: number[]) => props.onPart({ from: from!, to: to! >= seconds() - STEP ? seconds() : to! });
  const halfway = () => Math.max(STEP, Math.round(seconds() / 2 / STEP) * STEP);
  const choice = (): FindChoice => {
    const part = props.part;
    return { find: highlights() ? find() : "both", ...(part && (part.from > 0 || part.to < seconds()) ? { range: { from: part.from, to: part.to } } : {}) };
  };

  const ask = (): FindAsk => ({ link: sourceUrl(props.video.id, props.video.source, props.video.login), again: props.again });
  const findClips = () => {
    save();
    const { title, seconds, game, poster, channel: name, source, login } = props.video;
    props.onFind(ask(), { ...choice(), ...(isOwnStream(props.video) ? { own: true } : {}), shown: { title, seconds, game, poster, channel: name, source, login } });
  };

  // Free's one scan is used: Creator is offered in place of the scan, and the stream is scanned once it's taken.
  const trial = () => (props.spent?.trialDays ?? 0) > 0;
  const [pick, setPick] = createSignal<TrialPick>("trial");
  const [opening, setOpening] = createSignal(false);
  createEffect(on(() => props.open && !!props.spent, (spent) => spent && track("clips_limit_shown", { code: "clips_free_spent", at: "find" })));
  const startPlan = async () => {
    const now = trial() && pick() === "now";
    track("clips_limit_chosen", { code: "clips_free_spent", choice: now ? "start_now" : trial() ? "start_trial" : "upgrade", at: "find" });
    setOpening(true);
    save();
    const userId = auth.user()?.id;
    if (userId) holdScan(userId, { link: ask().link, again: props.again, trial: trial() && !now, ...choice() });
    await startCheckout("creator", "monthly", undefined, "clips_limit", "clips", now);
    setOpening(false);
  };
  const spentSays = () =>
    trial()
      ? t("Your free scan is used. Try Creator free for {days} days.", { days: props.spent!.trialDays })
      : t("Your free scan is used. Creator is {price} a month.", { price: formatPrice(CREATOR.price.monthly) });

  // Stays up while the slider slides shut.
  const shownPart = createMemo<ScanRange | null>((last) => props.part ?? last, null);
  const says = () => {
    if (props.queued) return t("Up next");
    if (!props.open) return props.again ? t("Find clips again") : t("Find clips");
    if (props.spent) return trial() && pick() === "trial" ? t("Find clips with a free trial") : t("Find clips with {plan}", { plan: t(CREATOR.name) });
    return props.queueing ? t("Add to queue") : t("Find clips");
  };
  /** How much of the stream it will look through. */
  const amount = () => (props.open && !props.spent && seconds() >= 2 * STEP ? lengthOf(props.part ? props.part.to - props.part.from : seconds()) : "");
  const settled = () => performance.now() - openedAt >= SETTLE_MS;
  const press = () => {
    if (!props.open) return props.onOpen();
    if (!settled()) return;
    if (props.spent) void startPlan();
    else findClips();
  };

  const button = () => (
    <div class="flex">
      <Button
        variant={!props.open && (props.again || props.queued) ? "secondary" : "default"}
        class={cx("min-w-0 flex-1 gap-1.5 rounded-lg transition-colors pointer-coarse:h-10", props.bare ? "h-9 text-xs" : "h-8 text-[11px]!")}
        aria-expanded={props.open}
        disabled={props.queued || props.starting || opening()}
        onClick={press}
      >
        <Show when={props.starting || opening()} fallback={<Show when={props.open || (props.bare && !props.queued)}>{props.open ? <ArrowRightIcon class="order-last size-3.5" /> : <ScissorsIcon class="size-3.5" />}</Show>}>
          <Icon name="spinner-loader" class="size-3.5 animate-spin" />
        </Show>
        <span class="min-w-0 truncate">{says()}</span>
        <Show when={amount()}>
          <span class="shrink-0 font-normal tabular-nums opacity-75">{amount()}</span>
        </Show>
      </Button>
      <div inert={!props.open} class={cx("flex shrink-0 justify-end overflow-clip transition-[width,opacity] duration-220 ease-[cubic-bezier(0.3,0.8,0.3,1)] motion-reduce:transition-none", props.open ? "w-9 pointer-coarse:w-11" : "w-0 opacity-0")}>
        <button
          type="button"
          aria-label={t("Cancel")}
          title={`${t("Cancel")} (Esc)`}
          class="grid h-full w-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring pointer-coarse:w-10"
          onClick={() => settled() && props.onClose()}
        >
          <CloseIcon class="size-4" stroke-width={1.75} />
        </button>
      </div>
    </div>
  );

  const choices = () => (
    <Fold open={props.open}>
      <div class={cx("text-[11px]", props.bare ? "pt-1.5" : "pb-1.5")}>
        <Show
          when={!props.spent}
          fallback={
            <div class="flex flex-col gap-2 p-1.5">
              <p class="leading-4 text-foreground">{spentSays()}</p>
              <Show when={trial()} fallback={<p class="leading-4 text-muted-foreground">{t("Find clips in {count} streams a month", { count: CREATOR.clipScans })}</p>}>
                <TrialChoice tone="panel" pick={pick()} onPick={setPick} twitch={(props.video.source ?? "twitch") === "twitch"} />
              </Show>
              <p class="leading-4 text-pretty text-muted-foreground">{t("Cancel anytime in Billing. Your stream is scanned as soon as you’re back.")}</p>
            </div>
          }
        >
          <Show when={seconds() >= 2 * STEP}>
            <SwitchTabs class={SWITCH} label={t("Where to look")} tabs={PLACES} value={props.part ? "part" : "whole"} onChange={(place) => (place === "whole" ? props.onPart(null) : props.part || setPart([0, halfway()]))} />
            <Fold open={!!props.part}>
              <Show when={shownPart()}>
                {(part) => (
                  <div class="flex flex-col gap-2 px-2.5 pt-2.5 pb-1.5">
                    <Slider value={[part().from, part().to]} onChange={setPart} minValue={0} maxValue={seconds()} step={STEP} minStepsBetweenThumbs={1} class="w-full" aria-label={t("Where to look")}>
                      <SliderTrack class="bg-(--plane-border-strong)">
                        <SliderFill />
                        <SliderThumb aria-label={t("Start")} />
                        <SliderThumb aria-label={t("End")} />
                      </SliderTrack>
                    </Slider>
                    <p class="text-center leading-4 text-muted-foreground tabular-nums">
                      {clock(part().from)} – {clock(part().to)}
                    </p>
                  </div>
                )}
              </Show>
            </Fold>
          </Show>
          <Show when={highlights()}>
            <div aria-hidden="true" class="mx-2 my-1 h-px bg-(--plane-border-subtle)" />
            <SwitchTabs class={SWITCH} hintSide={props.bare ? "bottom" : "top"} label={t("What to find")} tabs={FINDS} value={find()} onChange={setFind} />
          </Show>
        </Show>
      </div>
    </Fold>
  );

  /** The frame grows out from around the button, which keeps its place. */
  const frame = (inside: JSX.Element) => <div class={cx("shrink-0 rounded-xl border p-[3px] transition-colors duration-220 motion-reduce:transition-none", props.open ? "border-(--plane-border-subtle) bg-(--plane-layer-1)" : "border-transparent")}>{inside}</div>;

  return (
    <Show
      when={props.bare}
      fallback={
        <section aria-label={t("Find clips")} class="max-h-[70%] shrink-0 overflow-y-auto p-1 max-lg:max-h-none">
          {frame(
            <>
              {choices()}
              {button()}
            </>,
          )}
        </section>
      }
    >
      <section aria-label={t("Find clips")} class="relative flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-3">
        {frame(
          <>
            {button()}
            {choices()}
          </>,
        )}
        {/* Centred on the whole panel, so opening the choices doesn't push it down. */}
        <div class={cx("transition-opacity duration-150 motion-reduce:transition-none lg:pointer-events-none lg:absolute lg:inset-0 [&_p]:text-[11px]", props.open && "max-lg:hidden", props.open && (props.spent ? "opacity-0" : "[@media(max-height:760px)]:opacity-0"))} aria-hidden={props.open}>
          <MediaNotice icon={ScissorsIcon} title={t("No clips yet")} text={t("plan.video can find the best moments, or play the stream and clip your own.")} />
        </div>
      </section>
    </Show>
  );
}

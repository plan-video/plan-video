/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Index, Show, createEffect, createMemo, createResource, createSignal, on, onCleanup } from "solid-js";

import { getTextLook } from "@plan.video/runtime";

import { Field, FieldGroup, fieldControlBase } from "@/components/publish/controls";
import { TrialChoice, type TrialPick } from "@/components/trial-choice";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider, SliderFill, SliderThumb, SliderTrack } from "@/components/ui/slider";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { useAuth } from "@/context/auth";
import { track } from "@/lib/analytics";
import { startCheckout } from "@/lib/billing";
import { CLIP_CAPTION_STYLES, HOOK_LOOKS, captionStyle, clock, ownCaptionStyle } from "@/lib/clip-studio";
import { SCAN_LETTERS, loadClipTemplates, pickedTextStyle, saveScanSettings, scanSettings, type ScanSettings } from "@/lib/clip-templates";
import { cx } from "@/lib/cva";
import { holdScan } from "@/lib/held-scan";
import { LANGUAGES, msg, t } from "@/lib/i18n";
import { PLANS, formatPrice } from "@/lib/plans";
import { HOOK_SIZE } from "@/lib/post-builder";
import { MOST_CHANNELS, channelOfStream, loadStreamChannels, saveStreamChannel, streamChannelId, streamChannels } from "@/lib/stream-channels";
import { findsHighlights, lookUpStream, streamPicture, type ScanFind, type ScanRange, type StreamVideo } from "@/lib/stream-clips";
import { ownLook } from "@/lib/text-styles";

import { drawTextSample, fontReady, styleLook } from "./clip-canvas";
import { templateForNewClips } from "./clip-templates";
import { NO_STYLE, StyleGrid } from "./style-grid";

/** What's known of a stream before finding clips in it: a channel's listing has it all, a pasted link nothing. */
export type StreamShown = { title: string; seconds: number; game: string; poster?: string | null; channel: string };
export type FindAsk = { link: string; again?: boolean; video?: StreamShown; found?: string };
/** `shown` is the stream as the page showed it, for the scan to show until the server names it. */
export type FindChoice = { find: ScanFind; range?: ScanRange; shown?: StreamShown };
/** Free's one scan is used, so Creator is offered where the scan would be refused; `trialDays` is 0 once the trial is taken. */
export type FindSpent = { trialDays: number };

const CREATOR = PLANS.find((plan) => plan.id === "creator")!;

const FINDS: { value: ScanFind; label: string }[] = [
  { value: "both", label: msg("Both") },
  { value: "viral", label: msg("Viral moments") },
  { value: "highlights", label: msg({ message: "Highlights", context: "clips of multi-kills" }) },
];

/** The range moves a minute at a time, and covers one at least, as the server asks. */
const STEP = 60;

/** Ways to start "How titles and captions are written", each the person's to change. */
const WRITING_STARTS: { label: string; text: string }[] = [
  { label: msg("Hype"), text: msg("Loud and hyped, like a fan clipping their favourite streamer. Short, punchy titles with the wildest word first. Gaming slang is fine. One emoji at most.") },
  { label: msg("Chill"), text: msg("Calm and friendly, no shouting and no capitals. Plain titles that say why it's worth watching. No emojis, two hashtags at most.") },
  { label: msg("Funny"), text: msg("Funny and self-aware, like a meme page. Lean into the awkward or absurd part. Lowercase is fine, and one emoji when it lands the joke.") },
  { label: msg("Professional"), text: msg("Clear and polished, for a channel that keeps it clean. No slang, swearing or emojis. Titles in sentence case.") },
];

/** The stream and how its titles are written, then the captions' style, then the title's. */
const STEPS = [
  { bar: msg("Your stream"), title: msg("Make the clips yours"), says: msg("All optional, and kept for your next stream.") },
  { bar: msg("Caption style"), title: msg("Pick a caption style"), says: msg("On every clip. You can change it on any clip later.") },
  { bar: msg("Title style"), title: msg("Pick a title style"), says: msg("The big line over each clip’s first seconds.") },
];
const LAST = STEPS.length - 1;

/** A pick kept from before, if it's still one to be had. */
const captionPick = (pick: string) => (pick === NO_STYLE || !!pickedTextStyle(pick) || CLIP_CAPTION_STYLES.some((style) => style.id === pick) ? pick : "");
const titlePick = (pick: string) => (pick === NO_STYLE || !!pickedTextStyle(pick) || HOOK_LOOKS.some((entry) => entry.look === pick) ? pick : "");

/** What new clips start with when nothing was picked before: the template for new clips, or plan.video's own start. */
function startingPicks(): Pick<ScanSettings, "captions" | "title"> {
  const template = templateForNewClips();
  const captions = template?.captions;
  const hook = template?.hook;
  return {
    captions: captions && !captions.on ? NO_STYLE : captionPick(captions?.style ?? "") || CLIP_CAPTION_STYLES[0]!.id,
    title: hook && !hook.on ? NO_STYLE : titlePick(hook?.look ?? "") || "italic",
  };
}

/**
 * The look this page shares with the scan it turns into, so the card stays where it is as one becomes the other.
 * The card is as wide as lets its 16:9 middle, the title over it and the line under it fit the page at once.
 */
// The same heading as Clip Studio's start page.
export const SCAN_TITLE = "text-[36px] leading-[1.1] font-normal tracking-[-0.03em] text-balance text-foreground max-md:text-[28px]";
export const SCAN_SAYS = "mt-2 min-h-[1.5em] text-[15px] text-pretty text-muted-foreground";
export const SCAN_CARD = "rounded-3xl bg-(--plane-surface-2) p-3 text-left inset-ring inset-ring-(--plane-border-subtle) max-sm:rounded-2xl max-sm:p-2";
/** `--below` is the height of what the scan has under its card, which the card then leaves room for. */
export const SCAN_CARD_WIDTH = "w-[min(100%,87.5rem,max(18rem,calc((100cqh-23rem-var(--below,0rem))*1.6)))]";
export const SCAN_NOTE = "min-h-5 text-[14px] leading-5 text-pretty text-muted-foreground";
/** The stream under the card's picture, its facts, and the steps' names: the same on Find clips and the scan. */
export const SCAN_STREAM = "truncate text-[18px] leading-6 font-medium text-foreground";
export const SCAN_FACTS = "mt-0.5 truncate text-[14px] text-muted-foreground tabular-nums";
export const SCAN_STEP = "text-[14px] font-medium";
/** Field names, and the words in boxes and switches, a step above the dashboard's: the card is the page. */
const LABEL = "text-[14px]";
const BOX = "text-[15px]";

/** The scanning card's buttons, so the one that finds clips becomes the one that stops them in the same spot. */
export const SCAN_PILL = "flex h-10 shrink-0 items-center rounded-full px-5 text-[15px] font-medium outline-none transition-colors focus-ring disabled:pointer-events-none disabled:opacity-50";
const pill = SCAN_PILL;
const quiet = cx(pill, "px-3 text-muted-foreground hover:text-foreground");
const muted = cx(pill, "bg-muted text-foreground inset-ring inset-ring-(--plane-border-subtle) hover:bg-(--plane-border-subtle)");
const primary = cx(pill, "bg-primary text-primary-foreground hover:bg-primary/90");

const inputClass = cx(fieldControlBase, "h-10 rounded-lg px-3", BOX);

/**
 * Asks what to find in a stream, where, and how its clips look and read, in the scanning screen's own card,
 * which then turns into the scan. `queueing`: a scan is under way, so this stream waits its turn behind it.
 */
export function FindClips(props: { ask: FindAsk; spent?: FindSpent; queueing?: boolean; onCancel(): void; onFind(choice: FindChoice): void; onOpen(id: string): void }) {
  const auth = useAuth();
  loadClipTemplates(auth.user()?.id);
  // A link from Home opens this page before the start page, which is where channels are otherwise loaded.
  loadStreamChannels(auth.user()?.id);
  const abort = new AbortController();
  onCleanup(() => abort.abort());
  const [video] = createResource(() => props.ask.video ?? lookUpStream(props.ask.link, { signal: abort.signal }));
  // Read only once it's in: reading it while it loads puts the whole page back to its loader.
  const known = () => (video.state === "ready" ? video() : undefined);
  const seconds = () => known()?.seconds ?? 0;
  const highlights = () => !!known() && findsHighlights(known()!);
  const poster = () => streamPicture(known()?.poster, 1920);
  // Nothing to find clips in: a link that couldn't be read.
  const blocked = () => !!video.error && !props.ask.video;
  const [find, setFind] = createSignal<ScanFind>("both");
  const [range, setRange] = createSignal<number[] | null>(null);
  const span = () => range() ?? [0, seconds()];
  const [step, setStep] = createSignal(0);
  // A style pointed at shows on the clip until the pointer leaves it.
  const [trying, setTrying] = createSignal<string | null>(null);

  const saved = scanSettings();
  const start = startingPicks();
  const [settings, setSettings] = createSignal<ScanSettings>({ ...saved, captions: captionPick(saved.captions) || start.captions, title: titlePick(saved.title) || start.title });
  const update = (change: Partial<ScanSettings>) => setSettings((now) => ({ ...now, ...change }));
  // The name given this channel before, else the channel's own, until it's typed over.
  let named = false;
  createEffect(() => {
    const channel = known()?.channel;
    if (!channel || named) return;
    named = true;
    if (!(saved.channel === channel && saved.streamer)) update({ streamer: channel, channel });
  });
  const save = () => saveScanSettings({ ...settings(), channel: known()?.channel ?? settings().channel });

  // A channel's listing shows the stream without its channel's login; that channel is in their tabs already.
  const channel = () => {
    const shown = known();
    if (!shown || !("login" in shown) || props.spent) return null;
    const found = channelOfStream(shown as StreamVideo);
    if (!found || streamChannels().length >= MOST_CHANNELS) return null;
    return streamChannels().some((kept) => kept.id === streamChannelId(found.source, found.login)) ? null : found;
  };
  const [mine, setMine] = createSignal(false);
  const keepChannel = () => {
    const own = mine() && channel();
    if (own && saveStreamChannel(own)) track("clips_channel_added", { from: "find" });
  };

  // The last step can fall short of the stream's end.
  const shownEnd = () => (span()[1] >= seconds() - STEP ? seconds() : span()[1]);

  const choice = (): FindChoice => {
    const from = span()[0];
    const end = shownEnd();
    const whole = !range() || (from <= 0 && end >= seconds());
    return { find: highlights() ? find() : "both", ...(whole ? {} : { range: { from, to: end } }) };
  };
  const kind = (pick: string) => (pick.startsWith("own:") ? "own" : pick);
  const findClips = () => {
    save();
    keepChannel();
    const now = settings();
    track("clips_find_options", { captions: kind(now.captions), title: kind(now.title), language: now.language || "stream", about: !!now.about.trim(), writing: !!now.writing.trim() });
    const shown = known();
    props.onFind({ ...choice(), ...(shown ? { shown } : {}) });
  };
  const go = (to: number) => {
    save();
    setTrying(null);
    setStep(to);
  };

  let page!: HTMLDivElement;
  let pane!: HTMLDivElement;
  createEffect(() => {
    step();
    page?.scrollTo({ top: 0 });
    pane?.scrollTo({ top: 0 });
  });

  const facts = () => {
    const stream = known();
    return stream ? [stream.channel, stream.game, stream.seconds ? clock(stream.seconds) : ""].filter(Boolean).join(" · ") : "";
  };
  const again = () => !!props.ask.again || !!props.ask.found;

  // Free's one scan is used: Creator is offered in place of the scan, and the stream is scanned once it's taken.
  const trial = () => (props.spent?.trialDays ?? 0) > 0;
  const [pick, setPick] = createSignal<TrialPick>("trial");
  const [opening, setOpening] = createSignal(false);
  createEffect(on(() => !!props.spent, (spent) => spent && track("clips_limit_shown", { code: "clips_free_spent", at: "find" })));
  const startPlan = async () => {
    const now = trial() && pick() === "now";
    track("clips_limit_chosen", { code: "clips_free_spent", choice: now ? "start_now" : trial() ? "start_trial" : "upgrade", at: "find" });
    setOpening(true);
    save();
    const userId = auth.user()?.id;
    if (userId) holdScan(userId, { link: props.ask.link, again: again(), trial: trial() && !now, ...choice() });
    await startCheckout("creator", "monthly", undefined, "clips_limit", "clips", now);
    setOpening(false);
  };
  const planLabel = () => (trial() && pick() === "trial" ? t("Find clips with a free trial") : t("Find clips with {plan}", { plan: t(CREATOR.name) }));
  const offering = () => !!props.spent && step() === 0;
  const spentSays = () =>
    trial()
      ? t("Your free scan is used. Try Creator free for {days} days.", { days: props.spent!.trialDays })
      : t("Your free scan is used. Creator is {price} a month.", { price: formatPrice(CREATOR.price.monthly) });

  return (
    <div class="flex min-h-0 flex-1 flex-col p-4 max-sm:p-2">
      <div ref={page} class="relative flex min-h-0 flex-1 flex-col overflow-y-auto [container-type:size]">
        <div class="flex min-h-full shrink-0 flex-col items-center justify-center gap-[clamp(1.25rem,3.6cqh,2.25rem)] px-6 py-[clamp(1.5rem,5cqh,3.5rem)] text-center max-sm:px-4">
          <div>
            <h2 class={SCAN_TITLE}>{offering() ? t("Clip this stream too") : t(STEPS[step()]!.title)}</h2>
            <p class={SCAN_SAYS}>{offering() ? spentSays() : t(STEPS[step()]!.says)}</p>
          </div>

          {/* Never narrower than its choices need, and on a short page its middle is cut down from 16:9 instead. */}
          <div class={cx(SCAN_CARD, "w-[min(100%,87.5rem,max(44rem,calc((100cqh-23rem)*1.6)))]")}>
            <div class="flex gap-6 md:aspect-video md:max-h-[max(20rem,calc((100cqh-23rem)*0.9))] md:min-h-0">
              <ClipPreview
                class="hidden md:block"
                poster={poster()}
                captions={(step() === 1 && trying()) || settings().captions}
                title={(step() === 2 && trying()) || settings().title}
              />
              <div ref={pane} class="flex min-w-0 flex-1 flex-col p-1 md:overflow-y-auto">
                <Show when={offering()}>
                  <PlanOffer trial={trial()} pick={pick()} onPick={setPick} twitch={/twitch\.tv/i.test(props.ask.link)} label={planLabel()} opening={opening()} onStart={() => void startPlan()} />
                </Show>
                <Show when={step() === 0 && !offering()}>
                  <StreamStep
                    settings={settings()}
                    update={update}
                    onNamed={() => (named = true)}
                    highlights={highlights()}
                    find={find()}
                    onFind={setFind}
                    seconds={seconds()}
                    loading={video.loading}
                    span={span()}
                    end={shownEnd()}
                    onRange={setRange}
                    channel={channel()?.name}
                    mine={mine()}
                    onMine={setMine}
                  />
                </Show>
                <Show when={step() === 1}>
                  <StyleGrid
                    for="captions"
                    none
                    large
                    class="grid-cols-3 md:grid-cols-4"
                    picked={settings().captions}
                    picture={poster()}
                    onTry={setTrying}
                    onPick={(captions) => update({ captions })}
                    onDeleted={(pick) => settings().captions === pick && update({ captions: startingPicks().captions })}
                  />
                </Show>
                <Show when={step() === 2}>
                  <StyleGrid
                    for="title"
                    none
                    large
                    class="grid-cols-3 md:grid-cols-4"
                    picked={settings().title}
                    picture={poster()}
                    onTry={setTrying}
                    onPick={(title) => update({ title })}
                    onDeleted={(pick) => settings().title === pick && update({ title: startingPicks().title })}
                  />
                </Show>
              </div>
            </div>

            <div class="flex min-w-0 items-center gap-4 px-2 pt-4 max-sm:flex-wrap max-sm:gap-3 max-sm:px-1 max-sm:pt-3">
              <div class="min-w-0 flex-1 max-sm:basis-full">
                <Show
                  when={!video.loading || props.ask.video}
                  fallback={
                    // As tall as the stream's two lines, so the card doesn't move when they come in.
                    <>
                      <div class="flex h-6 items-center">
                        <div class="h-3.5 w-2/5 rounded bg-foreground/10" />
                      </div>
                      <div class="mt-0.5 flex h-[21px] items-center">
                        <div class="h-3 w-1/4 rounded bg-foreground/10" />
                      </div>
                    </>
                  }
                >
                  <p class={SCAN_STREAM}>{known() ? known()!.title : props.ask.link}</p>
                </Show>
                <Show when={video.error ? (video.error instanceof Error ? video.error.message : t("Couldn't reach plan.video. Try again in a moment.")) : facts()}>
                  {(line) => <p class={SCAN_FACTS}>{line()}</p>}
                </Show>
              </div>
              <div class="flex shrink-0 items-center gap-2 max-sm:ml-auto">
                <Show when={step() > 0}>
                  <button type="button" class={quiet} onClick={() => go(step() - 1)}>
                    {t("Back")}
                  </button>
                </Show>
                {/* The way out of an offer is said, not left to the page's path. */}
                <Show when={offering()}>
                  <button type="button" class={quiet} onClick={props.onCancel}>
                    {t("Not now")}
                  </button>
                </Show>
                <Show when={step() === 0 && props.ask.found}>
                  {(id) => (
                    <button type="button" class={offering() ? muted : quiet} onClick={() => (keepChannel(), props.onOpen(id()))}>
                      {t("Open clips")}
                    </button>
                  )}
                </Show>
                {/* One way on per step, so the scan only starts from the last one. */}
                <Show when={step() === 0}>
                  <button type="button" class={offering() ? muted : primary} disabled={blocked()} onClick={() => go(1)}>
                    {t("Pick styles")}
                  </button>
                </Show>
                <Show when={step() > 0 && step() < LAST}>
                  <button type="button" class={primary} onClick={() => go(step() + 1)}>
                    {t("Next")}
                  </button>
                </Show>
                <Show when={step() === LAST}>
                  <Show
                    when={props.spent}
                    fallback={
                      <button type="button" class={primary} disabled={blocked()} onClick={findClips}>
                        {props.queueing ? t("Add to queue") : again() ? t("Find clips again") : t("Find clips")}
                      </button>
                    }
                  >
                    <button type="button" class={primary} disabled={opening()} onClick={() => void startPlan()}>
                      {planLabel()}
                    </button>
                  </Show>
                </Show>
              </div>
            </div>

            <ol class="grid grid-cols-3 gap-1.5 px-2 pt-4 pb-2 max-sm:px-1 max-sm:pb-1">
              <Index each={STEPS}>
                {(entry, index) => (
                  <li class="min-w-0">
                    <button
                      type="button"
                      aria-current={index === step() ? "step" : undefined}
                      disabled={index === step() || (index > 0 && blocked())}
                      onClick={() => go(index)}
                      class={cx(
                        "block w-full rounded-sm text-left outline-none transition-colors focus-ring", SCAN_STEP,
                        index === step() ? "text-foreground" : index < step() ? "text-foreground/75 hover:text-foreground" : "text-muted-foreground/70 hover:text-muted-foreground",
                      )}
                    >
                      <span class="block h-1 overflow-hidden rounded-full bg-foreground/10">
                        <span class={cx("block h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none", index <= step() ? "w-full" : "w-0")} />
                      </span>
                      <span class="mt-2.5 block truncate max-sm:hidden">{t(entry().bar)}</span>
                    </button>
                  </li>
                )}
              </Index>
            </ol>
            <p class={cx("px-1 pb-1 text-foreground sm:hidden", SCAN_STEP)}>{t(STEPS[step()]!.bar)}</p>
          </div>

          <p class={SCAN_NOTE} />
        </div>
      </div>
    </div>
  );
}

/** The stream's step: what to find and where, then who's streaming and how their clips are written. */
function StreamStep(props: {
  settings: ScanSettings;
  update(change: Partial<ScanSettings>): void;
  onNamed(): void;
  highlights: boolean;
  find: ScanFind;
  onFind(find: ScanFind): void;
  seconds: number;
  /** The stream isn't known yet, so where to look in it holds its place. */
  loading: boolean;
  span: number[];
  end: number;
  onRange(range: number[]): void;
  /** The stream's channel when it isn't one of the person's yet, to add with `mine`. */
  channel?: string;
  mine: boolean;
  onMine(mine: boolean): void;
}) {
  return (
    <div class="flex flex-1 flex-col gap-5">
      <Show when={props.highlights}>
        <FieldGroup labelClass={LABEL} label={t("What to find")}>
          <div role="group" aria-label={t("What to find")} class="grid h-10 grid-cols-3 gap-0.5 rounded-lg bg-(--plane-layer-3) p-[3px]">
            <For each={FINDS}>
              {(option) => (
                <button
                  type="button"
                  aria-pressed={props.find === option.value}
                  onClick={() => props.onFind(option.value)}
                  class={cx(
                    "cap-trim h-full truncate rounded-md px-2 font-medium outline-none focus-ring", BOX,
                    props.find === option.value
                      ? "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)"
                      : "text-(--plane-text-secondary) hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary)",
                  )}
                >
                  {t(option.label)}
                </button>
              )}
            </For>
          </div>
        </FieldGroup>
      </Show>

      <Show when={props.loading}>
        <FieldGroup labelClass={LABEL} label={t("Where to look")}>
          <div class="flex h-5 items-end px-1.5 pb-1">
            <div class="h-1 w-full rounded-full bg-foreground/10" />
          </div>
        </FieldGroup>
      </Show>
      <Show when={props.seconds >= 2 * STEP}>
        <FieldGroup labelClass={LABEL}
          label={t("Where to look")}
          trailing={
            <span class="tabular-nums">
              {clock(props.span[0]!)} – {clock(props.end)}
            </span>
          }
        >
          <Slider value={props.span} onChange={props.onRange} minValue={0} maxValue={props.seconds} step={STEP} minStepsBetweenThumbs={1} class="px-1.5 pt-2">
            <SliderTrack>
              <SliderFill />
              <SliderThumb aria-label={t("Start")} />
              <SliderThumb aria-label={t("End")} />
            </SliderTrack>
          </Slider>
        </FieldGroup>
      </Show>

      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field labelClass={LABEL} label={t("Streamer name")}>
          <input
            class={inputClass}
            maxLength={SCAN_LETTERS.streamer}
            value={props.settings.streamer}
            onInput={(event) => {
              props.onNamed();
              props.update({ streamer: event.currentTarget.value });
            }}
          />
        </Field>
        <FieldGroup labelClass={LABEL} label={t("Language")}>
          <LanguageSelect value={props.settings.language} onChange={(language) => props.update({ language })} />
        </FieldGroup>
      </div>
      <Show when={props.channel}>
        {(name) => (
          <Toggle class="flex items-center gap-4 rounded-lg border px-3 py-3" checked={props.mine} onChange={props.onMine}>
            <SwitchInput />
            <SwitchLabel class="min-w-0 flex-1 cursor-pointer">
              <span class="block text-[15px] leading-5 font-medium">{t("This is my channel")}</span>
              <span class="mt-0.5 block text-[13px] leading-[18px] text-muted-foreground">{t("{name}'s new streams will show up in Clip Studio", { name: name() })}</span>
            </SwitchLabel>
            <SwitchControl variant="compact" class="shrink-0 cursor-pointer">
              <SwitchThumb variant="compact" />
            </SwitchControl>
          </Toggle>
        )}
      </Show>
      <Field labelClass={LABEL} class="flex-1" label={t("About the streamer")} trailing={<span class="tabular-nums">{props.settings.about.length}/{SCAN_LETTERS.about}</span>}>
        <textarea
          maxLength={SCAN_LETTERS.about}
          class={cx(fieldControlBase, "min-h-[4.5rem] flex-1 resize-none rounded-lg px-3 py-2.5 leading-relaxed", BOX)}
          placeholder={t("Optional. Who they are and what they play, such as “she/her, Valorant main, plays with her duo every night”.")}
          value={props.settings.about}
          onInput={(event) => props.update({ about: event.currentTarget.value })}
        />
      </Field>
      <FieldGroup labelClass={LABEL} class="flex-[2]" label={t("How titles and captions are written")} trailing={<span class="tabular-nums">{props.settings.writing.length}/{SCAN_LETTERS.writing}</span>}>
        <div class={cx(fieldControlBase, "flex flex-1 flex-col rounded-lg p-0 has-[textarea:focus]:border-primary")}>
          <textarea
            aria-label={t("How titles and captions are written")}
            maxLength={SCAN_LETTERS.writing}
            class={cx("min-h-24 w-full flex-1 resize-none bg-transparent px-3 py-2.5 leading-relaxed text-foreground outline-none placeholder:text-muted-foreground", BOX)}
            placeholder={t("Optional. The voice you want, in your own words, or start from one below.")}
            value={props.settings.writing}
            onInput={(event) => props.update({ writing: event.currentTarget.value })}
          />
          <div class="flex flex-wrap items-center gap-1.5 px-3 pb-3">
            <span class="mr-0.5 text-[13px] text-muted-foreground">{t("Start from")}</span>
            <For each={WRITING_STARTS}>
              {(entry) => (
                <button
                  type="button"
                  aria-pressed={props.settings.writing === t(entry.text)}
                  class={cx(
                    "h-7 rounded-full px-3 text-[13px] outline-none transition-colors focus-ring",
                    props.settings.writing === t(entry.text) ? "bg-primary text-primary-foreground" : "bg-(--plane-layer-2) text-muted-foreground hover:text-foreground",
                  )}
                  onClick={() => props.update({ writing: t(entry.text) })}
                >
                  {t(entry.label)}
                </button>
              )}
            </For>
          </div>
        </div>
      </FieldGroup>
    </div>
  );
}

type LanguageChoice = { value: string; name: string };

/** The language titles and captions are written in: the stream's own unless another is picked. */
const STREAM_LANGUAGE = "stream";

function LanguageSelect(props: { value: string; onChange(value: string): void }) {
  // Kobalte drops an option whose key is empty, so the stream's own language goes by a name of its own.
  const choices = createMemo((): LanguageChoice[] => [{ value: STREAM_LANGUAGE, name: t("Same as the stream") }, ...LANGUAGES.map((entry) => ({ value: entry.code, name: entry.name }))]);
  const picked = () => props.value || STREAM_LANGUAGE;
  return (
    <Select<LanguageChoice>
      options={choices()}
      value={choices().find((choice) => choice.value === picked()) ?? choices()[0]}
      onChange={(choice) => choice && choice.value !== picked() && props.onChange(choice.value === STREAM_LANGUAGE ? "" : choice.value)}
      optionValue="value"
      optionTextValue="name"
      gutter={4}
      itemComponent={(item) => <SelectItem item={item.item}>{item.item.rawValue.name}</SelectItem>}
    >
      <SelectTrigger aria-label={t("Language")} class={cx("rounded-lg border border-(--border-input) pl-3 focus-ring data-[size=default]:h-10", BOX)}>
        <SelectValue<LanguageChoice>>{(state) => state.selectedOption()?.name}</SelectValue>
      </SelectTrigger>
      <SelectPortal>
        <SelectContent class="max-h-80" />
      </SelectPortal>
    </Select>
  );
}

/** A clip's frame with the title and captions picked, over the stream's own picture as the blurred layout shows it. */
function ClipPreview(props: { poster: string | null; captions: string; title: string; class?: string }) {
  let canvas!: HTMLCanvasElement;
  const [width, setWidth] = createSignal(0);
  const [image, setImage] = createSignal<HTMLImageElement | null>(null);
  createEffect(() => {
    const src = props.poster;
    setImage(null);
    if (!src) return;
    // Only drawn, never read back, so a picture without CORS headers is fine.
    const img = new Image();
    img.onload = () => setImage(img);
    img.src = src;
  });
  const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
  onCleanup(() => observer.disconnect());

  const titleLook = () => {
    const own = pickedTextStyle(props.title)?.style;
    return own ? ownLook(own) : getTextLook(HOOK_LOOKS.find((entry) => entry.look === props.title)?.look ?? "italic")!;
  };
  const captionsStyle = () => {
    const own = pickedTextStyle(props.captions)?.style;
    return own ? ownCaptionStyle(own) : captionStyle(props.captions);
  };

  const draw = () => {
    const w = width();
    if (!w) return;
    const h = Math.round((w * 16) / 9);
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = "#1C1D1F";
    ctx.fillRect(0, 0, w, h);
    const picture = image();
    const frame = { width: w, height: (w * 9) / 16 };
    if (picture) {
      const cover = Math.max(w / picture.naturalWidth, h / picture.naturalHeight);
      ctx.save();
      ctx.filter = "blur(18px) brightness(0.55)";
      ctx.drawImage(picture, (w - picture.naturalWidth * cover) / 2, (h - picture.naturalHeight * cover) / 2, picture.naturalWidth * cover, picture.naturalHeight * cover);
      ctx.restore();
      ctx.drawImage(picture, 0, (h - frame.height) / 2, frame.width, frame.height);
    } else {
      ctx.fillStyle = "#2A2B2E";
      ctx.fillRect(0, (h - frame.height) / 2, frame.width, frame.height);
    }
    const scale = w / 1080;
    if (props.title !== NO_STYLE) {
      const look = titleLook();
      drawTextSample(ctx, t("Your title here"), look, HOOK_SIZE * look.size * scale, w / 2, h * 0.19, w * 0.87);
    }
    if (props.captions !== NO_STYLE) {
      const style = captionsStyle();
      const words = t("This is the best clip ever").split(/\s+/).slice(0, Math.max(1, style.words)).join(" ");
      const lit = style.preset === "spotlight" || style.preset === "box" ? { word: Math.min(1, style.words - 1), color: style.colors?.[0] ?? "#FFE14D", box: style.preset === "box" } : undefined;
      drawTextSample(ctx, words, styleLook(style), style.size * scale, w / 2, h * 0.76, w * 0.85, lit);
    }
  };
  createEffect(() => {
    const looks = [...(props.title !== NO_STYLE ? [titleLook()] : []), ...(props.captions !== NO_STYLE ? [styleLook(captionsStyle())] : [])];
    void Promise.all(looks.map((look) => fontReady(look))).then(draw);
    draw();
  });

  return (
    <div ref={(element) => observer.observe(element)} class={cx("aspect-[9/16] shrink-0 overflow-hidden rounded-lg bg-muted", props.class)}>
      <canvas ref={canvas} class="block size-full" aria-hidden="true" />
    </div>
  );
}

/** In place of the stream's choices once Free's scan is used: the two ways into Creator and the one button that takes the pick. */
function PlanOffer(props: { trial: boolean; pick: TrialPick; onPick(pick: TrialPick): void; twitch: boolean; label: string; opening: boolean; onStart(): void }) {
  return (
    <div class="flex flex-1 flex-col items-center justify-center py-4">
      {/* The rows are drawn for a narrow box, so where the pane has the room they're shown larger. */}
      <div class="flex w-full max-w-[27rem] flex-col gap-3 [@media(min-width:768px)_and_(min-height:900px)]:[zoom:1.25]">
        <Show when={props.trial} fallback={<p class="text-center text-[15px] leading-6 font-medium text-foreground">{t("Find clips in {count} streams a month", { count: CREATOR.clipScans })}</p>}>
          <TrialChoice tone="panel" pick={props.pick} onPick={props.onPick} twitch={props.twitch} />
        </Show>
        <button type="button" class={cx(primary, "h-10 w-full justify-center")} disabled={props.opening} onClick={props.onStart}>
          {props.label}
        </button>
        <p class="text-center text-[13px] leading-[18px] text-pretty text-muted-foreground">{t("Cancel anytime in Billing. Your stream is scanned as soon as you’re back.")}</p>
      </div>
    </div>
  );
}

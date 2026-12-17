/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Pencil from "lucide-solid/icons/pencil";
import Plus from "lucide-solid/icons/plus";
import { For, Index, Show, createEffect, createMemo, createResource, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";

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
import { channelOfStream, loadStreamChannels, removeStreamChannel, saveStreamChannel, setOwnStreamChannel, streamChannelId, streamChannels } from "@/lib/stream-channels";
import { findsHighlights, lookUpStream, streamPicture, type ScanFind, type ScanRange, type StreamSource } from "@/lib/stream-clips";
import { ownLook } from "@/lib/text-styles";

import { drawTextSample, fontReady, styleLook, useFont } from "./clip-canvas";
import { tileStyle } from "./clip-inspector";
import { templateForNewClips } from "./clip-templates";
import { Tile } from "./inspector-parts";
import { NO_STYLE, StyleGrid } from "./style-grid";

/** What's known of a stream before finding clips in it: a channel's listing has it all, a pasted link nothing. */
export type StreamShown = { title: string; seconds: number; game: string; poster?: string | null; channel: string; source?: StreamSource; login?: string };
export type FindAsk = { link: string; again?: boolean; video?: StreamShown; found?: string };
/** `shown` is the stream as the page showed it, for the scan to show until the server names it; `own`, that it's on the person's own channel. */
export type FindChoice = { find: ScanFind; range?: ScanRange; shown?: StreamShown; own?: boolean };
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
/** Each with an example title as the streamer would write it on their own channel, and one about them by name. */
const WRITING_STARTS: { label: string; text: string; mine: string; theirs: string }[] = [
  {
    label: msg("Hype"),
    text: msg("Loud and hyped, like a fan clipping their favourite streamer. Short, punchy titles with the wildest word first. Gaming slang is fine. One emoji at most."),
    mine: msg({ message: "NO WAY I JUST DID THAT 😱", context: "an example clip title, loud and hyped, in the streamer's own voice" }),
    theirs: msg({ message: "NO WAY {name} JUST DID THAT 😱", context: "an example clip title, loud and hyped; {name} is the streamer" }),
  },
  {
    label: msg("Chill"),
    text: msg("Calm and friendly, no shouting and no capitals. Plain titles that say why it's worth watching. No emojis, two hashtags at most."),
    mine: msg({ message: "Keeping it cool when it counts", context: "an example clip title, calm and friendly, in the streamer's own voice" }),
    theirs: msg({ message: "{name} keeps it cool when it counts", context: "an example clip title, calm and friendly; {name} is the streamer" }),
  },
  {
    label: msg("Funny"),
    text: msg("Funny and self-aware, like a meme page. Lean into the awkward or absurd part. Lowercase is fine, and one emoji when it lands the joke."),
    mine: msg({ message: "I was not ready for this one 💀", context: "an example clip title, funny like a meme page, in the streamer's own voice" }),
    theirs: msg({ message: "{name} was not ready for this one 💀", context: "an example clip title, funny like a meme page; {name} is the streamer" }),
  },
  {
    label: msg("Professional"),
    text: msg("Clear and polished, for a channel that keeps it clean. No slang, swearing or emojis. Titles in sentence case."),
    mine: msg({ message: "My best moment of the stream", context: "an example clip title, clear and polished, in the streamer's own voice" }),
    theirs: msg({ message: "{name}'s best moment of the stream", context: "an example clip title, clear and polished; {name} is the streamer" }),
  },
];
/** With no words of their own, plan.video writes each title the way its moment calls for. */
const NATURAL_SAMPLE = {
  mine: msg({ message: "The moment I turned it around", context: "an example clip title, written plainly, in the streamer's own voice" }),
  theirs: msg({ message: "The moment {name} turned it around", context: "an example clip title, written plainly; {name} is the streamer" }),
};

/** The voice the writing is in: none of the person's words, one of the starts as it is, or words of their own. */
type Voice = "natural" | "own" | number;

const voiceOf = (writing: string): Voice => {
  if (!writing) return "natural";
  const index = WRITING_STARTS.findIndex((entry) => t(entry.text) === writing);
  return index < 0 ? "own" : index;
};

/** A title as `voice` might write it: as the streamer when `who` is null, it being their channel, else about `who`. Their own words have none to show. */
const exampleTitle = (voice: Voice, who: string | null): string | null => {
  if (voice === "own") return null;
  const sample = voice === "natural" ? NATURAL_SAMPLE : WRITING_STARTS[voice]!;
  return who === null ? t(sample.mine) : t(sample.theirs, { name: voice === 0 ? who.toLocaleUpperCase() : who });
};

/** The example title Find clips shows for `writing`: as the streamer when `who` is null, else about `who`. */
export const exampleTitleFor = (writing: string, who: string | null) => exampleTitle(voiceOf(writing), who);

/** The look of a title style picked: one of the person's, else plan.video's, else the first. */
const titleLookOf = (pick: string) => {
  const own = pickedTextStyle(pick)?.style;
  return own ? ownLook(own) : getTextLook(HOOK_LOOKS.find((entry) => entry.look === pick)?.look ?? "italic")!;
};

/** The stream and how its titles are written, then the captions' style, then the title's. */
const STEPS = [
  { bar: msg("Your stream"), title: msg("Set up your clips"), says: msg("All optional, and saved for your next stream.") },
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
 * The look this page shares with the scan it turns into: the clip on the left, a pane on the right with its heading,
 * what it holds, and the stream and buttons at its foot, so only the pane's middle changes as one becomes the other.
 */
export const SCAN_PAGE = "flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto";
export const SCAN_PANE = "flex min-w-0 flex-1 flex-col border-(--plane-border-subtle) lg:border-l lg:bg-(--plane-surface-1)";
export const SCAN_HEAD = "px-8 pt-8 max-lg:px-4 max-lg:pt-5";
export const SCAN_TITLE = "text-[28px] leading-[1.15] font-normal tracking-[-0.02em] text-balance text-foreground max-lg:text-[24px]";
export const SCAN_SAYS = "mt-1.5 min-h-[1.5em] text-[15px] text-pretty text-muted-foreground";
export const SCAN_BODY = "flex min-h-0 flex-1 flex-col px-8 py-6 lg:overflow-y-auto max-lg:px-4 max-lg:py-5";
export const SCAN_FOOT = "border-t border-(--plane-border-subtle) px-6 pt-4 pb-2 max-lg:px-2";
/** The stream at the pane's foot, its facts, and the steps' names: the same on Find clips and the scan. */
export const SCAN_STREAM = "truncate text-[18px] leading-6 font-medium text-foreground";
export const SCAN_FACTS = "mt-0.5 truncate text-[14px] text-muted-foreground tabular-nums";
export const SCAN_STEP = "text-[14px] font-medium";
/** Field names, and the words in boxes and switches, a step above the dashboard's: the pane is the page. */
// Bright, unlike the grey hints in the boxes, so a field's name never reads as one; what trails it stays grey.
const LABEL = "mb-1 text-[13px] font-medium text-(--plane-text-primary)";
const LABEL_AFTER = "font-normal text-muted-foreground tabular-nums";
const BOX = "text-[14px]";

/** The scan's buttons, so the one that finds clips becomes the one that stops them in the same spot. */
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
  // An example title in the voice pointed at, else the one picked, in place of "Your title here".
  const [pointedTitle, setPointedTitle] = createSignal<string | null>(null);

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

  const channel = () => {
    const shown = known();
    const found = shown?.login ? channelOfStream({ ...shown, login: shown.login }) : null;
    return found && { ...found, id: streamChannelId(found.source, found.login) };
  };
  const mine = () => streamChannels().some((kept) => kept.own && kept.id === channel()?.id);
  // Saying it's theirs adds the channel to Clip Studio's; saying it isn't, on this page, takes that back.
  let added = false;
  const setMine = (own: boolean) => {
    const found = channel();
    if (!found) return;
    const { id, ...fields } = found;
    if (!own && added) {
      removeStreamChannel(id);
      added = false;
    } else if (own && !streamChannels().some((kept) => kept.id === id)) {
      added = !!saveStreamChannel({ ...fields, own });
      if (added) track("clips_channel_added", { from: "find" });
    } else setOwnStreamChannel(id, own);
  };
  // Titles are about the streamer by name unless it's their channel; one that can't be told keeps the streamer's own voice.
  const who = () => (mine() || !channel() ? null : settings().streamer.trim() || known()?.channel || t("the streamer"));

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
    const now = settings();
    track("clips_find_options", { captions: kind(now.captions), title: kind(now.title), language: now.language || "stream", about: !!now.about.trim(), writing: !!now.writing.trim() });
    const shown = known();
    props.onFind({ ...choice(), ...(channel() ? { own: mine() } : {}), ...(shown ? { shown } : {}) });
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
    <div ref={page} class={SCAN_PAGE}>
      <PreviewPane>
        <ClipPreview
          class={PREVIEW_FIT}
          poster={poster()}
          captions={(step() === 1 && trying()) || settings().captions}
          title={(step() === 2 && trying()) || settings().title}
          text={pointedTitle() ?? exampleTitle(voiceOf(settings().writing), who())}
        />
      </PreviewPane>
      <section class={SCAN_PANE}>
        <div class={SCAN_HEAD}>
          <h2 class={SCAN_TITLE}>{offering() ? t("Clip this stream too") : t(STEPS[step()]!.title)}</h2>
          <p class={SCAN_SAYS}>{offering() ? spentSays() : t(STEPS[step()]!.says)}</p>
        </div>
        <div ref={pane} class={SCAN_BODY}>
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
              picture={poster()}
              who={who()}
              onPoint={setPointedTitle}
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
        <div class={SCAN_FOOT}>
          <div class="flex min-w-0 items-center gap-4 px-2 max-sm:flex-wrap max-sm:gap-3 max-sm:px-1">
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
                  <button type="button" class={offering() ? muted : quiet} onClick={() => props.onOpen(id())}>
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
      </section>
    </div>
  );
}

/** As large as the page lets a 9:16 clip be, beside the pane; phones leave it out. */
export const PREVIEW_FIT = "w-[min(100cqw,calc(100cqh*9/16))]";

/** The left of Find clips and of the scan: the clip as it will look. */
export function PreviewPane(props: { children: JSX.Element }) {
  return (
    <section class="hidden w-[36%] min-w-[22rem] shrink-0 p-8 lg:block">
      <div class="flex size-full items-center justify-center [container-type:size]">{props.children}</div>
    </section>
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
  /** The stream's channel's name, when it has one the person can say is theirs with `mine`. */
  channel?: string;
  mine: boolean;
  onMine(mine: boolean): void;
  picture: string | null;
  /** Who the example titles are about; null when the person is the streamer. */
  who: string | null;
  /** The example title of the voice pointed at, and `null` once the pointer leaves. */
  onPoint(title: string | null): void;
}) {
  const kept = () => voiceOf(props.settings.writing);
  // Their own words start as the picked voice's, so choosing them can't be read from the words alone.
  const [writingOwn, setWritingOwn] = createSignal(kept() === "own");
  const voice = (): Voice => (writingOwn() ? "own" : kept());
  let ownBox: HTMLTextAreaElement | undefined;
  const pick = (next: Voice) => {
    setWritingOwn(next === "own");
    if (next === "natural") props.update({ writing: "" });
    else if (next !== "own") props.update({ writing: t(WRITING_STARTS[next]!.text) });
    else queueMicrotask(() => ownBox?.focus());
  };
  const [pointed, setPointed] = createSignal<Voice | null>(null);
  createEffect(() => props.onPoint(pointed() === null ? null : exampleTitle(pointed()!, props.who)));
  onCleanup(() => props.onPoint(null));

  const titleLook = () => titleLookOf(props.settings.title);
  createEffect(() => useFont(titleLook(), () => {}));
  let tiles!: HTMLDivElement;
  const [tileWidth, setTileWidth] = createSignal(0);
  onMount(() => {
    const observer = new ResizeObserver(() => setTileWidth(tiles.firstElementChild?.clientWidth ?? 0));
    observer.observe(tiles);
    onCleanup(() => observer.disconnect());
  });
  const voices: { voice: Voice; label: string }[] = [
    { voice: "own", label: msg({ message: "Your own", context: "how clip titles are written: in the person's own words" }) },
    { voice: "natural", label: msg({ message: "Natural", context: "how clip titles are written: plainly, the way each moment calls for" }) },
    ...WRITING_STARTS.map((entry, index) => ({ voice: index, label: entry.label })),
  ];

  return (
    <div class="flex flex-1 flex-col gap-5">
      <Show when={props.highlights || props.loading || props.seconds >= 2 * STEP}>
        <div class={cx("grid grid-cols-1 gap-x-4 gap-y-5", props.highlights && "sm:grid-cols-2")}>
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
                        "cap-trim h-full truncate rounded-md px-2 font-medium outline-none focus-ring max-sm:px-1 max-sm:text-[13px]", BOX,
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
              <div class="flex h-10 items-center px-1.5">
                <div class="h-1 w-full rounded-full bg-foreground/10" />
              </div>
            </FieldGroup>
          </Show>
          <Show when={props.seconds >= 2 * STEP}>
            <FieldGroup
              labelClass={LABEL}
              label={t("Where to look")}
              trailing={
                <span class={LABEL_AFTER}>
                  {clock(props.span[0]!)} – {clock(props.end)}
                </span>
              }
            >
              <div class="flex h-10 items-center">
                <Slider value={props.span} onChange={props.onRange} minValue={0} maxValue={props.seconds} step={STEP} minStepsBetweenThumbs={1} class="w-full px-1.5">
                  <SliderTrack>
                    <SliderFill />
                    <SliderThumb aria-label={t("Start")} />
                    <SliderThumb aria-label={t("End")} />
                  </SliderTrack>
                </Slider>
              </div>
            </FieldGroup>
          </Show>
        </div>
      </Show>

      <div class="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
        <FieldGroup
          labelClass={LABEL}
          label={t("Streamer name")}
          trailing={
            <Show when={props.channel}>
              {(name) => (
                <Toggle class="flex items-center gap-2" checked={props.mine} onChange={props.onMine} title={t("Titles and captions are written as you, and {name}'s new streams show up in Clip Studio", { name: name() })}>
                  <SwitchInput />
                  <SwitchLabel class="cursor-pointer font-normal text-muted-foreground hover:text-foreground">{t("This is my channel")}</SwitchLabel>
                  <SwitchControl variant="compact" class="shrink-0 cursor-pointer">
                    <SwitchThumb variant="compact" />
                  </SwitchControl>
                </Toggle>
              )}
            </Show>
          }
        >
          <input
            class={inputClass}
            aria-label={t("Streamer name")}
            maxLength={SCAN_LETTERS.streamer}
            value={props.settings.streamer}
            onInput={(event) => {
              props.onNamed();
              props.update({ streamer: event.currentTarget.value });
            }}
          />
        </FieldGroup>
        <FieldGroup labelClass={LABEL} label={t("Language")}>
          <LanguageSelect value={props.settings.language} onChange={(language) => props.update({ language })} />
        </FieldGroup>
      </div>

      <Field labelClass={LABEL} label={t("About the streamer")}>
        <input
          class={inputClass}
          maxLength={SCAN_LETTERS.about}
          placeholder={t("Optional, such as “she/her, Valorant main, plays with her duo every night”")}
          value={props.settings.about}
          onInput={(event) => props.update({ about: event.currentTarget.value })}
        />
      </Field>

      <FieldGroup
        labelClass={LABEL}
        class="min-h-0 lg:flex-1"
        label={t("How titles and captions are written")}
        trailing={
          <Show when={voice() === "own"}>
            <span class={LABEL_AFTER}>
              {props.settings.writing.length}/{SCAN_LETTERS.writing}
            </span>
          </Show>
        }
      >
        <div ref={tiles} role="radiogroup" aria-label={t("How titles and captions are written")} class="grid min-h-0 grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-3 lg:flex-1 lg:grid-rows-2">
          <For each={voices}>
            {(entry) => (
              <Tile
                label={t(entry.label)}
                labelClass="text-[13px]"
                active={voice() === entry.voice}
                class="h-28 ring-offset-(--plane-surface-1) lg:h-auto lg:min-h-24 lg:flex-1"
                backdrop={entry.voice === "own" ? null : props.picture}
                onHover={(on) => setPointed(on ? entry.voice : null)}
                onPick={() => pick(entry.voice)}
              >
                <Show
                  when={exampleTitle(entry.voice, props.who)}
                  fallback={
                    <span class="grid size-9 place-items-center rounded-full bg-primary text-primary-foreground">
                      <Show when={voice() === "own" || kept() === "own"} fallback={<Plus class="size-5" />}>
                        <Pencil class="size-4" />
                      </Show>
                    </span>
                  }
                >
                  {(text) => (
                    <span class="max-w-[88%] text-center leading-[1.1] text-balance" style={tileStyle(titleLook(), Math.min(22, Math.max(13, tileWidth() * 0.075)))}>
                      {text()}
                    </span>
                  )}
                </Show>
              </Tile>
            )}
          </For>
        </div>
        <Show when={voice() === "own"}>
          <textarea
            ref={ownBox}
            aria-label={t({ message: "Your own", context: "how clip titles are written: in the person's own words" })}
            maxLength={SCAN_LETTERS.writing}
            rows={3}
            class={cx(fieldControlBase, "mt-2 w-full shrink-0 resize-none rounded-lg px-3 py-2.5 leading-relaxed", BOX)}
            placeholder={t("The voice you want, in your own words, such as “dry and deadpan, never more than six words”")}
            value={props.settings.writing}
            onInput={(event) => props.update({ writing: event.currentTarget.value })}
          />
        </Show>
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
export function ClipPreview(props: { poster: string | null; captions: string; title: string; text?: string | null; class?: string }) {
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

  const titleLook = () => titleLookOf(props.title);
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
      drawTextSample(ctx, props.text ?? t("Your title here"), look, HOOK_SIZE * look.size * scale, w / 2, h * 0.19, w * 0.87);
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

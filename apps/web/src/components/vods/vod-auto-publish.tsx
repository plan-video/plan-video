/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Index, Match, Show, Switch, createMemo, createResource, createSignal } from "solid-js";

import { YouTubeBare } from "@/components/brand/youtube-icon";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { DashboardDividedStack, DashboardInfoActionRow, DashboardSurfaceSection } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchThumb } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipPortal, TooltipTrigger } from "@/components/ui/tooltip";
import { cx } from "@/lib/cva";
import { intlLocale, msg, t } from "@/lib/i18n";
import { accountLabel, connectionsFor } from "@/lib/social-connections";
import { streamPicture } from "@/lib/stream-clips";
import { timeZone } from "@/lib/time-zone";
import { broadcastDetail, goesUp, lengthOf, publishParts, withCategory, withOthers, type AutoRules, type VodChannel, type VodPrivacy } from "@/lib/vod-studio";
import { designName, designsOf, type VodThumb } from "@/lib/vod-thumbnail";
import { autoPublishNote, categoriesOf } from "@/lib/vod-workspace";

import { ThumbnailPreview } from "./thumbnail-editor";
import { ChannelPicture, HATCH, YouTubeSelect } from "./vod-bits";
import { said } from "./vod-desk";
import { createListings } from "./vod-listings";
import { statusOf } from "./vod-parts";
import { channelName, dayOf, latestOf, sampleOf, settingsOf, useVods } from "./vod-shared";

export const PRIVACY = [
  { value: "public" as const, label: msg("Public") },
  { value: "unlisted" as const, label: msg("Unlisted") },
  { value: "private" as const, label: msg("Private") },
];

/** Whether each new stream of this streamer goes to YouTube by itself. Turned on, it goes up as the channel's own Visibility says. */
function AutoPublishSwitch(props: { channel: VodChannel; onTurnedOn?(): void }) {
  const vods = useVods();
  const turn = (on: boolean) => {
    void vods.autoPublish(props.channel, on ? (settingsOf(props.channel).privacy ?? "public") : null).catch(said);
    if (on) props.onTurnedOn?.();
  };
  return (
    <Toggle checked={!!props.channel.publish} onChange={turn} class="flex shrink-0 items-center">
      <SwitchInput aria-label={t("Auto-publish {name}", { name: channelName(props.channel) })} />
      <SwitchControl class="shrink-0 not-data-[checked]:bg-(--plane-layer-transparent-selected)">
        <SwitchThumb class="bg-white! shadow-sm" />
      </SwitchControl>
    </Toggle>
  );
}

const accountOf = (channel: VodChannel) => connectionsFor("youtube").find((one) => one.id === channel.settings.account);

const accountText = (channel: VodChannel) => (accountOf(channel) ? accountLabel(accountOf(channel)!) : t("Pick a channel"));

/** Beside a streamer's name while their streams go to YouTube by themselves. Faded while there's no channel to send them to. */
export function AutoPublishMark(props: { channel: VodChannel }) {
  const label = () => `${t("Auto-publish")} · ${accountText(props.channel)}`;
  return (
    <Show when={props.channel.publish}>
      <span role="img" aria-label={label()} title={label()} class={cx("shrink-0", !accountOf(props.channel) && "opacity-70 brightness-200 grayscale")}>
        <YouTubeBare class="h-3 w-auto" />
      </span>
    </Show>
  );
}

const hasYouTube = () => connectionsFor("youtube").length > 0;
function useConnect() {
  const [, setParams] = useSearchParams();
  return () => setParams({ dashboard: "connections", channel: undefined, tab: undefined, stream: undefined, cut: undefined, thumbnail: undefined });
}

type Choice<T> = { value: T; label: string };
function Choices<T extends string | number>(props: { label: string; options: Choice<T>[]; value: T; onChange(value: T): void; class?: string }) {
  return (
    <Select<Choice<T>>
      class={cx("min-w-0", props.class)}
      options={props.options}
      value={props.options.find((one) => one.value === props.value) ?? null}
      onChange={(one) => one && one.value !== props.value && props.onChange(one.value)}
      optionValue="value"
      optionTextValue="label"
      gutter={4}
      itemComponent={(item) => <SelectItem item={item.item}>{item.item.rawValue.label}</SelectItem>}
    >
      <SelectTrigger aria-label={props.label} class="w-full border border-(--border-input) focus-ring">
        <SelectValue<Choice<T>>>{(state) => <span class="truncate">{state.selectedOption()?.label}</span>}</SelectValue>
      </SelectTrigger>
      <SelectPortal>
        <SelectContent />
      </SelectPortal>
    </Select>
  );
}

const HOURS_AFTER = [3, 6, 12, 24, 48];
const SHORTEST = [0, 15, 30, 60, 120, 180];
const TIMES = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
/** "18:00" as the person's language writes it. */
const clock = (time: string) => new Intl.DateTimeFormat(intlLocale(), { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(Date.parse(`2000-01-01T${time}:00Z`));
const hoursAfter = (hours: number) => t("{count, plural, one {# hour after it ends} other {# hours after it ends}}", { count: hours });
const whenText = (rules: AutoRules | undefined) => (rules?.at ? t("At {time}", { time: clock(rules.at) }) : rules?.after ? hoursAfter(rules.after) : t("Right away"));

/** "Public · Right away · Some categories" */
function howOf({ publish, settings: { auto } }: VodChannel) {
  const picky = !!auto?.except?.length || auto?.others === false;
  return [t(PRIVACY.find((one) => one.value === publish)?.label ?? ""), whenText(auto), picky ? t("Some categories") : ""].filter(Boolean).join(" · ");
}

function When(props: { rules: AutoRules | undefined; onChange(patch: AutoRules): void }) {
  const value = () => (props.rules?.at ? "at" : String(props.rules?.after ?? 0));
  const options = () => [
    { value: "0", label: t("Right away") },
    ...HOURS_AFTER.map((hours) => ({ value: String(hours), label: hoursAfter(hours) })),
    { value: "at", label: t("At a set time") },
  ];
  const at = (time: string) => props.onChange({ at: time, timeZone: timeZone(), after: undefined });
  return (
    <div class="flex gap-2">
      <Choices class="flex-1" label={t("When")} options={options()} value={value()} onChange={(next) => (next === "at" ? at("18:00") : props.onChange({ after: Number(next) || undefined, at: undefined, timeZone: undefined }))} />
      <Show when={props.rules?.at}>{(time) => <Choices class="w-24 shrink-0" label={t("Time")} options={TIMES.map((one) => ({ value: one, label: clock(one) }))} value={time()} onChange={at} />}</Show>
    </div>
  );
}

/** Two rows of categories in the window, with the one for all others. */
const FIRST_SHOWN = 15;
const TILE = "group flex min-w-0 flex-col gap-1.5 rounded-lg text-left outline-none focus-ring";
const TILE_PICTURE = "relative grid aspect-3/4 w-full place-items-center overflow-hidden rounded-lg bg-(--plane-layer-3) text-(--plane-text-tertiary)";

function CategoryTile(props: { name: string; art?: string | null; on: boolean; onChange(on: boolean): void }) {
  return (
    <button type="button" aria-pressed={props.on} title={props.name} class={TILE} onClick={() => props.onChange(!props.on)}>
      <span class={TILE_PICTURE}>
        <Show when={props.art} fallback={<PlaneIcon name={props.art === undefined ? "more" : "clips"} class="size-5" />}>
          {(src) => <img src={src().replace("-72x96.", "-144x192.")} alt="" referrerpolicy="no-referrer" class={cx("size-full object-cover transition-[opacity,filter]", !props.on && "opacity-30 grayscale group-hover:opacity-50")} />}
        </Show>
        <Show when={props.on}>
          <span class="absolute top-1.5 right-1.5 grid size-4.5 place-items-center rounded-full bg-(--plane-accent-primary) text-white">
            <PlaneIcon name="check" class="size-3" />
          </span>
        </Show>
      </span>
      <span class={cx("truncate text-xs leading-4", props.on ? "text-foreground" : "text-(--plane-text-placeholder)")}>{props.name}</span>
    </button>
  );
}

const Label = (props: { text: string; children?: string }) => (
  <div class="mb-2 flex min-w-0 items-baseline justify-between gap-3">
    <span class="shrink-0 text-[13px] leading-5 font-medium text-foreground">{props.text}</span>
    <span class="min-w-0 truncate text-[13px] leading-5 text-muted-foreground">{props.children}</span>
  </div>
);

/** What goes up, shown on the streamer's last stream, and where, how, when and with which thumbnail. */
function AutoPublishRules(props: { channel: VodChannel }) {
  const vods = useVods();
  const connect = useConnect();
  const settings = () => settingsOf(props.channel);
  const rules = () => settings().auto;
  const save = (auto: AutoRules) => void vods.saveSettings({ auto }, props.channel.id).catch(said);
  const set = (patch: AutoRules) => save({ ...rules(), ...patch });

  const listings = createListings(() => [props.channel.twitch_login]);
  const listing = () => listings.of(props.channel.twitch_login);
  const categories = createMemo(() => categoriesOf(listing().streams, rules()?.except));
  const names = () => categories().map((one) => one.name);
  const [all, setAll] = createSignal(false);
  const shown = () => (all() || categories().length <= FIRST_SHOWN ? categories() : categories().slice(0, FIRST_SHOWN - 1));
  const hidden = () => categories().length - shown().length;

  const last = createMemo(() => (settings().split === "manual" ? undefined : listing().streams.find((one) => !one.live && one.seconds > 0)?.id));
  const [read] = createResource(last, (vod) => broadcastDetail(vod).catch(() => null));
  // Read while it loads, a resource suspends the whole page behind the window.
  const detail = () => (read.state === "ready" ? read() : undefined);
  const parts = createMemo(() => {
    const found = detail();
    return found ? publishParts(found.stream.seconds, found.chapters, settings()) : [];
  });
  const going = () => parts().filter((part) => !part.out);
  const sum = () => {
    if (!parts().length) return "";
    if (!going().length) return t("Nothing goes up");
    const length = going().reduce((total, part) => total + part.end - part.start, 0);
    return t("{count, plural, one {# video} other {# videos}}, {length} of {total}", { count: going().length, length: lengthOf(length), total: lengthOf(detail()!.stream.seconds) });
  };

  return (
    <div class="@container flex flex-col gap-5">
      <div role="group" aria-label={t("What goes up")}>
        <Label text={t("What goes up")} />
        <div class="grid grid-cols-[repeat(auto-fill,minmax(70px,1fr))] gap-x-2.5 gap-y-3">
          <For each={shown().map((one) => one.name)}>
            {(name) => <CategoryTile name={name} art={categories().find((one) => one.name === name)?.art ?? null} on={goesUp(rules(), name)} onChange={(on) => save(withCategory(rules(), name, on))} />}
          </For>
          <Show when={hidden()}>
            <button type="button" class={TILE} onClick={() => setAll(true)}>
              <span class={cx(TILE_PICTURE, "text-sm font-medium group-hover:text-foreground")}>{`+${hidden()}`}</span>
              <span class="truncate text-xs leading-4 text-(--plane-text-placeholder)">{t("Show all")}</span>
            </button>
          </Show>
          <CategoryTile name={categories().length ? t("Others") : t("Everything")} on={rules()?.others ?? true} onChange={(on) => save(withOthers(rules(), names(), on))} />
        </div>
      </div>

      <Show when={last() && detail() !== null}>
        <div>
          <Label text={t("Last stream")}>{sum()}</Label>
          <div aria-hidden="true" class="flex h-7.5 gap-0.5 text-xs font-medium">
            <For each={parts()} fallback={<span class="flex-1 rounded-md bg-(--plane-layer-3)" />}>
              {(part) => (
                <span
                  title={part.label || undefined}
                  class={cx("@container min-w-0 rounded-md", part.out ? "text-(--plane-text-placeholder)" : "bg-(--plane-accent-primary) text-white")}
                  style={{ flex: part.end - part.start, background: part.out ? HATCH : undefined }}
                >
                  <span class="hidden h-full items-center px-2.5 @min-[72px]:flex">
                    <span class="truncate">{part.label || (parts().length > 1 ? t("Part {n}", { n: parts().indexOf(part) + 1 }) : t("Whole stream"))}</span>
                  </span>
                </span>
              )}
            </For>
          </div>
        </div>
      </Show>

      <div class="grid gap-x-3 gap-y-4 @md:grid-cols-2">
        <div class="min-w-0">
          <Label text={t("YouTube channel")} />
          <Show
            when={hasYouTube()}
            fallback={
              <Button variant="secondary" class="w-full" onClick={connect}>
                {t("Connect YouTube")}
              </Button>
            }
          >
            <YouTubeSelect accounts={connectionsFor("youtube")} value={settings().account} onChange={(account) => void vods.saveSettings({ account }, props.channel.id).catch(said)} onConnect={connect} class="w-full" />
          </Show>
        </div>
        <div class="min-w-0">
          <Label text={t("Goes up as")} />
          <Choices<VodPrivacy> label={t("Goes up as")} options={PRIVACY.map((one) => ({ value: one.value, label: t(one.label) }))} value={props.channel.publish ?? "public"} onChange={(publish) => void vods.autoPublish(props.channel, publish).catch(said)} />
        </div>
        <div class="min-w-0">
          <Label text={t("When")} />
          <When rules={rules()} onChange={set} />
        </div>
        <div class="min-w-0">
          <Label text={t("Skip streams under")} />
          <Choices
            label={t("Skip streams under")}
            options={SHORTEST.map((minutes) => ({
              value: minutes,
              label: !minutes ? t("Off") : minutes < 60 ? t("{count, plural, one {# minute} other {# minutes}}", { count: minutes }) : t("{count, plural, one {# hour} other {# hours}}", { count: minutes / 60 }),
            }))}
            value={rules()?.shortest ?? 0}
            onChange={(shortest) => set({ shortest: shortest || undefined })}
          />
        </div>
        <div class="min-w-0 @md:col-span-2">
          <Label text={t("Thumbnail")} />
          <ThumbnailSelect channel={props.channel} />
        </div>
      </div>

      <AutoPublishStatus channel={props.channel} />
    </div>
  );
}

/** What Auto-publish does next and did last, or what stops it. */
function AutoPublishStatus(props: { channel: VodChannel }) {
  const vods = useVods();
  const rules = () => props.channel.settings.auto;
  const hasAccount = () => !!accountOf(props.channel);
  const note = createMemo(() => autoPublishNote(props.channel, vods.parts(), hasAccount()));
  const failed = () => { const one = note(); return one.kind === "failed" ? one.part : null; };
  const waiting = () => { const one = note(); return one.kind === "waiting" ? one.count : 0; };
  const sent = () => { const one = note(); return one.kind === "sent" ? one.part : null; };
  const next = () => {
    const name = channelName(props.channel);
    const { at, after } = rules() ?? {};
    if (at) return t("Next: {name}'s next stream, at {time} once it ends.", { name, time: clock(at) });
    if (after) return t("{count, plural, one {Next: {name}'s next stream, # hour after it ends.} other {Next: {name}'s next stream, # hours after it ends.}}", { name, count: after });
    return t("Next: {name}'s next stream, once it ends.", { name });
  };
  return (
    <p class="flex min-w-0 items-start gap-2 rounded-lg bg-(--plane-layer-transparent-hover) px-3 py-2.5 text-xs leading-4 text-(--plane-text-secondary)">
      <Switch>
        <Match when={note().kind === "manual"}>
          <Dot class="bg-amber-500" />
          <span>{t("Split each stream is set to Myself, so streams wait for you to cut them.")}</span>
        </Match>
        <Match when={note().kind === "account"}>
          <Dot class="bg-destructive" />
          <span>{t("Pick the YouTube channel videos go to.")}</span>
        </Match>
        <Match when={failed()}>
          {(part) => (
            <>
              <Dot class="bg-destructive" />
              <span>{t("“{title}” couldn't go up by itself: {reason} It's in the stream's videos, to publish yourself.", { title: part().stream.title?.trim() || t("Stream"), reason: part().error ?? "" })}</span>
            </>
          )}
        </Match>
        <Match when={waiting()}>
          {(count) => (
            <>
              <Dot class="bg-(--plane-accent-primary)" />
              <span>{t("{count, plural, one {# video goes} other {# videos go}} up once the stream is transcribed.", { count: count() })}</span>
            </>
          )}
        </Match>
        <Match when={true}>
          <Dot class="bg-emerald-500" />
          <span>
            {next()}
            <Show when={sent()}>
              {(part) => {
                const title = () => part().post?.title ?? part().stream.title ?? "";
                const status = () => statusOf(part());
                return <span class="text-(--plane-text-placeholder)">{` · ${status().clock ? t("Scheduled: “{title}”, {when}", { title: title(), when: status().short }) : t("Last: “{title}”, {day}", { title: title(), day: dayOf(part().queued_at ?? part().created_at) })}`}</span>;
              }}
            </Show>
          </span>
        </Match>
      </Switch>
    </p>
  );
}

const Dot = (props: { class: string }) => <span aria-hidden="true" class={cx("mt-1 size-2 shrink-0 rounded-full", props.class)} />;

const EXPLAINS = () => t("Each new stream goes up on YouTube by itself, once it ends.");

/** Settings → VOD Studio's Auto-publish: everyone followed, whoever the rest of the page is about. */
export function AutoPublishSettings() {
  const vods = useVods();
  const connect = useConnect();
  const usable = () => hasYouTube() || vods.channels().some((one) => one.publish);
  return (
    <DashboardSurfaceSection title={t("Auto-publish")}>
      <DashboardDividedStack>
        <DashboardInfoActionRow
          title={t("Publish every new stream by itself")}
          description={t("Pick whose new streams go up on YouTube once they end, without you opening VOD Studio. Each one counts as one of your plan's streams.")}
          action={
            <Show when={!usable()}>
              <Button variant="secondary" class="shrink-0" onClick={connect}>
                {t("Connect YouTube")}
              </Button>
            </Show>
          }
        />
        {/* By place, as a saved setting makes the channel anew, which would close the window open on it. */}
        <Index each={usable() ? vods.channels() : []}>{(channel) => <StreamerRow channel={channel()} />}</Index>
      </DashboardDividedStack>
    </DashboardSurfaceSection>
  );
}

function StreamerRow(props: { channel: VodChannel }) {
  const [open, setOpen] = createSignal(false);
  return (
    <div class="flex items-center gap-3">
      <AutoPublishWindow channel={props.channel} open={open()} onClose={() => setOpen(false)} />
      <ChannelPicture channel={props.channel} class="size-9 shrink-0" />
      <div class="min-w-0 flex-1">
        <p class="truncate text-[14px] leading-5 text-foreground">{channelName(props.channel)}</p>
        <p class="flex min-w-0 items-center gap-1.5 text-[13px] leading-5 text-muted-foreground">
          <Show when={props.channel.publish} fallback={t("Off")}>
            <Show when={accountOf(props.channel)}>
              <YouTubeBare class="h-2.5 w-auto" />
            </Show>
            <span class="truncate">
              <span class={cx(!accountOf(props.channel) && "text-destructive")}>{accountText(props.channel)}</span>
              {` · ${howOf(props.channel)}`}
            </span>
          </Show>
        </p>
      </div>
      <Show when={props.channel.publish}>
        <Tooltip placement="bottom" openDelay={120}>
          <TooltipTrigger
            as="button"
            type="button"
            aria-label={`${t("Settings")} · ${channelName(props.channel)}`}
            class="grid size-7 shrink-0 place-items-center rounded-md text-(--plane-text-tertiary) outline-none press hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring"
            onClick={() => setOpen(true)}
          >
            <PlaneIcon name="preferences" class="size-4" />
          </TooltipTrigger>
          <TooltipPortal>
            <TooltipContent>{t("Settings")}</TooltipContent>
          </TooltipPortal>
        </Tooltip>
      </Show>
      <AutoPublishSwitch channel={props.channel} onTurnedOn={() => setOpen(true)} />
    </div>
  );
}

/** One streamer's Auto-publish settings, in a window. */
export function AutoPublishWindow(props: { channel: VodChannel; open: boolean; onClose(): void }) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent showCloseButton={false} class="flex max-h-[calc(100dvh-2rem)] flex-col gap-5 overflow-y-auto border-(--plane-border-subtle-1) p-5 sm:max-w-[680px]">
          <div class="flex items-center gap-3">
            <ChannelPicture channel={props.channel} class="size-11 shrink-0" />
            <div class="min-w-0 flex-1">
              <DialogTitle class="truncate text-[15px] leading-5 font-medium text-foreground">{t("Auto-publish")}</DialogTitle>
              <p class="truncate text-xs leading-4 text-muted-foreground">{channelName(props.channel)}</p>
            </div>
            <AutoPublishSwitch channel={props.channel} />
            <Button size="icon-square" variant="ghost" aria-label={t("Close")} onClick={() => props.onClose()}>
              <PlaneIcon name="close" class="size-4" />
            </Button>
          </div>
          <Show when={props.channel.publish} fallback={<p class="text-[13px] leading-5 text-muted-foreground">{EXPLAINS()}</p>}>
            <AutoPublishRules channel={props.channel} />
          </Show>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

/** In a streamer's menu, under Auto-scan: the switch, and where its videos go, which opens the rest. */
export function AutoPublishBox(props: { channel: VodChannel; onOpen(): void }) {
  const connect = useConnect();
  const account = () => accountOf(props.channel);
  return (
    <div class="mt-1.5 rounded-lg bg-(--plane-layer-transparent-hover) p-3">
      <div class="flex items-center justify-between gap-3">
        <span class="text-[13px] font-medium text-foreground">{t("Auto-publish")}</span>
        <Show
          when={hasYouTube() || props.channel.publish}
          fallback={
            <button type="button" class="rounded text-xs font-medium text-(--plane-accent-primary) outline-none hover:underline focus-ring" onClick={connect}>
              {t("Connect YouTube")}
            </button>
          }
        >
          <AutoPublishSwitch channel={props.channel} onTurnedOn={() => props.onOpen()} />
        </Show>
      </div>
      <Show when={props.channel.publish} fallback={<p class="mt-1.5 text-xs leading-4 text-muted-foreground">{EXPLAINS()}</p>}>
        <button type="button" class="-mx-1.5 mt-1.5 -mb-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2.5 rounded-md p-1.5 text-left outline-none hover:bg-(--plane-layer-transparent-hover) focus-ring" onClick={() => props.onOpen()}>
          <YouTubeBare class="h-3.5 w-auto" />
          <span class="min-w-0 flex-1">
            <span class={cx("block truncate text-[13px] leading-4.5", account() ? "text-foreground" : "text-destructive")}>{accountText(props.channel)}</span>
            <span class="block truncate text-xs leading-4 text-muted-foreground">{howOf(props.channel)}</span>
          </span>
          <PlaneIcon name="chevron-right" class="size-3.5 shrink-0 text-(--plane-text-placeholder)" />
        </button>
      </Show>
    </div>
  );
}

const YOUTUBE = "youtube";
type ThumbOption = { id: string; name: string; design: VodThumb | null };

/** YouTube's own thumbnail, or one of the streamer's designs, drawn on their latest stream. */
function ThumbnailSelect(props: { channel: VodChannel }) {
  const vods = useVods();
  const options = createMemo<ThumbOption[]>(() => [{ id: YOUTUBE, name: t("YouTube's own"), design: null }, ...designsOf(settingsOf(props.channel)).map((one) => ({ id: one.id, name: designName(one.design), design: one.design }))]);
  const picked = () => options().find((one) => one.id === settingsOf(props.channel).autoThumbnail) ?? options()[0];
  const sample = createMemo(() => sampleOf(props.channel, vods.parts(), []));
  return (
    <Select<ThumbOption>
      class="min-w-0"
      options={options()}
      value={picked()}
      // Kobalte picks the same one again whenever `options` is rebuilt, which every save does.
      onChange={(one) => one && one.id !== picked().id && void vods.saveSettings({ autoThumbnail: one.id === YOUTUBE ? null : one.id }, props.channel.id).catch(said)}
      optionValue="id"
      optionTextValue="name"
      gutter={4}
      itemComponent={(item) => <SelectItem item={item.item}>{item.item.rawValue.name}</SelectItem>}
    >
      <SelectTrigger aria-label={t("Thumbnail")} class="h-auto min-h-7 w-full border border-(--border-input) py-1 pl-1 focus-ring">
        <SelectValue<ThumbOption>>
          {(state) => (
            <span class="flex min-w-0 items-center gap-2.5">
              <span class="relative aspect-video w-12 shrink-0 overflow-hidden rounded-[4px] bg-(--plane-layer-3)">
                <Show when={state.selectedOption()?.design} fallback={<YouTubeTile picture={latestOf(props.channel, vods.parts())?.stream.thumb} />}>
                  {(design) => <ThumbnailPreview design={design()} input={sample().input} class="absolute inset-0 size-full rounded-none bg-transparent" />}
                </Show>
              </span>
              <span class="truncate">{state.selectedOption()?.name}</span>
            </span>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectPortal>
        <SelectContent />
      </SelectPortal>
    </Select>
  );
}

/** YouTube picks a frame itself: the stream's own picture stands in for it. */
const YouTubeTile = (props: { picture: string | null | undefined }) => (
  <Show when={streamPicture(props.picture, 160)} fallback={<YouTubeBare class="absolute inset-0 m-auto h-3 w-auto" />}>
    {(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class="absolute inset-0 size-full object-cover" />}
  </Show>
);

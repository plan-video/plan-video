/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { Match, Show, Switch, createMemo } from "solid-js";

import { YouTubeBare } from "@/components/brand/youtube-icon";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { DashboardInfoActionRow, DashboardSurfaceCard, DashboardTitledSection } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchThumb } from "@/components/ui/switch";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { connectionsFor } from "@/lib/social-connections";
import { streamPicture } from "@/lib/stream-clips";
import type { VodChannel, VodPrivacy } from "@/lib/vod-studio";
import { designName, designsOf, type VodThumb } from "@/lib/vod-thumbnail";
import { autoPublishNote } from "@/lib/vod-workspace";

import { ThumbnailPreview } from "./thumbnail-editor";
import { YouTubeSelect } from "./vod-bits";
import { said } from "./vod-desk";
import { channelName, dayOf, latestOf, sampleOf, settingsOf, useVods } from "./vod-shared";

export const PRIVACY = [
  { value: "public" as const, label: msg("Public") },
  { value: "unlisted" as const, label: msg("Unlisted") },
  { value: "private" as const, label: msg("Private") },
];

/** Whether each new stream of this streamer goes to YouTube by itself. Turned on, it goes up as the channel's own Visibility says. */
export function AutoPublishSwitch(props: { channel: VodChannel; class?: string }) {
  const vods = useVods();
  return (
    <Toggle checked={!!props.channel.publish} onChange={(on) => void vods.autoPublish(props.channel, on ? (settingsOf(props.channel).privacy ?? "public") : null).catch(said)} class={cx("flex shrink-0 items-center", props.class)}>
      <SwitchInput aria-label={t("Auto-publish {name}", { name: channelName(props.channel) })} />
      <SwitchControl class="shrink-0 not-data-[checked]:bg-(--plane-layer-transparent-selected)">
        <SwitchThumb class="bg-white! shadow-sm" />
      </SwitchControl>
    </Toggle>
  );
}

/** Public, unlisted or private, for the videos Auto-publish sends. */
export function PublishAs(props: { channel: VodChannel }) {
  const vods = useVods();
  return (
    <PageToggle<VodPrivacy>
      even
      label={t("Goes up as")}
      options={PRIVACY}
      value={props.channel.publish ?? "public"}
      onChange={(publish) => void vods.autoPublish(props.channel, publish).catch(said)}
    />
  );
}

const YOUTUBE = "youtube";
type ThumbOption = { id: string; name: string; design: VodThumb | null };

/** Settings → VOD Studio's Auto-publish: the switch, then where, how and with which thumbnail each video goes, and how it's going. */
export function AutoPublishSettings(props: { channel: VodChannel }) {
  const vods = useVods();
  const [, setParams] = useSearchParams();
  const settings = () => settingsOf(props.channel);
  const accounts = () => connectionsFor("youtube");
  const hasAccount = () => accounts().some((one) => one.id === settings().account);
  const note = createMemo(() => autoPublishNote(props.channel, vods.parts(), hasAccount()));
  const failed = () => { const one = note(); return one.kind === "failed" ? one.part : null; };
  const waiting = () => { const one = note(); return one.kind === "waiting" ? one.count : 0; };
  const sent = () => { const one = note(); return one.kind === "sent" ? one.part : null; };
  const name = () => channelName(props.channel);
  const connect = () => setParams({ dashboard: "connections", thumbnail: undefined });

  return (
    <DashboardTitledSection title={t("Auto-publish")}>
      <DashboardSurfaceCard class="flex flex-col gap-4">
        <DashboardInfoActionRow
          title={t("Publish every new stream by itself")}
          description={t("Each stream that ends from now on goes up on YouTube without you opening VOD Studio, with the title and description above. Each one counts as one of your plan's streams.")}
          action={
            <Show
              when={accounts().length || props.channel.publish}
              fallback={
                <Button variant="secondary" class="shrink-0" onClick={connect}>
                  {t("Connect YouTube")}
                </Button>
              }
            >
              <div class="flex">
                <AutoPublishSwitch channel={props.channel} />
              </div>
            </Show>
          }
        />
        <Show when={props.channel.publish}>
          <div class="grid gap-4 @lg:grid-cols-2 @4xl:grid-cols-3">
            <div class="flex min-w-0 flex-col gap-1.5">
              <span class="text-xs font-medium text-(--plane-text-secondary)">{t("YouTube channel")}</span>
              <Show
                when={accounts().length}
                fallback={
                  <Button variant="secondary" class="self-start" onClick={connect}>
                    {t("Connect YouTube")}
                  </Button>
                }
              >
                <YouTubeSelect accounts={accounts()} value={settings().account} onChange={(account) => void vods.saveSettings({ account }).catch(said)} class="w-full" />
              </Show>
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <span class="text-xs font-medium text-(--plane-text-secondary)">{t("Goes up as")}</span>
              <PublishAs channel={props.channel} />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5 @lg:col-span-2 @4xl:col-span-1">
              <span class="text-xs font-medium text-(--plane-text-secondary)">{t("Thumbnail")}</span>
              <ThumbnailSelect channel={props.channel} />
            </div>
          </div>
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
                  {t("Next: {name}'s next stream, once it ends.", { name: name() })}
                  <Show when={sent()}>{(part) => <span class="text-(--plane-text-placeholder)">{` · ${t("Last: “{title}”, {day}", { title: part().post?.title ?? part().stream.title ?? "", day: dayOf(part().queued_at ?? part().created_at) })}`}</span>}</Show>
                </span>
              </Match>
            </Switch>
          </p>
        </Show>
      </DashboardSurfaceCard>
    </DashboardTitledSection>
  );
}

const Dot = (props: { class: string }) => <span aria-hidden="true" class={cx("mt-1 size-2 shrink-0 rounded-full", props.class)} />;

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

/** The same, in a streamer's menu under Auto-scan. */
export function AutoPublishBox(props: { channel: VodChannel; onConnect(): void }) {
  const accounts = () => connectionsFor("youtube");
  return (
    <div class="mt-1.5 rounded-lg bg-(--plane-layer-transparent-hover) p-3">
      <div class="flex items-center justify-between gap-3">
        <span class="text-[13px] font-medium text-foreground">{t("Auto-publish")}</span>
        <Show
          when={accounts().length || props.channel.publish}
          fallback={
            <button type="button" class="rounded text-xs font-medium text-(--plane-accent-primary) outline-none hover:underline focus-ring" onClick={() => props.onConnect()}>
              {t("Connect YouTube")}
            </button>
          }
        >
          <AutoPublishSwitch channel={props.channel} />
        </Show>
      </div>
      <p class="mt-1.5 text-xs leading-4 text-muted-foreground">{t("Each new stream goes up on YouTube by itself, once it ends.")}</p>
      <Show when={props.channel.publish}>
        <div class="mt-2.5">
          <PublishAs channel={props.channel} />
        </div>
      </Show>
    </div>
  );
}

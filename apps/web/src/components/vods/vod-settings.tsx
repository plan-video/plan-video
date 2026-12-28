/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Match, Show, Switch, createMemo } from "solid-js";
import { toast } from "somoto";

import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { DashboardDividedStack, DashboardInfoActionRow, DashboardScrollView, DashboardSurfaceCard, DashboardSurfaceSection, DashboardTitledSection } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { connectionsFor } from "@/lib/social-connections";
import { clockOf, LONGEST_PART, type VodPrivacy, type VodSplit } from "@/lib/vod-studio";
import { isSharedId } from "@/lib/workspaces";

import { TemplateField } from "./template-field";
import { YouTubeSelect } from "./vod-bits";
import { AutoScanSwitch } from "./vod-follow";
import { VodCtx, latestOf, settingsOf, useVods } from "./vod-shared";
import { ChannelSwitch, createVods } from "./vods-view";

const SPLITS = [
  { value: "whole" as const, label: msg("Whole") },
  { value: "category" as const, label: msg("By category") },
  { value: "hours" as const, label: msg("Every few hours") },
  { value: "manual" as const, label: msg("Myself") },
];
const PRIVACY = [
  { value: "public" as const, label: msg("Public") },
  { value: "unlisted" as const, label: msg("Unlisted") },
  { value: "private" as const, label: msg("Private") },
];
const PUBLISH = [{ value: "off" as const, label: msg("Off") }, ...PRIVACY];
const WAITING = [
  { value: "cut" as const, label: msg("Cut it") },
  { value: "keep" as const, label: msg("Keep it") },
];
const HOURS = [1, 2, 3, 4, 6, 8, 12];

/** Each Twitch channel's VOD Studio settings, as a page under Settings. */
export function VodSettingsView() {
  const [, setParams] = useSearchParams();
  const { context, loaded, failure } = createVods();
  const openStudio = () => setParams({ dashboard: "vods", thumbnail: undefined });

  return (
    <VodCtx.Provider value={context}>
      <div class="flex h-full min-h-0 flex-col">
        <Switch>
          <Match when={!loaded()}>
            <DashboardPageHeader />
            <PageSkeleton kind="settings" />
          </Match>
          <Match when={failure()}>
            <DashboardPageHeader />
            <DashboardScrollView>
              <p class="text-[13px] leading-5 text-destructive" role="alert">
                {failure()}
              </p>
            </DashboardScrollView>
          </Match>
          <Match when={isSharedId(context.workspace()) || !context.channel()}>
            <DashboardPageHeader />
            <DashboardScrollView>
              <DashboardSurfaceCard>
                <DashboardInfoActionRow
                  title={isSharedId(context.workspace()) ? "VOD Studio" : t("Add a Twitch channel")}
                  description={isSharedId(context.workspace()) ? t("VOD Studio works in your own workspaces. Switch to one of yours to send streams to YouTube.") : t("Once it's added in VOD Studio, pick here how its streams go to YouTube.")}
                  action={
                    <Show when={!isSharedId(context.workspace())}>
                      <Button variant="secondary" class="shrink-0" onClick={openStudio}>
                        {t("Open VOD Studio")}
                      </Button>
                    </Show>
                  }
                />
              </DashboardSurfaceCard>
            </DashboardScrollView>
          </Match>
          <Match when={true}>
            <ChannelSettings />
          </Match>
        </Switch>
      </div>
    </VodCtx.Provider>
  );
}

function ChannelSettings() {
  const vods = useVods();
  const [, setParams] = useSearchParams();
  const settings = () => settingsOf(vods.channel());
  const accounts = () => connectionsFor("youtube");
  const latest = createMemo(() => latestOf(vods.channel(), vods.parts()));

  const save = (patch: Parameters<typeof vods.saveSettings>[0]) => vods.saveSettings(patch).catch((error) => toast.error(error instanceof Error ? error.message : String(error)));

  return (
    <>
      <DashboardPageHeader>
        <ChannelSwitch />
      </DashboardPageHeader>
      <div class="@container min-h-0 flex-1 overflow-y-auto px-6 pt-12 pb-16 max-md:px-4 max-md:pt-6">
        <div class="mx-auto flex w-full max-w-3xl flex-col gap-10 @4xl:max-w-5xl">
          <DashboardTitledSection title={t("Every video")}>
            <DashboardSurfaceCard class="flex flex-col gap-4">
              <TemplateField label={t("Title")} insert value={settings().title ?? ""} maxLength={200} onChange={(title) => void save({ title })} />
              <TemplateField label={t("Description")} multiline value={settings().description ?? ""} maxLength={5000} onChange={(description) => void save({ description })} />
              <div class="grid gap-4 @lg:grid-cols-2">
                <div class="flex min-w-0 flex-col gap-1.5">
                  <span class="text-[13px] leading-5 font-medium text-(--plane-text-secondary)">{t("YouTube channel")}</span>
                  <Show
                    when={accounts().length}
                    fallback={
                      <Button variant="secondary" class="self-start" onClick={() => setParams({ dashboard: "connections", thumbnail: undefined })}>
                        {t("Connect YouTube")}
                      </Button>
                    }
                  >
                    <YouTubeSelect accounts={accounts()} value={settings().account} onChange={(account) => void save({ account })} class="w-full" />
                  </Show>
                </div>
                <div class="flex min-w-0 flex-col gap-1.5">
                  <span class="text-[13px] leading-5 font-medium text-(--plane-text-secondary)">{t("Visibility")}</span>
                  <PageToggle even label={t("Visibility")} options={PRIVACY} value={settings().privacy} onChange={(privacy: VodPrivacy) => void save({ privacy })} />
                </div>
              </div>
            </DashboardSurfaceCard>
          </DashboardTitledSection>

          <DashboardSurfaceSection title={t("Every stream")}>
            <DashboardDividedStack>
              <Show when={vods.channel()}>
                {(channel) => (
                  <DashboardInfoActionRow
                    title={t("Auto-scan")}
                    description={t("New streams are cut into videos and transcribed once they end, starting with the latest. Each one counts as one of your plan's streams.")}
                    action={
                      <div class="flex">
                        <AutoScanSwitch channel={channel()} />
                      </div>
                    }
                  />
                )}
              </Show>
              <Show when={vods.channel()}>
                {(channel) => (
                  <DashboardInfoActionRow
                    layout="responsive-md"
                    title={t("Auto-publish")}
                    description={
                      !accounts().length && !channel().publish
                        ? t("Connect YouTube above to send each new stream there by itself.")
                        : channel().publish && settings().split === "manual"
                          ? t("Split each stream is set to Myself, so streams wait for you to cut them.")
                          : t("Each stream that ends from now on goes to YouTube by itself, with the title and description above and YouTube's own thumbnail. Each one counts as one of your plan's streams.")
                    }
                    action={
                      <Show when={accounts().length || channel().publish}>
                        <div class="flex">
                          <PageToggle
                            label={t("Auto-publish")}
                            options={PUBLISH}
                            value={channel().publish ?? "off"}
                            onChange={(value) => void vods.autoPublish(channel(), value === "off" ? null : value).catch((error) => toast.error(error instanceof Error ? error.message : String(error)))}
                          />
                        </div>
                      </Show>
                    }
                  />
                )}
              </Show>
              <div class="flex flex-col gap-3">
                <DashboardInfoActionRow
                  layout="responsive-md"
                  title={t("Split each stream")}
                  description={settings().split === "manual" ? t("Each stream waits as one part for you to cut.") : settings().split === "category" ? t("One video for each game or category, from Twitch's chapters.") : t("Streams over 12 hours go up in parts, as YouTube asks.")}
                  action={
                    <div class="flex max-w-full min-w-0 flex-wrap items-center gap-2 overflow-x-auto">
                      <Show when={settings().split === "hours"}>
                        <select
                          class="h-7 rounded-md border border-(--border-input) bg-transparent px-2 text-xs text-foreground outline-none focus-ring"
                          value={settings().hours}
                          onChange={(event) => void save({ hours: Number(event.currentTarget.value) })}
                          aria-label={t("Hours a video")}
                        >
                          <For each={HOURS}>{(count) => <option value={count}>{t("{count, plural, one {Every hour} other {Every # hours}}", { count })}</option>}</For>
                        </select>
                      </Show>
                      <PageToggle label={t("Split each stream")} options={SPLITS} value={settings().split} onChange={(split: VodSplit) => void save({ split })} />
                    </div>
                  }
                />
                <StreamBar split={settings().split} hours={settings().hours} waiting={settings().waiting !== "keep"} seconds={latest()?.stream.seconds} />
              </div>
              <DashboardInfoActionRow
                title={t("Waiting screen")}
                description={settings().waiting === "keep" ? t("Videos start at 0:00, with the waiting screen.") : t("Once a stream is heard, its first video starts when you start talking.")}
                action={<div class="flex"><PageToggle label={t("Waiting screen")} options={WAITING} value={settings().waiting ?? "cut"} onChange={(waiting) => void save({ waiting })} /></div>}
              />
            </DashboardDividedStack>
          </DashboardSurfaceSection>
        </div>
      </div>
    </>
  );
}

/** The parts a stream becomes with these settings: the latest stream's own length, or a 10-hour one. */
function partsOf(split: VodSplit, hours: number, seconds: number): number[] {
  if (split === "manual") return [seconds];
  // Twitch's chapters are only known once a stream is cut, so games are shown as a likely three.
  if (split === "category") return [0.32, 0.47, 0.21].map((share) => share * seconds);
  const each = split === "hours" ? Math.min(hours * 3600, LONGEST_PART) : LONGEST_PART;
  const parts: number[] = [];
  for (let left = seconds; left > 0; left -= each) parts.push(Math.min(each, left));
  return parts;
}

const HATCH = "repeating-linear-gradient(135deg, var(--plane-layer-3) 0 4px, transparent 4px 8px)";

function StreamBar(props: { split: VodSplit; hours: number; waiting: boolean; seconds?: number }) {
  const length = () => (props.seconds && props.seconds > 0 ? props.seconds : 10 * 3600);
  const parts = () => partsOf(props.split, props.hours, length());
  // Long enough to read; the real waiting screen is found once a stream is heard.
  const waiting = () => (props.waiting && props.split !== "manual" ? length() * 0.04 : 0);
  return (
    <div aria-hidden="true">
      <div class="flex h-7 gap-0.5 text-xs font-medium">
        <Show when={waiting()}>
          <span class="rounded-md" style={{ flex: waiting(), background: HATCH }} />
        </Show>
        <For each={parts()}>
          {(seconds, index) => (
            <span
              class={cx("flex min-w-0 items-center truncate rounded-md px-2", props.split === "manual" ? "text-muted-foreground" : index() % 2 ? "bg-(--plane-accent-primary)/70 text-white" : "bg-(--plane-accent-primary) text-white")}
              style={{ flex: index() === 0 ? Math.max(0, seconds - waiting()) : seconds, background: props.split === "manual" ? HATCH : undefined }}
            >
              <span class="truncate">{props.split === "manual" ? t("Each stream waits as one part for you to cut.") : t("Part {n}", { n: index() + 1 })}</span>
            </span>
          )}
        </For>
      </div>
      <div class="mt-1.5 flex justify-between text-xs text-(--plane-text-placeholder) tabular-nums">
        <span>0:00</span>
        <span>{clockOf(length())}</span>
      </div>
    </div>
  );
}

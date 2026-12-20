/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Match, Show, Switch, createEffect, createSignal, on, onCleanup } from "solid-js";
import { toast } from "somoto";

import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { DashboardDividedStack, DashboardInfoActionRow, DashboardScrollView, DashboardSurfaceCard, DashboardSurfaceSection, DashboardTitledSection } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { TextField, TextFieldInput, TextFieldLabel, TextFieldTextArea } from "@/components/ui/text-field";
import { msg, t } from "@/lib/i18n";
import { connectionsFor } from "@/lib/social-connections";
import { type VodPrivacy, type VodSplit } from "@/lib/vod-studio";
import { designOf, photosOf, type ThumbDesign, type ThumbInput } from "@/lib/vod-thumbnail";
import { isSharedId } from "@/lib/workspaces";

import { ThumbnailEditor, ThumbnailPreview } from "./thumbnail-editor";
import { YouTubeSelect } from "./vod-bits";
import { PILL_PRIMARY } from "./vod-parts";
import { VodCtx, factsOf, settingsOf, sourcesOf, useVods } from "./vod-shared";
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
const THUMBNAILS = [
  { value: "template" as const, label: msg("Template") },
  { value: "youtube" as const, label: msg("YouTube's") },
];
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
              <p class="px-1 text-xs text-destructive" role="alert">
                {failure()}
              </p>
            </DashboardScrollView>
          </Match>
          <Match when={isSharedId(context.workspace()) || !context.channel()}>
            <DashboardPageHeader />
            <DashboardScrollView>
              <DashboardSurfaceSection title="VOD Studio">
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
              </DashboardSurfaceSection>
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
  const [params, setParams] = useSearchParams<{ thumbnail?: string }>();
  const settings = () => settingsOf(vods.channel());
  const accounts = () => connectionsFor("youtube");
  const editing = () => params.thumbnail === "edit";

  const save = (patch: Parameters<typeof vods.saveSettings>[0]) => vods.saveSettings(patch).catch((error) => toast.error(error instanceof Error ? error.message : String(error)));

  // The template changes on every drag step; it's saved once the hand rests.
  let pending: ReturnType<typeof setTimeout> | undefined;
  // Kept with its channel, so switching channels never shows one channel's unsaved design on another.
  const [unsaved, setUnsaved] = createSignal<{ channel: string; design: ThumbDesign } | null>(null);
  const template = () => {
    const held = unsaved();
    return held && held.channel === vods.channel()?.id ? held.design : null;
  };
  const usesTemplate = () => !!template() || settings().thumbnail !== null;
  const design = () => template() ?? designOf(settings().thumbnail);
  const flush = () => {
    clearTimeout(pending);
    pending = undefined;
    const held = unsaved();
    if (held && held.channel === vods.channel()?.id) void save({ thumbnail: held.design });
  };
  const changeTemplate = (next: ThumbDesign) => {
    const channel = vods.channel()?.id;
    if (!channel) return;
    setUnsaved({ channel, design: next });
    clearTimeout(pending);
    pending = setTimeout(flush, 600);
  };
  const leaveToYouTube = () => {
    clearTimeout(pending);
    pending = undefined;
    setUnsaved(null);
    void save({ thumbnail: null });
  };
  onCleanup(() => pending !== undefined && flush());

  const edit = (on: boolean) => setParams({ thumbnail: on ? "edit" : undefined });
  createEffect(on(() => vods.channel()?.id, () => edit(false), { defer: true }));

  /** The latest stream stands in for {title}, {game} and the frames while the template is made. */
  const sample = () => {
    const channel = vods.channel();
    const latest = vods
      .parts()
      .filter((part) => part.channel_id === channel?.id)
      .sort((a, b) => Date.parse(b.stream.createdAt ?? b.created_at) - Date.parse(a.stream.createdAt ?? a.created_at))[0];
    const photos = photosOf(settings().pictures).map((one) => one.id);
    if (latest) return { input: { facts: factsOf(latest, channel, vods.parts()), sources: sourcesOf(latest.vod, latest.start_s, latest.end_s), photos, turn: 0 } satisfies ThumbInput, suggest: `${latest.stream.title ?? ""} ${latest.label}` };
    return { input: { facts: { title: t("Your stream's title"), game: t("Just Chatting"), date: "", part: t("Part 1"), channel: channel?.twitch_name ?? "" }, sources: sourcesOf(null, 0, 0), photos, turn: 0 } satisfies ThumbInput, suggest: "" };
  };

  const used = () => Math.min(1, vods.used() / Math.max(1, vods.allowance()));

  return (
    <Show
      when={!editing()}
      fallback={
        <>
        <DashboardPageHeader crumbs={[{ label: "VOD Studio", icon: "vods", onClick: () => edit(false) }, { label: t("Thumbnail") }]} />
        <ThumbnailEditor
          design={design()}
          input={sample().input}
          suggest={sample().suggest}
          pictures={settings().pictures ?? []}
          onChange={changeTemplate}
          onPictures={(pictures) => void save({ pictures })}
          footer={
            <button type="button" class={PILL_PRIMARY} onClick={() => (flush(), edit(false))}>
              {t("Done")}
            </button>
          }
        />
        </>
      }
    >
      <DashboardPageHeader>
        <ChannelSwitch />
      </DashboardPageHeader>
      <DashboardScrollView>
        <DashboardSurfaceSection title="YouTube">
          <DashboardInfoActionRow
            title={t("YouTube channel")}
            description={t("Where its videos go. You can pick another for one video when you publish it.")}
            action={
              <Show
                when={accounts().length}
                fallback={
                  <Button variant="secondary" class="shrink-0" onClick={() => setParams({ dashboard: "connections", thumbnail: undefined })}>
                    {t("Connect YouTube")}
                  </Button>
                }
              >
                <YouTubeSelect accounts={accounts()} value={settings().account} onChange={(account) => void save({ account })} class="w-56 max-sm:w-full" />
              </Show>
            }
          />
        </DashboardSurfaceSection>

        <DashboardSurfaceSection title={t("Streams")}>
          <DashboardDividedStack>
            <Toggle checked={vods.channel()!.automatic} onChange={(on) => void vods.setAutomatic(on).catch((error) => toast.error(error instanceof Error ? error.message : String(error)))} class="flex items-center gap-4">
              <SwitchLabel class="min-w-0 flex-1 cursor-pointer pr-4 text-xs font-normal">
                <span class="block text-foreground">{t("Automatic replays")}</span>
                <span class="mt-1 block text-muted-foreground">{t("After each stream, its videos wait in To publish, split the way you pick below. Nothing goes out until you publish it.")}</span>
              </SwitchLabel>
              <SwitchInput aria-label={t("Automatic replays")} />
              <SwitchControl variant="compact">
                <SwitchThumb variant="compact" />
              </SwitchControl>
            </Toggle>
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
            <DashboardInfoActionRow
              title={t("Waiting screen")}
              description={settings().waiting === "keep" ? t("Videos start at 0:00, with the waiting screen.") : t("Once a stream is heard, its first video starts when you start talking.")}
              action={<div class="flex"><PageToggle label={t("Waiting screen")} options={WAITING} value={settings().waiting ?? "cut"} onChange={(waiting) => void save({ waiting })} /></div>}
            />
          </DashboardDividedStack>
        </DashboardSurfaceSection>

        <DashboardTitledSection
          title={t("Thumbnail")}
          description={usesTemplate() ? t("Every video starts with this template. Change it for one video when you publish it.") : t("Videos use the thumbnail YouTube picks.")}
          action={<PageToggle label={t("Thumbnail")} options={THUMBNAILS} value={usesTemplate() ? "template" : "youtube"} onChange={(pick) => (pick === "template" ? changeTemplate(designOf(settings().thumbnail)) : leaveToYouTube())} />}
        >
          <Show when={usesTemplate()}>
            <DashboardSurfaceCard class="flex flex-col items-start gap-4">
              <button type="button" class="w-full max-w-md overflow-hidden rounded-lg outline-none focus-ring" aria-label={t("Edit thumbnail")} onClick={() => edit(true)}>
                <ThumbnailPreview design={design()} input={sample().input} class="block rounded-none" />
              </button>
              <Button variant="secondary" onClick={() => edit(true)}>
                {t("Edit thumbnail")}
              </Button>
            </DashboardSurfaceCard>
          </Show>
        </DashboardTitledSection>

        <DashboardSurfaceSection title={t("Details")}>
          <TextField class="flex flex-col gap-1.5">
            <TextFieldLabel uiSize="compact" class="text-xs font-medium text-(--plane-text-secondary)">
              {t("Title")}
            </TextFieldLabel>
            <TextFieldInput uiSize="compact" value={settings().title} maxlength={200} onChange={(event) => void save({ title: event.currentTarget.value })} onKeyDown={(event) => event.stopPropagation()} />
            <p class="text-xs text-muted-foreground">{t("{title}, {game}, {date}, {part} and {channel} are filled in for each video.")}</p>
          </TextField>
          <TextField class="flex flex-col gap-1.5">
            <TextFieldLabel uiSize="compact" class="text-xs font-medium text-(--plane-text-secondary)">
              {t("Description")}
            </TextFieldLabel>
            <TextFieldTextArea class="min-h-28 resize-y" value={settings().description} maxlength={5000} onChange={(event) => void save({ description: event.currentTarget.value })} onKeyDown={(event) => event.stopPropagation()} />
          </TextField>
          <DashboardInfoActionRow
            title={t("Visibility")}
            action={<div class="flex"><PageToggle label={t("Visibility")} options={PRIVACY} value={settings().privacy} onChange={(privacy: VodPrivacy) => void save({ privacy })} /></div>}
          />
        </DashboardSurfaceSection>

        <DashboardSurfaceSection title={vods.ever() ? t("Free plan") : t("This month")}>
          <div class="flex flex-col gap-2">
            <p class="text-xs text-foreground tabular-nums">
              {vods.ever() ? t("{used} of 1 stream to try", { used: vods.used() }) : t("{used} of {allowance} streams", { used: vods.used(), allowance: vods.allowance() })}
            </p>
            <span class="block h-1 overflow-hidden rounded-full bg-foreground/10">
              <span class="block h-full rounded-full bg-primary" style={{ width: `${Math.round(used() * 100)}%` }} />
            </span>
            <p class="text-xs text-muted-foreground">{t("A stream counts once, however many videos it's split into.")}</p>
          </div>
        </DashboardSurfaceSection>
      </DashboardScrollView>
    </Show>
  );
}

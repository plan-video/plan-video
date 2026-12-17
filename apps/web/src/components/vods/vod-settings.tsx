/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createSignal, on, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { SCAN_SAYS } from "@/components/clips/find-clips";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { fieldControlBase } from "@/components/publish/controls";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { connectionsFor } from "@/lib/social-connections";
import { type VodPrivacy, type VodSplit } from "@/lib/vod-studio";
import { designOf, photosOf, type ThumbDesign, type ThumbInput } from "@/lib/vod-thumbnail";

import { ThumbnailEditor, ThumbnailPreview } from "./thumbnail-editor";
import { ChannelPicture, YouTubeSelect } from "./vod-bits";
import { FIELD_HINT, FIELD_LABEL, PILL_MUTED, PILL_PRIMARY } from "./vod-parts";
import { factsOf, settingsOf, sourcesOf, useVods } from "./vod-shared";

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
const LABEL = FIELD_LABEL;
const HINT = FIELD_HINT;
/** As Find clips sizes its fields: 40px boxes, 14px words. */
const BOX = cx(fieldControlBase, "rounded-lg px-3 text-[14px]");

function Field(props: { label: string; hint?: string; children: JSX.Element }) {
  return (
    <div class="flex flex-col gap-1.5">
      <span class={LABEL}>{props.label}</span>
      {props.children}
      <Show when={props.hint}>
        <span class={HINT}>{props.hint}</span>
      </Show>
    </div>
  );
}

/** A channel's settings as Clip Studio's editor lays out a clip: the thumbnail in the middle, the rest in the pane beside it. */
export function VodSettingsView() {
  const vods = useVods();
  const settings = () => settingsOf(vods.channel());
  const accounts = () => connectionsFor("youtube");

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

  const [editing, setEditing] = createSignal(false);
  createEffect(on(() => vods.channel()?.id, () => setEditing(false), { defer: true }));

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
    <Show when={vods.channel()}>
      {(channel) => (
        <Show
          when={!editing()}
          fallback={
            <ThumbnailEditor
              design={design()}
              input={sample().input}
              suggest={sample().suggest}
              pictures={settings().pictures ?? []}
              onChange={changeTemplate}
              onPictures={(pictures) => void save({ pictures })}
              footer={
                <button type="button" class={PILL_PRIMARY} onClick={() => (flush(), setEditing(false))}>
                  {t("Done")}
                </button>
              }
            />
          }
        >
          <div class="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
            <section class="flex min-w-0 flex-1 flex-col lg:overflow-y-auto">
              <div class="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-8 pt-8 pb-12 max-lg:px-4 max-lg:pt-5">
                <div class="flex items-start gap-4 max-sm:flex-col">
                  <div class="min-w-0 flex-1">
                    <h2 class="text-[28px] leading-[1.15] font-normal tracking-[-0.02em] text-foreground max-lg:text-[24px]">{t("Thumbnail")}</h2>
                    <p class={SCAN_SAYS}>
                      {usesTemplate() ? t("Every video starts with this template. Change it for one video when you publish it.") : t("Videos use the thumbnail YouTube picks.")}
                    </p>
                  </div>
                  <PageToggle label={t("Thumbnail")} options={THUMBNAILS} value={usesTemplate() ? "template" : "youtube"} onChange={(pick) => (pick === "template" ? changeTemplate(designOf(settings().thumbnail)) : leaveToYouTube())} />
                </div>
                <Show
                  when={usesTemplate()}
                  fallback={
                    <div class="grid aspect-video w-full max-w-3xl place-items-center rounded-xl border border-dashed border-(--plane-border-subtle) text-sm text-muted-foreground">
                      {t("YouTube picks a frame from each video.")}
                    </div>
                  }
                >
                  <div class="flex w-full max-w-3xl flex-col items-start gap-4">
                    <button type="button" class="w-full overflow-hidden rounded-xl outline-none focus-ring" aria-label={t("Edit thumbnail")} onClick={() => setEditing(true)}>
                      <ThumbnailPreview design={design()} input={sample().input} class="block rounded-none" />
                    </button>
                    <button type="button" class={PILL_PRIMARY} onClick={() => setEditing(true)}>
                      {t("Edit thumbnail")}
                    </button>
                  </div>
                </Show>
              </div>
            </section>

            <aside class="flex w-[clamp(380px,calc(14vw+116px),456px)] shrink-0 flex-col border-l border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:w-full max-lg:border-t max-lg:border-l-0">
              <div class="flex items-center gap-3 border-b border-(--plane-border-subtle) px-6 py-5 max-lg:px-4">
                <ChannelPicture channel={channel()} class="size-10" />
                <div class="min-w-0 flex-1">
                  <p class="truncate text-[18px] leading-6 font-medium text-foreground">{channel().twitch_name}</p>
                  <a href={`https://www.twitch.tv/${channel().twitch_login}`} target="_blank" rel="noreferrer" class="truncate text-[13px] text-muted-foreground hover:text-foreground">
                    {t("twitch.tv/{login}", { login: channel().twitch_login })}
                  </a>
                </div>
              </div>

              <div class="flex min-h-0 flex-1 flex-col gap-6 px-6 py-6 lg:overflow-y-auto max-lg:px-4">
                <Field label={t("YouTube channel")} hint={t("Where its videos go. You can pick another for one video when you publish it.")}>
                  <Show
                    when={accounts().length}
                    fallback={
                      <button type="button" class={cx(PILL_MUTED, "self-start")} onClick={() => (location.href = "/dashboard?dashboard=connections")}>
                        {t("Connect YouTube")}
                      </button>
                    }
                  >
                    <YouTubeSelect accounts={accounts()} value={settings().account} onChange={(account) => void save({ account })} class="w-full" triggerClass="h-10 rounded-lg text-[14px]" />
                  </Show>
                </Field>

                <Toggle checked={channel().automatic} onChange={(on) => void vods.setAutomatic(on).catch((error) => toast.error(error instanceof Error ? error.message : String(error)))} class="flex items-start gap-4">
                  <SwitchLabel class="min-w-0 flex-1 cursor-pointer">
                    <span class={cx("block", LABEL)}>{t("Automatic replays")}</span>
                    <span class={cx("mt-1.5 block font-normal", HINT)}>{t("After each stream, its videos wait in To publish, split the way you pick below. Nothing goes out until you publish it.")}</span>
                  </SwitchLabel>
                  <SwitchInput aria-label={t("Automatic replays")} />
                  <SwitchControl variant="compact" class="mt-0.5">
                    <SwitchThumb variant="compact" />
                  </SwitchControl>
                </Toggle>

                <Field
                  label={t("Split each stream")}
                  hint={settings().split === "manual" ? t("Each stream waits as one part for you to cut.") : settings().split === "category" ? t("One video for each game or category, from Twitch's chapters.") : t("Streams over 12 hours go up in parts, as YouTube asks.")}
                >
                  <div class="flex flex-wrap items-center gap-2">
                    <PageToggle label={t("Split each stream")} options={SPLITS} value={settings().split} onChange={(split: VodSplit) => void save({ split })} />
                    <Show when={settings().split === "hours"}>
                      <select class={cx(BOX, "h-7 w-auto rounded-md px-2 text-xs")} value={settings().hours} onChange={(event) => void save({ hours: Number(event.currentTarget.value) })} aria-label={t("Hours a video")}>
                        <For each={HOURS}>{(count) => <option value={count}>{t("{count, plural, one {Every hour} other {Every # hours}}", { count })}</option>}</For>
                      </select>
                    </Show>
                  </div>
                </Field>

                <Field label={t("Waiting screen")} hint={settings().waiting === "keep" ? t("Videos start at 0:00, with the waiting screen.") : t("Once Claude has heard a stream, its first video starts when you start talking.")}>
                  <div class="flex">
                    <PageToggle label={t("Waiting screen")} options={WAITING} value={settings().waiting ?? "cut"} onChange={(waiting) => void save({ waiting })} />
                  </div>
                </Field>

                <Field label={t("Title")} hint={t("{title}, {game}, {date}, {part} and {channel} are filled in for each video.")}>
                  <input class={cx(BOX, "h-10")} value={settings().title} maxlength={200} onChange={(event) => void save({ title: event.currentTarget.value })} />
                </Field>

                <Field label={t("Description")}>
                  <textarea class={cx(BOX, "min-h-28 resize-y py-2.5")} value={settings().description} maxlength={5000} onChange={(event) => void save({ description: event.currentTarget.value })} />
                </Field>

                <Field label={t("Visibility")}>
                  <div class="flex">
                    <PageToggle label={t("Visibility")} options={PRIVACY} value={settings().privacy} onChange={(privacy: VodPrivacy) => void save({ privacy })} />
                  </div>
                </Field>
              </div>

              <div class="flex flex-col gap-3 border-t border-(--plane-border-subtle) px-6 pt-4 pb-5 max-lg:px-4">
                <div class="flex items-baseline justify-between gap-3">
                  <span class={LABEL}>{t("This month")}</span>
                  <span class="text-[13px] text-muted-foreground tabular-nums">{t("{used} of {allowance} streams", { used: vods.used(), allowance: vods.allowance() })}</span>
                </div>
                <span class="block h-1 overflow-hidden rounded-full bg-foreground/10">
                  <span class="block h-full rounded-full bg-primary" style={{ width: `${Math.round(used() * 100)}%` }} />
                </span>
                <p class={HINT}>{t("A stream counts once, however many videos it's split into.")}</p>
              </div>
            </aside>
          </div>
        </Show>
      )}
    </Show>
  );
}

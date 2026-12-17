/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createSignal, onCleanup } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { DashboardInfoActionRow, DashboardScrollView, DashboardSurfaceSection } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { msg, t } from "@/lib/i18n";
import { connectionsFor } from "@/lib/social-connections";
import { removeChannel, type ThumbTemplate, type VodPrivacy, type VodSplit } from "@/lib/vod-studio";

import { ThumbnailEditor, defaultTemplate } from "./thumbnail";
import { ChannelPicture, YouTubeSelect } from "./vod-bits";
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
const HOURS = [1, 2, 3, 4, 6, 8, 12];
const MOST_TIMES = 12;
const field = "rounded-md border border-(--border-input) bg-transparent px-2 text-sm text-foreground outline-none focus-ring";

export function VodSettingsView(props: { onRemoved(id: string): void }) {
  const vods = useVods();
  const settings = () => settingsOf(vods.channel());
  const accounts = () => connectionsFor("youtube");
  const [time, setTime] = createSignal("18:00");
  const [removing, setRemoving] = createSignal(false);

  const save = (patch: Parameters<typeof vods.saveSettings>[0]) => vods.saveSettings(patch).catch((error) => toast.error(error instanceof Error ? error.message : String(error)));

  // The template changes on every drag step; it's saved once the hand rests.
  let pending: ReturnType<typeof setTimeout> | undefined;
  const [template, setTemplate] = createSignal<ThumbTemplate | null>(null);
  const shownTemplate = () => template() ?? settings().thumbnail ?? defaultTemplate();
  const changeTemplate = (next: ThumbTemplate) => {
    setTemplate(next);
    clearTimeout(pending);
    pending = setTimeout(() => void save({ thumbnail: next }), 600);
  };
  onCleanup(() => {
    if (pending === undefined) return;
    clearTimeout(pending);
    const unsaved = template();
    if (unsaved) void save({ thumbnail: unsaved });
  });

  /** The latest stream stands in for {title}, {game} and the frames while the template is made. */
  const sample = () => {
    const channel = vods.channel();
    const latest = vods
      .parts()
      .filter((part) => part.channel_id === channel?.id)
      .sort((a, b) => Date.parse(b.stream.createdAt ?? b.created_at) - Date.parse(a.stream.createdAt ?? a.created_at))[0];
    if (latest) return { facts: factsOf(latest, channel, vods.parts()), sources: sourcesOf(latest.vod, latest.start_s, latest.end_s) };
    return { facts: { title: t("Your stream's title"), game: t("Just Chatting"), date: "", part: t("Part 1"), channel: channel?.twitch_name ?? "" }, sources: sourcesOf(null, 0, 0) };
  };

  const addTime = () => {
    const value = time();
    if (!/^\d{2}:\d{2}$/.test(value) || settings().times.includes(value)) return;
    void save({ times: [...settings().times, value].sort().slice(0, MOST_TIMES) });
  };

  const remove = async () => {
    const channel = vods.channel();
    if (!channel || !confirm(t("Remove {name} from VOD Studio? Videos already scheduled still go out.", { name: channel.twitch_name }))) return;
    setRemoving(true);
    try {
      await removeChannel(channel.id);
      props.onRemoved(channel.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <Show when={vods.channel()}>
      {(channel) => (
        <DashboardScrollView>
          <DashboardSurfaceSection title={t("Channels")}>
            <DashboardInfoActionRow
              title={channel().twitch_name}
              description={<span class="text-xs text-muted-foreground">{t("twitch.tv/{login}", { login: channel().twitch_login })}</span>}
              leading={<ChannelPicture channel={channel()} />}
              action={
                <Button variant="ghost" disabled={removing()} onClick={() => void remove()}>
                  {t("Remove")}
                </Button>
              }
            />
            <DashboardInfoActionRow
              title={t("YouTube channel")}
              description={<span class="text-xs text-muted-foreground">{t("Where its videos go. You can pick another for one video when you publish it.")}</span>}
              action={
                <Show when={accounts().length} fallback={<Button variant="secondary" onClick={() => (location.href = "/dashboard?dashboard=connections")}>{t("Connect YouTube")}</Button>}>
                  <YouTubeSelect accounts={accounts()} value={settings().account} onChange={(account) => void save({ account })} class="w-56" />
                </Show>
              }
            />
            <Toggle checked={channel().automatic} onChange={(on) => void vods.setAutomatic(on).catch((error) => toast.error(error instanceof Error ? error.message : String(error)))} class="flex items-center gap-4">
              <SwitchLabel class="min-w-0 flex-1 cursor-pointer pr-4 text-xs font-normal">
                <span class="block text-foreground">{t("Automatic replays")}</span>
                <span class="mt-1 block text-muted-foreground">{t("After each stream, its videos wait in To publish, split the way you pick below. Nothing goes out until you publish it.")}</span>
              </SwitchLabel>
              <SwitchInput aria-label={t("Automatic replays")} />
              <SwitchControl variant="compact">
                <SwitchThumb variant="compact" />
              </SwitchControl>
            </Toggle>
          </DashboardSurfaceSection>

          <DashboardSurfaceSection title={t("Splitting")}>
            <DashboardInfoActionRow
              title={t("Split each stream")}
              description={<span class="text-xs text-muted-foreground">{settings().split === "manual" ? t("Each stream waits as one part for you to cut.") : settings().split === "category" ? t("One video for each game or category, from Twitch's chapters.") : t("Streams over 12 hours go up in parts, as YouTube asks.")}</span>}
              action={<PageToggle label={t("Split each stream")} options={SPLITS} value={settings().split} onChange={(split: VodSplit) => void save({ split })} />}
            />
            <Show when={settings().split === "hours"}>
              <DashboardInfoActionRow
                title={t("Hours a video")}
                action={
                  <select class={`${field} h-7 text-xs`} value={settings().hours} onChange={(event) => void save({ hours: Number(event.currentTarget.value) })} aria-label={t("Hours a video")}>
                    <For each={HOURS}>{(count) => <option value={count}>{t("{count, plural, one {Every hour} other {Every # hours}}", { count })}</option>}</For>
                  </select>
                }
              />
            </Show>
          </DashboardSurfaceSection>

          <DashboardSurfaceSection title={t("Publishing")}>
            <div class="flex flex-col gap-2">
              <p class="text-xs text-foreground">{t("Publish times")}</p>
              <p class="text-xs text-muted-foreground">{t("Videos take the next free time on their YouTube channel. You can still pick any time when you publish.")}</p>
              <div class="flex flex-wrap items-center gap-1.5">
                <For each={settings().times}>
                  {(value) => (
                    <span class="flex h-7 items-center gap-1 rounded-md bg-(--plane-layer-3) pr-0.5 pl-2 text-xs text-foreground tabular-nums">
                      {value}
                      <button
                        type="button"
                        class="grid size-6 place-items-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-ring"
                        aria-label={t("Remove {time}", { time: value })}
                        onClick={() => void save({ times: settings().times.filter((one) => one !== value) })}
                      >
                        <Icon name="close-remove-small" class="size-3.5" />
                      </button>
                    </span>
                  )}
                </For>
                <Show when={settings().times.length < MOST_TIMES}>
                  <input type="time" class={`${field} h-7 text-xs`} value={time()} onInput={(event) => setTime(event.currentTarget.value)} aria-label={t("New publish time")} />
                  <Button variant="secondary" onClick={addTime}>
                    {t("Add")}
                  </Button>
                </Show>
              </div>
            </div>
            <label class="flex flex-col gap-1.5">
              <span class="text-xs text-foreground">{t("Title")}</span>
              <input class={`${field} h-8`} value={settings().title} maxlength={200} onChange={(event) => void save({ title: event.currentTarget.value })} />
              <span class="text-xs text-muted-foreground">{t("{title}, {game}, {date}, {part} and {channel} are filled in for each video.")}</span>
            </label>
            <label class="flex flex-col gap-1.5">
              <span class="text-xs text-foreground">{t("Description")}</span>
              <textarea class={`${field} min-h-24 resize-y py-1.5`} value={settings().description} maxlength={5000} onChange={(event) => void save({ description: event.currentTarget.value })} />
            </label>
            <DashboardInfoActionRow title={t("Visibility")} action={<PageToggle label={t("Visibility")} options={PRIVACY} value={settings().privacy} onChange={(privacy: VodPrivacy) => void save({ privacy })} />} />
          </DashboardSurfaceSection>

          <DashboardSurfaceSection title={t("Thumbnail")} description={t("Every video starts with this template. Change it for one video when you publish it.")}>
            <Show
              when={settings().thumbnail !== null || template()}
              fallback={
                <div class="flex items-center gap-3">
                  <p class="flex-1 text-xs text-muted-foreground">{t("Videos use the thumbnail YouTube picks.")}</p>
                  <Button variant="secondary" onClick={() => changeTemplate(defaultTemplate())}>
                    {t("Use a template")}
                  </Button>
                </div>
              }
            >
              <ThumbnailEditor
                template={shownTemplate()}
                facts={sample().facts}
                sources={sample().sources}
                pictures={settings().pictures ?? []}
                onChange={changeTemplate}
                onPictures={(pictures) => void save({ pictures })}
              />
              <div class="flex justify-end">
                <Button
                  variant="ghost"
                  onClick={() => {
                    clearTimeout(pending);
                    pending = undefined;
                    setTemplate(null);
                    void save({ thumbnail: null });
                  }}
                >
                  {t("Let YouTube pick instead")}
                </Button>
              </div>
            </Show>
          </DashboardSurfaceSection>

          <DashboardSurfaceSection title={t("This month")}>
            <p class="text-xs text-muted-foreground">
              {t("{used} of {allowance} streams sent this month. A stream counts once, however many videos it's split into.", { used: vods.used(), allowance: vods.allowance() })}
            </p>
          </DashboardSurfaceSection>
        </DashboardScrollView>
      )}
    </Show>
  );
}

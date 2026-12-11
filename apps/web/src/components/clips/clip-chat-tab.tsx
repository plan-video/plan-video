/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createMemo, createResource, createSignal } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { fieldControl } from "@/components/publish/controls";
import { Segmented } from "@/components/sidebar-left/extension-ui";
import { SliderRow } from "@/components/ui/slider-row";
import { CHAT_BOX_SECONDS, CHAT_INS, CHAT_LOOK, CHAT_LOOPS, CHAT_SECONDS, CHAT_SOUNDS, CHAT_STYLES, chatLookOf, drawChat, type ChatStyle, type ClipChatLook } from "@/lib/clip-chat-messages";
import { clock, newImageId, type ClipEdit } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { CHAT_BADGES, TIKTOK_NAME_COLOR, type ChatPlatform } from "@/lib/live-chat";
import { SOUND_FX, type SoundFxId } from "@/lib/sound-fx";
import { hasChatReplay, nameColor } from "@/lib/stream-chat";

import { tryEffect } from "./effect-sounds";
import { Section, tileBackdrop, useStill } from "./inspector-parts";
import { StreamChatPicker } from "./stream-chat-picker";

import type { StreamVideo } from "@/lib/stream-clips";

type ChatTabProps = {
  video: StreamVideo;
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The playhead, in broadcast seconds. */
  at?: number;
  onSeek?(at: number): void;
  source?: HTMLVideoElement | null;
};

export const CHAT_EXTENSION = "chat";

const PLATFORMS: { id: ChatPlatform; label: string }[] = [
  { id: "twitch", label: "Twitch" },
  { id: "tiktok", label: "TikTok" },
];

const SWATCHES = [CHAT_LOOK.color, "#FF69B4", "#1E90FF", "#00FF7F", "#FF4500", "#DAA520"];

/** Keys typed here stay out of the clip editor's shortcuts. */
const keepKeys = (event: KeyboardEvent) => event.stopPropagation();

export function ChatTab(props: ChatTabProps) {
  const [draft, setDraft] = createSignal("");
  const look = () => chatLookOf(props.clip);
  const chats = createMemo(() => [...(props.clip.chats ?? [])].sort((a, b) => a.at - b.at));
  const at = () => Math.round(Math.min(props.clip.end - 0.05, Math.max(props.clip.start, props.at ?? props.clip.start)) * 100) / 100;
  const swatches = () => (look().platform === "tiktok" ? [TIKTOK_NAME_COLOR, ...SWATCHES.slice(0, 5)] : SWATCHES);
  const still = useStill(() => props.source ?? null);
  const sample = () => draft().trim() || chats().findLast((chat) => !chat.name)?.text || t("no way he hit that");
  const [bubble] = createResource(
    () => JSON.stringify([look().platform, look().name, look().color, look().badges, sample()]),
    async (key) => {
      const [platform, name, color, badges, text] = JSON.parse(key) as [ChatPlatform, string, string, string[], string];
      return (await drawChat({ ...CHAT_LOOK, platform, name, color, badges }, { text })).toDataURL("image/png");
    },
  );

  const setLook = (change: Partial<ClipChatLook>) =>
    props.update((clip) => {
      clip.chatLook = { ...clip.chatLook, ...change };
    });

  /** A chat box keeps messages up long enough to read as they rise; pop-ups go back within their own limit. */
  const setStyle = (style: ChatStyle) =>
    setLook({ style, seconds: style === "box" ? Math.max(look().seconds, CHAT_BOX_SECONDS) : Math.min(look().seconds, CHAT_SECONDS.most) });

  /** Kept in the grid's order, the way the apps line them up. */
  const toggleBadge = (id: string) => {
    const on = look().badges.includes(id);
    setLook({ badges: CHAT_BADGES[look().platform].map((badge) => badge.id).filter((item) => (item === id ? !on : look().badges.includes(item))) });
  };

  const add = () => {
    const text = draft().trim();
    if (!text) return;
    const when = at();
    props.update((clip) => {
      clip.chats = [...(clip.chats ?? []), { id: newImageId(), text, at: when, x: null, y: null }];
    });
    setDraft("");
  };

  const edit = (id: string, text: string) =>
    props.update((clip) => {
      const chat = clip.chats?.find((entry) => entry.id === id);
      if (chat) chat.text = text;
    });

  const remove = (id: string) =>
    props.update((clip) => {
      clip.chats = clip.chats?.filter((entry) => entry.id !== id);
      if (!clip.chats?.length) delete clip.chats;
    });

  const swatch = "size-6 shrink-0 rounded-full border border-(--plane-border-subtle) outline-none ring-offset-2 ring-offset-(--plane-surface-1) focus-ring";

  const pickSound = (sound: SoundFxId | null) => {
    if (sound) tryEffect(sound, look().volume);
    setLook({ sound });
  };

  const soundTile =
    "flex h-8 min-w-0 items-center justify-center rounded-md border border-(--plane-border-subtle) bg-input px-2 text-xs text-foreground outline-none ring-offset-2 ring-offset-(--plane-surface-1) transition-colors hover:border-(--plane-border-strong) hover:bg-(--plane-layer-transparent-hover) focus-ring";

  return (
    <>
      <div class="grid h-32 shrink-0 place-items-center overflow-hidden rounded-lg bg-[linear-gradient(160deg,#3b4252,#1c1d1f)]" style={tileBackdrop(still())}>
        <Show when={bubble.latest}>{(url) => <img src={url()} alt={t("How chat messages look on the clip")} class="max-h-[80%] max-w-[88%] object-contain" />}</Show>
      </div>

      <div class="flex flex-col gap-2">
        <textarea
          rows={2}
          value={draft()}
          placeholder={t("Type a chat message")}
          aria-label={t("Chat message")}
          class={cx("min-h-16 resize-none py-1.5 leading-snug", fieldControl.replace("h-7 ", ""))}
          onInput={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            keepKeys(event);
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              add();
            }
          }}
        />
        <button
          type="button"
          disabled={!draft().trim()}
          class="flex h-8 w-full min-w-0 items-center justify-center gap-1 rounded-md bg-primary px-2 text-xs font-450 text-primary-foreground transition-colors hover:bg-primary-hover focus-ring disabled:opacity-60"
          onClick={add}
        >
          <Icon name="plus" class="size-3.5 shrink-0" />
          <span class="min-w-0 truncate">{t("Add at {time}", { time: clock(Math.max(0, at() - props.clip.start), true) })}</span>
        </button>
      </div>

      <Show when={hasChatReplay(props.video.id) && !inGuestMode()}>
        <StreamChatPicker video={props.video} clip={props.clip} update={props.update} onSeek={props.onSeek} />
      </Show>

      <Show when={chats().length}>
        <Section title={t("On this clip")}>
          <ul class="flex flex-col gap-1">
            <For each={chats()}>
              {(chat) => (
                <li class="flex h-8 items-center gap-1 rounded-md bg-accent pl-1 pr-1">
                  <button
                    type="button"
                    class="h-6 shrink-0 rounded px-1.5 text-xs tabular-nums text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                    title={t("Go to it")}
                    onClick={() => props.onSeek?.(chat.at)}
                  >
                    {clock(Math.max(0, chat.at - props.clip.start), true)}
                  </button>
                  <Show when={chat.name}>
                    <span class="max-w-24 shrink-0 truncate text-xs font-semibold" style={{ color: nameColor(chat.color) }}>
                      {chat.name}
                    </span>
                  </Show>
                  <input
                    type="text"
                    value={chat.text}
                    aria-label={t("Chat message")}
                    class="h-6 min-w-0 flex-1 rounded bg-transparent px-1 text-xs text-foreground outline-none focus:bg-input"
                    onKeyDown={(event) => {
                      keepKeys(event);
                      if (event.key === "Enter") event.currentTarget.blur();
                    }}
                    onChange={(event) => {
                      const text = event.currentTarget.value.trim();
                      if (text) edit(chat.id, text);
                      else event.currentTarget.value = chat.text;
                    }}
                  />
                  <button
                    type="button"
                    class="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                    aria-label={t("Remove")}
                    title={t("Remove")}
                    onClick={() => remove(chat.id)}
                  >
                    <Icon name="trash" class="size-3.5" />
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Section>
      </Show>

      <Section title={t("Look")}>
        <div class="flex flex-col gap-1.5">
          <Segmented options={CHAT_STYLES.map((entry) => ({ id: entry.id, label: t(entry.label) }))} value={look().style} label={t("How messages show")} onChange={setStyle} />
          <span class="text-xs text-muted-foreground">
            {look().style === "box" ? t("New messages push the older ones up, like stream chat. Drag the box on the preview to move it.") : t("Each message pops up on its own.")}
          </span>
        </div>
        <Segmented options={PLATFORMS} value={look().platform} label={t("Chat look")} onChange={(platform) => setLook({ platform, color: platform === "tiktok" ? TIKTOK_NAME_COLOR : CHAT_LOOK.color, badges: [] })} />
        <label class="flex flex-col gap-1.5">
          <span class="text-xs text-muted-foreground">{t("Name")}</span>
          <input
            type="text"
            value={look().name}
            maxLength={25}
            class={fieldControl}
            style={{ color: look().color }}
            onKeyDown={keepKeys}
            onChange={(event) => setLook({ name: event.currentTarget.value.trim() || "chat" })}
          />
        </label>
        <div role="radiogroup" aria-label={t("Name color")} class="flex items-center justify-between">
          <For each={swatches()}>
            {(color) => (
              <button
                type="button"
                role="radio"
                aria-checked={look().color.toLowerCase() === color.toLowerCase()}
                aria-label={color}
                class={swatch}
                classList={{ "ring-2 ring-primary": look().color.toLowerCase() === color.toLowerCase() }}
                style={{ "background-color": color }}
                onClick={() => setLook({ color })}
              />
            )}
          </For>
          <label
            title={t("Custom color")}
            class={cx(swatch, "relative grid cursor-pointer place-items-center overflow-hidden has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary")}
            classList={{ "ring-2 ring-primary": !swatches().some((color) => color.toLowerCase() === look().color.toLowerCase()) }}
            style={{ background: "conic-gradient(from 180deg, #E5484F, #C48A22, #3A9558, #2A8498, #5A5EC4, #A84A8E, #E5484F)" }}
          >
            <input
              type="color"
              aria-label={t("Custom color")}
              class="absolute inset-0 size-full cursor-pointer opacity-0"
              value={look().color.toLowerCase()}
              onInput={(event) => setLook({ color: event.currentTarget.value.toUpperCase() })}
            />
            <Icon name="plus" class="pointer-events-none size-3.5 text-white drop-shadow" />
          </label>
        </div>
        <div class="flex flex-col gap-1.5">
          <span class="text-xs text-muted-foreground">{t("Badges")}</span>
          <div class="grid grid-cols-6 gap-1.5">
            <For each={CHAT_BADGES[look().platform]}>
              {(badge) => {
                const on = () => look().badges.includes(badge.id);
                const label = () => t(badge.label, badge.params);
                return (
                  <button
                    type="button"
                    aria-pressed={on()}
                    title={label()}
                    aria-label={label()}
                    class="grid aspect-square w-full place-items-center rounded-md border bg-[#18181B] px-1 transition-colors focus-ring"
                    classList={{ "border-primary ring-1 ring-primary": on(), "border-border hover:border-border-strong": !on() }}
                    onClick={() => toggleBadge(badge.id)}
                  >
                    <Show when={badge.pill} fallback={<img src={badge.url} alt="" draggable={false} class="pointer-events-none h-[18px] max-w-full object-contain" />}>
                      {(pill) => (
                        <span
                          class="pointer-events-none flex h-3.5 items-center rounded-[4px] px-[3px] text-[10px] font-semibold leading-[11px] text-white"
                          style={{ background: pill().color, "font-family": '"TikTok Sans", Inter, sans-serif' }}
                        >
                          <img src={badge.url} alt="" draggable={false} class="size-3" />
                          <Show when={pill().text}>
                            <span class="mr-1">{pill().text}</span>
                          </Show>
                        </span>
                      )}
                    </Show>
                  </button>
                );
              }}
            </For>
          </div>
        </div>
        <SliderRow
          label={t("Each one shows for")}
          value={look().seconds}
          min={CHAT_SECONDS.least}
          max={look().style === "box" ? CHAT_SECONDS.boxMost : CHAT_SECONDS.most}
          step={0.5}
          values={<span class="text-xs tabular-nums text-foreground">{t("{seconds} s", { seconds: look().seconds })}</span>}
          onChange={(seconds) => setLook({ seconds: Math.round(seconds * 2) / 2 })}
        />
      </Section>

      <Show when={look().style === "pops"}>
        <Section title={t("Animation")}>
          <div class="flex flex-col gap-1.5">
            <span class="text-xs text-muted-foreground">{t("Comes in")}</span>
            <Segmented options={CHAT_INS.map((entry) => ({ id: entry.id, label: t(entry.label) }))} value={look().comeIn} label={t("Comes in")} onChange={(comeIn) => setLook({ comeIn })} />
          </div>
          <div class="flex flex-col gap-1.5">
            <span class="text-xs text-muted-foreground">{t("While it's up")}</span>
            <Segmented options={CHAT_LOOPS.map((entry) => ({ id: entry.id, label: t(entry.label) }))} value={look().loop} label={t("While it's up")} onChange={(loop) => setLook({ loop })} />
          </div>
        </Section>
      </Show>

      <Section title={t("Sound")}>
        <div role="radiogroup" aria-label={t("Sound each message comes in with")} class="grid grid-cols-3 gap-1.5">
          <For each={[null, ...CHAT_SOUNDS]}>
            {(sound) => (
              <button type="button" role="radio" aria-checked={look().sound === sound} class={soundTile} classList={{ "ring-2 ring-primary": look().sound === sound }} onClick={() => pickSound(sound)}>
                <span class="truncate">{sound ? t(SOUND_FX.find((entry) => entry.id === sound)?.label ?? sound) : t("None")}</span>
              </button>
            )}
          </For>
        </div>
        <Show when={look().sound}>
          <SliderRow
            label={t("Sound volume")}
            value={Math.round(look().volume * 100)}
            min={0}
            max={100}
            values={<span class="text-xs tabular-nums text-foreground">{t("{percent}%", { percent: Math.round(look().volume * 100) })}</span>}
            onChange={(next) => setLook({ volume: Math.round(next) / 100 })}
          />
        </Show>
      </Section>
    </>
  );
}

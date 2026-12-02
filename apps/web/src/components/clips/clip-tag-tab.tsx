/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The channel tag: the network's logo and the channel's name, put on the clip and dragged into place in the preview.

import { For, Show, createResource, createSignal, onCleanup, onMount } from "solid-js";

import { Field, FieldGroup, Segmented, SwitchRow, fieldControl } from "@/components/publish/controls";
import Ban from "lucide-solid/icons/ban";

import { SliderRow } from "@/components/ui/slider-row";
import { CLIP_TAG, MOST_TAG_LETTERS, TAG_ANIMATIONS, TAG_OPACITY, TAG_SECONDS, TAG_FONT, TAG_LOGOS, TAG_LOOKS, TAG_SIZE, TAG_Y, bakeTag, clipTagOf, tagMark, tagPng, tagWords, type ClipTag, type TagLogo, type TagLook, type TagShow } from "@/lib/clip-tag";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";

import { fontReady } from "./clip-canvas";
import { AutoValue, Section, Tile, useStill } from "./inspector-parts";

import type { ClipEdit } from "@/lib/clip-studio";
import type { StreamVideo } from "@/lib/stream-clips";

export const TAG_EXTENSION = "channel-tag";

/** While the tag's settings are open, the preview outlines it so it reads as something to drag. */
export const [tagPanelOpen, setTagPanelOpen] = createSignal(false);

type TabProps = {
  video: StreamVideo;
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  source?: HTMLVideoElement | null;
};

/** Each look drawn with the clip's own name and logo, small, for the tiles. */
async function lookTiles(words: { name: string; logo: TagLogo }): Promise<Map<TagLook, string>> {
  await fontReady({ font: TAG_FONT.family, weight: TAG_FONT.weight });
  const tiles = new Map<TagLook, string>();
  for (const { id } of TAG_LOOKS) tiles.set(id, URL.createObjectURL(await tagPng(bakeTag({ look: id, size: 36 }, words))));
  return tiles;
}

export function ChannelTagTab(props: TabProps) {
  const video = () => props.clip.video ?? props.video;
  const tag = () => clipTagOf(props.clip.tag);
  const words = () => tagWords(tag(), video());
  const set = (change: Partial<ClipTag>) =>
    props.update((clip) => {
      clip.tag = { ...clipTagOf(clip.tag), ...change };
    });
  const still = useStill(() => props.source ?? null);
  const [tiles] = createResource(
    () => JSON.stringify(words()),
    (key) => lookTiles(JSON.parse(key) as { name: string; logo: TagLogo }).catch(() => new Map<TagLook, string>()),
  );
  const shownTiles = () => (tiles.state === "ready" || tiles.state === "refreshing" ? tiles.latest : undefined);
  let made: Map<TagLook, string> | undefined;
  onCleanup(() => made?.forEach((url) => URL.revokeObjectURL(url)));
  const tileFor = (look: TagLook) => {
    const now = shownTiles();
    if (now && now !== made) {
      made?.forEach((url) => URL.revokeObjectURL(url));
      made = now;
    }
    return now?.get(look);
  };
  const moved = () => tag().x !== null || tag().y !== null;
  onMount(() => setTagPanelOpen(true));
  onCleanup(() => setTagPanelOpen(false));

  return (
    <>
      <SwitchRow label={t("Show on the clip")} checked={tag().on} onChange={(on) => set({ on })} />
      <Show when={tag().on}>
        <Field label={t("Name")} trailing={<span class="tabular-nums">{words().name.length}/{MOST_TAG_LETTERS}</span>}>
          <input
            class={fieldControl}
            maxLength={MOST_TAG_LETTERS}
            placeholder={video().channel || t("Your channel")}
            value={tag().name ?? video().channel}
            onInput={(event) => set({ name: event.currentTarget.value })}
          />
        </Field>
        <FieldGroup label={t("Logo")}>
          <div role="radiogroup" aria-label={t("Logo")} class="flex flex-wrap items-center gap-1.5">
            <For each={TAG_LOGOS}>
              {(entry) => (
                <button
                  type="button"
                  role="radio"
                  aria-checked={words().logo === entry.id}
                  aria-label={t(entry.label)}
                  title={t(entry.label)}
                  class="grid size-8 shrink-0 place-items-center rounded-md outline-none ring-offset-2 ring-offset-(--plane-surface-1) focus-ring"
                  classList={{ "ring-2 ring-primary": words().logo === entry.id, "hover:ring-1 hover:ring-(--plane-border-strong)": words().logo !== entry.id }}
                  onClick={() => set({ logo: entry.id })}
                >
                  <Show
                    when={entry.id !== "none" && tagMark(entry.id as Exclude<TagLogo, "none">)}
                    fallback={
                      <span class="grid size-full place-items-center rounded-md bg-accent text-muted-foreground">
                        <Ban class="size-[50%]" aria-hidden="true" />
                      </span>
                    }
                  >
                    {(mark) => (
                      <span class="grid size-full place-items-center rounded-md" style={{ background: mark().tile }}>
                        <svg viewBox="0 0 24 24" class="size-[56%]" fill={mark().ink} aria-hidden="true">
                          <path d={mark().path} />
                        </svg>
                      </span>
                    )}
                  </Show>
                </button>
              )}
            </For>
          </div>
        </FieldGroup>
        <Section title={t("Look")}>
          <div role="radiogroup" aria-label={t("Look")} class="grid grid-cols-2 gap-x-2 gap-y-3">
            <For each={TAG_LOOKS}>
              {(entry) => (
                <Tile label={t(entry.label)} still={still()} active={tag().look === entry.id} class="h-14" onPick={() => set({ look: entry.id })}>
                  <Show when={tileFor(entry.id)}>{(url) => <img src={url()} alt="" class="max-h-[80%] max-w-[90%] object-contain" />}</Show>
                </Tile>
              )}
            </For>
          </div>
        </Section>
        <Section>
          <div class="grid grid-cols-2 gap-x-6">
            <SliderRow
              label={t("Size")}
              value={tag().size}
              min={TAG_SIZE.min}
              max={TAG_SIZE.max}
              step={2}
              values={<AutoValue moved={tag().size !== CLIP_TAG.size} value={`${Math.round((tag().size / CLIP_TAG.size) * 100)}%`} onReset={() => set({ size: CLIP_TAG.size })} />}
              onChange={(size) => set({ size: Math.round(size) })}
            />
            <SliderRow
              label={t("Position")}
              value={Math.round((tag().y ?? TAG_Y) * 100)}
              min={3}
              max={97}
              values={<AutoValue moved={moved()} value={tag().y === null ? t("Auto") : `${Math.round(tag().y! * 100)}%`} onReset={() => set({ x: null, y: null })} />}
              onChange={(value) => set({ y: value / 100 })}
            />
          </div>
          <SliderRow
            label={t("Opacity")}
            value={Math.round((tag().opacity ?? 1) * 100)}
            min={TAG_OPACITY.min * 100}
            max={100}
            values={<AutoValue moved={(tag().opacity ?? 1) < 1} value={`${Math.round((tag().opacity ?? 1) * 100)}%`} onReset={() => set({ opacity: undefined })} />}
            onChange={(percent) => set({ opacity: Math.round(percent) >= 100 ? undefined : Math.round(percent) / 100 })}
          />
          <FieldGroup label={t("Show")}>
            <Segmented options={SHOW_OPTIONS.map((entry) => ({ id: entry.id, label: t(entry.label) }))} value={tag().show?.at ?? "whole"} label={t("Show")} onChange={(at) => set({ show: at === "whole" ? undefined : { at, seconds: tag().show?.seconds ?? TAG_SECONDS.standard } })} fit />
          </FieldGroup>
          <Show when={tag().show}>
            {(show) => (
              <SliderRow
                label={t("How long")}
                value={show().seconds}
                min={TAG_SECONDS.min}
                max={TAG_SECONDS.max}
                step={0.5}
                values={<span class="text-xs tabular-nums text-foreground">{t("{seconds} s", { seconds: show().seconds.toFixed(1) })}</span>}
                onChange={(seconds) => set({ show: { at: show().at, seconds: Math.round(seconds * 2) / 2 } })}
              />
            )}
          </Show>
          <FieldGroup label={t("Comes in")}>
            <Segmented options={TAG_ANIMATIONS.map((entry) => ({ id: entry.id, label: t(entry.label) }))} value={tag().animation} label={t("Comes in")} onChange={(animation) => set({ animation })} />
          </FieldGroup>
        </Section>
      </Show>
    </>
  );
}

const SHOW_OPTIONS: { id: "whole" | TagShow["at"]; label: string }[] = [
  { id: "whole", label: msg("Whole clip") },
  { id: "start", label: msg("At the start") },
  { id: "end", label: msg("At the end") },
];

/** A Twitch tag over a dark frame, for the extension's card. */
export function ChannelTagCover() {
  const [cover] = createResource(async () => {
    await fontReady({ font: TAG_FONT.family, weight: TAG_FONT.weight });
    return URL.createObjectURL(await tagPng(bakeTag({ look: "outline", size: 56 }, { name: "yourchannel", logo: "twitch" })));
  });
  onCleanup(() => {
    const url = cover.latest;
    if (url) URL.revokeObjectURL(url);
  });
  return (
    <div class={cx("flex w-full items-center justify-center px-3 py-4")} style={{ background: "radial-gradient(120% 140% at 50% 0%, #3A2A5C 0%, #0F0B16 72%)" }}>
      <Show when={cover.state === "ready" && cover()}>{(url) => <img src={url()} alt="" class="h-10 max-w-full object-contain" />}</Show>
    </div>
  );
}

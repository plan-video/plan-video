/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createSignal, type Component } from "solid-js";
import { Dynamic } from "solid-js/web";

import { ExtensionCard, TagBadge } from "@/components/sidebar-left/extension-card";
import { FieldGroup } from "@/components/publish/controls";
import { TwitchChatCover } from "@/components/sidebar-left/chat-panel";
import { KillfeedCover } from "@/components/sidebar-left/killfeed-panel";
import { Icon } from "@/components/ui/icon";
import { msg, t } from "@/lib/i18n";

import { CHAT_EXTENSION, ChatTab } from "./clip-chat-tab";
import { KILLFEED_EXTENSION, KillfeedTab } from "./clip-killfeed-tab";
import { PicturesTab } from "./clip-pictures-tab";
import { ChannelTagCover, ChannelTagTab, TAG_EXTENSION } from "./clip-tag-tab";
import { TextEditor, TextsSection, editingText, setEditingText } from "./clip-text-tab";
import { editingPicture, setEditingPicture } from "./picture-style";

import type { ClipEdit } from "@/lib/clip-studio";
import type { StreamVideo } from "@/lib/stream-clips";

type TabProps = {
  video: StreamVideo;
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The playhead, in broadcast seconds. */
  at?: number;
  onSeek?(at: number): void;
  source?: HTMLVideoElement | null;
};

type ClipExtension = { id: string; name: string; tag?: string; summary: string; Cover: Component; Tab: Component<TabProps> };

const CLIP_EXTENSIONS: ClipExtension[] = [
  {
    id: KILLFEED_EXTENSION,
    name: msg("Killfeed"),
    tag: "Valorant",
    summary: msg("Kills the way they look in game, dropped onto your clip."),
    Cover: KillfeedCover,
    Tab: KillfeedTab,
  },
  {
    id: TAG_EXTENSION,
    name: msg("Channel tag"),
    summary: msg("Your channel's name and logo on the clip."),
    Cover: ChannelTagCover,
    Tab: ChannelTagTab,
  },
  {
    id: CHAT_EXTENSION,
    name: msg("Chat"),
    summary: msg("Type a chat message and it pops up on your clip."),
    Cover: TwitchChatCover,
    Tab: ChatTab,
  },
];

const [openId, setOpenId] = createSignal<string | null>(null);

/** Opens one extension, as picking its box in the preview does, or with null the tab's first page, where pictures are. */
export const openExtension = (id: string | null) => setOpenId(id);
export const openedExtension = openId;

export function ExtensionsTab(props: TabProps) {
  const open = () => CLIP_EXTENSIONS.find((extension) => extension.id === openId());
  const editingFree = () => props.clip.images?.some((image) => image.id === editingPicture() && image.on === "free");
  const text = () => props.clip.texts?.find((entry) => entry.id === editingText());
  return (
    <Show
      when={open()}
      keyed
      fallback={
        <Show
          when={text()}
          fallback={
            <div class="flex min-w-0 flex-col gap-5">
              <Show when={!editingFree()}>
                <TextsSection {...props} />
              </Show>
              <PicturesTab {...props} />
              <Show when={!editingFree()}>
                <FieldGroup label={t("Extensions")} class="gap-2">
                  <div class="flex min-w-0 flex-col gap-3">
                    <For each={CLIP_EXTENSIONS}>{(extension) => <ExtensionCard extension={extension} onOpen={() => setOpenId(extension.id)} />}</For>
                  </div>
                </FieldGroup>
              </Show>
            </div>
          }
        >
          {(shown) => <TextEditor {...props} text={shown()} />}
        </Show>
      }
    >
      {(extension) => (
        <>
          <div class="-mb-1 -ml-1 flex min-w-0 items-center gap-1">
            <button
              type="button"
              aria-label={t("Back to extensions")}
              title={t("All extensions")}
              class="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-ring"
              onClick={() => {
                setOpenId(null);
                setEditingPicture(null);
                setEditingText(null);
              }}
            >
              <Icon name="chevron-left" />
            </button>
            <span class="min-w-0 truncate text-[13px] font-medium text-foreground">{t(extension.name)}</span>
            <Show when={extension.tag}>{(tag) => <TagBadge tag={tag()} />}</Show>
          </div>
          <Dynamic component={extension.Tab} {...props} />
        </>
      )}
    </Show>
  );
}

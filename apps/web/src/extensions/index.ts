/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { Component } from "solid-js";

import { LOOKS, type LookInfo } from "@/lib/chat-art";
import { msg } from "@/lib/i18n";
import { CodKillfeedCover, CodKillfeedPanel, PubgKillfeedCover, PubgKillfeedPanel, RustKillfeedCover, RustKillfeedPanel } from "@/components/sidebar-left/bar-killfeed-panel";
import { Cs2KillfeedCover, Cs2KillfeedPanel } from "@/components/sidebar-left/cs2-killfeed-panel";
import { chatCover, chatPanel } from "@/components/sidebar-left/chat-panel";
import { CutoutCover, CutoutPanel } from "@/components/sidebar-left/cutout-panel";
import { KillfeedPanel, KillfeedSample } from "@/components/sidebar-left/killfeed-panel";
import { ProgressBarCover, ProgressBarPanel } from "@/components/sidebar-left/progress-bar-panel";

import { CUTOUT_EXTENSION, openExtensionId } from "./state";

export { CUTOUT_EXTENSION, setOpenExtension } from "./state";

export type Extension = {
  id: string;
  name: string;
  /** Shown as a tag. The market filters by it. */
  tag?: string;
  summary: string;
  author: string;
  Cover: Component;
  Panel: Component;
  /** It only opens from elsewhere (the asset menu). */
  unlisted?: boolean;
};

const CHAT_SITES: Record<LookInfo["site"], string> = { twitch: "Twitch", kick: "Kick", youtube: "YouTube", tiktok: "TikTok", discord: "Discord", instagram: "Instagram", x: "X" };

const chatExtension = (look: LookInfo): Extension => ({
  id: `chat-${look.id}`,
  name: look.name,
  tag: CHAT_SITES[look.site],
  summary: msg("Write messages and comments that look like the app's own, and put them on your video."),
  author: "plan.video",
  Cover: chatCover(look.id),
  Panel: chatPanel(look.id),
});

export const CHATS = LOOKS.filter((look) => look.kind === "chat").map(chatExtension);
export const COMMENTS = LOOKS.filter((look) => look.kind === "comments").map(chatExtension);

export const EXTENSIONS: Extension[] = [
  {
    id: CUTOUT_EXTENSION,
    name: msg("Remove background"),
    summary: msg("Take the background out of a picture on this device, then drop the cutout onto your video."),
    author: "plan.video",
    Cover: CutoutCover,
    Panel: CutoutPanel,
    unlisted: true,
  },
  ...CHATS,
  ...COMMENTS,
  {
    id: "valorant-killfeed",
    name: msg("Killfeed"),
    tag: "Valorant",
    summary: msg("Kills the way they look in game, dropped onto your clip."),
    author: "plan.video",
    Cover: KillfeedSample,
    Panel: KillfeedPanel,
  },
  {
    id: "cs2-killfeed",
    name: msg("Killfeed"),
    tag: "CS2",
    summary: msg("Death notices the way they look in game, dropped onto your clip."),
    author: "plan.video",
    Cover: Cs2KillfeedCover,
    Panel: Cs2KillfeedPanel,
  },
  {
    id: "cod-killfeed",
    name: msg("Killfeed"),
    tag: "Call of Duty",
    summary: msg("Death notices the way they look in Modern Warfare, dropped onto your clip."),
    author: "plan.video",
    Cover: CodKillfeedCover,
    Panel: CodKillfeedPanel,
  },
  {
    id: "pubg-killfeed",
    name: msg("Killfeed"),
    tag: "PUBG",
    summary: msg("Death notices the way they look in game, dropped onto your clip."),
    author: "plan.video",
    Cover: PubgKillfeedCover,
    Panel: PubgKillfeedPanel,
  },
  {
    id: "rust-killfeed",
    name: msg("Killfeed"),
    tag: "Rust",
    summary: msg("Death notices the way they look in game, dropped onto your clip."),
    author: "plan.video",
    Cover: RustKillfeedCover,
    Panel: RustKillfeedPanel,
  },
  {
    id: "progress-bar",
    name: msg("Progress bar"),
    summary: msg("A bar that fills across the frame as the video plays, so viewers stay to the end."),
    author: "plan.video",
    Cover: ProgressBarCover,
    Panel: ProgressBarPanel,
  },
];

export const isChat = (extension: Extension): boolean => CHATS.includes(extension) || COMMENTS.includes(extension);

/** Undefined: the market shows. */
export const openExtension = (): Extension | undefined => EXTENSIONS.find((extension) => extension.id === openExtensionId());

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, type JSX } from "solid-js";

import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";

import type { DashboardView } from "./types";

import "./home-view.css";

export type Tool = { title: string; line: string; hue: number; icon: () => JSX.Element; open: DashboardView | "editor"; clips?: boolean };

/* Two-tone icons on a 32 grid: `.s` shapes take the pastel fill and the ink outline, `.i` strokes are ink only.
 * In dark mode a light halo copy sits behind, or the dark ink would vanish into the page. */
export const TOOLS: Tool[] = [
  {
    title: "Clip Studio",
    line: msg("The best moments of a stream"),
    hue: 300,
    open: "clips",
    clips: true,
    icon: () => (
      <>
        <rect class="s" x="8" y="5" width="15" height="23" rx="3" />
        <path class="i fill" d="M13.5 13.5v5.5l4.5-2.75z" />
        <path class="s" d="M25 2.5l1.3 2.9 2.9 1.3-2.9 1.3L25 10.9l-1.3-2.9-2.9-1.3 2.9-1.3z" />
      </>
    ),
  },
  {
    title: "VOD Studio",
    line: msg("Your full streams on YouTube"),
    hue: 180,
    open: "vods",
    icon: () => (
      <>
        <rect class="s" x="3" y="8" width="26" height="18" rx="3" />
        <path class="i fill" d="M14 13.5v7l5.5-3.5z" />
        <path class="i" d="M11.5 3l4.5 4.5L20.5 3M10 29.5h12" />
      </>
    ),
  },
  {
    title: msg("Video editor"),
    line: msg("Captions, effects and music"),
    hue: 155,
    open: "editor",
    icon: () => (
      <>
        <rect class="s" x="3" y="4.5" width="26" height="16.5" rx="3" />
        <path class="i fill" d="M14 10v5.5l4.5-2.75z" />
        <rect class="s" x="3" y="24" width="26" height="4.5" rx="2.25" />
        <path class="i" d="M11.5 22.5v7.5" />
      </>
    ),
  },
  {
    title: msg("Scheduler"),
    line: msg("Plan posts on a calendar"),
    hue: 85,
    open: "calendar",
    icon: () => (
      <>
        <rect class="s" x="4" y="6" width="24" height="22.5" rx="3.5" />
        <path class="i" d="M4 12.5h24M11 3.5v5M21 3.5v5M11.5 20l3 3 6-6" />
      </>
    ),
  },
  {
    title: msg("Auto-schedule"),
    line: msg("Post at your regular times"),
    hue: 45,
    open: "queue",
    icon: () => (
      <>
        <rect class="s" x="3.5" y="4.5" width="19" height="5" rx="2.5" />
        <rect class="s" x="3.5" y="13" width="14" height="5" rx="2.5" />
        <rect class="s" x="3.5" y="21.5" width="9" height="5" rx="2.5" />
        <circle class="s" cx="22.5" cy="21.5" r="6.5" />
        <path class="i" d="M22.5 18.5v3.25l2.25 1.5" />
      </>
    ),
  },
  {
    title: msg("Bulk tools"),
    line: msg("Schedule many posts at once"),
    hue: 230,
    open: "bulk-tools",
    icon: () => (
      <>
        <rect class="s" x="9.5" y="3.5" width="19" height="15" rx="3" />
        <rect class="s" x="3.5" y="10.5" width="19" height="18" rx="3" />
        <path class="i" d="M13 24.5v-9M9.75 18.5 13 15.25l3.25 3.25" />
      </>
    ),
  },
  {
    title: msg("Analytics"),
    line: msg("What works, and when to post"),
    hue: 270,
    open: "analytics",
    icon: () => (
      <>
        <rect class="s" x="4" y="4" width="24" height="24" rx="3.5" />
        <path class="i thick" d="M10.5 22v-4M16 22v-8.5M21.5 22v-12" />
      </>
    ),
  },
  {
    title: msg("Library"),
    line: msg("Your videos and pictures"),
    hue: 60,
    open: "media",
    clips: false,
    icon: () => (
      <>
        <path class="s" d="M3.5 9A2.5 2.5 0 0 1 6 6.5h6.5l2.5 3h11A2.5 2.5 0 0 1 28.5 12v13a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 25z" />
        <path class="i" d="m9 23.5 4.5-5 3.5 3.5 2.5-2.5 3.5 4" />
      </>
    ),
  },
  {
    title: msg("Emote Maker"),
    line: msg("Twitch emotes from your clips"),
    hue: 350,
    open: "emotes",
    icon: () => (
      <>
        <circle class="s" cx="16" cy="16" r="12.5" />
        <path class="i" d="M10.5 18.5c1.25 2.25 3.1 3.5 5.5 3.5s4.25-1.25 5.5-3.5" />
        <path class="i thick" d="M12 12.5v1.5M20 12.5v1.5" />
      </>
    ),
  },
];

/** Without a line, the card is a centred tile: just the icon and the name. */
export function ToolIcon(props: { hue: number; icon: () => JSX.Element; class?: string }) {
  return (
    <svg viewBox="-1 -1 34 34" aria-hidden="true" class={cx("dash-home-icon", props.class)} style={{ "--hue": String(props.hue) }}>
      <g class="halo">{props.icon()}</g>
      {props.icon()}
    </svg>
  );
}

export function HomeToolCard(props: { title: string; line?: string; hue: number; icon: () => JSX.Element; onClick(): void }) {
  return (
    <button
      type="button"
      class="group flex min-w-0 flex-col rounded-2xl border-[1.5px] border-(--plane-border-subtle-1) outline-none transition-colors hover:border-(--plane-border-strong) hover:bg-(--plane-layer-1) focus-ring"
      classList={{ "px-4 pt-4 pb-[18px] text-left": !!props.line, "items-center px-3 py-[22px] text-center": !props.line }}
      onClick={props.onClick}
    >
      <ToolIcon hue={props.hue} icon={props.icon} class="size-11 transition-transform duration-200 ease-out group-hover:-translate-y-0.5" />
      <span class="mt-3.5 text-[14px] leading-5 font-semibold text-(--plane-text-primary)" classList={{ truncate: !!props.line, "text-balance": !props.line }}>
        {props.title}
      </span>
      <Show when={props.line}>
        <span class="mt-1 line-clamp-2 text-[13px] leading-[18px] text-(--plane-text-tertiary)">{props.line}</span>
      </Show>
    </button>
  );
}

export function HomeTools(props: { clipsOpen: boolean; onOpen(view: DashboardView): void; onNewProject(): void }) {
  // Library stands in for Clip Studio when it's turned off, so the grid stays two full rows.
  const tools = () => TOOLS.filter((tool) => tool.clips === undefined || tool.clips === props.clipsOpen);
  return (
    <div class="@container">
    <div class="grid grid-cols-2 gap-3 @min-[620px]:grid-cols-4 @min-[1180px]:grid-cols-8">
      <For each={tools()}>
        {(tool) => (
          <HomeToolCard
            title={tool.title.endsWith(" Studio") ? tool.title : t(tool.title)}
            line={t(tool.line)}
            hue={tool.hue}
            icon={tool.icon}
            onClick={() => (tool.open === "editor" ? props.onNewProject() : props.onOpen(tool.open))}
          />
        )}
      </For>
    </div>
    </div>
  );
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Match, Show, Switch, createEffect, createMemo, on, type JSX } from "solid-js";

import { setSidebarTab, sidebarTab } from "@/agent-chat";
import { modeOf } from "@/components/editor/editor-view";
import { PanelTabs } from "@/components/editor/panel-tabs";
import { msg } from "@/lib/i18n";
import { playTabEnter } from "@/lib/motion";

import { AnimatePanel } from "./animate-panel";
import { createClipAdder } from "./clip-tile";
import { CaptionStylesPanel, CaptionsPanel } from "./captions-panel";
import { ColorPanel } from "./color-panel";
import { EffectsPanel } from "./effects-panel";
import { HookPanel } from "./hook-panel";
import { MixPanel } from "./mix-panel";
import { MusicPanel } from "./music-panel";
import { SoundEffectsPanel } from "./sound-effects-panel";
import { StreamClipsPanel } from "./stream-clips-panel";
import { TextPanel } from "./text-panel";
import { TransitionsPanel } from "./transitions-panel";
import { TwitchClipsPanel } from "./twitch-clips-panel";
import { VoiceoverPanel } from "./voiceover-panel";

import type { SidebarTab } from "@/agent-chat/store";

const MEDIA_TABS = [
  { id: "clips", label: msg("Stream clips") },
  { id: "twitch", label: msg("Twitch clips") },
] as const;

const TEXT_TABS = [
  { id: "captions", label: msg("Captions") },
  { id: "caption-styles", label: msg("Caption styles") },
  { id: "hook", label: msg("Hook") },
  { id: "text", label: msg("Text") },
] as const;

const EFFECTS_TABS = [
  { id: "effects", label: msg("Effects") },
  { id: "transitions", label: msg("Transitions") },
  { id: "color", label: msg("Color") },
  { id: "animate", label: msg("Animate") },
] as const;

const AUDIO_TABS = [
  { id: "music", label: msg("Music") },
  { id: "sounds", label: msg("Sound effects") },
  { id: "voiceover", label: msg("Voiceover") },
  { id: "mix", label: msg("Mix") },
] as const;

export const TOOL_TABS = { media: MEDIA_TABS, text: TEXT_TABS, effects: EFFECTS_TABS, audio: AUDIO_TABS };

const TAB_ORDER: SidebarTab[] = Object.values(TOOL_TABS).flatMap((tabs) => tabs.map((tab) => tab.id));

/** Stays once it's been opened, so its folder, pictures and place in the list are still there on coming back. */
function Kept(props: { tab: SidebarTab; children: JSX.Element }) {
  const open = () => sidebarTab() === props.tab;
  const opened = createMemo<boolean>((was) => was || open(), false);
  return (
    <Show when={opened()}>
      <div classList={{ contents: open(), hidden: !open() }}>{props.children}</div>
    </Show>
  );
}

/** What the top bar's modes open: clips to add, words, what changes the picture, and sound. */
export function ToolsPanel() {
  const open = sidebarTab;
  const adder = createClipAdder();
  let body!: HTMLDivElement;
  createEffect(on(open, (tab, before) => before && playTabEnter(body, TAB_ORDER.indexOf(tab) - TAB_ORDER.indexOf(before))));

  return (
    <div class="flex size-full flex-col overflow-hidden" data-tour="sidebar">
      <PanelTabs<SidebarTab> tabs={TOOL_TABS[modeOf(open())]} value={open()} onChange={setSidebarTab} />
      <div ref={body} class="flex min-h-0 flex-1 flex-col">
        <Kept tab="clips">
          <StreamClipsPanel adder={adder} />
        </Kept>
        <Kept tab="twitch">
          <TwitchClipsPanel adder={adder} />
        </Kept>
        <Switch>
          <Match when={open() === "music"}>
            <MusicPanel />
          </Match>
          <Match when={open() === "sounds"}>
            <SoundEffectsPanel />
          </Match>
          <Match when={open() === "mix"}>
            <MixPanel />
          </Match>
          <Match when={open() === "color"}>
            <ColorPanel />
          </Match>
          <Match when={open() === "voiceover"}>
            <VoiceoverPanel />
          </Match>
          <Match when={open() === "effects"}>
            <EffectsPanel />
          </Match>
          <Match when={open() === "transitions"}>
            <TransitionsPanel />
          </Match>
          <Match when={open() === "captions"}>
            <CaptionsPanel />
          </Match>
          <Match when={open() === "caption-styles"}>
            <CaptionStylesPanel />
          </Match>
          <Match when={open() === "hook"}>
            <HookPanel />
          </Match>
          <Match when={open() === "text"}>
            <TextPanel />
          </Match>
          <Match when={open() === "animate"}>
            <AnimatePanel />
          </Match>
        </Switch>
      </div>
    </div>
  );
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What the editor's two panels beside the preview show. Module-level, as the tool shortcuts, menus and the tour open them too.

import { createRoot, createSignal } from "solid-js";

import { msg } from "@/lib/i18n";

import type { SidebarTab } from "@/agent-chat/store";
import type { GameId } from "@/lib/picture-library";
import type { Entity } from "koota";

export type EditorMode = "media" | "text" | "effects" | "audio";

export const EDITOR_MODES: { id: EditorMode; label: string; tabs: SidebarTab[] }[] = [
  { id: "media", label: msg("Media"), tabs: ["clips", "twitch"] },
  { id: "text", label: msg("Text & captions"), tabs: ["captions", "caption-styles", "hook", "text"] },
  { id: "effects", label: msg("Effects"), tabs: ["effects", "transitions", "animate", "color"] },
  { id: "audio", label: msg("Audio"), tabs: ["music", "sounds", "voiceover", "mix"] },
];

export const modeOf = (tab: SidebarTab): EditorMode =>
  EDITOR_MODES.find((mode) => mode.tabs.includes(tab))?.id ?? "media";

export type DetailsTab = "files" | "properties" | "library";

/** What goes beside each tool: the project's files, things to add, or the settings of what it changes. */
const besideOf = (tab: SidebarTab): DetailsTab => {
  const mode = modeOf(tab);
  if (mode === "media") return "files";
  return mode === "audio" || tab === "color" || tab === "animate" ? "properties" : "library";
};

export type LibraryPlace = "layouts" | "templates" | GameId | "killfeeds" | "social" | "emotes" | "gifs" | "memes" | "stickers" | "emojis";

/** A setting to point out in Properties: a section's title, and the label of a row in it. Both as `msg` ids. */
export type WantedSetting = { section: string; row?: string; at: number };

export type FilesTask = "folder" | "library" | "drive" | "search";

const root = createRoot(() => {
  const [details, setDetails] = createSignal<DetailsTab>("library");
  const [place, setPlace] = createSignal<LibraryPlace>("layouts");
  /** Counts up each time something opens a panel's tab, so a hidden panel comes back even when the tab was open already. */
  const [asked, setAsked] = createSignal(0);
  const [wanted, setWanted] = createSignal<WantedSetting | null>(null);
  const [searching, setSearching] = createSignal(false);
  const [exportAsked, setExportAsked] = createSignal(0);
  const [exportMore, setExportMore] = createSignal(false);
  const [recordAsked, setRecordAsked] = createSignal(0);
  const [filesAsked, setFilesAsked] = createSignal<FilesTask | null>(null);
  const [renameAsked, setRenameAsked] = createSignal<Entity | null>(null);
  return { details, setDetails, place, setPlace, asked, setAsked, wanted, setWanted, searching, setSearching, exportAsked, setExportAsked, exportMore, setExportMore, recordAsked, setRecordAsked, filesAsked, setFilesAsked, renameAsked, setRenameAsked };
});

export const detailsTab = root.details;
export const libraryPlace = root.place;
export const detailsAsked = root.asked;

export function showDetails(tab: DetailsTab): void {
  root.setDetails(tab);
}

/** Keeps to what the person opened while the new tool wants the same panel as the last. */
export function followTools(tab: SidebarTab, before: SidebarTab | undefined, selected: boolean): void {
  const beside = besideOf(tab);
  if (before && besideOf(before) === beside) return;
  showDetails(beside === "library" && selected ? "properties" : beside);
}

export function openLibrary(place: LibraryPlace): void {
  root.setPlace(place);
  root.setDetails("library");
  root.setAsked((count) => count + 1);
}

/** Kept no longer than this, so a section that shows up later doesn't answer an old search. */
const WANTED_MS = 3000;

export const wantedSetting = (): WantedSetting | null => {
  const wanted = root.wanted();
  return wanted && performance.now() - wanted.at < WANTED_MS ? wanted : null;
};

export function showSetting(section: string, row?: string): void {
  showDetails("properties");
  root.setAsked((count) => count + 1);
  root.setWanted({ section, row, at: performance.now() });
}

export const clearWantedSetting = (): void => void root.setWanted(null);

export const editorSearchOpen = root.searching;
export const setEditorSearchOpen = (open: boolean): void => void root.setSearching(open);

/** Each counts up when something other than its own button asks for it. */
export const exportAsked = root.exportAsked;
export const askToExport = (): void => void root.setExportAsked((count) => count + 1);
/** Whether Export shows more than its quality. */
export const exportMore = root.exportMore;
export const setExportMore = root.setExportMore;
export const recordAsked = root.recordAsked;
export const askToRecord = (): void => void root.setRecordAsked((count) => count + 1);

/** Waits for the project's files to be on screen. They clear it as they start on it. */
export const filesAsked = root.filesAsked;
export const askFiles = (task: FilesTask | null): void => void root.setFilesAsked(task);
/** The layer to rename, until its row on the timeline picks it up. */
export const renameAsked = root.renameAsked;
export const askToRename = (layer: Entity | null): void => void root.setRenameAsked(() => layer);

const pairing = createRoot(() => createSignal<Entity | null>(null));
/** The picture whose words are being picked in Captions. */
export const pairedPicture = pairing[0];
export const setPairedPicture = (picture: Entity | null): void => void pairing[1](picture);

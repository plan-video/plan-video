/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Everything the editor's search can find. Built from the lists the menus and panels draw themselves from, so
// something added there can be found here too.

import { useNavigate } from "@solidjs/router";
import { toast } from "somoto";
import { assetName } from "@plan.video/assets";
import { useWorld } from "@plan.video/koota-solid";
import { Computed, Flip, Muted, Playback, Root, Size, Soloed, buildTimelineLayers, getActiveEntity, getEntityChildren, getSceneAncestor, getSelection, isScene, setPlayhead, store } from "@plan.video/runtime";

import { setSidebarTab } from "@/agent-chat";
import { toggleFullscreen } from "@/components/app-context-menu";
import { canvasPreview, previewName } from "@/components/canvas/network-preview";
import { ownStyleName } from "@/components/clips/own-style-editor";
import { ownCaptionTemplate, useCaptionStyleChoice } from "@/components/sidebar-left/caption-styles";
import { openTranscriptLine, useCaptionVideo } from "@/components/sidebar-left/captions-panel";
import { EFFECT_GROUPS, effectLabel, pickEffect } from "@/components/sidebar-left/effects-panel";
import { useShort } from "@/components/editor/live-short";
import { useAssetActions, useProjectActions } from "@/components/sidebar-left/project-menu/file-menu";
import { useCopyUserId } from "@/components/sidebar-left/project-menu/help-menu";
import { KEYBIND_GROUPS } from "@/components/sidebar-left/project-menu/keybinds-dialog";
import { useHookCamera } from "@/components/sidebar-left/hook-camera";
import { useAddSoundEffect } from "@/components/sidebar-left/sound-effects-panel";
import { useAddText } from "@/components/sidebar-left/text-panel";
import { TOOL_TABS } from "@/components/sidebar-left/tools-panel";
import { putTransition } from "@/components/sidebar-left/transitions-panel";
import { classifyNode } from "@/components/sidebar-right/inspector";
import { ALIGNMENT_ACTIONS, runAlignment } from "@/components/sidebar-right/inspector/alignment";
import { ANIMATION_GROUPS } from "@/components/sidebar-right/inspector/animation-types";
import { isGradable } from "@/components/sidebar-right/inspector/grade";
import { LOOK_OPTIONS } from "@/components/sidebar-right/inspector/grade-looks";
import { openGradeTab } from "@/components/sidebar-right/inspector/grade-panel";
import { getDefaultExportTemplate } from "@/components/sidebar-right/inspector/export-templates";
import { applyScenePreset } from "@/components/sidebar-right/inspector/scene-template";
import { TRANSITION_GROUPS, TRANSITION_OPTIONS } from "@/components/sidebar-right/inspector/transition-types";
import { cutClip } from "@/components/timeline/cut-clip";
import { TIME_FORMAT_OPTIONS, setTimeFormat, timeFormat } from "@/components/timeline/time-format";
import { HEIGHT_PRESETS, geometryEntities } from "@/components/timeline/timeline-bar";
import { startEditorTour } from "@/components/tour/editor-tour";
import { pointOutLabel, pointOutTile } from "@/components/ui/panel-section";
import { useExport } from "@/context/export";
import { useLayout } from "@/context/layout";
import { useTimeline } from "@/context/timeline";
import { PREVIEW_QUALITIES, setAlwaysShowNames, setPreviewQuality, useAlwaysShowNames, useEditor, usePreviewQuality, useSelection } from "@/engine";
import { addLayer } from "@/engine/add-layer";
import { stackSelection } from "@/engine/align";
import { zoomTo, zoomToFitWhenSettled } from "@/engine/camera";
import { addAdjustmentLayer, effectOf } from "@/engine/effects";
import { hasSeveralScenes } from "@/engine/scene-list";
import { getEditHistory } from "@/engine/history";
import { saveAsTemplate, templatesOn, useApplyTemplate } from "@/components/editor/project-templates";
import { HOOK_CAMERAS } from "@/engine/hook-camera";
import { useAssetSelection } from "@/engine/hooks/use-asset-selection";
import { runCommand } from "@/engine/input/shortcuts";
import { useLibrary } from "@/engine/library";
import { syncKeyframe } from "@/engine/keyframes";
import { fitSceneToClip } from "@/engine/scene-size";
import { addShape, addSolid } from "@/engine/solid";
import { closeStreamLayout, openStreamLayout } from "@/engine/stream-layout";
import { addTextBox, addTextStyle } from "@/engine/text-presets";
import { captionStyleName, textStyles } from "@/engine/title-styles";
import { getClipHeight } from "@/engine/timeline/layout";
import { clipName, clipMakesSound, getClipAsset } from "@/engine/timeline/style";
import { closesGaps, setClosesGaps, setSimpleClips, setSnapping, simpleClips, snapping } from "@/engine/timeline/simple-clips";
import { applyTransitionEverywhere, clipAtPlayhead, pickedTransition, removeTransitions, sceneJoins } from "@/engine/transitions";
import { EXTENSIONS, isChat, setOpenExtension } from "@/extensions";
import { appRoute } from "@/hooks/use-project-route";
import { CAPTION_TEMPLATES, type CaptionTemplate } from "@/lib/caption-templates";
import { OWN_PICK, myProjectTemplates, myTextStyles } from "@/lib/clip-templates";
import { dashboardTheme, setDashboardTheme } from "@/lib/dashboard-theme";
import { newEditorChat, setEditorChatOpen } from "@/lib/editor-chat";
import { driveAvailable } from "@/lib/google-drive";
import { inGuestMode } from "@/lib/guest";
import { msg, t } from "@/lib/i18n";
import { KEYMAPS, formatKeys, keymapId, setKeymap, shortcutLabel, type KeyCommand } from "@/lib/keymap";
import { PRESET_CATEGORIES } from "@/lib/layout-presets";
import { NETWORK_PREVIEWS } from "@/lib/network-previews";
import { klipyOn } from "@/lib/klipy";
import { downloadsMarked } from "@/lib/paid-tools";
import { GAME_SHELVES, PICTURE_SHELVES, typedName } from "@/lib/picture-library";
import { SOUND_FX } from "@/lib/sound-fx";
import { STREAM_LAYOUTS } from "@/lib/stream-layouts";
import { TIMELINE_EXPORT } from "@/lib/timeline-xml";
import { twitchAvailable } from "@/lib/twitch-live";
import { VOICES } from "@/lib/voiceover";
import { offerCleanExports } from "@/lib/watermark";

import { LAYOUT_PRESET_IDS, type HideablePanel } from "../dock-layout";
import { EDITOR_MODES, askFiles, askToExport, askToRecord, askToRename, clearWantedSetting, libraryPlace, openLibrary, setExportMore, showDetails, showSetting, wantedSetting, type FilesTask, type LibraryPlace } from "../editor-view";
import { PRESET_LABELS, askToSaveLayout, useResetLayout } from "../layout-menu";
import { useAddItem } from "../library";
import { useSchedulePost } from "../schedule-post-button";
import { searchable, type Searchable } from "./match";
import { putAnimation, wearLook } from "./put";
import { EXPORT_SETTINGS, SETTINGS, TAB_SETTINGS, type SettingEntry } from "./settings";

import type { Entity } from "koota";
import type { SidebarTab } from "@/agent-chat/store";
import type { TranscriptRow } from "@/lib/transcript-rows";

/** In the order they're listed when equally good. */
export const KINDS = [
  { id: "setting", label: msg("Settings") },
  { id: "action", label: msg("Actions") },
  { id: "panel", label: msg("Panels") },
  { id: "preference", label: msg("Preferences") },
  { id: "preview", label: msg("Preview on a network") },
  { id: "effect", label: msg("Effects") },
  { id: "hook", label: msg("Opening") },
  { id: "transition", label: msg("Transitions") },
  { id: "animation", label: msg("Animations") },
  { id: "look", label: msg("Looks") },
  { id: "caption", label: msg("Caption styles") },
  { id: "text", label: msg("Text styles") },
  { id: "layout", label: msg("Layouts") },
  { id: "template", label: msg("Your templates") },
  { id: "size", label: msg("Frame size") },
  { id: "overlay", label: msg("Killfeeds and chats") },
  { id: "sound", label: msg("Sound effects") },
  { id: "emoji", label: msg("Emojis") },
  { id: "character", label: msg("Characters") },
  { id: "scene", label: msg("Scenes") },
  { id: "layer", label: msg("Layers") },
  { id: "file", label: msg("Files") },
  { id: "said", label: msg("Said in the video") },
] as const;

export type SearchKind = (typeof KINDS)[number]["id"];

export type SearchEntry = Searchable & {
  id: string;
  kind: SearchKind;
  label: string;
  /** Where it is, or what it does. */
  place?: string;
  picture?: string;
  shortcut?: string;
  /** For something that's switched on and off. */
  on?: boolean;
  /** For one of a few choices: the one in use. */
  current?: boolean;
  run(): void;
};

/** `name` is a `msg` id, or words that are the same in every language. */
type Draft = { id: string; name: string; label?: string; also?: string; place?: string } & Pick<SearchEntry, "picture" | "shortcut" | "on" | "current" | "run">;

const english = (id: string) => id.split("\u0004").at(-1)!;

/** By the words shown and the English ones, so either finds it. */
function entry(kind: SearchKind, draft: Draft): SearchEntry {
  const { name, also = "", ...rest } = draft;
  const label = draft.label ?? t(name);
  return { ...searchable(label, `${english(name)} ${also}`, draft.place), ...rest, id: `${kind}:${draft.id}`, kind, label };
}

/** These do nothing with nothing selected. */
const NEEDS_LAYER: ReadonlySet<KeyCommand> = new Set([
  "delete", "duplicate", "copy", "cut", "group", "ungroup", "wrapInSequence", "unwrapSequence", "hide",
  "bringToFront", "sendToBack", "selectParent", "selectChildren", "selectionStart", "selectionEnd", "zoomSelection",
]);

const NEEDS_SCENE: ReadonlySet<KeyCommand> = new Set([
  "play", "shuttleBack", "stop", "shuttleForward", "selectAll", "previousFrame", "nextFrame", "backSecond", "forwardSecond",
  "previousCut", "nextCut", "timelineStart", "timelineEnd",
]);

/** These can find nothing to change, which would look like they're broken. */
const CAN_CHANGE_NOTHING: ReadonlySet<KeyCommand> = new Set([
  "undo", "redo", "paste", "ungroup", "unwrapSequence", "selectParent", "selectChildren", "bringToFront", "sendToBack",
]);

const COMMAND_WORDS: Partial<Record<KeyCommand, string>> = {
  split: "cut slice razor blade divide",
  delete: "remove erase",
  undo: "back revert mistake",
  duplicate: "copy clone",
  play: "start pause preview watch",
  hide: "show visible invisible eye",
  bringToFront: "above layer order top forward",
  sendToBack: "behind below layer order backward",
  previousCut: "jump edit point",
  nextCut: "jump edit point",
};

const TAB_WORDS: Partial<Record<SidebarTab, string>> = {
  assets: "files uploads import media library folder",
  clips: "clip studio found",
  twitch: "streamers most watched",
  captions: "subtitles transcript auto caption what's said",
  "caption-styles": "subtitles look karaoke",
  text: "title words lettering",
  music: "songs background tracks",
  sounds: "sfx noises",
  voiceover: `text to speech tts ai voice narrator elevenlabs ${VOICES.map((voice) => voice.name).join(" ")}`,
  mix: "volume levels mixer",
  color: "grade lut filter correction",
  hook: "title intro opening text first seconds",
  effects: "hit blur flash kill bright",
  transitions: "between clips fade dissolve wipe swipe",
  animate: "keyframes motion camera zoom face punch shake",
};

const LIBRARY_PLACES: { id: LibraryPlace; name: string; also: string }[] = [
  { id: "layouts", name: msg("Layouts"), also: "facecam split screen templates arrange" },
  { id: "templates", name: msg("Templates"), also: "saved look preset reuse my style" },
  { id: "killfeeds", name: msg("Killfeeds"), also: "kill feed games valorant cs2 auto detect kills" },
  { id: "social", name: msg("Social stickers"), also: "twitch youtube kick tiktok instagram twitter discord follow subscribe button handle channel name tag animated" },
  { id: "emotes", name: msg("Twitch emotes"), also: "twitch emote channel subscriber sub kappa animated stickers 7tv bttv betterttv" },
  ...(klipyOn
    ? [
        { id: "gifs" as const, name: msg("GIFs"), also: "gif klipy giphy tenor reaction moving" },
        { id: "memes" as const, name: msg("Memes"), also: "meme klipy funny pictures" },
        { id: "stickers" as const, name: msg("Stickers"), also: "sticker klipy animated" },
      ]
    : []),
  { id: "emojis", name: msg("Emojis"), also: "reactions stickers" },
  ...GAME_SHELVES.map((shelf) => ({ id: shelf.id, name: shelf.label, also: `characters heroes agents champions operators skins ${shelf.games.join(" ")}` })),
];

/** The editor's panels by the names its own layout menu gives them. */
const PANELS: { id: HideablePanel; name: string; also: string }[] = [
  { id: "assets", name: msg("Tools"), also: "left sidebar media panel" },
  { id: "inspector", name: msg("Properties and library"), also: "right sidebar inspector files panel" },
  { id: "timeline", name: msg("Timeline"), also: "tracks layers bottom panel" },
];

const ZOOM_STEP = 0.08;

/** Long enough for the panel to have drawn the layer. */
const NOT_THERE_MS = 600;

const HELP_URL = "https://discord.gg/4C3g9FZsyr";

/** Call where it stays mounted: what it finds can still be busy after the search has closed. */
export function useSearchEntries(openKeybinds: () => void) {
  const world = useWorld();
  const navigate = useNavigate();
  const editor = useEditor();
  const selection = useSelection();
  const layout = useLayout();
  const resetLayout = useResetLayout();
  const timeline = useTimeline();
  const library = useLibrary();
  const assets = useAssetSelection();
  const quality = usePreviewQuality();
  const alwaysShowNames = useAlwaysShowNames();
  const project = useProjectActions();
  const short = useShort();
  const files = useAssetActions();
  const { exportScene, exportCurrentFrame, exportTimeline } = useExport();
  const { captions, caption, captionSelected, writeLines } = useCaptionVideo();
  const wearCaptions = useCaptionStyleChoice();
  const addText = useAddText();
  const addSound = useAddSoundEffect();
  const putHookCamera = useHookCamera();
  const { apply: applyTemplate } = useApplyTemplate();
  const { add: addPicture } = useAddItem();
  const schedulePost = useSchedulePost();
  const copyUserId = useCopyUserId();
  const preview = canvasPreview(world);

  const scene = (): Entity | null => {
    const active = getActiveEntity(world);
    return active && (isScene(active) ? active : getSceneAncestor(active));
  };

  const sidebar = () => document.querySelector<HTMLElement>("[data-tour=sidebar]");

  const showPanel = (panel: HideablePanel) => {
    if (!layout.uiVisible()) layout.toggleUI();
    layout.showSection(panel);
  };
  const openTab = (tab: SidebarTab) => {
    showPanel("assets");
    setSidebarTab(tab);
  };
  const openPlace = (place: LibraryPlace) => {
    showPanel("inspector");
    setOpenExtension(null);
    openLibrary(place);
  };

  const layers = (): Entity[] => {
    const root = getActiveEntity(world);
    return root ? [...geometryEntities(buildTimelineLayers(world, root))] : [];
  };
  const underPlayhead = (entity: Entity) => {
    const active = scene();
    const times = store(world, Computed);
    const now = active ? (times.localTime[active.id()] ?? 0) : 0;
    return (times.start[entity.id()] ?? 0) <= now && now < (times.end[entity.id()] ?? 0);
  };
  const goTo = (entity: Entity) => {
    const active = scene();
    if (active && entity !== active && !underPlayhead(entity)) setPlayhead(world, active, store(world, Computed).start[entity.id()] ?? 0);
    editor.select(entity);
  };

  const has = (setting: SettingEntry, entity: Entity) => {
    if (!setting.on.includes(classifyNode(entity))) return false;
    if (setting.section === "Audio") return clipMakesSound(world, entity);
    if (setting.row === "Remove background") return getClipAsset(world, entity)?.type === "IMAGE";
    if (setting.row === "Speed" || setting.row === "Fit mode" || setting.name === "Replace media") return getClipAsset(world, entity) !== null;
    if (setting.section === "Color") return isGradable(entity);
    return true;
  };

  /** Shows it on the selected layer, else on one that has it. */
  const openSetting = (setting: SettingEntry) => {
    closeStreamLayout();
    assets.select(null);
    if (setting.on.includes("keyframe")) {
      if (selection.keyframes().length === 0) return void toast(t("Select a keyframe first"));
      showPanel("inspector");
      requestAnimationFrame(() => showSetting(setting.section, setting.row));
      return;
    }
    const all = layers();
    const active = scene();
    const target = [...getSelection(world), ...all.filter(underPlayhead), ...all, ...(active ? [active] : [])].find((entity) => has(setting, entity));
    if (!target) {
      const words = setting.on.includes("shape") ? "assets" : setting.on.includes("text") ? "text" : "captions";
      openTab(words);
      toast(t("No layer has this yet"), { description: setting.row === "Remove background" ? t("Add a picture first.") : words === "captions" ? t("Caption the video first.") : words === "text" ? t("Add some text first.") : t("Add a clip first.") });
      return;
    }
    goTo(target);
    if (setting.section === "Color") {
      openGradeTab(setting.row ?? "");
      openTab("color");
      const { row } = setting;
      if (row) requestAnimationFrame(() => pointOutLabel(sidebar(), t(row)) || (row === "Strength" && toast(t("Pick a look first"))));
      return;
    }
    showPanel("inspector");
    // The panel draws the new selection first.
    requestAnimationFrame(() => showSetting(setting.section, setting.row));
    setTimeout(() => {
      if (!wantedSetting()) return;
      clearWantedSetting();
      toast(t("{setting} isn't available for this layer", { setting: t(setting.name ?? setting.row ?? setting.section) }), { description: setting.when && t(setting.when) });
    }, NOT_THERE_MS);
  };

  const fitScene = () => {
    const clip = getSelection(world)[0] ?? clipAtPlayhead(world);
    if (!clip) return void toast(t("No clip here"), { description: t("Select a clip, or move the playhead over one.") });
    const fit = fitSceneToClip(world, clip);
    if (!fit) return void toast(t("The frame already fits the video"));
    editor.select(fit.scene);
  };

  const orNoProject = (add: () => unknown) => () => {
    if (!add()) toast(t("Open a project first."));
  };
  const onLayer = (run: () => void) => () => {
    if (getSelection(world).length === 0) toast(t("Select a layer first"));
    else run();
  };
  const inScene = (run: () => void) => () => {
    if (scene()) run();
    else toast(t("Add a video first"));
  };
  const orSay = (run: () => void, why?: string) => () => {
    const state = () => [getEditHistory(world).lastStep(), ...getSelection(world)];
    const before = state();
    run();
    // An edit joins the history a microtask later.
    setTimeout(() => {
      const after = state();
      if (after.length === before.length && after.every((item, index) => item === before[index])) toast(t("Nothing to change here"), { description: why && t(why) });
    });
  };
  const refit = (change: () => void) => () => {
    change();
    zoomToFitWhenSettled(world);
  };

  const tabName = (tab: SidebarTab) => {
    const tabs: readonly { id: SidebarTab; label: string }[] = Object.values(TOOL_TABS).flat();
    return t(tabs.find((item) => item.id === tab)!.label);
  };

  /** The settings of an effect are named after it, so each one in the video is an entry of its own. */
  const effectSettings = (): SearchEntry[] =>
    layers().flatMap((layer) => {
      const found = effectOf(world, layer);
      if (!found) return [];
      const name = effectLabel(found);
      return entry("setting", {
        id: `effect/${layer.id()}`,
        name,
        also: "effect settings strength length speed direction zoom motion how often ramp color size remove",
        place: t("Properties"),
        run: () => {
          if (!layer.isAlive()) return;
          closeStreamLayout();
          assets.select(null);
          goTo(layer);
          showPanel("inspector");
          requestAnimationFrame(() => showSetting(name));
        },
      });
    });

  const settings = (): SearchEntry[] => [
    ...SETTINGS.map((setting) =>
      entry("setting", {
        id: `${setting.section}/${setting.row ?? ""}/${setting.name ?? ""}`,
        name: setting.name ?? setting.row ?? setting.section,
        also: `${english(setting.section)} ${english(setting.row ?? "")} ${setting.row ? t(setting.row) : ""} ${setting.also ?? ""}`,
        place: `${setting.section === "Color" ? t("Effects") : t("Properties")} › ${t(setting.section)}`,
        run: () => openSetting(setting),
      }),
    ),
    ...TAB_SETTINGS.map((setting) =>
      entry("setting", {
        id: `${setting.tab}/${setting.row}`,
        name: setting.name ?? setting.row,
        also: setting.also,
        place: tabName(setting.tab),
        run: () => {
          openTab(setting.tab);
          requestAnimationFrame(() => {
            // Most of a hook's settings come once there is one.
            [setting.row, "What the hook says"].some((row) => pointOutLabel(sidebar(), t(row)) || pointOutTile(sidebar(), t(row)));
          });
        },
      }),
    ),
    ...effectSettings(),
    ...EXPORT_SETTINGS.map((setting) =>
      entry("setting", { id: `export/${setting.name}`, name: setting.name, also: `export download ${setting.also}`, place: t("Export"), run: () => exportVideo(setting.row ?? setting.name) }),
    ),
  ];

  const exportVideo = (row?: string) => {
    if (!layout.uiVisible()) layout.toggleUI();
    if (row) setExportMore(true);
    requestAnimationFrame(() => {
      askToExport();
      if (row) requestAnimationFrame(() => pointOutLabel(document.querySelector("[data-slot=floating-inspector]"), t(row)));
    });
  };

  /** The selected layers, else the clip under the playhead. */
  const picked = (): Entity[] => {
    const chosen = getSelection(world).filter((entity) => !isScene(entity));
    const here = chosen.length === 0 && clipAtPlayhead(world);
    return here ? [here] : chosen;
  };
  const onPicked = (run: (entities: Entity[]) => void) => () => {
    const entities = picked();
    if (entities.length === 0) toast(t("Select a layer first"));
    else run(entities);
  };
  const flip = (axis: "x" | "y") => onPicked((entities) => {
    for (const entity of entities) editor.editProperty(entity, axis === "x" ? "flipX" : "flipY", (entity.get(Flip)?.[axis] ?? 1) === 1);
  });
  const rotate = onPicked((entities) => {
    for (const entity of entities) {
      const degrees = Math.round((store(world, Computed).rotation[entity.id()] ?? 0) + 90) % 360;
      editor.editProperty(entity, "rotation", degrees || false);
      syncKeyframe(world, editor, entity, "rotation", degrees);
    }
  });
  const solo = onPicked(([entity]) => {
    const on = entity!.has(Soloed);
    for (const other of world.query(Soloed)) other.remove(Soloed);
    if (!on) entity!.add(Soloed);
  });
  const rename = onPicked(([entity]) => {
    showPanel("timeline");
    layout.setTimelineMinimized(false);
    editor.select(entity!);
    askToRename(entity!);
    setTimeout(() => askToRename(null), NOT_THERE_MS);
  });
  const inFiles = (task: FilesTask) => () => {
    showPanel("inspector");
    openTab("assets");
    askFiles(task);
    setTimeout(() => askFiles(null), NOT_THERE_MS);
  };

  const actions = (): SearchEntry[] => {
    const action = (name: string, run: () => void, more: Partial<Draft> = {}) => entry("action", { id: name, name, run, ...more });
    const commands = KEYBIND_GROUPS.flatMap((group) =>
      group.items.flatMap((item) => {
        const [command, ...others] = item.commands ?? [];
        if (!command || others.length > 0 || command === "search") return [];
        const start = () => (command === "split" ? cutClip(world, "split") : runCommand(world, command));
        const run = CAN_CHANGE_NOTHING.has(command) ? orSay(start, command === "paste" ? msg("Copy a layer first.") : undefined) : start;
        return action(item.label, NEEDS_LAYER.has(command) ? onLayer(run) : NEEDS_SCENE.has(command) ? inScene(run) : run, { id: command, place: t(group.title), shortcut: shortcutLabel(command), also: COMMAND_WORDS[command] });
      }),
    );
    const add = t("Add");
    const file = t("File");
    const cutting = t("Timeline");
    const views = t("Layout");
    const help = t("Help");
    const active = scene();
    const [layer] = picked();
    const sounds = !!layer && clipMakesSound(world, layer);
    const muted = !!layer?.has(Muted);
    const frame = active?.get(Size);
    const cuts = active ? sceneJoins(world, active).length : 0;
    const joined = TRANSITION_OPTIONS.find((option) => option.name === pickedTransition());
    const timelineAway = layout.timelineMinimized() || !layout.uiVisible();
    return [
      action(msg("Export"), () => exportVideo(), { place: file, also: "download save render mp4 video finish" }),
      action(msg("Schedule post"), () => schedulePost(), { place: file, also: "publish share upload tiktok instagram youtube" }),
      action(captions() ? msg("Redo captions") : msg("Auto-caption the whole video"), () => { openTab("captions"); caption(); }, { id: "Auto-caption the whole video", place: t("Captions"), also: "subtitles generate add captions transcribe auto again" }),
      ...(captions() ? [action(msg("Remove captions"), () => { const now = captions(); if (now) editor.remove(now); }, { place: t("Captions"), also: "delete subtitles" })] : []),
      action(msg("Caption only the selected clip"), () => { openTab("captions"); captionSelected(); }, { place: t("Captions"), also: "subtitles generate transcribe one part" }),
      action(msg("Write captions yourself"), () => { openTab("captions"); writeLines(); }, { place: t("Captions"), also: "subtitles manual type add a line" }),
      action(msg("Record your voice"), () => { showPanel("timeline"); requestAnimationFrame(askToRecord); }, { place: t("Audio"), also: "voiceover microphone mic narration speak" }),
      ...commands,
      action(msg("Add a text box"), () => void addText(() => addTextBox(world)), { place: add, also: "big title words write" }),
      action(msg("Add a shape"), orNoProject(() => addShape(world)), { place: add, also: "rectangle square box" }),
      action(msg("Add a solid color"), orNoProject(() => addSolid(world)), { place: add, also: "background colour fill block" }),
      action(msg("Add adjustment layer"), orNoProject(() => addAdjustmentLayer(world).ok), { place: add, also: "effects over everything filter" }),
      action(msg("Add an empty layer"), () => addLayer(world), { place: add, also: "track new" }),
      action(msg("Cut away what's before the playhead"), () => cutClip(world, "before"), { place: cutting, also: "trim start delete left" }),
      action(msg("Cut away what's after the playhead"), () => cutClip(world, "after"), { place: cutting, also: "trim end delete right" }),
      action(msg("Remove transitions"), onLayer(orSay(() => removeTransitions(world, getSelection(world)))), { place: t("Transitions"), also: "delete none" }),
      ...ALIGNMENT_ACTIONS.map((item) => action(item.label, onLayer(orSay(() => runAlignment(world, item.id), item.id.startsWith("distribute") ? msg("Select three or more layers.") : undefined)), { place: t("Alignment"), also: "center middle position" })),
      ...(joined && cuts > 0 ? [action(msg("Add {name} to every cut"), () => applyTransitionEverywhere(world, pickedTransition()), { label: t("Add {name} to every cut", { name: t(joined.label) }), place: t("Transitions"), also: "all everywhere" })] : []),
      ...(sounds
        ? [
            action(muted ? msg("Unmute") : msg("Mute"), onPicked((entities) => { for (const entity of entities) editor.editProperty(entity, "muted", !muted); }), { id: "mute", place: t("Layer"), also: "silence sound off on audio volume" }),
            action(layer.has(Soloed) ? msg("Unsolo") : msg("Solo"), solo, { id: "solo", place: t("Layer"), also: "only this sound listen alone audio" }),
          ]
        : []),
      action(msg("Rename layer"), rename, { place: t("Layer"), also: "name title clip label" }),
      action(msg("Flip Horizontal"), flip("x"), { place: t("Transform"), also: "mirror reverse" }),
      action(msg("Flip Vertical"), flip("y"), { place: t("Transform"), also: "mirror upside down" }),
      action(msg("Rotate 90"), rotate, { place: t("Transform"), also: "turn sideways degrees rotation" }),
      ...([["left", msg("Left edges in line")], ["center", msg("Centers in line")], ["right", msg("Right edges in line")]] as const).map(([edge, name]) =>
        action(name, onLayer(orSay(() => stackSelection(world, edge), msg("Select two or more layers."))), { place: t("Stack under each other"), also: "align arrange column" }),
      ),
      ...(layout.hiddenSections().includes("timeline") ? [] : [action(msg("Collapse timeline"), layout.toggleTimeline, { label: timelineAway ? t("Show timeline") : t("Collapse timeline"), place: cutting, also: "toggle minimize minimise fold close hide expand open show" })]),
      ...PANELS.map((panel) => {
        const away = !layout.uiVisible() || layout.hiddenSections().includes(panel.id);
        const section = t(panel.name);
        return action(panel.name, () => (away ? showPanel(panel.id) : layout.hideSection(panel.id)), { id: `toggle-${panel.id}`, label: away ? t("Show {section}", { section }) : t("Hide {section}", { section }), place: views, also: `toggle show hide close open ${panel.also}` });
      }),
      action(msg("Zoom in"), inScene(() => timeline.zoomBy(ZOOM_STEP)), { id: "timeline-zoom-in", place: cutting, also: "timeline bigger closer scale" }),
      action(msg("Zoom out"), inScene(() => timeline.zoomBy(-ZOOM_STEP)), { id: "timeline-zoom-out", place: cutting, also: "timeline smaller scale" }),
      action(msg("Zoom to 50%"), () => zoomTo(world, 0.5), { place: t("Preview"), also: "canvas scale smaller" }),
      action(msg("Zoom to 200%"), () => zoomTo(world, 2), { place: t("Preview"), also: "canvas scale bigger" }),
      action(msg("Show the whole video"), inScene(timeline.fit), { place: cutting, also: "fit zoom out timeline" }),
      action(msg("Adjust framing"), inScene(() => { showPanel("inspector"); openStreamLayout(world); }), { place: t("Layouts"), also: "layout arrange find detect facecam camera gameplay crop split screen vertical corner rounding" }),
      action(msg("Fit frame to video"), fitScene, { place: t("Frame size"), also: "aspect ratio black bars crop match resize" }),
      ...(active && frame && frame.width !== frame.height
        ? [action(frame.width > frame.height ? msg("Switch to vertical") : msg("Switch to horizontal"), () => applyScenePreset(world, { label: "", width: frame.height, height: frame.width }), { id: "orientation", place: t("Frame size"), also: "portrait landscape rotate frame aspect ratio vertical horizontal" })]
        : []),
      action(msg("Import from computer..."), () => void project.handleImportFromComputer(), { place: file, shortcut: formatKeys(["i", "mod"]), also: "upload add video picture music file" }),
      action(msg("Export current frame as image"), () => void exportCurrentFrame(), { place: file, shortcut: formatKeys(["e", "mod", "shift"]), also: "screenshot thumbnail picture still png" }),
      ...(TIMELINE_EXPORT ? [action(msg("Open in Premiere Pro or Resolve"), () => {
        const active = scene();
        if (active) void exportTimeline(active);
        else toast(t("Add a video first"));
      }, { place: t("Export"), also: "davinci xml timeline export adobe" })] : []),
      action(msg("Download all assets..."), () => void files.handleDownloadAll(), { place: file, also: "save files media" }),
      action(msg("Remove unused media..."), () => void files.handleRemoveUnused(), { place: file, also: "clean up delete files" }),
      action(msg("From library"), inFiles("library"), { place: t("Import"), also: "add media dashboard uploads files" }),
      ...(driveAvailable() ? [action(msg("Import from Google Drive"), inFiles("drive"), { place: t("Import"), also: "add media upload files" })] : []),
      action(msg("Create folder"), inFiles("folder"), { place: t("Files"), shortcut: formatKeys(["n", "mod", "shift"]), also: "new organize media" }),
      action(msg("Search your media"), inFiles("search"), { place: t("Files"), also: "filter find assets videos pictures sounds" }),
      ...scenes().map((item) => action(clipName(world, item), () => void exportScene(item, getDefaultExportTemplate()), { id: `export-scene/${item.id()}`, label: clipName(world, item), place: t("Export specific scene"), also: "export one scene download" })),
      action(msg("Rename project"), () => {
        if (!layout.uiVisible()) layout.toggleUI();
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>("[data-project-name]")?.focus());
      }, { place: file, also: "name title video" }),
      action(msg("Move to Trash"), () => void project.handleDeleteProject(), { place: file, also: "delete project remove" }),
      action(msg("New project"), () => void project.handleNewProject(), { place: file }),
      action(msg("Duplicate project"), () => void project.handleDuplicateProject(), { place: file, also: "copy" }),
      action(msg("Auto-edit"), short.make, { place: file, also: "make short automatic finished vertical layout captions killfeed cuts one click tiktok reels" }),
      ...(short.made() ? [action(msg("Undo auto-edit"), short.undo, { place: file, also: "original clip back restore" })] : []),
      ...(templatesOn ? [action(msg("Save as template"), inScene(() => saveAsTemplate(world)), { place: file, also: "look style preset reuse layout captions hook" })] : []),
      action(msg("Go to dashboard"), () => navigate(appRoute("projects")), { place: file, shortcut: formatKeys(["d", "mod", "shift"]), also: "exit leave close back home projects" }),
      action(msg("Hide panels"), layout.toggleUI, { label: layout.uiVisible() ? t("Hide panels") : t("Show panels"), place: views, also: "toggle ui full screen focus show" }),
      action(msg("Customize layout"), () => layout.setCustomizing(true), { place: views, also: "move panels resize arrange workspace" }),
      ...LAYOUT_PRESET_IDS.map((id) => action(PRESET_LABELS[id], refit(() => layout.applyPreset(id)), { place: views, also: "panels workspace preset" })),
      ...layout.savedLayouts().map((saved) => action(saved.name, refit(() => layout.applySavedLayout(saved)), { id: `layout/${saved.id}`, label: saved.name, place: views })),
      action(msg("Save current layout…"), askToSaveLayout, { place: views, also: "panels workspace" }),
      action(msg("Reset layout"), resetLayout, { place: views, also: "panels default workspace" }),
      action(msg("Reset timeline"), layout.resetTimeline, { place: views, also: "default height size" }),
      action(msg("Keybinds"), openKeybinds, { place: help, also: "keyboard shortcuts hotkeys keys" }),
      action(msg("Assistant"), () => {
        if (!layout.uiVisible()) layout.toggleUI();
        setEditorChatOpen(true);
      }, { place: help, also: "ask ai chat agent" }),
      action(msg("New chat"), () => {
        if (!layout.uiVisible()) layout.toggleUI();
        newEditorChat();
        setEditorChatOpen(true);
      }, { place: t("Assistant"), also: "ask ai start over conversation" }),
      action(msg("Take the tour"), startEditorTour, { place: help, also: "tutorial learn how guide" }),
      action(msg("Contact support"), () => void window.open(HELP_URL, "_blank", "noopener"), { place: help, also: "discord community problem bug question" }),
      action(msg("Discord community"), () => void window.open(HELP_URL, "_blank", "noopener"), { place: help, also: "chat server join" }),
      ...(inGuestMode() ? [] : [action(msg("Copy user id"), () => void copyUserId(), { place: help, also: "account support" })]),
      ...(downloadsMarked() ? [action(msg("Remove watermark"), offerCleanExports, { place: t("Export"), also: "logo plan.video mark clean upgrade" })] : []),
      action(msg("Fullscreen"), toggleFullscreen, { label: document.fullscreenElement ? t("Exit Fullscreen") : t("Fullscreen"), place: views, shortcut: "F11", also: "full screen whole window" }),
      action(msg("Reload"), () => window.location.reload(), { place: help, also: "refresh restart page" }),
    ];
  };

  const panels = (): SearchEntry[] => [
    ...EDITOR_MODES.flatMap((mode) =>
      TOOL_TABS[mode.id].map((tab) => entry("panel", { id: tab.id, name: tab.label, place: t(mode.label), also: TAB_WORDS[tab.id], run: () => openTab(tab.id) })),
    ),
    ...LIBRARY_PLACES.filter((place) => place.id !== "emotes" || twitchAvailable()).map((place) => entry("panel", { ...place, place: t("Library"), run: () => openPlace(place.id) })),
    entry("panel", { id: "assets", name: msg("Files"), place: t("Media"), also: TAB_WORDS.assets, run: () => { showPanel("inspector"); openTab("assets"); } }),
    entry("panel", { id: "properties", name: msg("Properties"), also: "inspector settings details layer", run: () => { showPanel("inspector"); showDetails("properties"); } }),
    entry("panel", { id: "timeline", name: msg("Timeline"), also: "tracks layers", run: () => { showPanel("timeline"); layout.setTimelineMinimized(false); } }),
  ];

  const preferences = (): SearchEntry[] => {
    const choice = (id: string, group: string, name: string, also: string, current: boolean, run: () => void) =>
      ({ ...entry("preference", { id, name, label: `${t(group)}: ${t(name)}`, also: `${english(group)} ${also}`, current, run }), folded: searchable(t(name)).folded });
    const playback = () => scene()?.get(Playback);
    const rows = layers();
    const mixer = !layout.hiddenSections().includes("mixer");
    return [
      choice("theme-dark", msg("Theme"), msg("Dark"), "black night mode appearance colors", dashboardTheme() === "dark", () => setDashboardTheme("dark")),
      choice("theme-light", msg("Theme"), msg("Light"), "white day mode appearance colors", dashboardTheme() === "light", () => setDashboardTheme("light")),
      entry("preference", { id: "snap", name: msg("Snap"), place: t("Timeline"), also: "snapping magnet stick", on: snapping(), run: () => setSnapping(!snapping()) }),
      entry("preference", { id: "close-gaps", name: msg("Close gaps"), place: t("Timeline"), also: "ripple delete magnetic magnet hole slide clips together", on: closesGaps(), run: () => setClosesGaps(!closesGaps()) }),
      entry("preference", { id: "loop", name: msg("Loop playback"), place: t("Playback"), also: "repeat again", on: !!playback()?.loop, run: inScene(() => scene()?.set(Playback, { loop: !playback()?.loop })) }),
      entry("preference", { id: "safe-zone", name: msg("Safe zone"), place: t("Preview"), also: "margins guides buttons covered ui area", on: preview.safeZone.on, run: inScene(preview.safeZone.toggle) }),
      entry("preference", { id: "scroll-feed", name: msg("Scroll the feed"), place: t("Preview"), also: "swipe watch shorts tiktok reels iphone simulate", on: preview.feed?.on, run: inScene(() => preview.feed?.toggle()) }),
      entry("preference", { id: "simple-clips", name: msg("Hide pictures and waveforms"), place: t("Timeline"), also: "thumbnails plain simple clips", on: simpleClips(), run: () => setSimpleClips(!simpleClips()) }),
      ...(hasSeveralScenes(world) ? [entry("preference", { id: "scene-names", name: msg("Always show scene names"), place: t("View"), on: alwaysShowNames(), run: () => setAlwaysShowNames(world, !alwaysShowNames()) })] : []),
      entry("preference", { id: "mixer", name: msg("Audio mixer"), place: t("Layout"), also: "audio section soundboard volume meters levels show hide", on: mixer, run: () => (mixer ? layout.hideSection("mixer") : showPanel("mixer")) }),
      ...PREVIEW_QUALITIES.map((option) => choice(`quality-${option.value}`, msg("Preview quality"), option.label, "slow lag laggy performance resolution smooth blurry", quality() === option.value, () => setPreviewQuality(world, option.value))),
      ...TIME_FORMAT_OPTIONS.map((option) => choice(`time-${option.value}`, msg("Time format"), option.label, "timecode clock seconds frames", timeFormat() === option.value, () => setTimeFormat(option.value))),
      ...HEIGHT_PRESETS.map((option) =>
        choice(`height-${option.height}`, msg("Layer height"), option.label, "track size taller bigger smaller timeline rows", rows.length > 0 && rows.every((row) => getClipHeight(row) === option.height), () => {
          if (rows.length === 0) toast(t("No layer has this yet"), { description: t("Add a clip first.") });
          for (const row of rows) editor.editProperty(row, "clipHeight", option.height);
        }),
      ),
      ...KEYMAPS.map((keymap) => choice(`keymap-${keymap.id}`, msg("Same keys as"), keymap.name, "keyboard shortcuts keybinds hotkeys keymap", keymapId() === keymap.id, () => setKeymap(keymap.id))),
    ];
  };

  const previews = (): SearchEntry[] =>
    NETWORK_PREVIEWS.map((item) => entry("preview", {
      id: item.id,
      name: previewName(item),
      also: `preview see how it looks phone feed ${item.network}`,
      current: preview.value === item.id,
      run: inScene(() => preview.onChange(preview.value === item.id ? null : item)),
    }));

  const captionStyle = (id: string, name: string, template: CaptionTemplate, also: string, pick?: string) =>
    entry("caption", { id, name, label: name, also: `caption subtitles style ${also}`, run: () => {
      wearCaptions(template, pick);
      openTab("caption-styles");
      requestAnimationFrame(() => pointOutTile(sidebar(), name));
      if (!captions()) toast(t("Your captions will look like this"), { description: t("Caption the video first.") });
    } });

  const styles = (): SearchEntry[] => {
    return [
      ...EFFECT_GROUPS.flatMap((group) =>
        group.effects.map((effect) => entry("effect", { id: effect.id, name: effect.label, also: `effect ${t(effect.summary)} ${effect.summary}`, place: t(group.label), run: () => void pickEffect(world, effect) })),
      ),
      ...HOOK_CAMERAS.map((camera) => entry("hook", { id: camera.id, name: camera.label, also: "hook camera zoom intro opening start opener", run: () => { openTab("hook"); putHookCamera(camera); } })),
      ...TRANSITION_GROUPS.flatMap((group) =>
        group.options.map((option) => entry("transition", { id: option.name, name: option.label, also: "transition between clips", place: t(group.label), run: () => putTransition(world, getSelection(world), option) })),
      ),
      ...ANIMATION_GROUPS.filter((group) => group.kind !== "audio").flatMap((group) =>
        group.options.map((option) => entry("animation", {
          id: option.name,
          name: option.label,
          also: "animation animate in entrance",
          place: t(group.label),
          run: () => {
            const target = putAnimation(world, layers().filter(underPlayhead), option.name, group.kind === "text");
            if (!target) return;
            showPanel("inspector");
            requestAnimationFrame(() => showSetting("Animations"));
          },
        })),
      ),
      ...LOOK_OPTIONS.map((look) => entry("look", {
        id: look.id,
        name: look.label,
        also: "look color grade filter lut colour",
        place: t("Color"),
        run: () => {
          if (!wearLook(world, layers().filter(underPlayhead), look.id)) return;
          openGradeTab("Looks");
          openTab("color");
        },
      })),
      ...myTextStyles().map((row) => captionStyle(OWN_PICK + row.id, ownStyleName(row), ownCaptionTemplate(row), "my own custom", OWN_PICK + row.id)),
      ...CAPTION_TEMPLATES.map((template) => captionStyle(`${template.look ?? ""}/${template.preset}/${template.colors ?? ""}`, captionStyleName(template), template, `${template.look ?? ""} ${template.preset}`)),
      ...textStyles("all").map((style) => entry("text", { id: style.id, name: style.name, label: style.name, also: "text style title font", run: () => void addText(() => addTextStyle(world, style)) })),
      ...STREAM_LAYOUTS.map((item) => entry("layout", { id: item.id, name: item.label, also: "layout stream facecam gameplay webcam crop template", run: inScene(() => { showPanel("inspector"); openStreamLayout(world, item.id); }) })),
      ...(templatesOn ? myProjectTemplates() : []).map((template) => entry("template", { id: template.id, name: template.name, label: template.name, also: "template saved look", run: () => void applyTemplate(template) })),
      ...PRESET_CATEGORIES.flatMap((category) =>
        category.items.map((size) => entry("size", { id: size.label, name: size.label, also: `size aspect ratio resize canvas format vertical horizontal ${size.width}x${size.height}`, place: `${size.width} × ${size.height}`, run: () => applyScenePreset(world, size) })),
      ),
    ];
  };

  const libraryItems = (): SearchEntry[] => [
    ...EXTENSIONS.filter((extension) => !extension.unlisted).map((extension) => entry("overlay", {
      id: extension.id,
      name: extension.name,
      label: extension.tag && !isChat(extension) ? `${t(extension.name)} · ${extension.tag}` : t(extension.name),
      also: `${extension.tag ?? ""} ${t(extension.summary)} overlay${isChat(extension) ? " fake chats message comments tweet reply generator" : ""}`,
      run: () => {
        openPlace(isChat(extension) ? libraryPlace() : "killfeeds");
        setOpenExtension(extension.id);
      },
    })),
    ...SOUND_FX.map((sound) => entry("sound", { id: sound.id, name: sound.label, also: "sound effect sfx noise audio", run: () => void addSound(sound) })),
    ...PICTURE_SHELVES.flatMap((shelf) =>
      shelf.pictures.map((picture) => {
        const emoji = shelf.id === "reactions";
        const name = picture.words ?? picture.name;
        return entry(emoji ? "emoji" : "character", { id: picture.id, name, label: name, also: emoji ? "emoji" : `${shelf.label} ${typedName(picture)}`, place: emoji ? undefined : shelf.label, picture: picture.thumb ?? picture.url, run: () => void addPicture({ picture }) });
      }),
    ),
  ];

  /** Only when there are several to tell apart. */
  const scenes = (): Entity[] => {
    const root = world.get(Root);
    const all = root ? getEntityChildren(world, root).filter(isScene) : [];
    return all.length > 1 ? all : [];
  };

  const inVideo = (): SearchEntry[] => {
    return [
      ...scenes().map((item) => entry("scene", {
        id: String(item.id()),
        name: clipName(world, item),
        label: clipName(world, item),
        also: "scene",
        run: () => {
          editor.clearSelection();
          editor.activate(item);
        },
      })),
      ...layers().map((item) => {
        const name = clipName(world, item);
        return entry("layer", {
          id: String(item.id()),
          name,
          label: name,
          also: `layer ${getClipAsset(world, item)?.type ?? classifyNode(item)}`,
          run: () => {
            if (!item.isAlive()) return;
            closeStreamLayout();
            goTo(item);
            showPanel("inspector");
            showDetails("properties");
          },
        });
      }),
      ...(library()?.list() ?? []).filter((asset) => asset.type !== "TRANSCRIPT").map((asset) => entry("file", {
        id: asset.id,
        name: assetName(asset),
        label: assetName(asset),
        also: `file ${asset.type}`,
        run: () => {
          editor.clearSelection();
          openTab("assets");
          showPanel("inspector");
          assets.select(asset);
        },
      })),
    ];
  };

  const said = (entity: Entity, line: TranscriptRow): SearchEntry => {
    const seconds = Math.floor(line.start);
    return entry("said", {
      id: String(line.first),
      name: line.text,
      label: line.text,
      place: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
      run: () => {
        if (!entity.isAlive()) return;
        openTab("captions");
        openTranscriptLine(world, entity, line);
      },
    });
  };

  return {
    captions,
    /** As things are now: call it when the search opens. */
    build: (): SearchEntry[] => [...settings(), ...actions(), ...panels(), ...preferences(), ...previews(), ...styles(), ...libraryItems(), ...inVideo()],
    said,
  };
}

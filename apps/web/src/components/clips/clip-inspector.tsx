/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import AudioLines from "lucide-solid/icons/audio-lines";
import CaseSensitive from "lucide-solid/icons/case-sensitive";
import ClosedCaption from "lucide-solid/icons/closed-caption";
import FishingHook from "lucide-solid/icons/fishing-hook";
import ImageIcon from "lucide-solid/icons/image";
import Palette from "lucide-solid/icons/palette";
import Sparkles from "lucide-solid/icons/sparkles";
import Sticker from "lucide-solid/icons/sticker";
import { For, Index, Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";
import { unwrap } from "solid-js/store";
import { toast } from "somoto";

import { getTextLook, type TextLook } from "@plan.video/runtime";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, Segmented, SwitchRow } from "@/components/publish/controls";
import { SliderRow } from "@/components/ui/slider-row";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  CAPTION_COLORS,
  GAME_LINES,
  LINE_PLACES,
  LINE_WIDTH,
  linesOn,
  HOOK_MOTIONS,
  OWN_CAPTIONS,
  captionLines,
  captionStyleOf,
  captioned,
  clipVoices,
  clock,
  hookLookKey,
  hookLookOf,
  hookMotionOf,
  hookVolumeOf,
  hookYOf,
  LINE_PICTURES,
  lineImages,
  postHook,
  setLinePictures,
  type CaptionLine,
  type ClipCaptionStyle,
  type ClipEdit,
  type ClipWord,
  type ClipImage,
  type ClipLines,
} from "@/lib/clip-studio";
import { learnCaptionWord } from "@/lib/caption-words";
import { applyStylePicks, ownPickOf, rememberStyle, type ClipLook } from "@/lib/clip-templates";
import { toClipTime, withCuts, wordsCut } from "@/lib/clip-cuts";
import { needsVideo } from "@/lib/clip-uploads";
import { cx } from "@/lib/cva";
import { voiceTrack } from "@/lib/track-words";
import { msg, t } from "@/lib/i18n";
import { hideSwears } from "@/lib/swear-words";
import { HOOK_Y, captionsPlace, hookPlace, postLayout } from "@/lib/post-builder";
import { rangeAfterTyping } from "@/lib/typed-range";
import { GAMES, GAME_LAYOUTS, LAYOUT_HEIGHT, LAYOUT_WIDTH, STREAM_LAYOUTS, drawLayout, feedArea, findStreamLayout, gameOf, getStreamLayout, layoutLines, thumbnailSlots, type CropId, type LinePlaces, type StreamLayout } from "@/lib/stream-layouts";

import { drawLines, styleLook } from "./clip-canvas";
import { FontField } from "./font-select";
import { HookImageField, PicturePicker, Thumb, type Picked } from "./clip-images";
import { AutoValue, LineColors, Section, Tile, useStill } from "./inspector-parts";
import { PictureStyleEditor, editingPicture, setEditingPicture } from "./picture-style";
import { AudioTab } from "./clip-audio-tab";
import { CaptionVoiceButton, CaptionVoiceField, HookVoiceButton, HookVoiceField, SpokenBox, spokenTextarea } from "./clip-voiceover";
import { VisualEffectsTab } from "./clip-visual-effects-tab";
import { ColorSection } from "./clip-color";
import { ExtensionsTab } from "./clip-extensions";
import { PicturesTab } from "./clip-pictures-tab";
import { TextEditor, TextsSection, editingText, setEditingText } from "./clip-text-tab";
import { findClipKills, killsProgress } from "./clip-killfeed-tab";
import { templateForNewClips } from "./clip-templates";
import { CropEditor } from "./crop-editor";
import { StyleGrid } from "./style-grid";

import type { TranscriptWord } from "@plan.video/assets";
import type { StreamVideo } from "@/lib/stream-clips";

export type InspectorTab = "layout" | "captions" | "hook" | "text" | "media" | "effects" | "color" | "audio" | "extras";

type TabIcon = (props: { class?: string }) => JSX.Element;

const TABS: { id: InspectorTab; label: string; icon: TabIcon }[] = [
  { id: "layout", label: msg({ message: "Layout", context: "short tab name" }), icon: StackedFrameIcon },
  { id: "captions", label: msg({ message: "Captions", context: "short tab name" }), icon: ClosedCaption },
  { id: "hook", label: msg("Hook"), icon: FishingHook },
  { id: "text", label: msg("Text"), icon: CaseSensitive },
  { id: "media", label: msg("Media"), icon: ImageIcon },
  { id: "effects", label: msg("Effects"), icon: Sparkles },
  { id: "color", label: msg("Color"), icon: Palette },
  { id: "audio", label: msg("Audio"), icon: AudioLines },
  { id: "extras", label: msg("Extras"), icon: Sticker },
];

/** A tall clip split in two: the cam stacked over the game. */
function StackedFrameIcon(props: { class?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={props.class} aria-hidden="true">
      <rect x="5" y="2" width="14" height="20" rx="2" />
      <path d="M5 10h14" />
    </svg>
  );
}

type InspectorProps = {
  video: StreamVideo;
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  everyClip(look: ClipLook): void;
  source: HTMLVideoElement | null;
  /** The playhead, in broadcast seconds. */
  at: number;
  onSeek(at: number): void;
  /** Words are being heard for the captions. */
  captioning: boolean;
  onCaption(): void;
  /** The clip file's audio tracks, by the names they were recorded under. */
  audioTracks: (string | null)[];
  /** Those the captions hear. */
  audioTracksOn: number[];
  /** Turns one on, hearing it if it wasn't before, or off. */
  onAudioTrack(track: number): void;
  /** The facecam is being looked for. */
  finding: boolean;
  onFindFacecam(): void;
  /** Opens the big view of every crop. */
  onCrops(): void;
  /** The preview is playing; a recording plays it along. */
  playing: boolean;
  onPlay(play: boolean): void;
};

const [tab, setTab] = createSignal<InspectorTab>("layout");

/** Opens a tab from outside the inspector, as a click on the preview does. */
export const showInspectorTab = setTab;

const CAPTION_DRAG_KEY = "plan.video.clips.caption-drag";
/** What dragging a caption in the preview moves: all of them, or just the one shown. Remembered on this device. */
const [captionDrag, setCaptionDragSignal] = createSignal<"all" | "one">(
  (() => {
    try {
      return localStorage.getItem(CAPTION_DRAG_KEY) === "one" ? "one" : "all";
    } catch {
      return "all";
    }
  })(),
);
export { captionDrag };
const setCaptionDrag = (value: "all" | "one") => {
  setCaptionDragSignal(value);
  try {
    localStorage.setItem(CAPTION_DRAG_KEY, value);
  } catch {
    // Kept for this visit only.
  }
};
export const inspectorTab = tab;

export function ClipInspector(props: InspectorProps) {
  const picture = createMemo(() => {
    const id = editingPicture();
    return id ? props.clip.images?.find((image) => image.id === id && image.on === "captions") : undefined;
  });
  const text = () => props.clip.texts?.find((entry) => entry.id === editingText());
  const leave = () => {
    setEditingPicture(null);
    setEditingText(null);
  };
  createEffect(on(tab, leave, { defer: true }));
  onCleanup(leave);
  let body!: HTMLDivElement;
  // Stacked under the preview, a new tab is brought up to just below the tabs, or only its first line would show.
  createEffect(on(tab, () => matchMedia("(max-width: 1023px)").matches && queueMicrotask(() => body.scrollIntoView({ block: "start" })), { defer: true }));
  return (
    <div class="flex min-h-0 flex-1 flex-col lg:flex-row">
      {/* A rail down the right edge on wide screens, so the tab's own controls get the full height. */}
      <div
        class="grid shrink-0 auto-cols-[minmax(64px,1fr)] grid-flow-col gap-1 overflow-x-auto px-2 pt-2 pb-1 max-lg:sticky max-lg:top-(--clip-stage) max-lg:z-10 max-lg:border-b max-lg:border-(--plane-border-subtle) max-lg:bg-(--plane-surface-1) lg:order-last lg:flex lg:w-[76px] lg:flex-col lg:overflow-y-auto lg:border-l lg:border-(--plane-border-subtle) lg:p-1.5"
        role="tablist"
        aria-label={t("Edit")}
      >
        <For each={TABS}>{(entry) => <InspectorTabButton id={entry.id} label={t(entry.label)} icon={entry.icon} />}</For>
      </div>
      <div ref={body} class="isolate flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 pb-20 max-lg:min-h-[calc(100svh-var(--clip-stage)-80px)]">
        <Switch>
          <Match when={tab() === "layout"}>
            <LayoutTab {...props} />
          </Match>
          <Match when={tab() === "captions" && picture()}>
            {(image) => <PictureStyleEditor clip={props.clip} image={image()} source={props.source} game={props.video.game} update={props.update} />}
          </Match>
          <Match when={tab() === "captions"}>
            <CaptionsTab {...props} />
          </Match>
          <Match when={tab() === "hook"}>
            <HookTab {...props} />
          </Match>
          <Match when={tab() === "text" && text()}>{(shown) => <TextEditor {...props} text={shown()} />}</Match>
          <Match when={tab() === "text"}>
            <TextsSection {...props} />
          </Match>
          <Match when={tab() === "media"}>
            <PicturesTab {...props} />
          </Match>
          <Match when={tab() === "effects"}>
            <VisualEffectsTab clip={props.clip} update={props.update} at={props.at} onSeek={props.onSeek} source={props.source} />
          </Match>
          <Match when={tab() === "color"}>
            <ColorSection clip={props.clip} update={props.update} source={props.source} />
          </Match>
          <Match when={tab() === "audio"}>
            <AudioTab clip={props.clip} update={props.update} audioTracks={props.audioTracks} at={props.at} onSeek={props.onSeek} playing={props.playing} onPlay={props.onPlay} />
          </Match>
          <Match when={tab() === "extras"}>
            <ExtensionsTab {...props} />
          </Match>
        </Switch>
      </div>
    </div>
  );
}

function InspectorTabButton(props: { id: InspectorTab; label: string; icon: TabIcon }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={tab() === props.id}
      class="flex flex-col items-center gap-1.5 rounded-lg px-1 pt-2.5 pb-2 transition-colors focus-ring"
      classList={{
        "bg-secondary text-foreground": tab() === props.id,
        "text-muted-foreground hover:bg-accent hover:text-foreground": tab() !== props.id,
      }}
      onClick={() => setTab(props.id)}
    >
      <props.icon class="size-5 shrink-0" />
      {/* Only labels with no spaces to break at, like Japanese, wrap: hyphenated words such as "Sous-titres" stay whole. */}
      <span class="text-center text-[11.5px] leading-tight font-medium">{props.label.replaceAll("-", "\u2011")}</span>
    </button>
  );
}

/** How strongly each box shows in the drawings: the cams stand out, the gameplay sits back. */
const THUMB_SHADES: Record<CropId, number> = { facecam: 0.62, facecam2: 0.42, gameplay: 0.13, ui: 0.36, hud: 0.36 };

/** A small 9:16 drawing of a layout's boxes, in one colour: the text's, or the brand's when `active`. */
export function LayoutThumb(props: { id: string; class?: string; active?: boolean }) {
  const slots = () => thumbnailSlots(getStreamLayout(props.id));
  /** Three kills in a killfeed band. */
  const kills = () => {
    const area = feedArea(slots());
    return area ? [0, 1, 2].map((row) => ({ x: area.x + area.width * 0.15, y: area.y + 30 + row * 100, width: area.width * 0.7, height: 76 })) : [];
  };
  return (
    <svg
      viewBox={`0 0 ${LAYOUT_WIDTH} ${LAYOUT_HEIGHT}`}
      class={cx("aspect-[9/16] overflow-hidden rounded-[5px] bg-(--plane-layer-1)", props.active ? "text-primary" : "text-foreground", props.class ?? "w-10")}
      aria-hidden="true"
    >
      <For each={slots()}>
        {(slot) => (
          <rect
            x={slot.box.x}
            y={slot.box.y}
            width={slot.box.width}
            height={slot.box.height}
            rx={slot.radius ?? 0}
            fill="currentColor"
            fill-opacity={slot.blur ? 0.05 : THUMB_SHADES[slot.crop]}
            style={{ stroke: slot.blur ? "none" : "var(--plane-layer-1)" }}
            stroke-width={36}
          />
        )}
      </For>
      <For each={kills()}>{(kill) => <rect {...kill} rx={kill.height / 4} fill="currentColor" fill-opacity={THUMB_SHADES.hud} />}</For>
    </svg>
  );
}

function LayoutTile(props: { layout: StreamLayout; active: boolean; onPick(): void }) {
  return (
    <button type="button" aria-pressed={props.active} class="group flex min-w-0 flex-col items-center gap-1.5 rounded-lg py-1.5 text-xxs outline-none focus-ring" onClick={props.onPick}>
      <span class="rounded-[7px] p-0.5 ring-1 transition-colors" classList={{ "ring-primary ring-2": props.active, "ring-transparent group-hover:ring-(--plane-border-subtle)": !props.active }}>
        <LayoutThumb id={props.layout.id} active={props.active} />
      </span>
      <span class={cx("w-full truncate px-0.5 text-center", props.active ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")}>{t(props.layout.label)}</span>
    </button>
  );
}

const LINES_TILE = { width: 72, height: 128 };

/** The clip's own frame in its layout, with the lines one `places` choice draws. */
function LinesTile(props: { clip: ClipEdit; frame: HTMLImageElement | null; source: { width: number; height: number }; lines: ClipLines; places: LinePlaces; label: string; active: boolean; onPick(): void }) {
  let canvas!: HTMLCanvasElement;
  createEffect(() => {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = LINES_TILE.width * ratio;
    canvas.height = LINES_TILE.height * ratio;
    const ctx = canvas.getContext("2d")!;
    const scale = canvas.width / LAYOUT_WIDTH;
    const { slots, crops } = postLayout(props.clip.layout, props.source, props.clip.crops, props.clip.picture, props.clip.camSpots);
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (props.frame) drawLayout(ctx, props.frame, slots, crops, props.source, scale);
    else {
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      for (const slot of slots) ctx.fillRect(slot.box.x * scale, slot.box.y * scale, slot.box.width * scale, slot.box.height * scale);
    }
    // True widths vanish at this size: about 1.5 to 7 px across the slider's range.
    drawLines(ctx, slots, { ...props.lines, width: 20 + props.lines.width * 3, places: props.places }, scale);
  });
  return (
    <button type="button" role="radio" aria-checked={props.active} class="group flex min-w-0 flex-col items-center gap-1.5 rounded-lg text-xxs outline-none focus-ring" onClick={props.onPick}>
      <span class="rounded-[9px] p-0.5 ring-1 transition-colors" classList={{ "ring-2 ring-primary": props.active, "ring-transparent group-hover:ring-(--plane-border-strong)": !props.active }}>
        <canvas ref={canvas} class="block rounded-md" style={{ width: `${LINES_TILE.width}px`, height: `${LINES_TILE.height}px` }} aria-hidden="true" />
      </span>
      <span class={cx("w-full truncate text-center", props.active ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")}>{props.label}</span>
    </button>
  );
}

function LinesSection(props: InspectorProps) {
  const lines = () => props.clip.lines ?? GAME_LINES;
  const on = () => linesOn(props.clip.lines);
  const set = (change: Partial<ClipLines>) =>
    props.update((clip) => {
      clip.lines = { ...GAME_LINES, ...clip.lines, ...change };
    });
  const source = () => ({ width: props.source?.videoWidth || 1920, height: props.source?.videoHeight || 1080 });
  const kinds = createMemo(() => {
    const all = layoutLines(postLayout(props.clip.layout, source(), props.clip.crops, props.clip.picture, props.clip.camSpots).slots, 1);
    return { between: all.some((line) => !line.outline), around: all.some((line) => line.outline) };
  });
  const places = () => lines().places ?? "both";
  /** Only worth asking when the layout has both kinds, or the saved choice draws nothing on it. */
  const askPlaces = () => (kinds().between && kinds().around) || (places() !== "both" && !kinds()[places() as "between" | "around"]);
  const still = useStill(() => props.source);
  const [frame, setFrame] = createSignal<HTMLImageElement | null>(null);
  createEffect(() => {
    const url = still();
    if (!url) return setFrame(null);
    const image = new Image();
    image.onload = () => setFrame(image);
    image.src = url;
  });
  const value = (text: string) => <span class="text-xs tabular-nums text-foreground">{text}</span>;
  return (
    <Show when={kinds().between || kinds().around}>
      <section class="flex flex-col gap-4 border-t border-(--plane-border-subtle) pt-4">
        <SwitchRow label={t("Lines")} checked={on()} onChange={(checked) => set({ on: checked, width: Math.max(LINE_WIDTH.least, lines().width) })} />
        <Show when={on()}>
          <Show when={askPlaces()}>
            <FieldGroup label={t("Show")}>
              <div role="radiogroup" aria-label={t("Show")} class="grid grid-cols-3 pt-1">
                <For each={LINE_PLACES}>
                  {(entry) => (
                    <LinesTile
                      clip={props.clip}
                      frame={frame()}
                      source={source()}
                      lines={lines()}
                      places={entry.id}
                      label={t(entry.label)}
                      active={places() === entry.id}
                      onPick={() => set({ places: entry.id })}
                    />
                  )}
                </For>
              </div>
            </FieldGroup>
          </Show>
          <FieldGroup label={t("Color")}>
            <div class="pt-0.5">
              <LineColors value={lines().color} onChange={(color) => set({ color })} />
            </div>
          </FieldGroup>
          <div class="grid grid-cols-2 gap-x-6">
            <SliderRow
              label={t("Thickness")}
              value={lines().width}
              min={LINE_WIDTH.least}
              max={LINE_WIDTH.most}
              values={value(t("{n} px", { n: lines().width }))}
              onChange={(width) => set({ width: Math.round(width) })}
            />
            <SliderRow
              label={t("Opacity")}
              value={Math.round((lines().opacity ?? 1) * 100)}
              min={10}
              max={100}
              values={value(`${Math.round((lines().opacity ?? 1) * 100)}%`)}
              onChange={(percent) => set({ opacity: Math.round(percent) / 100 })}
            />
          </div>
        </Show>
      </section>
    </Show>
  );
}

const CAMS: CropId[] = ["facecam", "facecam2"];
const showsFacecam = (layout: string) => !!findStreamLayout(layout)?.crops.some((crop) => crop.id === "facecam");

/** Puts the facecam on the clip or takes it off, and shows where it sits in the stream so it can be dragged there. */
function FacecamSection(props: InspectorProps & { pick(layout: StreamLayout): void }) {
  const on = () => showsFacecam(props.clip.layout);
  const toggle = (show: boolean) => {
    const game = findStreamLayout(props.clip.layout)?.game;
    const template = templateForNewClips()?.layout;
    const id = show
      ? game
        ? `${game}-stacked`
        : template && showsFacecam(template)
          ? template
          : "split"
      : game
        ? `${game}-game`
        : "fullscreen";
    props.pick(getStreamLayout(id));
  };
  const setCam = (id: CropId, box: { x: number; y: number; width: number; height: number }) =>
    props.update((clip) => {
      clip.crops = { ...clip.crops, [id]: box };
    });
  return (
    <section class="flex flex-col gap-3">
      <SwitchRow label={t("Facecam")} checked={on()} onChange={toggle} />
      <Show when={on()}>
        <CropEditor
          layout={props.clip.layout}
          crops={props.clip.crops}
          picture={props.clip.picture}
          source={props.source}
          only={CAMS}
          onChange={setCam}
          corner={
            <button
              type="button"
              aria-label={t("Larger view")}
              title={t("Larger view")}
              class="grid size-7 place-items-center rounded-md bg-black/60 text-white/90 outline-none press focus-ring hover:bg-black/80 hover:text-white"
              onClick={() => props.onCrops()}
            >
              <Icon name="expand" class="size-4" />
            </button>
          }
        />
        <Button variant="secondary" class="h-8 w-full gap-1.5 text-xs" disabled={props.finding || needsVideo(props.video, props.clip)} onClick={() => props.onFindFacecam()}>
          <Icon name={props.finding ? "spinner-loader" : "scan-face"} class={props.finding ? "size-4 animate-spin" : "size-4"} />
          {props.finding ? t("Looking…") : t("Find facecam")}
        </Button>
      </Show>
    </section>
  );
}

function LayoutTab(props: InspectorProps) {
  const streamGame = () => gameOf(props.video.game);
  const [picked, setPicked] = createSignal<string | undefined>();
  /** The one picked here, else the clip's own game layout's, else the stream's. */
  const game = () => GAMES.find((entry) => entry.id === (picked() ?? findStreamLayout(props.clip.layout)?.game ?? streamGame()?.id)) ?? GAMES[0]!;
  const gameLayouts = () => GAME_LAYOUTS.filter((layout) => layout.game === game().id);

  const pick = (layout: StreamLayout) => {
    props.update((clip) => {
      // A HUD box moved for one game would sit in the wrong place in another's.
      if (findStreamLayout(clip.layout)?.game !== layout.game) delete clip.crops.hud;
      if (layout.killfeed && clip.killfeed?.kills.length) clip.killfeed.on = true;
      clip.layout = layout.id;
    });
    if (layout.killfeed && !props.clip.killfeed?.looked) void findClipKills(props.video, props.clip, props.update);
  };
  const progress = () => (findStreamLayout(props.clip.layout)?.killfeed ? killsProgress(props.clip.id) : null);

  const grid = (layouts: StreamLayout[]) => (
    <div class="grid grid-cols-3 gap-x-1 gap-y-0.5">
      <For each={layouts}>{(layout) => <LayoutTile layout={layout} active={props.clip.layout === layout.id} onPick={() => pick(layout)} />}</For>
    </div>
  );

  const games = (
    <FieldGroup
      label={t("For your game")}
      trailing={
        <DropdownMenu placement="bottom-end">
          <DropdownMenuTrigger class="-my-1 -mr-1.5 flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-foreground outline-none hover:bg-(--plane-layer-1) focus-ring">
            <span class="sr-only">{t("Game")}</span>
            {game().name}
            <Icon name="chevron-down" class="size-3.5 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent class="min-w-44">
              <For each={GAMES}>
                {(entry) => (
                  <DropdownMenuItem tone="neutral" onSelect={() => setPicked(entry.id)}>
                    <span class="flex-1">{entry.name}</span>
                    <Show when={entry.id === game().id}>
                      <Icon name="check" class="size-3.5" />
                    </Show>
                  </DropdownMenuItem>
                )}
              </For>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenu>
      }
    >
      {grid(gameLayouts())}
      <Show when={progress() !== null}>
        <p class="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
          <Icon name="spinner-loader" class="size-4 animate-spin" />
          {t("Reading the video… {percent}%", { percent: Math.round((progress() ?? 0) * 100) })}
        </p>
      </Show>
    </FieldGroup>
  );
  const layouts = <FieldGroup label={t("All layouts")}>{grid(STREAM_LAYOUTS)}</FieldGroup>;

  // The stream's own game first.
  return (
    <>
      <FacecamSection {...props} pick={pick} />
      <Show
        when={streamGame()}
        fallback={
          <>
            {layouts}
            {games}
          </>
        }
      >
        {games}
        {layouts}
      </Show>
      <LinesSection {...props} />
    </>
  );
}

const STYLE_SIZE = 17;

function lookOf(style: ClipCaptionStyle): TextLook | null {
  return (style.look && getTextLook(style.look)) || null;
}

/** The look in CSS, close enough to choose by, at `size` px to the em. */
function tileStyle(look: TextLook | null, size = STYLE_SIZE): JSX.CSSProperties {
  if (!look) return { "font-family": "Montserrat", "font-weight": "500", color: "#FFFFFF", "font-size": `${size * 0.82}px` };
  const stroke = look.strokes?.at(-1);
  const shadow = look.shadows?.[0];
  return {
    "font-family": `"${look.font}"`,
    "font-weight": String(look.weight),
    "font-style": look.italic ? "italic" : "normal",
    "text-transform": look.textCase === "upper" ? "uppercase" : "none",
    color: typeof look.fill === "string" ? look.fill : look.fill.from,
    "font-size": `${size * look.size}px`,
    "letter-spacing": look.letterSpacing ? `${look.letterSpacing}em` : undefined,
    "-webkit-text-stroke": stroke ? `${stroke.width * size}px ${stroke.color}` : undefined,
    "paint-order": "stroke fill",
    "text-shadow": shadow ? `${(shadow.x ?? 0) * size}px ${(shadow.y ?? 0) * size}px ${shadow.blur * size}px rgba(0,0,0,${shadow.opacity ?? 1})` : undefined,
    ...(look.box ? { "background-color": look.box, padding: `${0.16 * size * look.size}px ${0.3 * size * look.size}px`, "border-radius": `${0.22 * size * look.size}px` } : {}),
  };
}

const TILE_SIZE = 12.5;

export function StyleTile(props: { style: ClipCaptionStyle; active: boolean; onPick(): void }) {
  const look = () => lookOf(props.style);
  const accent = () => props.style.colors?.[0] ?? "#FFE14D";
  const words = () => [t("Best"), t("clip")];
  return (
    <Tile label={t(props.style.label)} active={props.active} onPick={props.onPick}>
      <span class="flex max-w-[92%] items-center gap-[0.25em] leading-none whitespace-nowrap" style={tileStyle(look(), TILE_SIZE)}>
        <span>{words()[0]}</span>
        <span
          class="rounded-[3px] px-[0.12em]"
          style={{ ...(props.style.preset === "spotlight" ? { color: accent() } : {}), ...(props.style.preset === "box" ? { "background-color": accent() } : {}) }}
        >
          {words()[1]}
        </span>
      </span>
    </Tile>
  );
}

/** A word's text around its punctuation: ["“", "tens", "!”"]. */
const partsOf = (text: string) => /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(text)!.slice(1) as [string, string, string];

/**
 * New words over the same stretch: same count keeps each one's time, otherwise they share it by length.
 * The line is checked once it's fixed, so none stay unsure; a line is one voice, so all keep its speaker.
 */
function rewords(old: ClipWord[], text: string): ClipWord[] {
  const next = text.trim().split(/\s+/).filter(Boolean);
  if (!next.length) return [];
  if (next.length === old.length) return old.map(({ unsure: _, ...word }, index) => ({ ...word, text: next[index]! }));
  const start = old[0]!.start;
  const end = old[old.length - 1]!.end;
  const { speaker, track } = old[0]!;
  const total = next.reduce((sum, word) => sum + word.length + 1, 0);
  let at = start;
  return next.map((word) => {
    const length = ((word.length + 1) / total) * (end - start);
    const out: ClipWord = { text: word, start: Math.round(at * 1000) / 1000, end: Math.round((at + length * 0.92) * 1000) / 1000, ...(speaker ? { speaker } : {}), ...(track ? { track } : {}) };
    // Keeps the place of the word said around then, if its caption was moved on its own.
    const y = old.findLast((entry) => entry.start <= out.start)?.y;
    if (y !== undefined) out.y = y;
    at += length;
    return out;
  });
}

/** Game sound and teammates are heard as voices of their own; one switched off keeps its words out of the captions. */
function VoicesField(props: InspectorProps) {
  const voices = createMemo(() => clipVoices(props.clip));
  // Heard on several tracks, a voice is named by its track: "Mic · Voice 1".
  const voiceName = (speaker: string, number: number) => {
    const track = props.audioTracksOn.length > 1 ? voiceTrack(speaker) : undefined;
    const name = t("Voice {number}", { number });
    return track === undefined ? name : `${props.audioTracks[track - 1] ?? t("Track {number}", { number: track })} · ${name}`;
  };
  return (
    <Show when={voices().length > 1}>
      <Section title={t("Voices")}>
        <div class="flex flex-col gap-3">
          <For each={voices()}>
            {(voice, index) => (
              <SwitchRow
                label={`${voiceName(voice.speaker, index() + 1)} · ${t("{count, plural, one {# word} other {# words}}", { count: voice.words })}`}
                description={`“${voice.opening}${voice.words > 8 ? "…" : ""}”`}
                checked={!voice.off}
                onChange={(on) =>
                  props.update((clip) => {
                    const off = (clip.captions.off ?? []).filter((speaker) => speaker !== voice.speaker);
                    clip.captions.off = on ? off : [...off, voice.speaker];
                  })
                }
              />
            )}
          </For>
        </div>
      </Section>
    </Show>
  );
}

/** "Auto" keeps the style's own colour; the last swatch opens the system's colour picker for any other. */
export function ColorField(props: { value: string | null; onChange(color: string | null): void; label?: string; none?: string }) {
  const same = (color: string) => props.value?.toLowerCase() === color.toLowerCase();
  const custom = () => props.value !== null && !CAPTION_COLORS.some(same);
  const swatch = "size-6 shrink-0 rounded-full border border-(--plane-border-strong) outline-none ring-offset-2 ring-offset-(--plane-surface-1) focus-ring";
  return (
    <FieldGroup label={props.label ?? t("Color")}>
      <div role="radiogroup" aria-label={props.label ?? t("Color")} class="flex items-center justify-between gap-1 pt-0.5">
        <button
          type="button"
          role="radio"
          aria-checked={props.value === null}
          class="h-6 shrink-0 rounded-full px-2.5 text-xs outline-none ring-offset-2 ring-offset-(--plane-surface-1) transition-colors focus-ring"
          classList={{ "bg-(--plane-layer-2) text-foreground ring-2 ring-primary": props.value === null, "bg-(--plane-layer-1) text-muted-foreground hover:text-foreground": props.value !== null }}
          onClick={() => props.onChange(null)}
        >
          {props.none ?? t("Auto")}
        </button>
        <For each={CAPTION_COLORS}>
          {(color) => (
            <button
              type="button"
              role="radio"
              aria-checked={same(color)}
              aria-label={color}
              title={color}
              class={swatch}
              classList={{ "ring-2 ring-primary": same(color) }}
              style={{ "background-color": color }}
              onClick={() => props.onChange(color)}
            />
          )}
        </For>
        <label
          title={t("Custom color")}
          class={cx(swatch, "relative grid cursor-pointer place-items-center overflow-hidden has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary")}
          classList={{ "ring-2 ring-primary": custom() }}
          style={custom() ? { "background-color": props.value! } : { background: "conic-gradient(from 180deg, #E5484F, #C48A22, #3A9558, #2A8498, #5A5EC4, #A84A8E, #E5484F)" }}
        >
          <input
            type="color"
            aria-label={t("Custom color")}
            class="absolute inset-0 size-full cursor-pointer opacity-0"
            value={(props.value ?? "#ffffff").toLowerCase()}
            onInput={(event) => props.onChange(event.currentTarget.value.toUpperCase())}
          />
          <Show when={!custom()}>
            <Icon name="plus" class="pointer-events-none size-3.5 text-white drop-shadow" />
          </Show>
        </label>
      </div>
    </FieldGroup>
  );
}

/** A slider's value, with a way back to the style's own once it's been moved. */

function CaptionsTab(props: InspectorProps) {
  const style = () => captionStyleOf(props.clip.captions);
  const still = useStill(() => props.source);
  const lines = createMemo(() => captionLines(props.clip));
  const unsure = createMemo(() => lines().flatMap((line, index) => (line.unsure.length ? [index] : [])));
  const inputs: HTMLTextAreaElement[] = [];
  const checkNext = () => {
    const at = inputs.findIndex((input) => input === document.activeElement);
    const next = unsure().find((index) => index > at) ?? unsure()[0];
    const input = next === undefined ? null : inputs[next];
    input?.scrollIntoView({ block: "nearest" });
    input?.focus();
  };
  const spoken = createMemo(() => {
    const words = props.clip.words;
    return lines().findLastIndex((line) => words[line.from]!.start <= props.at + 0.05 && props.at < words[line.to]!.end + 0.4);
  });
  let list: HTMLDivElement | undefined;
  // While it plays, the spoken line stays in view, but only for someone already reading the transcript and not typing in it.
  createEffect(
    on(
      spoken,
      (index) => {
        const video = props.source;
        const row = inputs[index]?.parentElement?.parentElement;
        const scroller = list?.closest<HTMLElement>(".overflow-y-auto");
        if (!video || video.paused || !row || !list || !scroller) return;
        if (inputs.some((input) => input === document.activeElement)) return;
        const view = scroller.getBoundingClientRect();
        const box = list.getBoundingClientRect();
        if (box.bottom < view.top + 40 || box.top > view.bottom - 40) return;
        row.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      },
      { defer: true },
    ),
  );
  const removeLine = (line: CaptionLine) => {
    const removed = structuredClone(unwrap(props.clip.words.slice(line.from, line.to + 1)));
    props.update((clip) => {
      clip.words = [...clip.words.slice(0, line.from), ...clip.words.slice(line.to + 1)];
    });
    toast(t("Line removed"), {
      description: t("The video still plays this part."),
      action: {
        label: t("Undo"),
        onClick: () =>
          props.update((clip) => {
            const at = clip.words.findIndex((word) => word.start >= removed[0]!.start);
            const index = at < 0 ? clip.words.length : at;
            clip.words = [...clip.words.slice(0, index), ...removed, ...clip.words.slice(index)];
          }),
      },
    });
  };
  const cutLine = (line: CaptionLine) => {
    const before = structuredClone(unwrap(props.clip.cuts ?? []));
    const next = withCuts(props.clip, wordsCut(props.clip, line.from, line.to));
    if (!next) {
      toast(t("That would cut the whole clip"));
      return;
    }
    props.update((clip) => {
      clip.cuts = next;
    });
    toast(t("Line cut from the video"), {
      action: {
        label: t("Undo"),
        onClick: () =>
          props.update((clip) => {
            clip.cuts = before;
          }),
      },
    });
  };
  const lineStart = (line: CaptionLine) => props.clip.words[line.from]!.start;
  /** The lines ticked to share one picture, by their broadcast start; null while not choosing. */
  const [chosen, setChosen] = createSignal<number[] | null>(null);
  const chosenLines = createMemo(() => lines().filter((line) => chosen()?.includes(lineStart(line))));
  let anchor = -1;
  /** Ticks or unticks the line, or with shift every line from the last one ticked. */
  const choose = (index: number, range: boolean) => {
    const all = lines();
    const starts = (range && anchor >= 0 ? all.slice(Math.min(anchor, index), Math.max(anchor, index) + 1) : [all[index]!]).map(lineStart);
    const now = chosen() ?? [];
    setChosen(now.includes(lineStart(all[index]!)) ? now.filter((at) => !starts.includes(at)) : [...new Set([...now, ...starts])]);
    anchor = index;
  };
  const voices = createMemo(() => clipVoices(props.clip).map((voice, index) => ({ ...voice, number: index + 1 })).filter((voice) => !voice.off));
  const voiceStarts = (speaker: string) => lines().filter((line) => props.clip.words[line.from]!.speaker === speaker).map(lineStart);
  const voiceChosen = (speaker: string) => voiceStarts(speaker).every((at) => chosen()?.includes(at));
  const chooseVoice = (speaker: string) => {
    const starts = voiceStarts(speaker);
    const now = chosen() ?? [];
    setChosen(voiceChosen(speaker) ? now.filter((at) => !starts.includes(at)) : [...new Set([...now, ...starts])]);
  };
  const startChoosing = (on: boolean) => {
    anchor = -1;
    setChosen(on ? [] : null);
  };
  /** The broadcast starts of the lines a picture is being picked for. */
  const [pictureFor, setPictureFor] = createSignal<number[] | null>(null);
  const putPictures = (starts: number[], picked: Picked | null) => {
    const before = structuredClone(unwrap(props.clip.images ?? []));
    props.update((clip) => setLinePictures(clip, starts, picked));
    const after = new Set((props.clip.images ?? []).map((image) => image.id));
    const added = (props.clip.images ?? []).filter((image) => !before.some((entry) => entry.id === image.id)).map((image) => image.id);
    const removed = before.filter((image) => !after.has(image.id));
    if (starts.length < 2 || (!added.length && !removed.length)) return;
    const undo = () =>
      props.update((clip) => {
        clip.images = [...(clip.images ?? []).filter((image) => !added.includes(image.id)), ...removed];
      });
    toast(picked ? t("{count, plural, one {Picture added to # line} other {Picture added to # lines}}", { count: added.length }) : t("{count, plural, one {# picture removed} other {# pictures removed}}", { count: removed.length }), {
      action: { label: t("Undo"), onClick: undo },
    });
  };
  const removePicture = (id: string) => {
    const image = props.clip.images?.find((entry) => entry.id === id);
    if (!image) return;
    const removed = structuredClone(unwrap(image));
    props.update((clip) => {
      clip.images = clip.images?.filter((entry) => entry.id !== removed.id);
    });
    toast(t("Picture removed"), {
      action: {
        label: t("Undo"),
        onClick: () =>
          props.update((clip) => {
            clip.images = [...(clip.images ?? []), removed];
          }),
      },
    });
  };
  /** Opens the line's picture to style it, with the playhead where it shows. */
  const openPicture = (line: CaptionLine, id: string) => {
    setEditingPicture(id);
    props.onSeek(Math.min(props.clip.words[line.from]!.start + 0.4, props.clip.words[line.to]!.end));
  };
  /** After one word is fixed, offers to fix it everywhere else it's captioned in the clip. */
  const offerFixAll = (old: TranscriptWord[], fixed: string[]) => {
    const changed = old.flatMap((word, at) => {
      const from = partsOf(word.text)[1];
      const to = partsOf(fixed[at]!)[1];
      return from && to && from !== to ? [{ from, to }] : [];
    });
    if (changed.length !== 1) return;
    const { from, to } = changed[0]!;
    const matches = (clip: ClipEdit, word: TranscriptWord) => {
      const core = partsOf(word.text)[1];
      return core !== to && core.toLowerCase() === from.toLowerCase() && captioned(clip, word);
    };
    const count = props.clip.words.filter((word) => matches(props.clip, word)).length;
    if (!count) return;
    toast(t("“{word}” comes up {count, plural, one {# more time} other {# more times}}", { word: from, count }), {
      action: {
        label: t("Change all"),
        onClick: () =>
          props.update((clip) => {
            clip.words = clip.words.map((word) => {
              if (!matches(clip, word)) return word;
              const [lead, , tail] = partsOf(word.text);
              const { unsure: _, ...rest } = word;
              return { ...rest, text: `${lead}${to}${tail}` };
            });
          }),
      },
    });
  };
  const autoY = () => {
    const { slots } = postLayout(props.clip.layout, { width: props.source?.videoWidth || 1920, height: props.source?.videoHeight || 1080 }, props.clip.crops, props.clip.picture, props.clip.camSpots);
    return captionsPlace(slots, postHook(props.clip));
  };
  return (
    <>
      <SwitchRow
        label={t("Show on the clip")}
        checked={props.clip.captions.on}
        onChange={(on) =>
          props.update((clip) => {
            clip.captions.on = on;
          })
        }
      />
      <Show when={props.clip.captions.on}>
        <Show when={props.audioTracks.length > 1}>
          <FieldGroup label={t("Audio tracks")}>
            <div
              class="grid gap-1.5"
              style={{ "grid-template-columns": `repeat(${props.audioTracks.length}, minmax(0, 1fr))` }}
              role="group"
              aria-label={t("Audio tracks")}
            >
              <Index each={props.audioTracks}>
                {(name, index) => (
                  <button
                    type="button"
                    aria-pressed={props.audioTracksOn.includes(index + 1)}
                    disabled={props.captioning}
                    class="h-7 truncate rounded-md px-1 text-xs font-medium outline-none transition-colors focus-ring disabled:opacity-50"
                    classList={{
                      "bg-primary text-primary-foreground": props.audioTracksOn.includes(index + 1),
                      "bg-(--plane-layer-1) text-muted-foreground hover:text-foreground": !props.audioTracksOn.includes(index + 1),
                    }}
                    onClick={() => props.onAudioTrack(index + 1)}
                  >
                    {name() ?? t("Track {number}", { number: index + 1 })}
                  </button>
                )}
              </Index>
            </div>
          </FieldGroup>
        </Show>
        <Show when={!props.clip.heard}>
          <Button variant="secondary" class="w-full gap-1.5" disabled={props.captioning || needsVideo(props.video, props.clip)} onClick={() => props.onCaption()}>
            <Show when={props.captioning}>
              <Icon name="spinner-loader" class="size-3.5 animate-spin" />
            </Show>
            {props.captioning ? t("Generating…") : t("Generate captions")}
          </Button>
        </Show>
        <Section title={t("Style")}>
          <StyleGrid
            for="captions"
            picked={props.clip.captions.own && style().id === OWN_CAPTIONS ? ownPickOf(props.clip.captions.own) : style().id}
            picture={still()}
            onPick={(captions) => {
              props.update((clip) => void applyStylePicks(clip, { captions }));
              rememberStyle({ captions });
            }}
          />
          <FontField
            look={styleLook(captionStyleOf({ ...props.clip.captions, font: undefined }))}
            font={props.clip.captions.font}
            onChange={(font) =>
              props.update((clip) => {
                if (font) clip.captions.font = font;
                else delete clip.captions.font;
              })
            }
          />
        </Section>
        <Section>
          <div class="grid grid-cols-2 gap-x-6">
            <SliderRow
              label={t("Size")}
              value={props.clip.captions.size}
              min={30}
              max={160}
              values={
                <AutoValue
                  moved={props.clip.captions.size !== style().size}
                  value={String(props.clip.captions.size)}
                  onReset={() =>
                    props.update((clip) => {
                      clip.captions.size = captionStyleOf(clip.captions).size;
                    })
                  }
                />
              }
              onChange={(value) =>
                props.update((clip) => {
                  clip.captions.size = Math.round(value);
                })
              }
            />
            <SliderRow
              label={t("Position")}
              value={Math.round((props.clip.captions.y ?? autoY()) * 100)}
              min={5}
              max={95}
              values={
                <AutoValue
                  moved={props.clip.captions.y !== null}
                  value={props.clip.captions.y === null ? t("Auto") : `${Math.round(props.clip.captions.y * 100)}%`}
                  onReset={() =>
                    props.update((clip) => {
                      clip.captions.y = null;
                    })
                  }
                />
              }
              onChange={(value) =>
                props.update((clip) => {
                  clip.captions.y = value / 100;
                })
              }
            />
          </div>
          <FieldGroup label={t("Words at once")}>
            <Segmented
              options={["1", "2", "3", "4", "6"].map((id) => ({ id, label: id }))}
              value={String(props.clip.captions.words)}
              label={t("Words at once")}
              onChange={(value) =>
                props.update((clip) => {
                  clip.captions.words = Number(value);
                })
              }
            />
          </FieldGroup>
          <FieldGroup
            label={t("Dragging moves")}
            trailing={
              <Show when={props.clip.words.some((word) => word.y !== undefined)}>
                <AutoValue
                  moved
                  value={t("Some moved")}
                  onReset={() =>
                    props.update((clip) => {
                      clip.words = clip.words.map(({ y: _, ...word }) => word);
                    })
                  }
                />
              </Show>
            }
          >
            <Segmented
              options={[
                { id: "all", label: t("All captions") },
                { id: "one", label: t("One caption") },
              ]}
              value={captionDrag()}
              label={t("Dragging moves")}
              onChange={(value) => setCaptionDrag(value === "one" ? "one" : "all")}
            />
          </FieldGroup>
          <ColorField
            value={props.clip.captions.color}
            onChange={(color) =>
              props.update((clip) => {
                clip.captions.color = color;
              })
            }
          />
        </Section>
        <Show when={props.clip.heard}>
          <VoicesField {...props} />
          <Section
            title={t("Transcript")}
            trailing={
              <div class="flex items-center gap-1">
                <CaptionVoiceButton compact clip={props.clip} update={props.update} at={props.at} onSeek={props.onSeek} />
                <Show when={unsure().length && chosen() === null}>
                  <button
                    type="button"
                    class="flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-500/12 px-2 text-xs text-foreground outline-none transition-colors hover:bg-amber-500/20 focus-ring"
                    title={t("Go to the next word that might be misheard")}
                    onClick={checkNext}
                  >
                    <span class="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                    {t("{count} to check", { count: unsure().length })}
                  </button>
                </Show>
                <Show when={lines().length > 1}>
                  <button
                    type="button"
                    class="h-6 shrink-0 whitespace-nowrap rounded-full px-2 text-xs text-muted-foreground outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                    title={chosen() === null ? t("Pick lines to give them the same picture") : undefined}
                    onClick={() => startChoosing(chosen() === null)}
                  >
                    {chosen() === null ? t("Select") : t("Done")}
                  </button>
                </Show>
              </div>
            }
          >
            <CaptionVoiceField clip={props.clip} update={props.update} at={props.at} onSeek={props.onSeek} />
            <Show when={lines().length} fallback={<p class="text-xs text-muted-foreground">{t("Nothing is said in this part.")}</p>}>
              <div ref={list} class="-mx-1.5 -my-1 flex flex-col">
                <For each={lines()}>
                  {(line, index) => (
                    <LineRow
                      input={(element) => (inputs[index()] = element)}
                      time={clock(toClipTime(props.clip, props.clip.words[line.from]?.start ?? props.clip.start))}
                      text={line.text}
                      shown={props.clip.captions.clean ? hideSwears(line.text) : line.text}
                      unsure={line.unsure}
                      spoken={spoken() === index()}
                      onSeek={() => props.onSeek(props.clip.words[line.from]!.start)}
                      onText={(text) => {
                        const old = props.clip.words.slice(line.from, line.to + 1);
                        const fixed = text.trim().split(/\s+/).filter(Boolean);
                        if (fixed.length === old.length) old.forEach((word, at) => learnCaptionWord(word.text, fixed[at]!));
                        props.update((clip) => {
                          clip.words = [...clip.words.slice(0, line.from), ...rewords(old, text), ...clip.words.slice(line.to + 1)];
                        });
                        if (fixed.length === old.length) offerFixAll(old, fixed);
                      }}
                      pictures={lineImages(props.clip, line)}
                      choosing={chosen() !== null}
                      chosen={chosenLines().includes(line)}
                      onChoose={(range) => choose(index(), range)}
                      onPicture={() => setPictureFor([lineStart(line)])}
                      onEditPicture={(id) => openPicture(line, id)}
                      onRemovePicture={removePicture}
                      onCut={() => cutLine(line)}
                      onRemove={() => removeLine(line)}
                    />
                  )}
                </For>
              </div>
            </Show>
            <Show when={chosen() !== null}>
              <div class="sticky bottom-0 z-10 -mx-1.5 -mt-2 flex flex-col gap-2 rounded-lg border border-(--plane-border-subtle) bg-(--plane-surface-1) p-2">
                <Show when={voices().length > 1}>
                  <div class="flex flex-wrap gap-1.5" role="group" aria-label={t("Select every line of a voice")}>
                    <For each={voices()}>
                      {(voice) => (
                        <button
                          type="button"
                          aria-pressed={voiceChosen(voice.speaker)}
                          class="h-6 rounded-full px-2.5 text-xs outline-none transition-colors focus-ring"
                          classList={{ "bg-primary text-primary-foreground": voiceChosen(voice.speaker), "bg-(--plane-layer-1) text-muted-foreground hover:text-foreground": !voiceChosen(voice.speaker) }}
                          onClick={() => chooseVoice(voice.speaker)}
                        >
                          {t("Voice {number}", { number: voice.number })}
                        </button>
                      )}
                    </For>
                  </div>
                </Show>
                <div class="flex items-center gap-1">
                  <span class="min-w-0 flex-1 truncate pl-1 text-xs text-muted-foreground">
                    {chosenLines().length ? t("{count, plural, one {# line selected} other {# lines selected}}", { count: chosenLines().length }) : t("Pick the lines to use")}
                  </span>
                  <Show when={chosenLines().some((line) => lineImages(props.clip, line).length)}>
                    <Button
                      variant="ghost"
                      size="icon-square"
                      title={t("Remove their pictures")}
                      aria-label={t("Remove their pictures")}
                      onClick={() => {
                        putPictures(chosenLines().map(lineStart), null);
                        startChoosing(false);
                      }}
                    >
                      <Icon name="trash" class="size-4" />
                    </Button>
                  </Show>
                  <Button class="gap-1.5" disabled={!chosenLines().length} onClick={() => setPictureFor(chosenLines().map(lineStart))}>
                    <Icon name="image" class="size-3.5" />
                    {t("Add a picture")}
                  </Button>
                </div>
              </div>
            </Show>
            <PicturePicker
              open={pictureFor() !== null}
              game={props.video.game}
              onOpenChange={(open) => !open && setPictureFor(null)}
              onPicked={(picked) => {
                const starts = pictureFor();
                if (!starts) return;
                putPictures(starts, picked);
                if (starts.length > 1) startChoosing(false);
              }}
            />
            <SwitchRow
              label={t("Shake slightly")}
              checked={!!props.clip.captions.shake}
              onChange={(shake) =>
                props.update((clip) => {
                  clip.captions.shake = shake;
                })
              }
            />
            <SwitchRow
              label={t("Hide swear words")}
              checked={!!props.clip.captions.clean}
              onChange={(clean) =>
                props.update((clip) => {
                  clip.captions.clean = clean;
                })
              }
            />
          </Section>
        </Show>
      </Show>
    </>
  );
}

const LINE_TEXT = "px-1.5 py-1 text-[13px] leading-5 break-words whitespace-pre-wrap";
const LINE_ACTION = "grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring";

/**
 * One caption line: its time jumps there, its words wrap and are typed over in place. `shown` is what reads until it's typed in.
 * At rest the words are drawn behind a see-through textarea, so the ones to check can be underlined.
 */
function LineRow(props: {
  input(element: HTMLTextAreaElement): void;
  time: string;
  text: string;
  shown: string;
  /** Places in the line of the words that might be misheard. */
  unsure: number[];
  spoken: boolean;
  pictures: ClipImage[];
  /** Ticking lines to give them one picture: a tap ticks the line instead of editing it. */
  choosing: boolean;
  chosen: boolean;
  onChoose(range: boolean): void;
  onSeek(): void;
  onText(text: string): void;
  onPicture(): void;
  onEditPicture(id: string): void;
  onRemovePicture(id: string): void;
  onCut(): void;
  onRemove(): void;
}) {
  const [draft, setDraft] = createSignal<string | null>(null);
  const value = () => draft() ?? props.shown;
  const unsureWords = () => {
    const words = props.text.split(" ");
    return props.unsure
      .map((at) => words[at])
      .filter(Boolean)
      .join(", ");
  };
  /** The shown words with the ones to check marked, when they still line up one for one with the heard ones. */
  const pieces = createMemo(() => {
    const parts = props.shown.split(/(\s+)/);
    const marked = new Set(props.unsure);
    if (parts.filter((part, index) => index % 2 === 0 && part).length !== props.text.split(" ").length) marked.clear();
    let word = -1;
    return parts.map((part, index) => ({ text: part, unsure: index % 2 === 0 && part !== "" && marked.has(++word) }));
  });
  return (
    <div
      class="group relative flex items-start gap-0.5 rounded-md p-0.5 transition-colors"
      classList={{ "bg-primary/12": props.chosen, "bg-(--plane-layer-1)": props.spoken && !props.chosen, "hover:bg-(--plane-layer-transparent-hover)": !props.spoken && !props.chosen }}
    >
      <Show when={props.choosing}>
        <button
          type="button"
          role="checkbox"
          aria-checked={props.chosen}
          aria-label={props.shown}
          class="absolute inset-0 z-[1] rounded-md outline-none focus-ring"
          onClick={(event) => props.onChoose(event.shiftKey)}
        />
        <span class="grid h-7 w-5 shrink-0 place-items-center" aria-hidden="true">
          <span
            class="grid size-4 place-items-center rounded border transition-colors"
            classList={{ "border-primary bg-primary text-primary-foreground": props.chosen, "border-(--plane-border-strong)": !props.chosen }}
          >
            <Show when={props.chosen}>
              <Icon name="confirm-check" class="size-3" />
            </Show>
          </span>
        </span>
      </Show>
      <button
        type="button"
        class="flex h-7 w-11 shrink-0 items-center gap-1 rounded-md px-1.5 text-xxs tabular-nums outline-none hover:text-foreground focus-ring"
        classList={{ "text-foreground": props.spoken, "text-(--plane-text-placeholder)": !props.spoken }}
        title={t("Play from here")}
        tabIndex={props.choosing ? -1 : undefined}
        onClick={() => props.onSeek()}
      >
        {props.time}
        <Show when={props.unsure.length}>
          <span class="size-1.5 shrink-0 rounded-full bg-amber-500" role="img" aria-label={t("This word might be misheard")} title={`${t("This word might be misheard")}: ${unsureWords()}`} />
        </Show>
      </button>
      <div class="grid min-w-0 flex-1">
        <span aria-hidden="true" class={cx(LINE_TEXT, "col-start-1 row-start-1 text-foreground", draft() !== null && "invisible")}>
          <Show when={draft() === null} fallback={value()}>
            <For each={pieces()}>{(piece) => (piece.unsure ? <span class="underline decoration-amber-500 decoration-wavy decoration-1 underline-offset-[3px]">{piece.text}</span> : piece.text)}</For>
          </Show>{" "}
        </span>
        <textarea
          ref={props.input}
          rows={1}
          tabIndex={props.choosing ? -1 : undefined}
          spellcheck={false}
          class={cx(
            LINE_TEXT,
            "col-start-1 row-start-1 resize-none overflow-hidden rounded-md bg-transparent outline-none focus:bg-input focus:ring-1 focus:ring-primary",
            draft() === null ? "text-transparent" : "text-foreground",
          )}
          value={value()}
          aria-label={t("Caption line")}
          onFocus={() => {
            setDraft(props.text);
            props.onSeek();
          }}
          onInput={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            } else if (event.key === "Escape") {
              event.stopPropagation();
              setDraft(props.text);
              event.currentTarget.blur();
            }
          }}
          onChange={(event) => {
            const text = event.currentTarget.value.replace(/\s+/g, " ").trim();
            if (text !== props.text) props.onText(text);
          }}
          onBlur={() => setDraft(null)}
        />
      </div>
      <Show when={props.pictures.length && props.choosing}>
        <div class="flex shrink-0 gap-1">
          <For each={props.pictures}>{(picture) => <Thumb image={picture} class="m-0.5 size-6" />}</For>
        </div>
      </Show>
      <Show when={!props.choosing && props.pictures.length}>
        <div class="flex shrink-0 gap-1">
          <For each={props.pictures}>
            {(picture) => (
              <div class="group/picture relative">
                <button
                  type="button"
                  class="grid size-7 place-items-center rounded-md outline-none focus-ring"
                  title={t("Edit picture")}
                  aria-label={t("Edit picture")}
                  onClick={() => props.onEditPicture(picture.id)}
                >
                  <Thumb image={picture} class="size-7" />
                </button>
                <button
                  type="button"
                  class="absolute -top-1.5 -right-1.5 grid size-4 place-items-center rounded-full bg-foreground text-background opacity-0 outline-none group-hover/picture:opacity-100 focus-visible:opacity-100 focus-ring [@media(hover:none)]:opacity-100"
                  title={t("Remove picture")}
                  aria-label={t("Remove picture")}
                  onClick={() => props.onRemovePicture(picture.id)}
                >
                  <Icon name="close-remove-small" class="size-3" />
                </button>
              </div>
            )}
          </For>
        </div>
      </Show>
      {/* Floats over the line's end on hover in the row's own colour, so the words get the full width; touch screens give it room. */}
      <Show when={!props.choosing}>
        <div
          class="pointer-events-none absolute top-0.5 flex pl-6 opacity-0 [background:var(--line-bg)] [mask-image:linear-gradient(to_right,transparent,black_1.5rem)] focus-within:pointer-events-auto focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:static [@media(hover:none)]:pl-0 [@media(hover:none)]:opacity-100 [@media(hover:none)]:[background:none] [@media(hover:none)]:[mask-image:none]"
          classList={{ "group-hover:pointer-events-auto group-hover:opacity-100": draft() === null }}
          style={{
            // Clear of the line's pictures, each 28 px with a 4 px gap.
            right: `${props.pictures.length ? props.pictures.length * 32 + 2 : 2}px`,
            "--line-bg": props.spoken ? "var(--plane-layer-1)" : "linear-gradient(var(--plane-layer-transparent-hover), var(--plane-layer-transparent-hover)) var(--plane-surface-1)",
          }}
        >
          <Show when={props.pictures.length < LINE_PICTURES}>
            <button type="button" class={LINE_ACTION} title={t("Add a picture")} aria-label={t("Add a picture")} onClick={() => props.onPicture()}>
              <Icon name="image" class="size-4" />
            </button>
          </Show>
          <button type="button" class={LINE_ACTION} title={t("Cut from the video")} aria-label={t("Cut from the video")} onClick={() => props.onCut()}>
            <Icon name="scissors" class="size-4" />
          </button>
          <button type="button" class={LINE_ACTION} title={t("Remove from captions")} aria-label={t("Remove from captions")} onClick={() => props.onRemove()}>
            <Icon name="trash" class="size-4" />
          </button>
        </div>
      </Show>
    </div>
  );
}

export function HookTile(props: { look: TextLook; label: string; active?: boolean; onPick(): void }) {
  return (
    <Tile label={t(props.label)} active={props.active} class="h-14" onPick={props.onPick}>
      <span class="max-w-[92%] leading-none whitespace-nowrap" style={tileStyle(props.look, 15)}>
        {t("Wait for it")}
      </span>
    </Tile>
  );
}

function HookTab(props: InspectorProps) {
  const autoHookY = () => {
    const hook = postHook(props.clip);
    if (!hook) return HOOK_Y;
    const { slots } = postLayout(props.clip.layout, { width: props.source?.videoWidth || 1920, height: props.source?.videoHeight || 1080 }, props.clip.crops, props.clip.picture, props.clip.camSpots);
    return hookPlace(slots, hook);
  };
  const still = useStill(() => props.source);
  return (
    <>
      <SwitchRow
        label={t("Show on the clip")}
        checked={props.clip.hook.on}
        onChange={(on) =>
          props.update((clip) => {
            clip.hook.on = on;
          })
        }
      />
      <Show when={props.clip.hook.on}>
        <Field label={t("Text")} trailing={<span class="tabular-nums">{props.clip.hook.text.length}/80</span>}>
          <SpokenBox button={<HookVoiceButton clip={props.clip} update={props.update} at={props.at} onSeek={props.onSeek} />}>
            <textarea
              class={cx(spokenTextarea, "min-h-10")}
              maxLength={80}
              value={props.clip.hook.text}
              onInput={(event) => {
                const text = event.currentTarget.value;
                props.update((clip) => {
                  const { accent, text: before } = clip.hook;
                  const at = accent ? before.indexOf(accent.text) : -1;
                  const range = at < 0 ? null : rangeAfterTyping(before, text, { start: at, end: at + accent!.text.length });
                  if (range) clip.hook.accent = { ...accent!, text: text.slice(range.start, range.end) };
                  else delete clip.hook.accent;
                  clip.hook.text = text;
                });
              }}
            />
          </SpokenBox>
        </Field>
        <HookVoiceField clip={props.clip} update={props.update} at={props.at} onSeek={props.onSeek} />
        <HookImageField clip={props.clip} update={props.update} game={props.video.game} />
        <FieldGroup label={t("Style")}>
          <StyleGrid
            for="title"
            class="grid-cols-2 pt-1"
            picked={props.clip.hook.own ? ownPickOf(props.clip.hook.own) : hookLookOf(props.clip.hook)}
            picture={still()}
            onPick={(title) => {
              props.update((clip) => void applyStylePicks(clip, { title }));
              rememberStyle({ title });
            }}
          />
        </FieldGroup>
        <FontField
          look={getTextLook(hookLookKey({ ...props.clip.hook, font: undefined }))!}
          font={props.clip.hook.font}
          onChange={(font) =>
            props.update((clip) => {
              if (font) clip.hook.font = font;
              else delete clip.hook.font;
            })
          }
        />
        <ColorField
          value={props.clip.hook.color ?? null}
          onChange={(color) =>
            props.update((clip) => {
              clip.hook.color = color;
              delete clip.hook.accent;
            })
          }
        />
        <FieldGroup label={t("Comes in")}>
          <Segmented
            options={HOOK_MOTIONS}
            value={hookMotionOf(props.clip.hook)}
            onChange={(motion) =>
              props.update((clip) => {
                clip.hook.motion = motion;
              })
            }
          />
        </FieldGroup>
        <Show when={hookMotionOf(props.clip.hook) === "drop"}>
          <SwitchRow
            label={t("Sound effects")}
            checked={!!props.clip.hook.sounds}
            onChange={(on) =>
              props.update((clip) => {
                clip.hook.sounds = on;
              })
            }
          />
          <Show when={props.clip.hook.sounds}>
            <SliderRow
              label={t("Sound volume")}
              value={Math.round(hookVolumeOf(props.clip.hook) * 100)}
              min={0}
              max={100}
              values={<span class="text-xs tabular-nums text-foreground">{t("{percent}%", { percent: Math.round(hookVolumeOf(props.clip.hook) * 100) })}</span>}
              onChange={(value) =>
                props.update((clip) => {
                  clip.hook.volume = Math.round(value) / 100;
                })
              }
            />
          </Show>
        </Show>
        <SliderRow
          label={t("On screen for")}
          value={props.clip.hook.seconds}
          min={1}
          max={8}
          step={0.1}
          values={<span class="text-xs tabular-nums text-foreground">{t("{seconds} s", { seconds: props.clip.hook.seconds.toFixed(1) })}</span>}
          onChange={(value) =>
            props.update((clip) => {
              clip.hook.seconds = Math.round(value * 10) / 10;
            })
          }
        />
        <SliderRow
          label={t("Size")}
          value={props.clip.hook.size}
          min={40}
          max={150}
          values={<span class="text-xs tabular-nums text-foreground">{props.clip.hook.size}</span>}
          onChange={(value) =>
            props.update((clip) => {
              clip.hook.size = Math.round(value);
            })
          }
        />
        <SliderRow
          label={t("Position")}
          value={Math.round((hookYOf(props.clip.hook) ?? autoHookY()) * 100)}
          min={5}
          max={95}
          values={
            <AutoValue
              moved={hookYOf(props.clip.hook) !== null}
              value={hookYOf(props.clip.hook) === null ? t("Auto") : `${Math.round(hookYOf(props.clip.hook)! * 100)}%`}
              onReset={() =>
                props.update((clip) => {
                  clip.hook.y = null;
                })
              }
            />
          }
          onChange={(value) =>
            props.update((clip) => {
              clip.hook.y = value / 100;
            })
          }
        />
      </Show>
    </>
  );
}

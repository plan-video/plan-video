/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createMemo, createSignal, type JSX } from "solid-js";
import { useQuery, useTrait, useWorld } from "@plan.video/koota-solid";
import { Background, ChildOf, DEFAULT_BACKGROUND, DefaultBackground, Playback, Position, RenderSurface, Root, Size, getActiveEntity, getEntityChildren, isScene, stopPlayback, togglePlayback } from "@plan.video/runtime";
import Smartphone from "lucide-solid/icons/smartphone";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Tooltip, TooltipContent, TooltipPortal, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PlatformLogo } from "@/components/publish/controls";
import { setFitAround, useActiveScene, useCamera, useSelection, zoomToFit } from "@/engine";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { NETWORK_PREVIEWS, previewBounds, previewScreen, previewUnit, sharedSafeZone } from "@/lib/network-previews";
import { socialPlatform } from "@/lib/social";
import { seekToTimelineEdge } from "@/engine/input/shortcuts";

import { Chrome, ChromeTop, PostCard, SafeArea } from "./network-app";
import { Phone } from "./phone-preview";

import type { Entity, World } from "koota";
import type { Rect } from "@plan.video/runtime";
import type { NetworkPreview } from "@/lib/network-previews";
import type { FeedVideo } from "./phone-preview";

const [previewId, setPreviewId] = createSignal<string | null>(null);
const [safeZone, setSafeZone] = createSignal(true);
/** The safe zone alone, with no app drawn around it. */
const [plainZone, setPlainZone] = createSignal(false);
/** The video as one of several in the network's feed, on a phone, scrolled from one to the next. */
const [feed, setFeed] = createSignal(false);

/** A phone would leave a wide video in a feed, or any on a small window, too small to edit. */
export const inPhone = (preview: NetworkPreview | null, video: Rect) =>
  !!preview && (feed() || (globalThis.innerWidth >= 1024 && (preview.group === "screen" || video.width <= video.height)));

export const currentPreview = () => NETWORK_PREVIEWS.find((preview) => preview.id === previewId()) ?? null;

export const previewName = (preview: NetworkPreview) => preview.name ?? socialPlatform(preview.network).name;

const previewById = (id: string) => NETWORK_PREVIEWS.find((preview) => preview.id === id)!;

/** One per network, and Instagram's Stories, as nothing about a video says it's for them. */
const TILES: readonly { name: string; upright: NetworkPreview; wide?: NetworkPreview }[] = [
  { name: socialPlatform("tiktok").name, upright: previewById("tiktok") },
  { name: socialPlatform("instagram").name, upright: previewById("instagram-reels") },
  { name: msg("Stories"), upright: previewById("instagram-story") },
  // YouTube makes a Short of an upright video by itself.
  { name: socialPlatform("youtube").name, upright: previewById("youtube-shorts"), wide: previewById("youtube-video") },
  { name: socialPlatform("facebook").name, upright: previewById("facebook-reels"), wide: previewById("facebook-post") },
  { name: "X", upright: previewById("x-post") },
  { name: socialPlatform("threads").name, upright: previewById("threads-post") },
  { name: socialPlatform("linkedin").name, upright: previewById("linkedin-post") },
  { name: socialPlatform("bluesky").name, upright: previewById("bluesky-post") },
  { name: socialPlatform("pinterest").name, upright: previewById("pinterest-pin") },
];

export function previewedScene(world: World): Entity | null {
  return getActiveEntity(world) ?? getEntityChildren(world, world.get(Root)!).find((entity) => isScene(entity)) ?? null;
}

function previewedVideo(world: World): Rect | null {
  const scene = previewedScene(world);
  const position = scene?.get(Position);
  const size = scene?.get(Size);
  if (!position || !size) return null;
  return { x: position.x, y: position.y, width: size.width, height: size.height };
}

function previewFrame(world: World): Rect | null {
  const preview = currentPreview();
  const video = preview && previewedVideo(world);
  return video ? previewBounds(video, preview, inPhone(preview, video)) : null;
}

/** A vertical app's screen around a wide video, or a post around it, is bigger than the video: brought into view whole, and the scene alone again once it's off. */
function showPreview(world: World, preview: NetworkPreview | null): void {
  setPreviewId(preview?.id ?? null);
  setPlainZone(false);
  setFitAround(preview ? previewFrame : null);
  zoomToFit(world);
}

/** Off to begin with in a feed, which shows the video as people will see it. */
const [feedZone, setFeedZone] = createSignal(false);
const shownZone = (inFeed?: boolean) => (inFeed ? feedZone() : safeZone());
const toggleZone = (inFeed?: boolean) => (inFeed ? setFeedZone(!feedZone()) : setSafeZone(!safeZone()));

function toggleFeed(world: World): void {
  const on = !(feed() && currentPreview());
  setFeed(on);
  showPreview(world, currentPreview() ?? previewById(isWide(world) ? "youtube-video" : "tiktok"));
}

function isWide(world: World): boolean {
  const video = previewedVideo(world);
  return !!video && video.width > video.height;
}

export function canvasPreview(world: World): PreviewChoice & { safeZone: { on: boolean; toggle(): void } } {
  const togglePlainZone = () => {
    const on = !plainZone();
    showPreview(world, null);
    setPlainZone(on);
  };
  return {
    get value() {
      return previewId();
    },
    get wide() {
      return isWide(world);
    },
    onChange: (preview) => {
      if (!preview) setFeed(false);
      showPreview(world, preview);
    },
    get plainZone() {
      return { on: plainZone(), toggle: togglePlainZone };
    },
    get safeZone() {
      return currentPreview() ? { on: shownZone(feed()), toggle: () => toggleZone(feed()) } : { on: plainZone(), toggle: togglePlainZone };
    },
    get feed() {
      return { on: feed() && !!currentPreview(), toggle: () => toggleFeed(world) };
    },
  };
}

export function NetworkPreviewMenu(props: { placement?: "bottom-end" | "top-end" }) {
  const choice = canvasPreview(useWorld());
  return <NetworkPreviewPicker placement={props.placement} {...choice} />;
}

/** The same list, for a menu to hold. */
export function NetworkPreviewItems() {
  const choice = canvasPreview(useWorld());
  return <PreviewItems {...choice} />;
}

export type PreviewChoice = {
  value: string | null;
  /** The video is wider than it's tall, which some networks show another way. */
  wide?: boolean;
  /** The feed to scroll, for a view that can draw it. */
  feed?: { on: boolean; toggle(): void };
  onChange(preview: NetworkPreview | null): void;
  /** The safe zone without a network, for a view that can draw it. */
  plainZone?: { on: boolean; toggle(): void };
};

const previewOf = (id: string | null) => NETWORK_PREVIEWS.find((preview) => preview.id === id) ?? null;

function PreviewItems(props: PreviewChoice) {
  const on = () => previewOf(props.value);
  const zone = () => (on() ? shownZone(props.feed?.on) : !!props.plainZone?.on);

  return (
    <div class="flex w-86 max-w-[calc(100vw-2.5rem)] flex-col gap-2">
      <div class="flex h-7 items-center justify-between gap-2 pl-2">
        <span class="truncate text-xs text-muted-foreground">{t("Preview on a network")}</span>
        <Show when={on()}>
          <DropdownMenuItem tone="neutral" class="w-auto text-muted-foreground data-[highlighted]:text-foreground" onSelect={() => props.onChange(null)}>
            {t("Turn off")}
          </DropdownMenuItem>
        </Show>
      </div>
      <div class="grid grid-cols-5 gap-1">
        <For each={TILES}>
          {(tile) => {
            const picked = () => props.value === tile.upright.id || (!!tile.wide && props.value === tile.wide.id);
            return (
              <DropdownMenuItem
                tone="neutral"
                role="menuitemradio"
                aria-checked={picked()}
                class={cx("h-16 min-w-0 flex-col justify-center gap-1.5 rounded-lg px-0.5", picked() && "bg-foreground/8!")}
                onSelect={() => props.onChange((props.wide && tile.wide) || tile.upright)}
              >
                <span aria-hidden="true" class="contents">
                  <PlatformLogo id={tile.upright.network} class="size-6 rounded-md" />
                </span>
                <span class={cx("max-w-full truncate text-2xs", !picked() && "text-muted-foreground")}>{t(tile.name)}</span>
              </DropdownMenuItem>
            );
          }}
        </For>
      </div>
      <Show when={on() || props.plainZone}>
        <DropdownMenuSeparator />
        <div class={cx("grid gap-1", props.feed && "grid-cols-2")}>
          <DropdownMenuItem
            tone="neutral"
            role="menuitemcheckbox"
            aria-checked={zone()}
            closeOnSelect={false}
            class="h-8 gap-2"
            onSelect={() => (on() ? toggleZone(props.feed?.on) : props.plainZone?.toggle())}
          >
            <span class="min-w-0 flex-1 truncate">{t("Safe zone")}</span>
            <SwitchMark on={zone()} />
          </DropdownMenuItem>
          <Show when={props.feed}>
            {(scroll) => (
              <DropdownMenuItem tone="neutral" role="menuitemcheckbox" aria-checked={scroll().on} class="h-8 gap-2" onSelect={() => scroll().toggle()}>
                <span class="min-w-0 flex-1 truncate">{t("Scroll the feed")}</span>
                <SwitchMark on={scroll().on} />
              </DropdownMenuItem>
            )}
          </Show>
        </div>
      </Show>
    </div>
  );
}

function SwitchMark(props: { on: boolean }) {
  return (
    <span aria-hidden="true" class={cx("flex h-3.5 w-6 shrink-0 rounded-full p-0.5 transition-colors", props.on ? "bg-primary" : "bg-foreground/20")}>
      <span class={cx("size-2.5 rounded-full bg-white transition-transform", props.on && "translate-x-full")} />
    </span>
  );
}

/** The phone button and its list of networks, for any view that draws the preview itself. */
export function NetworkPreviewPicker(props: PreviewChoice & { placement?: "bottom-end" | "top-end"; class?: string }) {
  const on = () => previewOf(props.value);
  const [named, setNamed] = createSignal(false);
  let button!: HTMLElement;

  return (
    <DropdownMenu placement={props.placement ?? "top-end"}>
      {/* The menu hands focus back as it closes, which would leave the name open over the preview. */}
      <Tooltip placement="top" open={named()} onOpenChange={(open) => setNamed(open && button.matches(":hover, :focus-visible"))}>
        <TooltipTrigger<typeof DropdownMenuTrigger>
          as={(triggerProps: object) => (
            <DropdownMenuTrigger<typeof Button>
              {...triggerProps}
              as={(buttonProps) => (
                <Button
                  {...buttonProps}
                  ref={(element: HTMLElement) => {
                    button = element;
                    (buttonProps as { ref?: (element: HTMLElement) => void }).ref?.(element);
                  }}
                  variant="ghost"
                  aria-label={t("Preview on a network")}
                  class={cx(
                    "h-8 gap-0.5 px-1.5 text-foreground hover:text-foreground data-[expanded]:text-foreground",
                    (on() || props.plainZone?.on) && "bg-secondary hover:bg-secondary-hover",
                    props.class,
                  )}
                >
                  <Show when={on()} fallback={<Smartphone class="size-4" stroke-width={2} />}>
                    {(preview) => <PlatformLogo id={preview().network} class="size-4 rounded-[4px]" />}
                  </Show>
                  <Icon name="chevron-down" class="size-5 shrink-0" />
                </Button>
              )}
            />
          )}
        />
        <TooltipPortal>
          <TooltipContent>{on() ? previewName(on()!) : t("Preview on a network")}</TooltipContent>
        </TooltipPortal>
      </Tooltip>
      <DropdownMenuPortal>
        <DropdownMenuContent>
          <PreviewItems {...props} />
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}

export function NetworkPreviewOverlay() {
  return (
    <Show when={currentPreview() || plainZone()}>
      <SceneOverlay preview={currentPreview()} />
    </Show>
  );
}

function SceneOverlay(props: { preview: NetworkPreview | null }) {
  const world = useWorld();
  const active = useActiveScene();
  const roots = useQuery(ChildOf(world.get(Root)!));
  const scene = createMemo(() => (roots(), active() ?? previewedScene(world)));

  return (
    <Show when={scene()} keyed>
      {(entity) => <SceneFrame scene={entity} preview={props.preview} />}
    </Show>
  );
}

/** Where a scene is on screen, in CSS pixels. */
export function useSceneBox(scene: () => Entity) {
  const camera = useCamera();
  const position = useTrait(scene, Position);
  const size = useTrait(scene, Size);

  // Scenes are roots and never rotate, so their Position and Size are their place on the stage.
  return createMemo(() => {
    const { a = 1, d = 1, e = 0, f = 0 } = camera() ?? {};
    const { x = 0, y = 0 } = position() ?? {};
    const { width = 0, height = 0 } = size() ?? {};
    return { x: e + a * x, y: f + d * y, width: a * width, height: d * height };
  });
}

export const boxStyle = (box: Rect): JSX.CSSProperties => ({ left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px` });

/** What a feed needs from the open scene: its picture, to move it, and to play it when it's scrolled to. */
function feedVideo(world: World, scene: Entity, video: () => Rect, stage: () => HTMLElement | null): FeedVideo {
  return {
    stage,
    paint: (copy) => {
      const canvas = world.get(RenderSurface)?.canvas;
      const { x, y, width, height } = video();
      if (!(canvas instanceof HTMLCanvasElement) || !canvas.clientWidth || width < 1 || height < 1) return;
      const scale = canvas.width / canvas.clientWidth;
      copy.width = Math.round(width * scale);
      copy.height = Math.round(height * scale);
      copy.getContext("2d")?.drawImage(canvas, x * scale, y * scale, width * scale, height * scale, 0, 0, copy.width, copy.height);
    },
    enter: () => {
      if (!scene.isAlive() || scene.get(Playback)?.playing) return;
      seekToTimelineEdge(world, "start");
      togglePlayback(world, scene);
    },
    leave: () => {
      if (!scene.isAlive()) return;
      stopPlayback(world, scene);
      seekToTimelineEdge(world, "start");
    },
  };
}

function useStageColor() {
  const world = useWorld();
  const own = useTrait(() => world.get(Root)!, Background);
  const usual = useTrait(world, DefaultBackground);
  return () => {
    const value = own()?.value ?? DEFAULT_BACKGROUND;
    return `#${(value === DEFAULT_BACKGROUND ? usual()?.value ?? value : value).toString(16).padStart(6, "0")}`;
  };
}

function SceneFrame(props: { scene: Entity; preview: NetworkPreview | null }) {
  const world = useWorld();
  const video = useSceneBox(() => props.scene);
  const color = useStageColor();
  let root!: HTMLDivElement;
  const scroll = feedVideo(world, props.scene, video, () => root.parentElement);

  return (
    <div ref={root} class="pointer-events-none absolute inset-0 z-2 overflow-hidden select-none" aria-hidden="true">
      <Show
        when={props.preview}
        fallback={
          <div class="absolute overflow-hidden rounded-lg" style={{ ...boxStyle(video()), "--u": `${video().width / 100}px` }}>
            <SafeArea safe={sharedSafeZone(video().width > video().height)} />
          </div>
        }
      >
        {(preview) => <PreviewScreen preview={preview()} video={video()} length={(value) => `${value}px`} class="rounded-lg" around={color()} feed={feed() ? scroll : undefined} />}
      </Show>
    </div>
  );
}

/** Rounds each scene's corners on screen only. Not while something is selected: its handles are drawn on the same canvas, at those corners. */
export function SceneCorners() {
  const world = useWorld();
  const scenes = useQuery(ChildOf(world.get(Root)!));
  const selection = useSelection();
  const around = useStageColor();

  return (
    <Show when={!selection.nodes().length && currentPreview()?.screen !== null}>
      <div class="pointer-events-none absolute inset-0 z-1 overflow-hidden" aria-hidden="true">
        <For each={scenes().filter((entity) => isScene(entity))}>{(scene) => <Corners scene={scene} color={around()} />}</For>
      </div>
    </Show>
  );
}

function Corners(props: { scene: Entity; color: string }) {
  const video = useSceneBox(() => props.scene);
  const box = () => (currentPreview() ? previewScreen(video(), currentPreview()!.screen) : video());
  return (
    <Show when={!inPhone(currentPreview(), video())}>
      <div class="absolute overflow-hidden" style={boxStyle(box())}>
        <div class="size-full rounded-lg" style={{ "box-shadow": `0 0 0 8px ${props.color}` }} />
      </div>
    </Show>
  );
}

/**
 * The app's screen, buttons and words around a video. `video` is in any units `length` turns
 * into a CSS length, measured from the caller's positioned box.
 */
export function PreviewScreen(props: {
  preview: NetworkPreview;
  video: Rect;
  length(value: number): string;
  class?: string;
  /** The colour behind the phone, over what it cuts off the video. */
  around: string;
  feed?: FeedVideo;
}) {
  return (
    <Show when={inPhone(props.preview, props.video)} fallback={<AppScreen {...props} />}>
      <Phone preview={props.preview} video={props.video} length={props.length} safeZone={shownZone(!!props.feed)} around={props.around} feed={props.feed} />
    </Show>
  );
}

function AppScreen(props: { preview: NetworkPreview; video: Rect; length(value: number): string; class?: string }) {
  const screen = createMemo(() => previewScreen(props.video, props.preview.screen));
  // The video inside the screen, in shares of the screen.
  const inner = createMemo(() => {
    const s = screen();
    const v = props.video;
    if (s.width <= 0 || s.height <= 0) return { left: 0, top: 0, width: 1, height: 1 };
    return { left: (v.x - s.x) / s.width, top: (v.y - s.y) / s.height, width: v.width / s.width, height: v.height / s.height };
  });

  const share = (value: number) => `${value * 100}%`;
  const post = () => props.preview.screen === null;

  return (
    <Show when={screen().width > 1 && screen().height > 1}>
      <div
        class={cx("absolute font-sans leading-tight text-white", !post() && ["overflow-hidden", props.class])}
        style={{
          left: props.length(screen().x),
          top: props.length(screen().y),
          width: props.length(screen().width),
          height: props.length(screen().height),
          "--u": props.length(previewUnit(props.video, props.preview)),
        }}
      >
        <Show when={post()}>
          <PostCard preview={props.preview} phone={false} />
        </Show>
        <div class="absolute inset-0 overflow-hidden rounded-[inherit]">
          <Show when={!post()}>
            <div
              class="absolute"
              style={{
                left: share(inner().left),
                top: share(inner().top),
                width: share(inner().width),
                height: share(inner().height),
                "box-shadow": "0 0 0 100vmax #000",
              }}
            />
          </Show>
          <Show when={safeZone()}>
            <SafeArea safe={props.preview.safe} />
          </Show>
        </div>
        <div class="absolute inset-0 [text-shadow:0_0_calc(var(--u)*0.6)_rgb(0_0_0/0.45)] [&_svg]:drop-shadow-[0_0_calc(var(--u)*0.5)_rgb(0_0_0/0.35)]">
          <Chrome preview={props.preview} phone={false} />
          <ChromeTop preview={props.preview} />
        </div>
      </div>
    </Show>
  );
}

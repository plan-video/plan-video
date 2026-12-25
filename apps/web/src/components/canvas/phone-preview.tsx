/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";
import ArrowDown from "lucide-solid/icons/arrow-down";
import ArrowRight from "lucide-solid/icons/arrow-right";
import Bell from "lucide-solid/icons/bell";
import CirclePlus from "lucide-solid/icons/circle-plus";
import Clapperboard from "lucide-solid/icons/clapperboard";
import Heart from "lucide-solid/icons/heart";
import House from "lucide-solid/icons/house";
import Mail from "lucide-solid/icons/mail";
import MessageCircle from "lucide-solid/icons/message-circle";
import MonitorPlay from "lucide-solid/icons/monitor-play";
import Plus from "lucide-solid/icons/plus";
import Search from "lucide-solid/icons/search";
import SquarePlay from "lucide-solid/icons/square-play";
import SquarePlus from "lucide-solid/icons/square-plus";
import UserRound from "lucide-solid/icons/user-round";
import Users from "lucide-solid/icons/users";

import { PlatformLogo } from "@/components/publish/controls";
import { msg, t } from "@/lib/i18n";
import { PHONE, hasHeader, phoneApp, phoneSafe, phoneScreen, previewUnit } from "@/lib/network-previews";

import { At, Author, Avatar, Chrome, ChromeTop, Glyph, PostCard, SafeArea, Text, useAuthor } from "./network-app";

import type { NetworkPreview } from "@/lib/network-previews";
import type { PlatformId } from "@/lib/social";
import type { IconComponent } from "./network-app";

type Rect = { x: number; y: number; width: number; height: number };

/** The editor's own video, for a feed to scroll to. */
export type FeedVideo = {
  stage(): HTMLElement | null;
  /** Copies the video as it looks now, to move with the feed. */
  paint(copy: HTMLCanvasElement): void;
  enter(): void;
  leave(): void;
};

const cq = (value: number) => `calc(var(--u)*${value})`;
const place = (left: number, top: number, width: number, height: number): JSX.CSSProperties => ({ left: cq(left), top: cq(top), width: cq(width), height: cq(height) });

// Muted on purpose: neither has sound.
const OTHERS = [
  { src: "/site/sunset.mp4", name: "Mia Torres", caption: "🌅 #sunset" },
  { src: "/site/surf.mp4", name: "Leo Hart", caption: "🌊 #surf" },
] as const;

/** Where the user's own video is among them. */
const OWN = 1;

export function Phone(props: {
  preview: NetworkPreview;
  video: Rect;
  length(value: number): string;
  safeZone: boolean;
  around: string;
  feed?: FeedVideo;
}) {
  const screen = createMemo(() => phoneScreen(props.video, props.preview));
  const unit = () => screen().width / 100;
  // In hundredths of the screen's width, from its top left.
  const within = (box: Rect) => ({ left: (box.x - screen().x) / unit(), top: (box.y - screen().y) / unit(), width: box.width / unit(), height: box.height / unit() });
  const app = createMemo(() => within(phoneApp(props.video, props.preview)));
  const video = createMemo(() => within(props.video));

  const story = () => props.preview.chrome === "story";
  const player = () => props.preview.group === "screen" && !story();
  const youtube = () => props.preview.chrome === "youtube";
  const trimmed = () => video().width > app().width + 0.1;

  /** One video's stretch of the feed. */
  const page = createMemo(() => {
    if (story()) return { left: 0, top: 0, width: 100, height: PHONE.height };
    const below = youtube() ? 17 : 0;
    return { left: 0, top: app().top, width: 100, height: app().height + below };
  });

  const scroll = createScroll(() => (story() ? "x" : "y"), () => props.feed);
  const pages = () => (props.feed ? [OTHERS[0], null, OTHERS[1]] : [null]);
  const shift = (index: number) => (props.feed ? index - scroll.at() : 0);

  return (
    <Show when={unit() > 0}>
      <div
        ref={scroll.setScreen}
        class="absolute leading-tight text-white [font-family:-apple-system,BlinkMacSystemFont,'SF_Pro_Text',system-ui,sans-serif]"
        style={{
          left: props.length(screen().x),
          top: props.length(screen().y),
          width: props.length(screen().width),
          height: props.length(screen().height),
          "--u": props.length(unit()),
        }}
      >
        <Show when={trimmed()}>
          <div class="absolute rounded-[calc(var(--u)*17)]" style={{ inset: cq(-2), "box-shadow": `0 0 0 100vmax ${props.around}` }} />
        </Show>
        <div class="absolute rounded-[calc(var(--u)*18.9)] shadow-[0_calc(var(--u)*3)_calc(var(--u)*7)_calc(var(--u)*-2)_rgb(0_0_0/0.5)]" style={{ inset: cq(-PHONE.rim) }} />

        <div class="absolute inset-0 overflow-hidden rounded-[calc(var(--u)*14)]">
          <For each={pages()}>
            {(other, index) => (
              <div
                class="absolute overflow-hidden"
                style={{
                  ...place(0, page().top, page().width, page().height),
                  transform: story() ? `translate3d(${shift(index()) * 100}%,0,0)` : `translate3d(0,${shift(index()) * 100}%,0)`,
                }}
              >
                <Page
                  preview={props.preview}
                  other={other}
                  video={{ ...video(), top: video().top - page().top }}
                  app={{ ...app(), top: app().top - page().top }}
                  unit={player() || story() ? app().width / 100 : previewUnit(props.video, props.preview) / unit()}
                  safeZone={props.safeZone}
                  shown={shift(index()) > -1 && shift(index()) < 1}
                  copying={!!props.feed && scroll.at() !== OWN}
                  moving={scroll.moving()}
                  paint={props.feed?.paint}
                />
              </div>
            )}
          </For>

          <Show when={props.preview.group === "feed"}>
            <div
              class="absolute inset-x-0 overflow-hidden bg-black"
              style={{ top: cq(page().top + page().height * (1 + shift(pages().length - 1))), height: cq(PHONE.height * 2) }}
            >
              <NextPost />
              <NextPost />
              <NextPost />
            </div>
          </Show>

          <Show when={!player()}>
            <div class="absolute inset-x-0 top-0 bg-black" style={{ height: cq(story() ? PHONE.status : page().top) }} />
          </Show>
          <Show when={player()}>
            <div class="absolute inset-x-0 [text-shadow:0_0_calc(var(--u)*0.6)_rgb(0_0_0/0.45)]" style={{ top: cq(PHONE.status - 3.5) }}>
              <ChromeTop preview={props.preview} />
            </div>
          </Show>
          <Show when={hasHeader(props.preview)}>
            <At left={5} right={5} top={PHONE.status} class="flex items-center justify-between">
              <Avatar size={7} />
              <PlatformLogo id={props.preview.network} class="size-[calc(var(--u)*7)] rounded-[calc(var(--u)*1.8)]" />
              <Glyph icon={Search} size={6} />
            </At>
          </Show>
          <Show when={!story()}>
            <TabBar network={props.preview.network} />
          </Show>
          <StatusBar />
          <Show when={props.feed && !scroll.used()}>
            <div class="absolute inset-x-0 flex justify-center" style={{ top: cq(props.preview.group === "feed" ? 180 : 118) }}>
              <span
                class="flex items-center rounded-full bg-white font-semibold text-black shadow-[0_calc(var(--u)*0.8)_calc(var(--u)*4)_rgb(0_0_0/0.35)]"
                style={{ gap: cq(1.6), padding: `${cq(2.4)} ${cq(4.4)}`, "font-size": cq(3.7) }}
              >
                {t("Scroll to see your video")}
                <Glyph icon={story() ? ArrowRight : ArrowDown} size={4.2} />
              </span>
            </div>
          </Show>
          <Show when={props.feed && scroll.at() !== OWN}>
            <div class="pointer-events-auto absolute inset-0 cursor-grab touch-none active:cursor-grabbing" onPointerDown={scroll.press} onPointerUp={scroll.release} />
          </Show>
          <div class="absolute left-1/2 -translate-x-1/2 rounded-full bg-white" style={{ bottom: cq(2), width: cq(34.6), height: cq(1.24) }} />
        </div>
        <Hardware />
      </div>
    </Show>
  );
}

const SCROLL_MS = 460;
/** A trackpad keeps sending its glide: the next scroll starts after this long without one. */
const GLIDE_GAP_MS = 140;
const LEAST_WHEEL = 12;
const LEAST_DRAG = 24;

/** Which video of the feed is on screen; between two of them while it scrolls. */
function createScroll(axis: () => "x" | "y", feed: () => FeedVideo | undefined) {
  const [at, setAt] = createSignal(0);
  const [moving, setMoving] = createSignal(false);
  const [used, setUsed] = createSignal(false);
  const [screen, setScreen] = createSignal<HTMLElement>();
  let frame = 0;
  let lastWheel = 0;
  let pressed: { x: number; y: number } | null = null;

  const go = (by: number) => {
    const from = at();
    const to = Math.min(OTHERS.length, Math.max(0, Math.round(from) + by));
    if (moving() || to === from) return;
    setUsed(true);
    setMoving(true);
    const started = performance.now();
    const length = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : SCROLL_MS;
    const step = (now: number) => {
      const done = Math.min(1, Math.max(0, now - started) / length);
      setAt(done === 1 ? to : from + (to - from) * (1 - (1 - done) ** 4));
      if (done < 1) {
        frame = requestAnimationFrame(step);
        return;
      }
      setMoving(false);
      if (to === OWN) feed()?.enter();
      else if (from === OWN) feed()?.leave();
    };
    frame = requestAnimationFrame(step);
  };

  const handleWheel = (event: WheelEvent) => {
    if (!feed() || event.ctrlKey || event.metaKey) return;
    if (!(event.target instanceof Node) || !feed()!.stage()?.contains(event.target)) return;
    const box = screen()?.getBoundingClientRect();
    if (!box || event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) return;
    event.preventDefault();
    event.stopPropagation();
    const now = performance.now();
    const gliding = now - lastWheel < GLIDE_GAP_MS;
    const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    // A slow start is too small to count, and must not pass for the glide of a scroll already made.
    if (!gliding && Math.abs(delta) * (event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 40) < LEAST_WHEEL) return;
    lastWheel = now;
    if (!gliding) go(Math.sign(delta));
  };

  // On the user's own video the arrows move the selected layer.
  const handleKey = (event: KeyboardEvent) => {
    if (!feed() || at() === OWN || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    const by = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    event.preventDefault();
    event.stopPropagation();
    go(by);
  };

  createEffect(
    on(
      () => !!feed(),
      (scrolling, was) => {
        if (scrolling) {
          setAt(0);
          setUsed(false);
          feed()!.leave();
        } else if (was) {
          cancelAnimationFrame(frame);
          setMoving(false);
        }
      },
    ),
  );
  onMount(() => {
    window.addEventListener("wheel", handleWheel, { capture: true, passive: false });
    window.addEventListener("keydown", handleKey, true);
  });
  onCleanup(() => {
    cancelAnimationFrame(frame);
    window.removeEventListener("wheel", handleWheel, true);
    window.removeEventListener("keydown", handleKey, true);
  });

  return {
    at,
    moving,
    used,
    setScreen,
    press: (event: PointerEvent & { currentTarget: HTMLElement }) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      pressed = { x: event.clientX, y: event.clientY };
    },
    release: (event: PointerEvent) => {
      if (!pressed) return;
      const by = axis() === "x" ? pressed.x - event.clientX : pressed.y - event.clientY;
      pressed = null;
      // A plain click goes to the user's own video.
      go(Math.abs(by) < LEAST_DRAG ? Math.sign(OWN - at()) : Math.sign(by));
    },
  };
}

type Box = { left: number; top: number; width: number; height: number };

/** A video with the app's words and buttons on it. The user's own is a hole over the editor's canvas, or a copy of it while the feed moves. */
function Page(props: {
  preview: NetworkPreview;
  other: (typeof OTHERS)[number] | null;
  video: Box;
  app: Box;
  /** What the app's words are sized in, against the phone's. */
  unit: number;
  safeZone: boolean;
  shown: boolean;
  copying: boolean;
  moving: boolean;
  paint?: FeedVideo["paint"];
}) {
  const post = () => props.preview.screen === null;
  const youtube = () => props.preview.chrome === "youtube";
  const around = () => (post() ? props.video : props.app);
  const slot = () => (props.other && !post() ? props.app : props.video);
  const round = () => (props.preview.chrome === "story" ? cq(2.6) : undefined);
  const box = (value: Box) => place(value.left, value.top, value.width, value.height);

  const content = () => (
    <>
      <div class="absolute" style={{ ...box(around()), "--phone": "var(--u)" }}>
        <div class="absolute inset-0" style={{ "--u": `calc(var(--phone)*${props.unit * (youtube() ? 1.8 : 1)})` }}>
          <Show when={post()}>
            <PostCard preview={props.preview} phone />
          </Show>
          <div class="absolute inset-0 overflow-hidden" style={{ "border-radius": round() }}>
            <Show when={props.safeZone && !props.other}>
              <SafeArea safe={phoneSafe(props.preview)} />
            </Show>
          </div>
          <div class="absolute inset-0 [text-shadow:0_0_calc(var(--u)*0.6)_rgb(0_0_0/0.45)] [&_svg]:drop-shadow-[0_0_calc(var(--u)*0.5)_rgb(0_0_0/0.35)]">
            <Chrome preview={props.preview} phone />
          </div>
        </div>
      </div>
      <Show when={youtube()}>
        <VideoDetails top={props.app.top + props.app.height} />
      </Show>
    </>
  );

  return (
    <>
      <Show
        when={props.other}
        fallback={
          <>
            <div class="absolute" style={{ ...box(props.video), "border-radius": round(), "box-shadow": "0 0 0 100vmax #000" }} />
            <Show when={props.copying && props.paint}>
              {(paint) => <Copy style={{ ...box(props.video), "border-radius": round() }} paint={paint()} live={props.moving} />}
            </Show>
          </>
        }
      >
        {(other) => (
          <div class="absolute inset-0 bg-black">
            <OtherVideo src={other().src} playing={props.shown} style={{ ...box(slot()), "border-radius": round() }} />
          </div>
        )}
      </Show>
      <Show when={props.other} fallback={content()}>
        {(other) => <Author.Provider value={other}>{content()}</Author.Provider>}
      </Show>
    </>
  );
}

function OtherVideo(props: { src: string; playing: boolean; style: JSX.CSSProperties }) {
  let video!: HTMLVideoElement;
  createEffect(() => {
    if (props.playing) void video.play().catch(() => {});
    else video.pause();
  });
  return <video ref={video} src={props.src} class="absolute object-cover" style={props.style} muted loop playsinline preload="auto" />;
}

/** Long enough for the editor to draw the video's first frame after it is rewound. */
const SETTLE_MS = 700;

function Copy(props: { style: JSX.CSSProperties; paint: FeedVideo["paint"]; live: boolean }) {
  let canvas!: HTMLCanvasElement;
  let frame = 0;
  createEffect(() => {
    const live = props.live;
    const until = performance.now() + SETTLE_MS;
    cancelAnimationFrame(frame);
    const step = () => {
      props.paint(canvas);
      if (live || performance.now() < until) frame = requestAnimationFrame(step);
    };
    step();
  });
  onCleanup(() => cancelAnimationFrame(frame));
  return <canvas ref={canvas} class="absolute" style={props.style} />;
}

type Tab = { icon: IconComponent; label?: string; fill?: boolean };

const TABS: Record<string, Tab[]> = {
  tiktok: [{ icon: House, label: msg("Home"), fill: true }, { icon: Users, label: msg("Friends") }, { icon: Plus }, { icon: MessageCircle, label: msg("Inbox") }, { icon: UserRound, label: msg("Profile") }],
  youtube: [{ icon: House, label: msg("Home") }, { icon: SquarePlay, label: "Shorts" }, { icon: CirclePlus }, { icon: MonitorPlay, label: msg("Subscriptions") }],
  facebook: [{ icon: House, label: msg("Home") }, { icon: Clapperboard, label: "Reels" }, { icon: Users, label: msg("Friends") }, { icon: Bell, label: msg("Notifications") }],
  linkedin: [{ icon: House, label: msg("Home") }, { icon: Users, label: msg("Network") }, { icon: SquarePlus, label: msg("Create") }, { icon: Bell, label: msg("Notifications") }],
  instagram: [{ icon: House, fill: true }, { icon: Search }, { icon: SquarePlus }, { icon: Clapperboard }],
  threads: [{ icon: House, fill: true }, { icon: Search }, { icon: SquarePlus }, { icon: Heart }],
  x: [{ icon: House, fill: true }, { icon: Search }, { icon: Bell }, { icon: Mail }],
  bluesky: [{ icon: House, fill: true }, { icon: Search }, { icon: MessageCircle }, { icon: Bell }],
  pinterest: [{ icon: House, fill: true }, { icon: Search }, { icon: Plus }, { icon: MessageCircle }],
} satisfies Partial<Record<PlatformId, Tab[]>>;

function TabBar(props: { network: PlatformId }) {
  const tabs = () => TABS[props.network] ?? [];
  const labelled = () => tabs().some((tab) => tab.label);

  return (
    <div class="absolute inset-x-0 bottom-0 border-t border-white/12 bg-black" style={{ height: cq(PHONE.tabs) }}>
      <div class="grid auto-cols-fr grid-flow-col" style={{ height: cq(12), padding: `0 ${cq(1)}` }}>
        <For each={tabs()}>
          {(tab) => (
            <span class="flex min-w-0 flex-col items-center justify-center" style={{ gap: cq(0.7) }}>
              <Show when={props.network === "tiktok" && !tab.label} fallback={<Glyph icon={tab.icon} size={labelled() && !tab.label ? 8.4 : 6} fill={tab.fill} />}>
                <CreateKey />
              </Show>
              <Show when={tab.label}>{(label) => <Text size={2.5} class="max-w-full font-medium">{t(label())}</Text>}</Show>
            </span>
          )}
        </For>
        <Show when={tabs().length < 5}>
          <span class="flex min-w-0 flex-col items-center justify-center" style={{ gap: cq(0.7) }}>
            <Avatar size={6} />
            <Show when={labelled()}>
              <Text size={2.5} class="max-w-full font-medium">{t("Profile")}</Text>
            </Show>
          </span>
        </Show>
      </div>
    </div>
  );
}

function CreateKey() {
  return (
    <span class="relative block" style={{ width: cq(11), height: cq(7) }}>
      <span class="absolute inset-y-0 left-0 w-3/4 rounded-[calc(var(--u)*2)] bg-[#25f4ee]" />
      <span class="absolute inset-y-0 right-0 w-3/4 rounded-[calc(var(--u)*2)] bg-[#fe2c55]" />
      <span class="absolute inset-y-0 grid place-items-center rounded-[calc(var(--u)*2)] bg-white text-black" style={{ left: cq(0.9), right: cq(0.9) }}>
        <Glyph icon={Plus} size={5} />
      </span>
    </span>
  );
}

function VideoDetails(props: { top: number }) {
  const author = useAuthor();
  return (
    <div class="absolute inset-x-0 flex items-center bg-black" style={{ top: cq(props.top), height: cq(17), gap: cq(3), padding: `0 ${cq(4)}` }}>
      <Avatar size={9} />
      <div class="min-w-0 flex-1">
        <Text size={4} class="font-semibold">{author().caption}</Text>
        <Text size={3.2} class="text-white/55">{author().name}</Text>
      </div>
    </div>
  );
}

function NextPost() {
  return (
    <div class="flex flex-col border-t border-white/10" style={{ gap: cq(3), padding: cq(4) }}>
      <div class="flex items-center" style={{ gap: cq(3) }}>
        <div class="rounded-full bg-white/12" style={{ width: cq(9), height: cq(9) }} />
        <div class="flex flex-col" style={{ gap: cq(1.6) }}>
          <div class="rounded-full bg-white/12" style={{ width: cq(28), height: cq(2.2) }} />
          <div class="rounded-full bg-white/8" style={{ width: cq(16), height: cq(2) }} />
        </div>
      </div>
      <div class="rounded-[calc(var(--u)*3)] bg-white/8" style={{ height: cq(50) }} />
    </div>
  );
}

function StatusBar() {
  return (
    <div class="absolute inset-x-0 top-0 [text-shadow:0_0_calc(var(--u)*0.8)_rgb(0_0_0/0.25)]" style={{ height: cq(PHONE.status) }}>
      <span class="absolute text-center font-semibold tracking-[-0.01em]" style={{ left: cq(7), width: cq(20), top: cq(8), "font-size": cq(4.25), "line-height": 1, transform: "translateY(-50%)" }}>
        9:41
      </span>
      {/* Drawn in the points iOS gives it: 19 by 12 for the bars, 17 for Wi-Fi, 27 for the battery. */}
      <svg viewBox="0 0 78 13" fill="currentColor" class="absolute" style={{ left: cq(72.6), top: cq(6.4), width: cq(19.4), height: cq(3.23) }}>
        <rect x="0" y="8" width="3.2" height="4.3" rx="0.9" />
        <rect x="5.1" y="5.6" width="3.2" height="6.7" rx="0.9" />
        <rect x="10.2" y="3" width="3.2" height="9.3" rx="0.9" />
        <rect x="15.3" y="0.3" width="3.2" height="12" rx="0.9" />
        <path d="M34.1 2.9c2.4 0 4.7.9 6.4 2.6.1.1.4.1.5 0l1.3-1.3c.1-.1.1-.4 0-.5a11.8 11.8 0 0 0-16.4 0c-.1.1-.1.4 0 .5l1.3 1.3c.1.1.4.1.5 0a9.3 9.3 0 0 1 6.4-2.6Zm0 4.1c1.3 0 2.6.5 3.5 1.4.2.1.4.1.5 0l1.3-1.3c.2-.2.2-.4 0-.5a7.8 7.8 0 0 0-10.6 0c-.2.1-.2.3 0 .5l1.3 1.3c.1.1.3.1.5 0 .9-.9 2.2-1.4 3.5-1.4Zm2.6 3c.1-.2.1-.4 0-.5a4 4 0 0 0-5.2 0c-.1.1-.1.3 0 .5l2.3 2.3c.2.2.4.2.6 0Z" />
        <rect x="49.5" y="0.5" width="24" height="12" rx="3.8" fill="none" stroke="currentColor" stroke-opacity="0.4" />
        <rect x="51" y="2" width="21" height="9" rx="2.5" />
        <path d="M75 4.6v4.1a2.2 2.2 0 0 0 0-4.1Z" opacity="0.5" />
      </svg>
    </div>
  );
}

/** Apple's corner, which bends sooner and more softly than a circle's quarter. */
function softRect(x: number, y: number, width: number, height: number, r: number): string {
  const right = x + width;
  const bottom = y + height;
  const [a, b, c, d, e, f, g, h, i, j] = [1.52866, 1.08849, 0.86841, 0.66993, 0.0655, 0.63149, 0.07491, 0.37282, 0.16906, 0.07491].map((share) => share * r) as [number, number, number, number, number, number, number, number, number, number];
  return [
    `M${x + a} ${y}H${right - a}`,
    `C${right - b} ${y} ${right - c} ${y} ${right - d} ${y + e}L${right - f} ${y + g}C${right - h} ${y + i} ${right - i} ${y + h} ${right - j} ${y + f}C${right} ${y + c} ${right} ${y + b} ${right} ${y + a}`,
    `V${bottom - a}`,
    `C${right} ${bottom - b} ${right} ${bottom - c} ${right - j} ${bottom - f}C${right - i} ${bottom - h} ${right - h} ${bottom - i} ${right - f} ${bottom - g}L${right - d} ${bottom - e}C${right - c} ${bottom} ${right - b} ${bottom} ${right - a} ${bottom}`,
    `H${x + a}`,
    `C${x + b} ${bottom} ${x + c} ${bottom} ${x + d} ${bottom - e}L${x + f} ${bottom - g}C${x + h} ${bottom - i} ${x + i} ${bottom - h} ${x + j} ${bottom - f}C${x} ${bottom - c} ${x} ${bottom - b} ${x} ${bottom - a}`,
    `V${y + a}`,
    `C${x} ${y + b} ${x} ${y + c} ${x + j} ${y + f}C${x + i} ${y + h} ${x + h} ${y + i} ${x + f} ${y + g}L${x + d} ${y + e}C${x + c} ${y} ${x + b} ${y} ${x + a} ${y}Z`,
  ].join("");
}

const SCREEN_RADIUS = 15.4;
const SCREEN = softRect(0, 0, 100, PHONE.height, SCREEN_RADIUS);
/** The outline of the front, this far out from the screen. */
const outline = (out: number) => softRect(-out, -out, 100 + out * 2, PHONE.height + out * 2, SCREEN_RADIUS + out);

const KEYS = [
  { x: -4.15, y: 41.5, height: 9.6 },
  { x: -4.15, y: 62.5, height: 16.5 },
  { x: -4.15, y: 84.8, height: 16.5 },
  { x: 103, y: 71, height: 27 },
];
const SEAMS = [
  { x: -3.46, y: 26, width: 1.4, height: 1.2 },
  { x: 102.06, y: 26, width: 1.4, height: 1.2 },
  { x: -3.46, y: PHONE.height - 27, width: 1.4, height: 1.2 },
  { x: 102.06, y: PHONE.height - 27, width: 1.4, height: 1.2 },
  { x: 77, y: -3.46, width: 1.2, height: 1.4 },
  { x: 22, y: PHONE.height + 2.06, width: 1.2, height: 1.4 },
];

/** The phone itself: a brushed titanium band, black glass with the screen cut out of it, the keys and the Dynamic Island. */
function Hardware() {
  return (
    <svg viewBox={`-5 -5 110 ${PHONE.height + 10}`} class="absolute" style={place(-5, -5, 110, PHONE.height + 10)}>
      <defs>
        <linearGradient id="phone-band" gradientUnits="userSpaceOnUse" x1="-3.5" y1="-3.5" x2="103.5" y2={PHONE.height + 3.5}>
          <stop offset="0" stop-color="#d9d3c9" />
          <stop offset="0.07" stop-color="#8d877e" />
          <stop offset="0.2" stop-color="#b5aea3" />
          <stop offset="0.38" stop-color="#7f7a72" />
          <stop offset="0.52" stop-color="#a9a298" />
          <stop offset="0.7" stop-color="#77726a" />
          <stop offset="0.88" stop-color="#aba499" />
          <stop offset="0.95" stop-color="#6d6861" />
          <stop offset="1" stop-color="#c4bdb2" />
        </linearGradient>
        <linearGradient id="phone-shine" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity="0.85" />
          <stop offset="0.18" stop-color="#fff" stop-opacity="0.12" />
          <stop offset="0.5" stop-color="#fff" stop-opacity="0.35" />
          <stop offset="0.8" stop-color="#fff" stop-opacity="0.06" />
          <stop offset="1" stop-color="#fff" stop-opacity="0.6" />
        </linearGradient>
        <linearGradient id="phone-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity="0.34" />
          <stop offset="0.16" stop-color="#fff" stop-opacity="0.03" />
          <stop offset="0.84" stop-color="#fff" stop-opacity="0.02" />
          <stop offset="1" stop-color="#fff" stop-opacity="0.2" />
        </linearGradient>
        <linearGradient id="phone-key" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#57534d" />
          <stop offset="0.06" stop-color="#b8b1a6" />
          <stop offset="0.5" stop-color="#8b857c" />
          <stop offset="0.94" stop-color="#a39c92" />
          <stop offset="1" stop-color="#46423d" />
        </linearGradient>
        <radialGradient id="phone-lens">
          <stop offset="0" stop-color="#05070d" />
          <stop offset="0.32" stop-color="#080d1c" />
          <stop offset="0.55" stop-color="#111b36" />
          <stop offset="0.7" stop-color="#0a0f1f" />
          <stop offset="0.86" stop-color="#15171d" />
          <stop offset="1" stop-color="#050506" />
        </radialGradient>
      </defs>
      <For each={KEYS}>{(key) => <rect x={key.x} y={key.y} width="1.15" height={key.height} rx="0.42" fill="url(#phone-key)" />}</For>
      <path fill-rule="evenodd" d={outline(PHONE.rim) + SCREEN} fill="url(#phone-band)" />
      <For each={SEAMS}>{(seam) => <rect {...seam} fill="#4b4741" fill-opacity="0.7" />}</For>
      <path d={outline(PHONE.rim - 0.09)} fill="none" stroke="#2c2a27" stroke-width="0.18" />
      <path d={outline(PHONE.rim - 0.42)} fill="none" stroke="url(#phone-shine)" stroke-width="0.26" />
      <path fill-rule="evenodd" d={outline(2.2) + SCREEN} fill="#030304" />
      <path d={outline(2.2)} fill="none" stroke="#1a1917" stroke-width="0.3" />
      <path d={outline(1.95)} fill="none" stroke="url(#phone-glass)" stroke-width="0.22" />
      <path d={SCREEN} fill="none" stroke="#000" stroke-width="0.3" />
      <rect x="34.45" y="3.45" width="31.1" height="9.2" rx="4.6" fill="#000" stroke="#fff" stroke-opacity="0.07" stroke-width="0.14" />
      <circle cx="60.7" cy="8.05" r="2.3" fill="url(#phone-lens)" />
      <ellipse cx="60" cy="7.3" rx="0.5" ry="0.3" fill="#9db4ff" fill-opacity="0.22" transform="rotate(-35 60 7.3)" />
    </svg>
  );
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import ArrowUp from "lucide-solid/icons/arrow-up";
import CornerDownRight from "lucide-solid/icons/corner-down-right";
import Download from "lucide-solid/icons/download";
import Link2 from "lucide-solid/icons/link";
import LoaderCircle from "lucide-solid/icons/loader-circle";
import Moon from "lucide-solid/icons/moon";
import Pause from "lucide-solid/icons/pause";
import Play from "lucide-solid/icons/play";
import Sun from "lucide-solid/icons/sun";
import Volume2 from "lucide-solid/icons/volume-2";
import VolumeX from "lucide-solid/icons/volume-x";
import Upload from "lucide-solid/icons/upload";
import X from "lucide-solid/icons/x";
import { For, Index, Show, createEffect, createSignal, on, onCleanup, onMount } from "solid-js";
import { toast } from "somoto";

import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { createFileDrop } from "@/components/clips/upload-clips";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth";
import { cx } from "@/lib/cva";
import {
  EMOTE_LENGTH,
  clipOfLink,
  EMOTE_TARGETS,
  LONGEST_EMOTE,
  SHORTEST_EMOTE,
  TOP_FPS,
  emoteGif,
  forgetEmote,
  frameTimes,
  keepEmote,
  recentEmotes,
  type EmoteTarget,
  type RecentEmote,
} from "@/lib/emotes";
import { msg, t } from "@/lib/i18n";
import { TWITCH_BADGES } from "@/lib/live-chat";
import { downloadObject } from "@/utils/browser";

const CARD = "min-w-0 rounded-xl bg-(--plane-layer-1) inset-ring inset-ring-(--plane-border-subtle)";
const CARD_TITLE = "text-[15px] leading-5 font-semibold text-(--plane-text-primary)";
const THUMBS = 10;
const LEAST_CROP = 24;

type Badge = "broadcaster" | "moderator" | "vip" | "founder" | "subscriber" | "prime";
const badgeOf = (id: Badge) => TWITCH_BADGES.find((badge) => badge.id === id)!;

/** Made-up chatters; `light` is the name's colour on a light chat where the dark one would be hard to read. */
const CHAT_LINES: { name: string; color: string; light: string; text: string; say?: boolean; emotes: number; reply?: { name: string; text: string }; highlight?: boolean; badges?: Badge[] }[] = [
  { name: "vexa_live", color: "#00ff7f", light: "#15803d", text: "+1", emotes: 1, badges: ["subscriber"] },
  { name: "dano", color: "#ff8c00", light: "#c2410c", text: "", emotes: 2 },
  { name: "theo_m", color: "#8a2be2", light: "#7c3aed", text: "???", emotes: 0 },
  { name: "mira_oo", color: "#ff69b4", light: "#be185d", text: "", emotes: 3, badges: ["founder"] },
  { name: "juno_x", color: "#1e90ff", light: "#1d4ed8", text: "", emotes: 2, badges: ["moderator", "subscriber"] },
  { name: "tobi_gg", color: "#daa520", light: "#a16207", text: "W", emotes: 0 },
  { name: "kaiwo", color: "#ff7f50", light: "#c2410c", text: "LMAOOO", emotes: 1, badges: ["vip"] },
  { name: "lumen_rae", color: "#00c8af", light: "#0f766e", text: msg("Clip it!"), say: true, emotes: 1, reply: { name: "kaiwo", text: "LMAOOO" }, badges: ["moderator"] },
  { name: "nightowl_tv", color: "#a970ff", light: "#7c3aed", text: "GG", emotes: 0, badges: ["subscriber"] },
  { name: "pixelmage", color: "#ff4f5a", light: "#d92d3a", text: msg("No way"), say: true, emotes: 1, badges: ["prime"] },
  { name: "sammy_codes", color: "#f5d90a", light: "#a17c00", text: msg("That's amazing!"), say: true, emotes: 0 },
  { name: "reese_plays", color: "#9acd32", light: "#4d7c0f", text: msg("Best emote yet"), say: true, emotes: 1, highlight: true, badges: ["vip", "subscriber"] },
  { name: "frostbyte", color: "#3ec7ff", light: "#0a7fb0", text: "", emotes: 4, badges: ["subscriber"] },
];

/** A square on the source video, in its own pixels. */
type Crop = { x: number; y: number; side: number };

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function clockOf(seconds: number) {
  const whole = Math.max(0, seconds);
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${(whole - minutes * 60).toFixed(1).padStart(4, "0")}`;
}

/** How long a hidden video may take to load or seek before the work gives up, so a stuck one can't hold the page. */
const VIDEO_WAIT = 15_000;

function seekTo(video: HTMLVideoElement, at: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      video.removeEventListener("seeked", done);
      video.removeEventListener("error", failed);
    };
    const done = () => {
      stop();
      resolve();
    };
    const failed = () => {
      stop();
      reject(new Error("video"));
    };
    const timer = setTimeout(failed, VIDEO_WAIT);
    video.addEventListener("seeked", done);
    video.addEventListener("error", failed);
    video.currentTime = at;
  });
}

function letGo(video: HTMLVideoElement) {
  video.removeAttribute("src");
  video.load();
}

function loadedVideo(url: string): Promise<HTMLVideoElement> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      letGo(video);
      reject(new Error("video"));
    }, VIDEO_WAIT);
    video.addEventListener("loadeddata", () => (clearTimeout(timer), resolve(video)), { once: true });
    video.addEventListener("error", () => (clearTimeout(timer), reject(new Error("video"))), { once: true });
    video.src = url;
    // iOS Safari only fetches a video that isn't on the page when asked to.
    video.load();
  });
}

/** What the editor shows: the sample until someone brings their own. */
type Source = { url: string; name: string; sample?: boolean; crop?: Crop; start?: number };

// Shown until a link or a file is given, cropped to the face so the page shows what it makes.
const SAMPLE: Source = { url: "/site/emote-sample.mp4", name: "sample", sample: true, crop: { x: 180, y: 15, side: 330 }, start: 0 };

const PILL =
  "inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-(--plane-text-tertiary) outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring";

export function DashboardEmotesView() {
  const auth = useAuth();
  const owner = () => (auth.isGuest() ? undefined : auth.user()?.id);
  const [source, setSource] = createSignal<Source>(SAMPLE);
  const [recent, setRecent] = createSignal<RecentEmote[]>([]);
  const [link, setLink] = createSignal("");
  const [fetching, setFetching] = createSignal(false);

  const reload = () => void recentEmotes(owner()).then(setRecent, () => setRecent([]));
  createEffect(on(owner, reload));

  const show = (next: Source) => {
    const before = source();
    setSource(next);
    if (!before.sample) URL.revokeObjectURL(before.url);
  };
  onCleanup(() => !source().sample && URL.revokeObjectURL(source().url));

  let input!: HTMLInputElement;
  const pick = (files: File[]) => {
    const video = files.find((one) => one.type.startsWith("video/") || /\.(mp4|mov|webm|mkv|m4v)$/i.test(one.name));
    if (video) show({ url: URL.createObjectURL(video), name: `${video.name}|${video.size}` });
    else if (files.length) toast(t("Pick a video file"));
  };
  const drop = createFileDrop(pick);

  let linkInput: HTMLInputElement | undefined;
  let asking: AbortController | undefined;
  onCleanup(() => asking?.abort());
  const fromLink = async () => {
    const id = clipOfLink(link());
    if (!id) {
      toast(t("Paste a link to a clip on Twitch or Kick."));
      return;
    }
    asking?.abort();
    asking = new AbortController();
    setFetching(true);
    try {
      const { fetchStretch } = await import("@/lib/stream-clips");
      // A clip comes whole, whatever stretch is asked for.
      const video = { id, title: "", seconds: 60, channel: "", login: "", game: "" };
      const { file } = await fetchStretch(video, 0, 60, { signal: asking.signal });
      show({ url: URL.createObjectURL(file), name: id });
      setLink("");
    } catch (error) {
      if (asking.signal.aborted || auth.isGuest()) return;
      toast(error instanceof Error && error.message ? error.message : t("The clip couldn't be read. Try again in a moment."));
    } finally {
      setFetching(false);
    }
  };

  return (
    <div class="relative flex min-h-0 flex-1 flex-col" {...drop.handlers}>
      <DashboardPageHeader />
      <input
        ref={input}
        type="file"
        accept="video/*"
        class="hidden"
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = "";
          pick(files);
        }}
      />
      <div class="min-h-0 flex-1 overflow-y-auto">
        <section class="px-8 pt-[clamp(32px,6vh,72px)] pb-2 max-md:px-4 max-md:pt-8">
          <div class="mx-auto flex max-w-[600px] flex-col items-center text-center">
            <h1 class="text-[36px] leading-[1.1] font-normal tracking-[-0.03em] text-balance text-foreground max-md:text-[28px]">{t("Create animated emotes")}</h1>
            <p class="mt-3 text-[15px] leading-6 text-(--plane-text-secondary)">{t("Paste a Twitch or Kick clip link, or use a video from your computer.")}</p>
            <form
              class="mt-8 flex h-14 w-full cursor-text items-center gap-2.5 rounded-2xl border border-(--plane-border-subtle-1) bg-(--plane-layer-2) pr-2.5 pl-4.5 text-left transition-[border-color,box-shadow] focus-within:border-(--plane-border-strong) max-md:mt-6"
              onClick={(event) => {
                if (!(event.target as Element).closest("button, input")) linkInput?.focus();
              }}
              onSubmit={(event) => {
                event.preventDefault();
                void fromLink();
              }}
            >
              <Link2 class="size-[18px] shrink-0 text-(--plane-text-placeholder)" />
              <input
                ref={linkInput}
                type="text"
                inputmode="url"
                value={link()}
                onInput={(event) => setLink(event.currentTarget.value)}
                placeholder={t("Paste a Twitch or Kick clip link")}
                aria-label={t("Clip link")}
                spellcheck={false}
                autocomplete="off"
                disabled={fetching()}
                class="h-full min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-(--plane-text-placeholder)"
              />
              <Button
                type="submit"
                class="size-[34px] shrink-0 rounded-full p-0 disabled:bg-(--plane-layer-3) disabled:bg-none disabled:text-(--plane-text-placeholder) disabled:opacity-100 disabled:shadow-none"
                disabled={!link().trim() || fetching()}
                aria-label={t("Create emote")}
                title={t("Create emote")}
              >
                <Show when={fetching()} fallback={<ArrowUp class="size-4" />}>
                  <LoaderCircle class="size-4 animate-spin" />
                </Show>
              </Button>
            </form>
            <div class="mt-3.5 flex flex-wrap justify-center gap-1">
              <button type="button" class={PILL} onClick={() => input.click()}>
                <Upload class="size-4 shrink-0" />
                <span class="truncate">{t("Upload a video")}</span>
              </button>
            </div>
          </div>
        </section>
        <Show when={source()} keyed>
          {(chosen) => (
            <EmoteStudio
              source={chosen}
              recent={recent()}
              onMade={(emote) => void keepEmote(owner(), emote).then(reload)}
              onForget={(id) => void forgetEmote(owner(), id).then(reload)}
              onBroken={() => {
                show(SAMPLE);
                toast(t("This video can't be played in your browser. Try an MP4."));
              }}
            />
          )}
        </Show>
      </div>
      <Show when={drop.over()}>
        <div class="pointer-events-none absolute inset-2 top-13 z-30 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-background/85 text-sm text-foreground">
          {t("Drop the video here")}
        </div>
      </Show>
    </div>
  );
}

function EmoteStudio(props: { source: Source; recent: RecentEmote[]; onMade(emote: RecentEmote): void; onForget(id: string): void; onBroken(): void }) {
  const url = props.source.url;

  let video!: HTMLVideoElement;
  let stage!: HTMLDivElement;
  let preview!: HTMLCanvasElement;
  const copies = new Set<HTMLCanvasElement>();

  const [duration, setDuration] = createSignal(0);
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  const [shown, setShown] = createSignal({ width: 0, height: 0 });
  const [start, setStart] = createSignal(0);
  const [length, setLength] = createSignal(EMOTE_LENGTH);
  const [crop, setCrop] = createSignal<Crop>({ x: 0, y: 0, side: 0 });
  const [playing, setPlaying] = createSignal(false);
  const [muted, setMuted] = createSignal(true);
  const [now, setNow] = createSignal(0);
  const [thumbs, setThumbs] = createSignal<string[]>([]);
  const [busy, setBusy] = createSignal<EmoteTarget | null>(null);
  const [tooBig, setTooBig] = createSignal<EmoteTarget | null>(null);
  const [chat, setChat] = createSignal<"dark" | "light">("dark");
  const dark = () => chat() === "dark";
  const [pick, setPick] = createSignal<EmoteTarget>("twitch");

  const end = () => start() + length();

  const paint = () => {
    const ctx = preview.getContext("2d");
    const box = crop();
    if (!ctx || video.readyState < 2 || box.side <= 0) return;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(video, box.x, box.y, box.side, box.side, 0, 0, preview.width, preview.height);
    for (const copy of copies) {
      const other = copy.getContext("2d");
      if (!other) continue;
      other.imageSmoothingQuality = "high";
      other.clearRect(0, 0, copy.width, copy.height);
      other.drawImage(preview, 0, 0, copy.width, copy.height);
    }
  };

  const keepInRange = () => {
    const at = video.currentTime;
    if (at < start() - 0.05 || at >= end()) video.currentTime = start();
    setNow(video.currentTime);
  };

  let frameRequest = 0;
  const onFrame = () => {
    keepInRange();
    paint();
    if (!video.paused) frameRequest = video.requestVideoFrameCallback(onFrame);
  };

  const play = () => {
    keepInRange();
    void video.play().catch(() => setPlaying(false));
  };

  onMount(() => {
    const observer = new ResizeObserver(() => fit());
    observer.observe(stage);
    onCleanup(() => {
      observer.disconnect();
      video.cancelVideoFrameCallback(frameRequest);
    });
  });

  const fit = () => {
    const { width, height } = size();
    if (!width || !height) return;
    const scale = Math.min(stage.clientWidth / width, stage.clientHeight / height);
    setShown({ width: width * scale, height: height * scale });
  };

  let measured = false;
  const onLoaded = () => {
    // A MediaRecorder WebM has no stored length; seeking past its end makes the browser work it out.
    if (video.duration === Infinity && !measured) {
      measured = true;
      video.addEventListener("seeked", onLoaded, { once: true });
      video.currentTime = 1e9;
      return;
    }
    if (video.currentTime) video.currentTime = 0;
    const seconds = Number.isFinite(video.duration) ? video.duration : 0;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!seconds || !width || !height) return props.onBroken();
    setDuration(seconds);
    setSize({ width, height });
    setLength(Math.min(EMOTE_LENGTH, seconds));
    setStart(clamp(props.source.start ?? 0, 0, seconds - length()));
    const given = props.source.crop;
    const side = Math.round(Math.min(given?.side ?? Math.min(width, height) * 0.6, width, height));
    setCrop({
      x: Math.round(clamp(given?.x ?? (width - side) / 2, 0, width - side)),
      y: Math.round(clamp(given?.y ?? (height - side) / 2, 0, height - side)),
      side,
    });
    fit();
    void makeThumbs(seconds);
    play();
  };

  const makeThumbs = async (seconds: number) => {
    let grabber: HTMLVideoElement;
    try {
      grabber = await loadedVideo(url);
    } catch {
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.height = 90;
    canvas.width = Math.round((90 * grabber.videoWidth) / grabber.videoHeight) || 160;
    const ctx = canvas.getContext("2d")!;
    const made: string[] = [];
    for (let i = 0; i < THUMBS; i++) {
      try {
        await seekTo(grabber, ((i + 0.5) * seconds) / THUMBS);
      } catch {
        break;
      }
      ctx.drawImage(grabber, 0, 0, canvas.width, canvas.height);
      made.push(canvas.toDataURL("image/jpeg", 0.7));
      setThumbs([...made]);
    }
    letGo(grabber);
  };

  createEffect(
    on([start, length], () => {
      if (video.paused) void seekTo(video, start()).then(paint, () => undefined);
    }, { defer: true }),
  );
  createEffect(on(crop, () => video.paused && paint(), { defer: true }));

  // Frames taken for the last export, kept so the next chat's download doesn't seek through them again.
  let taken: { key: string; frames: Uint8ClampedArray[] } | null = null;

  let gone = false;
  onCleanup(() => (gone = true));

  const capture = async (pixels: number, from: number, span: number, box: Crop): Promise<Uint8ClampedArray[]> => {
    const key = [from, span, box.x, box.y, box.side, pixels].join("|");
    if (taken?.key === key) return taken.frames;
    const grabber = await loadedVideo(url);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = pixels;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.imageSmoothingQuality = "high";
      const frames: Uint8ClampedArray[] = [];
      for (const at of frameTimes(from, from + span, TOP_FPS)) {
        if (gone) throw new Error("gone");
        await seekTo(grabber, at);
        ctx.drawImage(grabber, box.x, box.y, box.side, box.side, 0, 0, pixels, pixels);
        frames.push(ctx.getImageData(0, 0, pixels, pixels).data);
      }
      taken = { key, frames };
      return frames;
    } finally {
      letGo(grabber);
    }
  };

  const exportFor = async (target: EmoteTarget) => {
    if (busy()) return;
    setBusy(target);
    setTooBig(null);
    // The moment as it was when the button was pressed, even if the bar is dragged while frames are taken.
    const from = start();
    const span = length();
    const box = crop();
    try {
      const frames = await capture(EMOTE_TARGETS[target].size, from, span, box);
      // Let the spinner paint before the encoder holds the page.
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      if (gone) return;
      const made = emoteGif(frames, span, target);
      if (!made.fits) {
        setTooBig(target);
        return;
      }
      const named = props.source.name.split("|")[0]!.replace(/^\w+clip:/, "").replace(/\.[^.]+$/, "");
      const base = named.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "emote";
      await downloadObject(made.blob, `${base}-${target}.gif`);
      props.onMade({ id: [props.source.name, from.toFixed(2), span.toFixed(2), box.x, box.y, box.side, target].join("|"), target, blob: made.blob, createdAt: Date.now() });
    } catch {
      if (!gone) toast(t("The emote couldn't be made. Try again."));
    } finally {
      setBusy(null);
    }
  };

  const scale = () => (size().width ? shown().width / size().width : 0);

  const follow = (event: PointerEvent, move: (dx: number, dy: number) => void) => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const fromX = event.clientX;
    const fromY = event.clientY;
    const onMove = (next: PointerEvent) => move(next.clientX - fromX, next.clientY - fromY);
    const onUp = () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  const moveCrop = (event: PointerEvent) => {
    const from = crop();
    follow(event, (dx, dy) => {
      const { width, height } = size();
      setCrop({ ...from, x: Math.round(clamp(from.x + dx / scale(), 0, width - from.side)), y: Math.round(clamp(from.y + dy / scale(), 0, height - from.side)) });
    });
  };

  /** Resizes from one corner, the opposite one staying put. */
  const resizeCrop = (event: PointerEvent, left: boolean, top: boolean) => {
    const from = crop();
    const anchorX = left ? from.x + from.side : from.x;
    const anchorY = top ? from.y + from.side : from.y;
    follow(event, (dx, dy) => {
      const { width, height } = size();
      const grow = (Math.abs(dx) > Math.abs(dy) ? (left ? -dx : dx) : top ? -dy : dy) / scale();
      const room = Math.min(left ? anchorX : width - anchorX, top ? anchorY : height - anchorY);
      const side = Math.round(clamp(from.side + grow, Math.min(LEAST_CROP, room), room));
      setCrop({ side, x: left ? anchorX - side : anchorX, y: top ? anchorY - side : anchorY });
    });
  };

  let bar!: HTMLDivElement;
  const secondsPerPixel = () => duration() / (bar.clientWidth || 1);

  const moveRange = (event: PointerEvent) => {
    const from = start();
    follow(event, (dx) => setStart(clamp(from + dx * secondsPerPixel(), 0, duration() - length())));
  };

  const resizeRange = (event: PointerEvent, edge: "start" | "end") => {
    const fromStart = start();
    const fromEnd = end();
    const shortest = Math.min(SHORTEST_EMOTE, duration());
    follow(event, (dx) => {
      const shift = dx * secondsPerPixel();
      if (edge === "start") {
        const next = clamp(fromStart + shift, Math.max(0, fromEnd - LONGEST_EMOTE), fromEnd - shortest);
        setStart(next);
        setLength(fromEnd - next);
      } else {
        const next = clamp(fromEnd + shift, fromStart + shortest, Math.min(duration(), fromStart + LONGEST_EMOTE));
        setLength(next - fromStart);
      }
    });
  };

  const jumpRange = (event: PointerEvent) => {
    if (!duration()) return;
    const rect = bar.getBoundingClientRect();
    const at = ((event.clientX - rect.left) / rect.width) * duration();
    setStart(clamp(at - length() / 2, 0, duration() - length()));
    if (!video.paused) video.currentTime = start();
  };

  const share = (seconds: number) => (duration() ? (seconds / duration()) * 100 : 0);

  const copy = (canvas: HTMLCanvasElement) => {
    copies.add(canvas);
    onCleanup(() => copies.delete(canvas));
    queueMicrotask(paint);
  };

  const emote = (pixels: number, extra?: string) => (
    <canvas ref={copy} width={pixels * 2} height={pixels * 2} style={{ width: `${pixels}px`, height: `${pixels}px` }} class={cx("shrink-0", extra)} />
  );


  return (
    <div class="mx-auto flex w-full max-w-[1400px] flex-col gap-4 px-10 pt-8 pb-14 max-md:px-4 max-md:pt-6">
      <div class={cx(CARD, "grid overflow-hidden lg:grid-cols-[minmax(0,1fr)_400px]")}>
        <section class="flex min-w-0 flex-col gap-4 p-5">
          <div class="flex flex-col gap-0.5">
            <h2 class={CARD_TITLE}>{t("Pick the moment for your emote")}</h2>
            <p class="text-[13px] text-(--plane-text-tertiary)">
              {props.source.sample ? t("This is a sample. Paste a clip link or upload a video above to use your own.") : t("Drag the box over the face, and the bar below to the moment.")}
            </p>
          </div>
          <div ref={stage} class="relative grid h-[clamp(260px,54vh,600px)] place-items-center max-md:aspect-video max-md:h-auto overflow-hidden rounded-lg bg-[#0e0f11]">
            <div class="relative overflow-hidden" style={{ width: `${shown().width}px`, height: `${shown().height}px` }}>
              <video
                ref={video}
                src={url}
                muted={muted()}
                playsinline
                preload="auto"
                class="size-full"
                onLoadedMetadata={onLoaded}
                onError={() => props.onBroken()}
                onPlay={() => {
                  setPlaying(true);
                  video.cancelVideoFrameCallback(frameRequest);
                  frameRequest = video.requestVideoFrameCallback(onFrame);
                }}
                onPause={() => setPlaying(false)}
                onSeeked={() => {
                  setNow(video.currentTime);
                  if (video.paused) paint();
                }}
                onEnded={() => play()}
              />
              <Show when={crop().side > 0 && scale() > 0}>
                <div class="absolute inset-0 touch-none">
                  <div
                    class="absolute cursor-move outline-2 outline-white outline-dashed"
                    style={{
                      left: `${crop().x * scale()}px`,
                      top: `${crop().y * scale()}px`,
                      width: `${crop().side * scale()}px`,
                      height: `${crop().side * scale()}px`,
                      "box-shadow": "0 0 0 9999px rgb(0 0 0 / 0.5)",
                    }}
                    onPointerDown={moveCrop}
                  >
                    <For each={[[true, true], [false, true], [true, false], [false, false]] as const}>
                      {([left, top]) => (
                        <span
                          class={cx(
                            "absolute size-4 rounded-full bg-white shadow ring-1 ring-black/20",
                            left ? "-left-2" : "-right-2",
                            top ? "-top-2" : "-bottom-2",
                            left === top ? "cursor-nwse-resize" : "cursor-nesw-resize",
                          )}
                          onPointerDown={(event) => resizeCrop(event, left, top)}
                        />
                      )}
                    </For>
                  </div>
                </div>
              </Show>
            </div>
          </div>
          <div class="flex flex-col gap-2">
            <div ref={bar} class="relative h-14 touch-none overflow-hidden rounded-lg bg-(--plane-layer-3)" onPointerDown={jumpRange}>
              <div class="absolute inset-0 flex">
                <Index each={thumbs()}>{(src) => <img src={src()} alt="" draggable={false} class="h-full min-w-0 flex-1 object-cover" />}</Index>
              </div>
              <div class="pointer-events-none absolute inset-y-0 left-0 bg-black/60" style={{ width: `${share(start())}%` }} />
              <div class="pointer-events-none absolute inset-y-0 right-0 bg-black/60" style={{ width: `${100 - share(end())}%` }} />
              <div
                class="absolute inset-y-0 cursor-grab rounded-lg border-2 border-primary active:cursor-grabbing"
                style={{ left: `${share(start())}%`, width: `${share(length())}%` }}
                onPointerDown={moveRange}
              >
                <For each={["start", "end"] as const}>
                  {(edge) => (
                    <span
                      role="slider"
                      aria-label={edge === "start" ? t("Start") : t("End")}
                      aria-valuenow={edge === "start" ? start() : end()}
                      class={cx("absolute inset-y-0 grid w-3 cursor-ew-resize place-items-center bg-primary", edge === "start" ? "left-0 rounded-l-md" : "right-0 rounded-r-md")}
                      onPointerDown={(event) => resizeRange(event, edge)}
                    >
                      <i class="h-4 w-0.5 rounded-full bg-white/80" />
                    </span>
                  )}
                </For>
                <Show when={playing() && length() > 0}>
                  <span class="pointer-events-none absolute inset-y-1 w-0.5 rounded-full bg-white" style={{ left: `calc(12px + (100% - 26px) * ${clamp((now() - start()) / length(), 0, 1)})` }} />
                </Show>
              </div>
            </div>
            <div class="flex items-center gap-1">
              <Button variant="ghost" class="size-8 shrink-0 p-0" aria-label={playing() ? t("Pause") : t("Play")} onClick={() => (playing() ? video.pause() : play())}>
                <Show when={playing()} fallback={<Play class="size-4" />}>
                  <Pause class="size-4" />
                </Show>
              </Button>
              <Button variant="ghost" class="size-8 shrink-0 p-0" aria-label={muted() ? t("Unmute") : t("Mute")} onClick={() => setMuted(!muted())}>
                <Show when={muted()} fallback={<Volume2 class="size-4" />}>
                  <VolumeX class="size-4" />
                </Show>
              </Button>
              <span class="ml-1 text-xs tabular-nums text-(--plane-text-tertiary)">
                <span class="text-(--plane-text-primary)">{clockOf(now())}</span> / {clockOf(duration())}
              </span>
              <span class="ml-auto text-xs font-medium whitespace-nowrap tabular-nums text-(--plane-text-primary)">
                {clockOf(start())} – {clockOf(end())}
              </span>
            </div>
          </div>
        </section>

        <aside class="flex min-w-0 flex-col border-(--plane-border-subtle) max-lg:border-t lg:border-l">
          <div
            class="flex flex-1 flex-col max-lg:h-[400px] max-lg:flex-none lg:min-h-[360px]"
            classList={{ "bg-[#18181b] text-[#efeff1]": dark(), "bg-white text-[#0e0e10]": !dark() }}
          >
            <div class="flex h-12 shrink-0 items-center justify-between gap-3 border-b pr-3 pl-4" classList={{ "border-white/10": dark(), "border-black/10": !dark() }}>
              <h2 class="flex items-center gap-2 text-xs font-semibold tracking-[0.06em] uppercase">
                <span class="size-1.5 rounded-full bg-[#eb0400]" />
                {t("Stream chat")}
              </h2>
              <div role="group" aria-label={t("Stream chat")} class="flex h-7 items-center gap-0.5 rounded-md p-0.5" classList={{ "bg-white/8": dark(), "bg-black/6": !dark() }}>
                <For each={[{ value: "dark", label: msg("Dark"), Icon: Moon }, { value: "light", label: msg("Light"), Icon: Sun }] as const}>
                  {(option) => (
                    <button
                      type="button"
                      aria-pressed={chat() === option.value}
                      aria-label={t(option.label)}
                      title={t(option.label)}
                      class="grid h-full w-7 place-items-center rounded-[5px] outline-none focus-ring"
                      classList={{ "bg-current/14": chat() === option.value, "opacity-50 hover:opacity-100": chat() !== option.value }}
                      onClick={() => setChat(option.value)}
                    >
                      <option.Icon class="size-3.5" />
                    </button>
                  )}
                </For>
              </div>
            </div>
            <div class="relative min-h-0 flex-1">
            <div class="absolute inset-0 flex flex-col justify-end overflow-hidden px-2 pt-4 pb-2 text-[13px] leading-5 [mask-image:linear-gradient(to_bottom,transparent,black_30%)]">
              <For each={CHAT_LINES}>
                {(line) => (
                  <div
                    class="rounded-md px-2 py-[5px]"
                    classList={{
                      "hover:bg-white/5": dark() && !line.highlight,
                      "hover:bg-black/4": !dark() && !line.highlight,
                      "my-1 bg-primary/16 inset-ring-1 inset-ring-primary/30": !!line.highlight && dark(),
                      "my-1 bg-primary/8 inset-ring-1 inset-ring-primary/25": !!line.highlight && !dark(),
                    }}
                  >
                    <Show when={line.reply}>
                      {(to) => (
                        <p class="mb-0.5 flex min-w-0 items-center gap-1 text-xs" classList={{ "text-[#adadb8]": dark(), "text-[#53535f]": !dark() }}>
                          <CornerDownRight class="size-3 shrink-0" />
                          <span class="truncate">@{to().name}: {to().text}</span>
                        </p>
                      )}
                    </Show>
                    <p class="break-words">
                      <For each={line.badges}>
                        {(badge) => (
                          <img src={badgeOf(badge).url} alt={t(badgeOf(badge).label)} title={t(badgeOf(badge).label)} class="mr-1 -mt-0.5 inline-block size-[18px] align-middle" />
                        )}
                      </For>
                      <span class="font-bold" style={{ color: dark() ? line.color : line.light }}>
                        {line.name}
                      </span>
                      <span>: </span>
                      <Show when={line.reply}>
                        <span class="font-semibold">@{line.reply?.name} </span>
                      </Show>
                      <Show when={line.text}>
                        <span>{line.say ? t(line.text) : line.text} </span>
                      </Show>
                      <For each={Array.from({ length: line.emotes })}>{() => emote(28, "-my-1 mr-0.5 inline-block align-middle")}</For>
                    </p>
                  </div>
                )}
              </For>
            </div>
            </div>
            <div class="shrink-0 px-4 pt-1 pb-4">
              <div
                class="flex h-10 items-center gap-2 rounded-md pr-1.5 pl-3 text-[13px] inset-ring-2"
                classList={{ "bg-[#18181b] text-[#adadb8] inset-ring-white/16": dark(), "bg-white text-[#53535f] inset-ring-black/12": !dark() }}
              >
                <span class="min-w-0 flex-1 truncate">{t("Send a message")}</span>
                <span class="grid size-7 place-items-center rounded-[5px]" classList={{ "bg-white/8": dark(), "bg-black/6": !dark() }}>
                  {emote(20, "rounded-[3px]")}
                </span>
              </div>
            </div>
          </div>

          <div class="flex flex-col gap-3 border-t border-(--plane-border-subtle) p-5">
            <div class="flex items-end justify-center gap-5 py-1">
              <canvas ref={preview} width={224} height={224} style={{ width: "112px", height: "112px" }} class="shrink-0 rounded-lg bg-(--plane-layer-2)" />
              {emote(56, "rounded-md bg-(--plane-layer-2)")}
              {emote(28, "rounded-[3px] bg-(--plane-layer-2)")}
            </div>
            <div role="group" aria-label={t("Chat")} class="flex h-9 items-center gap-0.5 rounded-lg bg-(--plane-layer-3) p-[3px]">
              <For each={["twitch", "7tv", "bttv"] as const}>
                {(target) => (
                  <button
                    type="button"
                    aria-pressed={pick() === target}
                    class={cx(
                      "h-full min-w-0 flex-1 truncate rounded-md px-2 text-[13px] font-medium outline-none focus-ring",
                      pick() === target
                        ? "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)"
                        : "text-(--plane-text-secondary) hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary)",
                    )}
                    onClick={() => {
                      setPick(target);
                      setTooBig(null);
                    }}
                  >
                    {EMOTE_TARGETS[target].name}
                  </button>
                )}
              </For>
            </div>
            <Button class="h-9 w-full gap-2 text-[14px]" disabled={!!busy()} onClick={() => void exportFor(pick())}>
              <Show when={busy()} fallback={<Download class="size-4" />}>
                <LoaderCircle class="size-4 animate-spin" />
              </Show>
              {busy() ? t("Making your emote…") : t("Download for {chat}", { chat: EMOTE_TARGETS[pick()].name })}
            </Button>
            <Show when={tooBig()}>
              {(target) => (
                <p class="text-[13px] text-(--plane-danger-text)">
                  {t("This moment is too big for {chat}. Pick a shorter one.", { chat: EMOTE_TARGETS[target()].name })}
                </p>
              )}
            </Show>
          </div>
        </aside>
      </div>

      <Show when={props.recent.length}>
        <RecentCard recent={props.recent} onForget={props.onForget} />
      </Show>
    </div>
  );
}

function RecentCard(props: { recent: RecentEmote[]; onForget(id: string): void }) {
  return (
    <section class={cx(CARD, "flex flex-col gap-4 p-5")}>
      <h2 class={CARD_TITLE}>{t("Recently made")}</h2>
      <div class="grid grid-cols-10 gap-2 max-md:grid-cols-5">
        <For each={props.recent}>
          {(emote) => {
            const url = URL.createObjectURL(emote.blob);
            onCleanup(() => URL.revokeObjectURL(url));
            return (
            <div class="group relative">
              <button
                type="button"
                class="block aspect-square w-full overflow-hidden rounded-lg bg-(--plane-layer-2) outline-none focus-ring"
                title={t("Download for {chat}", { chat: EMOTE_TARGETS[emote.target].name })}
                onClick={() => void downloadObject(emote.blob, `emote-${emote.target}.gif`)}
              >
                <img src={url} alt="" draggable={false} class="size-full object-cover" />
              </button>
              <span class="pointer-events-none absolute bottom-1 left-1 rounded bg-black/60 px-1 text-xxs leading-4 text-white">{EMOTE_TARGETS[emote.target].name}</span>
              <button
                type="button"
                aria-label={t("Remove")}
                class="absolute -top-1.5 -right-1.5 hidden size-5 place-items-center rounded-full bg-(--plane-layer-1) text-muted-foreground shadow ring-1 ring-(--plane-border-subtle) outline-none group-hover:grid hover:text-foreground focus-visible:grid focus-ring"
                onClick={() => props.onForget(emote.id)}
              >
                <X class="size-3" />
              </button>
            </div>
            );
          }}
        </For>
      </div>
    </section>
  );
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The person's own video with made-up kills and words, auto-edited by the same code, so each part is seen before it's picked.

import Pause from "lucide-solid/icons/pause";
import Play from "lucide-solid/icons/play";
import RotateCcw from "lucide-solid/icons/rotate-ccw";
import { Show, createEffect, createMemo, createResource, createSignal, on, onCleanup, onMount } from "solid-js";
import { AnimationPhase, AnimationType, poseAnimation, type AnimationPose } from "@plan.video/runtime";

import { captionsDrawn, drawClip, drawClipImages, fontReady, hookLook, type ClipPicture, type PictureImages } from "@/components/clips/clip-canvas";
import { drawClipKills } from "@/components/clips/clip-killfeed";
import { templateForNewClips } from "@/components/clips/clip-templates";
import { Button } from "@/components/ui/button";
import { PresetTile, usePreviewClock } from "@/components/ui/preset-tile";
import { HOOK_CAMERAS, type HookCamera } from "@/engine/hook-camera";
import { openingFrames, openingLength, type OpeningFrame } from "@/engine/openings";
import { makeShort, titleStyle, type ShortLooks, type ShortPart, type ShortParts, type TalkerPicture } from "@/lib/clip-short";
import { clipOfUpload } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";
import { DEFAULT_KILLFEED } from "@/lib/killfeed";
import { prefersLessMotion } from "@/lib/motion";
import { CAPTION_SHAKE_SECONDS, HOOK_SECONDS } from "@/lib/post-builder";
import { LAYOUT_HEIGHT, LAYOUT_WIDTH, WHOLE_VIDEO, type CamSpots, type Crops } from "@/lib/stream-layouts";
import { talkerTag } from "@/lib/talker-tag";
import { settled } from "@/utils/signal";

import type { CaptionTemplate } from "@/lib/caption-templates";
import type { ClipEdit, ClipKill } from "@/lib/clip-studio";
import type { VisualTracks } from "@/lib/clip-visual-effects";

import { CAPTION_WORD_SECONDS, CaptionTemplateLook, captionLoopSeconds, captionStillSeconds } from "./caption-template-look";

export type PreviewVideo = {
  file: Blob;
  /** Seconds into the file where it starts. */
  from: number;
  source: { width: number; height: number };
  /** The layout it's in, or null for a video in none. */
  drawn: { id: string; crops: Crops; spots: CamSpots } | null;
  /** In a frame wider than it's tall. */
  wide: boolean;
  /** The layout it would be put in, once it has been looked at. */
  found: Promise<{ layout: string; crops: Crops } | null> | null;
};

const SECONDS = 6.6;
/** With less motion it rests here, with most of it in view. */
const RESTS = 5.2;
const KILLS = [2, 3.1, 4.7];
const TALKER = "Sova";
const SPEAKS = 0.3;
const TALKS = { start: 3.4, end: 6.4 };
/** Where each part is seen from. Cuts take time out, which a few seconds can't show. */
const SHOWS: Partial<Record<ShortPart, number>> = { layout: 1, opening: 0, title: 0, captions: SPEAKS, shake: SPEAKS, kills: 1.7, zoom: 1.7, teammates: 3.3 };
/** Words on screen at once, unless a number was picked. */
const TOGETHER = 3;
/** The frame's width, as a share of its height: all of an upright preview, and the middle of a wide one. */
const FRAME_WIDE = (LAYOUT_WIDTH / LAYOUT_HEIGHT) * 100;
/** Of the frame's width: how tall the captions' drawing is. A look fits its words to it; a style that draws itself only needs the room. */
const CAPTION_TALL = { look: 0.22, drawn: 0.8 };
/** A seek that never lands still lets it play. */
const SEEK_MS = 400;

type Line = { words: string[]; start: number; end: number };
const linesOf = (text: string, from: number, together: number): Line[] => {
  const words = text.split(" ");
  return Array.from({ length: Math.ceil(words.length / together) }, (_, i) => {
    const own = words.slice(i * together, (i + 1) * together);
    const start = from + i * together * CAPTION_WORD_SECONDS;
    return { words: own, start, end: start + own.length * CAPTION_WORD_SECONDS };
  });
};
const spoken = (lines: Line[]): ClipEdit["words"] =>
  lines.flatMap(({ words, start }) => words.map((text, i) => ({ text, start: start + i * CAPTION_WORD_SECONDS, end: start + (i + 1) * CAPTION_WORD_SECONDS - 0.02 })));

const kills = (): ClipKill[] => ["Jett", "Raze", "Omen"].map((agent, i) => ({ ...DEFAULT_KILLFEED, killer: { name: "Me", agent: "Reyna" }, victim: { name: agent, agent }, headshot: i === 1, at: KILLS[i]! }));

/** How the picture moves and lights up in an opening. */
function openingTracks({ opening, ...camera }: HookCamera): { seconds: number; tracks: VisualTracks } {
  if (!opening) {
    const keys = "scale" in camera ? camera.scale(HOOK_SECONDS) : [];
    return { seconds: HOOK_SECONDS, tracks: { moves: { scale: keys.map(([time, value, easing]) => ({ time, value, ...(easing ? { easing } : {}) })) } } };
  }
  // Nothing plays backwards here: it starts as the picture lands.
  const skipped = opening.rewind ?? 0;
  const shown = { ...opening, parts: opening.parts.filter((part) => part.at >= skipped).map((part) => ({ ...part, at: part.at - skipped })) };
  const seconds = openingLength(shown);
  const frames = openingFrames(shown, seconds, 30, LAYOUT_WIDTH, LAYOUT_HEIGHT);
  const keys = (value: (frame: OpeningFrame) => number) => frames.map((frame) => ({ time: frame.time, value: value(frame) }));
  const none = [{ time: 0, value: 0 }];
  return {
    seconds,
    tracks: {
      moves: { scale: keys(({ scale }) => scale), x: keys(({ x }) => x * LAYOUT_WIDTH), y: keys(({ y }) => y * LAYOUT_HEIGHT), rotation: keys(({ turn }) => turn) },
      ...(shown.parts.some((part) => part.does === "light") ? { hit: { light: keys(({ light }) => light), soft: none, bloom: none } } : {}),
    },
  };
}

type Shown = {
  video: PreviewVideo;
  valorant: boolean;
  parts: ShortParts;
  /** All of it as it's picked now, not only what was changed. */
  looks: ShortLooks;
};

/** The video auto-edited as asked, and how to draw a moment of it. */
function useEdited(props: Shown) {
  const [found] = createResource(() => props.video.found?.catch(() => null) ?? null);
  const [tag] = createResource(() => talkerTag(TALKER).catch(() => null));

  const together = createMemo(() => props.looks.captions?.words ?? TOGETHER);
  const lines = createMemo(() => [...linesOf(t("This is how your captions will look"), SPEAKS, together()), ...linesOf(t(props.valorant ? "And your teammates get a name" : "This is how your captions will look"), TALKS.start, together())]);

  const framing = () => {
    const { drawn, wide } = props.video;
    const { layout } = props.looks;
    if (drawn && (layout ?? drawn.id) === drawn.id) return { layout: drawn.id, crops: drawn.crops, camSpots: drawn.spots };
    if (!drawn && !wide) return { layout: "fullscreen", crops: { gameplay: { x: 0, y: 0, width: 1, height: 1 } } };
    if (!drawn && !props.parts.layout) return { layout: WHOLE_VIDEO, crops: {} };
    const look = settled(found);
    if (layout && layout !== look?.layout) return { layout, crops: look?.crops.facecam ? { facecam: look.crops.facecam } : {} };
    return look ?? { layout: "fullscreen", crops: {} };
  };
  const wide = () => framing().layout === WHOLE_VIDEO;

  const clip = createMemo((): ClipEdit => {
    const made: ClipEdit = { ...clipOfUpload("video", { seconds: SECONDS, width: 16, height: 9, thumb: undefined }, ""), ...framing(), heard: true, words: spoken(lines()) };
    const pictures = new Map<string, TalkerPicture>(settled(tag) ? [[TALKER, settled(tag)!]] : []);
    makeShort(made, { kills: props.valorant ? kills() : [], talks: props.valorant ? [{ agent: TALKER, ...TALKS }] : [], camera: false }, pictures, titleStyle(templateForNewClips()?.hook, props.looks.title), { ...props.parts, cuts: false }, props.looks);
    const camera = HOOK_CAMERAS.find(({ id }) => id === props.looks.opening);
    made.visuals = made.visuals?.map((visual) => (camera && visual.kind === "swoosh" ? { ...visual, ...openingTracks(camera) } : visual));
    if (props.looks.grade) made.grade = props.looks.grade;
    // The editor's styles draw themselves over the canvas; the clip only keeps their place.
    made.heard = false;
    return made;
  });
  const [feed] = createResource(() => props.looks.kills?.names ?? "players", (names) => drawClipKills({ ...clip(), killfeed: { on: true, looked: true, kills: kills(), names } }).catch(() => []));
  const [images] = createResource(clip, (made) => drawClipImages(made).catch((): PictureImages => new Map()));
  const [font] = createResource(clip, (made) => fontReady(hookLook(made)).catch(() => null));

  /** The captions' middle, as a share of the frame's height. */
  const [captionsAt, setCaptionsAt] = createSignal<number | null>(null);
  const draw = (canvas: HTMLCanvasElement, time: number, source: ClipPicture | null) => {
    const ctx = canvas.getContext("2d")!;
    const density = Math.max(2, window.devicePixelRatio || 1);
    const width = Math.round(canvas.clientWidth * density);
    const height = Math.round(canvas.clientHeight * density);
    if (!width || !height) return;
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const frame = (height * LAYOUT_WIDTH) / LAYOUT_HEIGHT;
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    if (wide()) ctx.translate((width - frame) / 2, 0);
    drawClip(ctx, clip(), time, frame, source, clip().killfeed?.on ? (settled(feed) ?? []) : [], settled(images) ?? new Map());
    ctx.restore();
    setCaptionsAt(captionsDrawn(ctx).auto);
  };

  /** Everything a drawing is made from. */
  const drawnFrom = [clip, () => settled(feed), () => settled(images), () => settled(font)] as const;
  return { clip, lines, wide, captionsAt, draw, drawnFrom };
}

/** The captions over the canvas, where the clip has them. */
function EditedCaptions(props: { wear: CaptionTemplate; size: number; at: number | null; shown: boolean; words: string[]; time(): number; shake?: string }) {
  return (
    <div
      class="absolute left-1/2"
      style={{
        width: `${FRAME_WIDE * props.size}cqh`,
        height: `${CAPTION_TALL[props.wear.look ? "look" : "drawn"] * FRAME_WIDE * props.size}cqh`,
        top: `${(props.at ?? 0) * 100}%`,
        transform: `translate(-50%, -50%)${props.shake ?? ""}`,
        visibility: props.shown && props.at !== null ? "visible" : "hidden",
      }}
    >
      <CaptionTemplateLook template={props.wear} words={props.words} time={props.time} bare />
    </div>
  );
}

/** The title is in by now, and no kill has taken its place. */
const TILE_AT = 1.5;

/** One frame of it, edited, to pick by. Its captions play while it's pointed at. */
export function EditedTile(props: Shown & { picture: ClipPicture | null; label: string; selected: boolean; onClick(): void }) {
  let canvas!: HTMLCanvasElement;
  const edited = useEdited(props);
  const words = () => edited.lines()[0]!.words;
  const [playing, setPlaying] = createSignal(false);
  const time = usePreviewClock(playing, { loop: captionLoopSeconds(TOGETHER), still: captionStillSeconds(TOGETHER) });
  onMount(() => {
    const redraw = () => edited.draw(canvas, TILE_AT, props.picture);
    createEffect(on([() => props.picture, ...edited.drawnFrom], redraw));
    const resized = new ResizeObserver(redraw);
    resized.observe(canvas);
    onCleanup(() => resized.disconnect());
  });
  const picture = (
    <div class="absolute inset-0 [container-type:size]">
      <canvas ref={canvas} aria-hidden="true" class="absolute inset-0 size-full" />
      <Show when={props.looks.captions?.wear}>
        {(wear) => <EditedCaptions wear={wear()} size={props.looks.captions?.size ?? 1} at={edited.captionsAt()} shown={props.parts.captions} words={words()} time={time} />}
      </Show>
    </div>
  );
  return (
    <PresetTile over aspect="9 / 16" label={props.label} selected={props.selected} onPoint={setPlaying} onClick={() => props.onClick()}>
      {() => picture}
    </PresetTile>
  );
}

export function AutoEditPreview(
  props: Shown & {
    /** The part to show now; a new object plays it again. */
    shown: { part: ShortPart } | null;
  },
) {
  const url = URL.createObjectURL(props.video.file);
  onCleanup(() => URL.revokeObjectURL(url));
  const [playing, setPlaying] = createSignal(false);
  const [time, setTime] = createSignal(0);
  const edited = useEdited(props);
  const { clip, lines, wide } = edited;
  const line = createMemo<Line | undefined>((last) => lines().find(({ start, end }) => time() >= start && time() < end) ?? last);
  const saying = () => !!line() && time() >= line()!.start && time() < line()!.end;

  let canvas!: HTMLCanvasElement;
  let video!: HTMLVideoElement;
  let run = 0;

  const draw = () => edited.draw(canvas, time(), video.readyState >= 2 ? video : null);

  const shake = () => {
    if (!clip().captions.shake) return "";
    const pose: AnimationPose = { opacity: 1, volume: 0, scaleX: 1, scaleY: 1, rotation: 0, offsetX: 0, offsetY: 0, blur: 0, chars: "" };
    poseAnimation(pose, AnimationType.JITTER, AnimationPhase.LOOP, (time() % CAPTION_SHAKE_SECONDS) / CAPTION_SHAKE_SECONDS, "");
    const px = FRAME_WIDE / LAYOUT_WIDTH;
    return ` translate(${pose.offsetX * px}cqh, ${pose.offsetY * px}cqh) rotate(${pose.rotation}deg)`;
  };

  const seek = (to: number) =>
    new Promise<void>((resolve) => {
      const late = setTimeout(resolve, SEEK_MS);
      video.addEventListener("seeked", () => (clearTimeout(late), resolve()), { once: true });
      video.currentTime = props.video.from + to;
    });

  const show = async (at: number) => {
    const mine = ++run;
    video.pause();
    await seek(at);
    if (mine !== run) return false;
    setTime(at);
    draw();
    return true;
  };
  const pause = () => {
    run++;
    video.pause();
    setPlaying(false);
  };
  const play = async (from: number) => {
    setPlaying(true);
    if (!(await show(from))) return;
    const mine = run;
    void video.play().catch(() => {});
    const since = performance.now();
    const step = (now: number) => {
      if (mine !== run) return;
      const at = from + Math.max(0, now - since) / 1000;
      if (at >= SECONDS) return void play(0);
      setTime(at);
      draw();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  onMount(() => {
    const begin = () => void (prefersLessMotion() ? show(RESTS) : play(0));
    if (video.readyState >= 2) begin();
    else {
      video.addEventListener("loadeddata", begin, { once: true });
      draw();
    }
    onCleanup(pause);
  });
  createEffect(on([...edited.drawnFrom], () => draw(), { defer: true }));
  createEffect(
    on(
      () => props.shown,
      (shown) => {
        const from = shown && SHOWS[shown.part];
        if (typeof from === "number") void (prefersLessMotion() ? show(from + 1) : play(from));
      },
      { defer: true },
    ),
  );

  return (
    <div class="flex flex-col items-center gap-3">
      <div
        class="relative overflow-hidden rounded-lg bg-black [container-type:size]"
        style={wide() ? { width: "332px", "aspect-ratio": "16 / 9" } : { height: "min(628px, calc(100dvh - 15.5rem))", "aspect-ratio": "9 / 16" }}
        role="img"
        aria-label={t("Example")}
      >
        <canvas ref={canvas} class="absolute inset-0 size-full" />
        <Show when={props.looks.captions?.wear}>
          {(wear) => <EditedCaptions wear={wear()} size={props.looks.captions?.size ?? 1} at={edited.captionsAt()} shown={props.parts.captions && saying()} words={line()?.words ?? []} time={() => Math.max(0, time() - (line()?.start ?? 0))} shake={shake()} />}
        </Show>
      </div>
      <div class="flex items-center gap-1.5">
        <Button variant="ghost" class="size-8 p-0 text-muted-foreground hover:text-foreground" aria-label={t("Start over")} onClick={() => void play(0)}>
          <RotateCcw class="size-4" />
        </Button>
        <Button variant="secondary" class="size-8 p-0" aria-label={playing() ? t("Pause") : t("Play")} onClick={() => (playing() ? pause() : void play(time()))}>
          <Show when={playing()} fallback={<Play class="size-3.5 fill-current" />}>
            <Pause class="size-3.5 fill-current" />
          </Show>
        </Button>
      </div>
      <video ref={video} src={url} muted playsinline preload="auto" class="hidden" />
    </div>
  );
}

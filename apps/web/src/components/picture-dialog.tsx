/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, Suspense, createEffect, createSignal, lazy, onCleanup, onMount, untrack, type JSX } from "solid-js";

import { MARK_BOX, MARK_PATH } from "@/components/brand/logo";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { PlatformLogo } from "@/components/publish/controls";
import { Dialog, DialogContent, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { prefersLessMotion } from "@/lib/motion";
import { PLATFORM_IDS } from "@/lib/social";
import { stage, type Loan } from "@/lib/stage-lift";
import { markSpot } from "@/lib/watermark";

// Draws with the editor's own code, which the website's pricing page needn't load.
const StyledWords = lazy(() => import("./styled-words").then((module) => ({ default: module.StyledWords })));

type Sample = { src: string; width: number; height: number };
/** Stands in where no project is open, and where the others can't be loaded: a copy without the website has only this one. */
const SAMPLE: Sample = { src: "/site/stream-clip.mp4", width: 540, height: 960 };

/** What happens on the picture once it's there. */
export type PictureMoment = "watermark" | "styles" | "captions" | "clips" | "youtube" | "networks";

/** The moments that aren't about the open project have a video of their own. */
const SAMPLES: Partial<Record<PictureMoment, Sample>> = {
  clips: { src: "/site/hero-clips/pge4-wide.mp4", width: 1280, height: 720 },
  youtube: { src: "/site/hero-clips/sypherpk-wide.mp4", width: 1280, height: 720 },
  networks: { src: "/site/hero-clips/nick-cap-hd.mp4", width: 720, height: 1280 },
};
/** The middle one first, as they come out. */
const CLIPS = ["/site/hero-clips/pge4.mp4", "/site/hero-clips/tarik.mp4", "/site/hero-clips/nick-cap.mp4"];

const PLAYS_SECONDS = 8;
/** What the free plan has is seen before Creator changes it. */
const CHANGES_MS = 1150;
const GLYPHS = [..."plan.video"];
const GLYPH_STEP_MS = 42;

const LIFT_MS = 520;
const LAND_MS = 480;
const LAND_EASE = "cubic-bezier(0.4, 0, 0.1, 1)";
/** Over the editor's own picture at the end, for its handles and mark to come through. */
const MELT_MS = 120;
const LEAVE_MS = 220;
const LIFT_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
/** With no picture to lift off the editor, it all comes as one piece. */
const RISE_MS = 460;
/** One thing at a time: the video, then the frost on it, then the words on the frost. */
const FROST_WAITS_MS = 160;
const WORDS_WAIT_MS = 360;
const FADE_MS = 240;
/** The longest a sample is waited for before the dialog opens without its picture. */
const SAMPLE_WAITS_MS = 350;

const EDGE = 16;
/** The frost starts this far above where it is whole. */
const FROST_FADE = 130;
/** The words' own padding at the top. */
const WORDS_TOP = 24;

type Shape = { width: number; height: number; picture: number; grow: number };

/** Larger on a large screen, where it would look lost. */
const growth = () => Math.min(1.35, Math.max(1, Math.min(window.innerHeight / 950, window.innerWidth / 1512)));

/** As wide as suits the video's shape, with room under a wide one for the words. */
function shapeFor(video: { width: number; height: number }, words: number, cropped: boolean): Shape {
  const ratio = video.width / video.height;
  const grow = growth();
  const width = Math.min(window.innerWidth - 2 * EDGE, Math.round((ratio > 1.2 ? 700 : ratio > 0.95 ? 520 : 430) * grow));
  // Wide on a phone leaves next to nothing to see.
  const picture = Math.round(width / (cropped ? Math.min(ratio, width < 520 ? 1 : ratio) : ratio));
  const height = Math.min(window.innerHeight - 2 * EDGE, Math.round(740 * grow), picture + words - 12);
  return { width, height: Math.max(height, words), picture, grow };
}

/** A dialog that is a video, with its words over the lower part: the open project lifts off the editor, or a sample plays, and what's offered happens on it. */
export function PictureDialog(props: { moment?: PictureMoment; reason?: string; title: string; text?: string; /** `upright`: too narrow for two buttons side by side. */ children(upright: boolean, close: () => void): JSX.Element; onClose(): void }) {
  const still = prefersLessMotion();
  const footage = props.moment && SAMPLES[props.moment];
  const own = footage ? null : stage();
  const video = own ?? footage ?? SAMPLE;
  const upright = video.width / video.height <= 1.2;
  const inset = upright ? 24 : 32;

  const [shape, setShape] = createSignal<Shape>(shapeFor(video, 260, !!footage));
  /** As it is on the free plan. */
  const [before, setBefore] = createSignal(!still);
  const [wordsTop, setWordsTop] = createSignal(0);
  const [shown, setShown] = createSignal(false);
  let card!: HTMLDivElement;
  let canvas!: HTMLCanvasElement;
  /** The picture as it left the editor, which is what it lands on. */
  let lifting: HTMLCanvasElement | undefined;
  let frost!: HTMLCanvasElement;
  let words!: HTMLDivElement;
  let under!: HTMLDivElement;
  let over!: HTMLDivElement;
  let sample: HTMLVideoElement | undefined;
  let lent: Loan | undefined;
  let frame = 0;
  let leaving = false;

  const frostTop = () => Math.max(0, Math.min(shape().picture, shape().height - (words?.offsetHeight ?? 260) + 24) - FROST_FADE);

  const small = [12, 40, 160].map((width) => Object.assign(document.createElement("canvas"), { width, height: width }));
  const paint = () => {
    const { width, height, picture } = shape();
    const ctx = canvas.getContext("2d");
    const soft = frost.getContext("2d");
    if (!ctx || !soft) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const [w, h] = [Math.round(width * dpr), Math.round(Math.min(picture, height) * dpr)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    ctx.imageSmoothingQuality = "high";
    if (own) own.draw(ctx, 0, 0, w, picture * dpr);
    else if (sample && sample.readyState >= 2) {
      const scale = Math.max(w / sample.videoWidth, (picture * dpr) / sample.videoHeight);
      const [across, down] = [w / scale, (picture * dpr) / scale];
      ctx.drawImage(sample, (sample.videoWidth - across) / 2, (sample.videoHeight - down) / 2, across, down, 0, 0, w, picture * dpr);
    }

    // Shrunk and grown back in steps: a blur that costs next to nothing, on any computer.
    let from: HTMLCanvasElement = canvas;
    let top = frostTop() * dpr;
    for (const step of [...small, frost]) {
      const to = step.getContext("2d")!;
      to.imageSmoothingQuality = "high";
      to.drawImage(from, 0, top, from.width, from.height - top, 0, 0, step.width, step.height);
      from = step;
      top = 0;
    }
  };

  const fit = () => {
    const next = shapeFor(video, words.offsetHeight, !!footage);
    setShape(next);
    setWordsTop(next.height - words.offsetHeight + WORDS_TOP);
    paint();
  };

  /** Over the picture in the editor. */
  const lifted = () => {
    const place = own?.place();
    if (!place) return null;
    const at = card.parentElement!.getBoundingClientRect();
    return `translate(${place.x - at.x}px, ${place.y - at.y}px) scale(${place.width / shape().width})`;
  };

  onMount(() => {
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(words);
    window.addEventListener("resize", fit);

    const lifts = !!own?.place();
    let leave: ReturnType<typeof setTimeout> | undefined;
    let late: ReturnType<typeof setTimeout> | undefined;

    // Playing starts only now: a picture that changes while it moves looks like a stumble.
    const land = () => {
      if (leaving || !card.isConnected) return;
      if (!still) {
        lent?.play(PLAYS_SECONDS);
        void sample?.play().catch(() => {});
      }
      const until = performance.now() + 2000;
      const step = () => {
        paint();
        const moving = lent ? lent.playing() : !!sample && !sample.ended && !sample.error;
        if (moving || performance.now() < until) frame = requestAnimationFrame(step);
      };
      step();
    };

    const rise = () => {
      if (shown() || leaving || !card.isConnected) return;
      clearTimeout(late);
      paint();
      if (own && lifting) {
        Object.assign(lifting, { width: canvas.width, height: Math.round((canvas.width * video.height) / video.width) });
        own.draw(lifting.getContext("2d")!, 0, 0, lifting.width, lifting.height);
      }
      setShown(true);
      if (still) return land();
      leave = setTimeout(() => setBefore(false), CHANGES_MS);
      const from = lifts ? lifted() : null;
      const fade = (delay: number) => ({ duration: FADE_MS, delay, easing: "ease-out", fill: "backwards" }) as const;
      if (!from) {
        card.animate([{ opacity: 0 }, { opacity: 1 }], fade(0));
        return void card.animate([{ transform: "translateY(20px) scale(0.97)" }, { transform: "none" }], { duration: RISE_MS, easing: LIFT_EASE }).finished.then(land, () => {});
      }
      // Under a wide video the frost is a panel of its own, which comes along with it rather than growing out of it afterwards.
      under.animate([{ opacity: 0 }, { opacity: 1 }], shape().height > shape().picture ? { ...fade(0), duration: LIFT_MS * 0.6 } : fade(FROST_WAITS_MS));
      over.animate([{ opacity: 0 }, { opacity: 1 }], fade(WORDS_WAIT_MS));
      words.animate([{ transform: "translateY(12px)" }, { transform: "none" }], { ...fade(WORDS_WAIT_MS), easing: LIFT_EASE });
      card.animate([{ transform: from }, { transform: "none" }], { duration: LIFT_MS, easing: LIFT_EASE }).finished.then(land, () => {});
    };

    if (own) {
      lent = own.lend();
      // The first of these draws the picture without its handles, the second finds it drawn.
      frame = requestAnimationFrame(() => (frame = requestAnimationFrame(rise)));
    } else {
      sample = Object.assign(document.createElement("video"), { src: (footage ?? SAMPLE).src, muted: true, playsInline: true, preload: "auto" });
      sample.addEventListener("loadeddata", () => (shown() ? paint() : rise()));
      sample.addEventListener("error", () => sample!.src.endsWith(SAMPLE.src) || (sample!.src = SAMPLE.src));
      late = setTimeout(rise, SAMPLE_WAITS_MS);
    }

    onCleanup(() => {
      clearTimeout(leave);
      clearTimeout(late);
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", fit);
      sample?.pause();
      lent?.back();
    });
  });

  const close = () => {
    if (leaving) return;
    leaving = true;
    if (still || !shown()) return props.onClose();
    cancelAnimationFrame(frame);
    const back = lifted();
    const lands = back !== null && !!lifting;
    const time = lands ? LAND_MS : LEAVE_MS;
    lent?.back();
    // From wherever they are, as it can be closed before it has landed.
    const { transform, opacity } = getComputedStyle(card);
    const fade = (layer: Element | null | undefined, to: number, timing: KeyframeAnimationOptions) =>
      layer?.animate([{ opacity: getComputedStyle(layer).opacity }, { opacity: to }], { easing: "ease-in-out", fill: "forwards", ...timing });
    fade(card.closest('[data-slot="dialog-content"]')?.previousElementSibling, 0, { duration: time });
    if (!lands) return void card.animate([{ transform, opacity }, { transform: "scale(0.98)", opacity: 0 }], { duration: time, easing: LAND_EASE, fill: "forwards" }).finished.then(props.onClose, props.onClose);
    for (const layer of [under, over]) fade(layer, 0, { duration: time * 0.45 });
    // It played on in here, so it turns back into the editor's picture on the way: two moments at once look like a ghost.
    fade(lifting, 1, { duration: time * 0.6 });
    card.animate([{ transform }, { transform: back }], { duration: time, easing: LAND_EASE, fill: "forwards" });
    void fade(card, 0, { delay: time - MELT_MS / 2, duration: MELT_MS })!.finished.then(props.onClose, props.onClose);
  };

  const spot = () => {
    const at = markSpot(video.width, video.height);
    const scale = shape().width / video.width;
    // Half as big again as on the video, so it's seen going; clear of the close button.
    const size = Math.max(22, at.size * scale * 1.5);
    return { size, top: Math.max(56, at.baseline * scale - size) };
  };

  return (
    <Dialog open preventScroll={false} onOpenChange={(open) => !open && close()}>
      <DialogPortal>
        <DialogContent
          showCloseButton={false}
          // Focusing a button on open draws its ring, since nothing has been clicked yet.
          onOpenAutoFocus={(event: Event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          // The editor takes every key it hears: Escape would let go of the clip, and Enter never reach a button.
          on:keydown={(event: KeyboardEvent) => {
            event.stopPropagation();
            if (event.key !== "Escape") return;
            event.preventDefault();
            close();
          }}
          class="block w-auto max-w-none rounded-none border-0 bg-transparent p-0 shadow-none outline-none data-[expanded]:animate-none sm:max-w-none"
        >
          <div class="relative">
            <div
              ref={card}
              class="relative origin-top-left overflow-hidden rounded-3xl text-[#fff]"
              style={{ width: `${shape().width}px`, height: `${shape().height}px`, "--grow": shape().grow, visibility: shown() ? "visible" : "hidden" }}
            >
              <canvas ref={canvas} class="absolute top-0 left-0 w-full transition-[filter] duration-500 ease-out" style={{ height: `${Math.min(shape().picture, shape().height)}px`, filter: props.moment === "clips" && !before() ? "blur(7px) brightness(0.6)" : "none" }} aria-hidden="true" />

              <div ref={under} class="absolute inset-0 rounded-[inherit]" aria-hidden="true">
                {/* Under a wide video there is only this. */}
                <div class="absolute inset-x-0 bottom-0 bg-[#0d0e10]" style={{ top: `${shape().picture}px` }} />
                <div
                  class="absolute inset-x-0 bottom-0"
                  style={{ top: `${frostTop()}px`, "mask-image": `linear-gradient(to bottom, transparent, rgb(0 0 0 / 0.5) ${FROST_FADE * 0.5}px, #000 ${FROST_FADE}px)` }}
                >
                  <canvas ref={frost} width={320} height={320} class="absolute inset-0 size-full" />
                  <div class="absolute inset-0 bg-[linear-gradient(to_bottom,rgb(9_10_12/0.5),rgb(9_10_12/0.72)_50%,rgb(9_10_12/0.8))]" />
                </div>
                <div class="absolute inset-0 rounded-[inherit] border border-[#fff]/12" />
              </div>

              {/* Outside what fades in, as the video already carries it when it lifts. */}
              <Show when={props.moment === "watermark"}>
                <Mark on={before()} size={spot().size} top={spot().top} />
              </Show>

              <Show when={own}>
                <canvas ref={lifting} class="absolute top-0 left-0 w-full opacity-0" style={{ height: `${shape().picture}px` }} aria-hidden="true" />
              </Show>

              <div ref={over} class="absolute inset-0">
                <Show when={props.moment === "styles" || props.moment === "captions"}>
                  <Suspense>
                    <StyledWords spoken={props.moment === "captions"} before={before()} still={still} width={shape().width} top={56} bottom={frostTop() + FROST_FADE / 2} />
                  </Suspense>
                </Show>
                <Show when={props.moment === "clips"}>
                  <FoundClips in={before()} still={still} width={shape().width} bottom={wordsTop()} />
                </Show>
                <Show when={props.moment === "youtube"}>
                  <Player on={!before()} still={still} inset={inset} bottom={wordsTop() - 10} />
                </Show>

                <button
                  type="button"
                  class="absolute top-3.5 right-3.5 grid size-8 place-items-center rounded-full bg-[#000]/40 text-[#fff] outline-none transition-colors hover:bg-[#000]/60 focus-ring"
                  aria-label={t("Close")}
                  // Closing keeps the free plan, so what it has comes back while that's about to happen.
                  onPointerEnter={(event) => event.pointerType === "mouse" && setBefore(true)}
                  onPointerLeave={(event) => event.pointerType === "mouse" && setBefore(false)}
                  onClick={close}
                >
                  <Icon name="close-remove" class="size-5" />
                </button>

                <div ref={words} class={cx("absolute inset-x-0 bottom-0 pt-6 pb-5", upright ? "px-6" : "px-8 max-sm:px-6")}>
                  <Show when={props.moment === "networks"}>
                    <Networks on={!before()} />
                  </Show>
                  <Show when={props.reason}>
                    <p class="mb-1.5 text-[13px] leading-5 font-medium text-pretty text-[#fff]/75">{props.reason}</p>
                  </Show>
                  <DialogTitle class={cx("font-semibold tracking-[-0.035em] text-balance text-[#fff]", upright ? "text-[length:calc(38px*var(--grow))]" : "text-[length:calc(46px*var(--grow))]", "leading-[1.1] max-sm:text-[32px]")}>
                    {props.title}
                  </DialogTitle>
                  <Show when={props.text}>
                    <DialogDescription class="mt-2 text-[15px] leading-[22px] text-balance text-[#fff]/80">{props.text}</DialogDescription>
                  </Show>
                  {props.children(upright, close)}
                </div>
              </div>
            </div>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

/** The mark in letters, so it can leave one at a time and come back. */
function Mark(props: { on: boolean; size: number; top: number }) {
  const step = (index: number) => ({
    transition: "opacity 420ms ease, transform 520ms cubic-bezier(0.4, 0, 0.2, 1), filter 420ms ease",
    "transition-delay": `${props.on ? index * 14 : index * GLYPH_STEP_MS}ms`,
    opacity: props.on ? 1 : 0,
    transform: props.on ? "none" : "translateY(-0.6em) scale(1.12)",
    filter: props.on ? "none" : "blur(6px)",
  });
  return (
    <div
      class="pointer-events-none absolute right-6 flex items-end font-[Inter,system-ui,sans-serif] leading-none font-semibold tracking-[-0.03em] drop-shadow-[0_1px_3px_rgb(0_0_0/0.5)]"
      style={{ top: `${props.top}px`, "font-size": `${props.size}px` }}
      aria-hidden="true"
    >
      <svg viewBox={MARK_BOX} fill="currentColor" class="mr-[0.3em] mb-[0.12em] h-[0.86em] overflow-visible" style={step(0)}>
        <path d={MARK_PATH} />
      </svg>
      <For each={GLYPHS}>{(glyph, index) => <span class="inline-block" style={step(index() + 1)}>{glyph}</span>}</For>
    </div>
  );
}

const CLIP_GAP = 14;
const CLOSE_ROOM = 54;
const CLIP_STEP_MS = 90;

/** Clips rising out of the stream behind them: side by side where they fit, else the outer two behind the middle one. */
function FoundClips(props: { in: boolean; still: boolean; width: number; bottom: number }) {
  // Three abreast stay clear of the close button.
  const abreast = () => (props.width < 520 ? Infinity : (props.width - 2 * CLOSE_ROOM - 2 * CLIP_GAP) / 3);
  const width = () => Math.round(Math.min(abreast(), (Math.max(120, props.bottom - 44) * 9) / 16));
  const height = () => Math.round((width() * 16) / 9);
  const step = () => Math.min(width() + CLIP_GAP, (props.width - width()) / 2 - 12);
  const roomy = () => step() >= width();
  const videos: HTMLVideoElement[] = [];
  createEffect(() => !props.in && !props.still && untrack(() => videos.forEach((video) => video.currentTime === 0 && void video.play().catch(() => {}))));
  return (
    <For each={CLIPS}>
      {(src, index) => {
        const side = [0, -1, 1][index()]!;
        return (
          <div
            class="pointer-events-none clip-frame absolute bg-[#17181a] shadow-[0_12px_32px_rgb(0_0_0/0.45)]"
            style={{
              width: `${width()}px`,
              height: `${height()}px`,
              left: `${(props.width - width()) / 2}px`,
              top: `${Math.round((props.bottom - 12 - height()) / 2)}px`,
              "z-index": side ? 0 : 1,
              opacity: props.in ? 0 : 1,
              transform: props.in ? `translate(${side * width() * 0.3}px, 56px) scale(0.6)` : `translateX(${side * step()}px) scale(${side && !roomy() ? 0.86 : 1})`,
              transition: "transform 700ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms ease-out",
              "transition-delay": `${props.in ? 0 : index() * CLIP_STEP_MS}ms`,
            }}
            aria-hidden="true"
          >
            <video
              ref={(video) => videos.push(video)}
              src={src}
              muted
              playsinline
              preload="auto"
              onError={(event) => (event.currentTarget.parentElement!.style.visibility = "hidden")}
              class="size-full object-cover"
            />
          </div>
        );
      }}
    </For>
  );
}

/** Chapters of an evening's stream, as shares of it. */
const CHAPTERS = [0.17, 0.26, 0.13, 0.28, 0.16];
const PLAYED = 0.42;

/** The stream as a video on YouTube: the bar fills through its chapters once, and stops. */
function Player(props: { on: boolean; still: boolean; inset: number; bottom: number }) {
  const starts = CHAPTERS.map((_, index) => CHAPTERS.slice(0, index).reduce((sum, share) => sum + share, 0));
  const [played, setPlayed] = createSignal(props.still ? PLAYED : 0);
  createEffect(() => {
    if (props.still) return;
    if (!props.on) return void setPlayed(0);
    const from = performance.now();
    let frame = requestAnimationFrame(function run(now) {
      const done = Math.min(1, Math.max(0, (now - from) / 1900));
      setPlayed(PLAYED * (1 - (1 - done) ** 3));
      if (done < 1) frame = requestAnimationFrame(run);
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });
  return (
    <div
      class="pointer-events-none absolute flex flex-col gap-3 transition-[opacity,translate] duration-400 ease-out"
      style={{ left: `${props.inset}px`, right: `${props.inset}px`, top: `${props.bottom - 64}px`, opacity: props.on ? 1 : 0, translate: props.on ? "none" : "0 10px" }}
      aria-hidden="true"
    >
      <PlatformLogo id="youtube" class="size-9" />
      <div class="relative flex h-1 gap-[3px]">
        <For each={CHAPTERS}>
          {(share, index) => (
            <span class="relative h-full overflow-hidden rounded-full bg-[#fff]/35" style={{ flex: `${share} 1 0` }}>
              <span class="absolute inset-0 origin-left bg-[#ff0033]" style={{ transform: `scaleX(${Math.min(1, Math.max(0, (played() - starts[index()]!) / share))})` }} />
            </span>
          )}
        </For>
        <span class="absolute top-1/2 size-3.5 -translate-1/2 rounded-full bg-[#ff0033]" style={{ left: `${played() * 100}%` }} />
      </div>
    </div>
  );
}

/** Every network a post can go to, arriving one after another. */
function Networks(props: { on: boolean }) {
  return (
    <div class="mb-5 grid gap-[9px]" style={{ "grid-template-columns": `repeat(${PLATFORM_IDS.length}, minmax(0, 1fr))` }} aria-hidden="true">
      <For each={PLATFORM_IDS}>
        {(id, index) => (
          <span
            class="aspect-square"
            style={{
              transition: "transform 520ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease-out",
              "transition-delay": `${props.on ? index() * 55 : 0}ms`,
              opacity: props.on ? 1 : 0,
              transform: props.on ? "none" : "translateY(18px) scale(0.7)",
            }}
          >
            <PlatformLogo id={id} compact class="size-full! rounded-[9px]!" />
          </span>
        )}
      </For>
    </div>
  );
}

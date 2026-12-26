/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, Suspense, createEffect, createSignal, onCleanup, onMount } from "solid-js";
import { useColorMode } from "@kobalte/core";

import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { prefersLessMotion } from "@/lib/motion";
import { site } from "@/lib/site";

import type { OwnVideo, ScreenRect } from "@/lib/site";

/** The type of the site's and Home's big titles; the editor itself is in Geist. `opsz` 32 is Inter's display cut. */
const DISPLAY = "[font-family:Inter,ui-sans-serif,system-ui,sans-serif] [font-variation-settings:'opsz'_32]";

const RISE = "animate-in fade-in-0 slide-in-from-bottom-4 fill-mode-both duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:animate-none";

/** The words go, the clips part like curtains with the editor showing between them, and what's left of the page lifts off it. */
const LIFTS_AFTER = { flight: 850, wall: 580, words: 160 };
const LIFTS = 300;
/** Until the video that flew into the preview has faded there. */
const FLIGHT = 1380;
/** How soft the edge of the opening is, and how far it stays from the clips beside it, in % of the page's width. */
const SOFT = 14;
const CLEAR = 1.5;

/** The tour's first screen. `leaving`: it makes way for what's under it, and calls `onLeft` once it has. With a place in `landing`, the project's own video, from `own`, flies there on the way. */
export function TourWelcome(props: { ref: (element: HTMLDivElement) => void; leaving: boolean; landing: () => ScreenRect | null; own: () => OwnVideo | null; onLeft: () => void; onStart: () => void; onSkip: () => void }) {
  const { colorMode } = useColorMode();
  const [wall, setWall] = createSignal(!!site);
  /** The project's video flies, this many ms after the page began to go. */
  const [fliesAfter, setFliesAfter] = createSignal<number>();
  let page!: HTMLDivElement;
  let start!: HTMLButtonElement;

  const open = (left: number, right: number, shown: number) => {
    const from = left * 100 + CLEAR;
    const to = right * 100 - CLEAR;
    if (to <= from) return;
    // A narrow opening is still dim, or it would start as a hard strip down the page.
    const soft = Math.min(SOFT, (to - from) / 2);
    const middle = `rgb(0 0 0 / ${1 - (soft / SOFT) * shown})`;
    page.style.maskImage = `linear-gradient(90deg, #000 ${from}%, ${middle} ${from + soft}% ${to - soft}%, #000 ${to}%)`;
  };

  // The portal is in the page only after this.
  onMount(() => queueMicrotask(() => start.focus({ preventScroll: true })));

  createEffect(() => {
    if (!props.leaving) return void setFliesAfter(undefined);
    const still = prefersLessMotion();
    const flies = fliesAfter();
    const liftsAfter = flies !== undefined ? flies + LIFTS_AFTER.flight : LIFTS_AFTER[wall() ? "wall" : "words"];
    const takes = still ? 0 : flies !== undefined ? flies + FLIGHT : liftsAfter + LIFTS;
    const timer = setTimeout(() => props.onLeft(), takes);
    const lifts = still ? undefined : page.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LIFTS, delay: liftsAfter, easing: "ease-in-out", fill: "forwards" });
    // It comes to rest just before the tour measures it.
    const settles = still ? undefined : document.querySelector("[data-editor]")?.animate([{ transform: "scale(0.955)" }, { transform: "none" }], { duration: liftsAfter + LIFTS - 40, easing: flies !== undefined ? "cubic-bezier(0.45, 0, 0.25, 1)" : "cubic-bezier(0.3, 0, 0.1, 1)" });
    onCleanup(() => {
      clearTimeout(timer);
      lifts?.cancel();
      settles?.cancel();
      page.style.maskImage = "";
    });
  });

  return (
    <div
      ref={(element) => {
        page = element;
        props.ref(element);
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="editor-tour-welcome"
      class="fixed inset-0 z-[101] flex flex-col items-center justify-center overflow-hidden bg-canvas text-center text-foreground animate-in fade-in-0 motion-reduce:animate-none"
    >
      <Show when={wall() && site}>
        {(found) => {
          const Wall = found().ClipWall;
          return (
            // The curve leaves room under its middle cards, so the words move up into it.
            <div class="-mb-[7vh] h-[74vh] w-full shrink-0">
              <Suspense>
                <Wall light={colorMode() === "light"} leaving={props.leaving} landing={props.landing} own={props.own} onFly={setFliesAfter} onPart={open} class="size-full bg-canvas" onUnavailable={() => setWall(false)} />
              </Suspense>
            </div>
          );
        }}
      </Show>
      {/* Only the words: the page itself still catches a second click until it's gone. */}
      <div inert={props.leaving} class={cx(DISPLAY, "relative flex flex-col items-center px-8 transition-opacity duration-200 ease-out motion-reduce:transition-none", wall() && "pb-[12vh]", props.leaving && "opacity-0")}>
        <h2 id="editor-tour-welcome" class={cx("text-[clamp(32px,5.8vh,78px)] leading-[1.1] font-[430] tracking-[-0.03em] text-balance dark:text-white", RISE, "delay-500")}>
          {t("Welcome to the editor")}
        </h2>
        <p class={cx("mt-[1.6vh] max-w-[36em] text-[clamp(15px,1.65vh,21px)] leading-[1.5] font-[430] text-balance text-muted-foreground", RISE, "delay-600")}>
          {t("A one-minute look at layouts, captions, cutting and posting.")}
        </p>
        <div class={cx("mt-[3.8vh] grid grid-cols-2 gap-2.5", RISE, "delay-700")}>
          <Button variant="secondary" class="h-11 min-w-36 rounded-lg bg-foreground/10 px-6 text-[15px] font-semibold shadow-none hover:bg-foreground/15 active:bg-foreground/20" onClick={props.onSkip}>{t("Skip")}</Button>
          <Button ref={start} class="h-11 min-w-36 rounded-lg px-6 text-[15px]" onClick={props.onStart}>{t("Start tour")}</Button>
        </div>
      </div>
    </div>
  );
}

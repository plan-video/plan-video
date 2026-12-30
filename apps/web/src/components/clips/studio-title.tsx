/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createSignal, onCleanup, onMount, type JSX } from "solid-js";

import { LogoMark } from "@/components/brand/logo";
import { YouTubeBare } from "@/components/brand/youtube-icon";
import { Capsule, HEADLINE, MARK } from "@/components/vods/vod-title";
import { rich } from "@/lib/i18n";
import { site } from "@/lib/site";

import { SourceMark } from "./source-mark";

/** What a page of Clip Studio opens with. */
export function StudioTitle(props: { title: string }) {
  return (
    <>
      <LogoMark class="size-10 text-foreground max-md:size-8" />
      <h2 class="mt-5 text-center text-[36px] leading-[1.1] font-normal tracking-[-0.03em] text-balance text-foreground max-md:mt-4 max-md:text-[28px]">{props.title}</h2>
    </>
  );
}

const PICTURE = "absolute top-[0.13em] left-[0.065em] h-[0.8em] w-[1.12em] rounded-[0.17em] border-[0.036em] border-[#fff] bg-[url(/site/hero-pictures.webp)] bg-[length:1200%_100%] shadow-[0_0.015em_0.04em_rgb(0_0_0/0.3),0_0.06em_0.18em_rgb(0_0_0/0.34)]";

/** Two clips fanned out, from the homepage's pictures; an app built without the site shows its mark. */
const Clips = () => (
  <>
    <span class={`${PICTURE} [background-position:100%_0] [transform:translate(-0.09em,-0.05em)_rotate(-11deg)]`} />
    <span class={`${PICTURE} [background-position:0%_0] [transform:translate(0.105em,0.06em)_rotate(8deg)]`} />
  </>
);

/** How long each site's mark stays, as the homepage's do with reduced motion. */
const TURN_MS = 1900;
const TILE = "rounded-[25%]! shadow-[inset_0_1px_0_rgb(255_255_255/0.38),0_0.03em_0.1em_rgb(0_0_0/0.38)]";
const KICK = "M1.333 0h8v5.333H12V2.667h2.667V0h8v8H20v2.667h-2.667v2.666H20V16h2.667v8h-8v-2.667H12v-2.666H9.333V24h-8Z";

const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** One of three marks on the same spot: the new one grows over the old, so the capsule is never empty. */
function swapping(index: number, shown: number): JSX.CSSProperties {
  const now = index === shown;
  const gone = index === (shown + 2) % 3;
  return {
    opacity: now ? 1 : 0,
    transform: now || still() ? "none" : `scale(${gone ? 0.8 : 0.5})`,
    "z-index": now ? 1 : 0,
    transition: now ? "opacity 140ms linear, transform 480ms cubic-bezier(0.3, 1.4, 0.45, 1)" : "opacity 160ms linear 120ms, transform 280ms ease-in",
  };
}

/** Twitch, Kick, then YouTube, taking turns as on the homepage; resting while the tab is hidden. */
function Sources() {
  const [shown, setShown] = createSignal(0);
  onMount(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && setShown((turn) => (turn + 1) % 3), TURN_MS);
    onCleanup(() => clearInterval(timer));
  });
  return (
    <>
      <span class={MARK} style={swapping(0, shown())}>
        <SourceMark id="twitch" class={`size-full ${TILE}`} />
      </span>
      <svg viewBox="-9 -9 42 42" class={`${MARK} ${TILE} bg-[#53fc18]`} style={swapping(1, shown())} fill="#0b0e0f">
        <path d={KICK} />
      </svg>
      <span class={MARK} style={swapping(2, shown())}>
        <YouTubeBare class="block size-full" />
      </span>
    </>
  );
}

/** Streams' headline, after the homepage's: the sites streams come from, and clips. */
export function ClipTitle() {
  return (
    <h2 class={HEADLINE}>
      {rich("Turn <from>streams</from> into <pill>clips</pill>", {
        from: (word: string) => <Capsule word={word} mark={<Sources />} />,
        pill: (word: string) => (site ? <Capsule word={word} markClass="w-[1.25em]" mark={<Clips />} /> : <Capsule word={word} mark={<LogoMark class={MARK} />} />),
      })}
    </h2>
  );
}

/** A page of Clip Studio with nothing in it, set where Streams puts its own title. `children` are its buttons. */
export function StudioEmpty(props: { title: string; text: string; children?: JSX.Element }) {
  return (
    <div class="my-auto flex w-full flex-col items-center px-2 pt-16 pb-[max(7rem,22vh)] max-md:pt-10">
      <StudioTitle title={props.title} />
      <p class="mt-3 max-w-md text-center text-sm text-balance text-muted-foreground">{props.text}</p>
      <Show when={props.children}>
        <div class="mt-8 flex flex-wrap justify-center gap-2 max-md:mt-6 [&_button]:h-9 [&_button]:rounded-lg [&_button]:px-3.5 [&_button]:text-sm">{props.children}</div>
      </Show>
    </div>
  );
}

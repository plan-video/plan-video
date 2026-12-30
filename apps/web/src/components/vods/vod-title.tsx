/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { JSX } from "solid-js";

import { YouTubeBare } from "@/components/brand/youtube-icon";
import { SourceMark } from "@/components/clips/source-mark";
import { rich } from "@/lib/i18n";

/** The size container the headline and the row of streams (StreamWall) measure themselves by. */
export const VOD_PAGE = "[container-type:inline-size] min-h-0 flex-1 overflow-x-hidden overflow-y-auto";
/** Where the headline starts, on the page and while it loads. */
export const VOD_TOP = "flex flex-col items-center px-6 pt-[max(1.25rem,5svh)] max-md:px-4 max-md:pt-8";

/** A word on a raised capsule, with a small mark before it, as the homepage headline's. */
export function Capsule(props: { mark: JSX.Element; word: string; markClass?: string }) {
  return (
    <span class="inline-block rounded-full bg-[linear-gradient(#323337,#26272a)] pt-[0.04em] pr-[0.34em] pb-[0.1em] pl-[0.24em] leading-none whitespace-nowrap shadow-[inset_0_1px_0_rgb(255_255_255/0.17),inset_0_0_0_1px_rgb(255_255_255/0.035),0_0.1em_0.24em_-0.08em_rgb(0_0_0/0.7)] in-data-[dashboard-theme=light]:bg-[linear-gradient(#f8f8f9,#ededef)] in-data-[dashboard-theme=light]:shadow-[inset_0_1px_0_#fff,inset_0_0_0_1px_rgb(20_22_28/0.06),0_0.08em_0.2em_-0.1em_rgb(20_22_28/0.2)]">
      <span aria-hidden="true" class={`relative mr-[0.2em] inline-block h-[1em] align-top ${props.markClass ?? "w-[0.7em]"}`}>
        {props.mark}
      </span>
      {props.word}
    </span>
  );
}

export const MARK = "absolute! top-[0.18em] left-0 size-[0.7em]";
/** The headline's size and type, for both studios. */
export const HEADLINE = "w-full max-w-[18em] text-center text-[clamp(30px,min(3cqw,5svh),46px)] leading-[1.34] font-normal tracking-[-0.03em] text-balance break-keep text-foreground";

/** The homepage's link box: a raised pill, a round knob at the start and a white button at the end. */
export const PILL_BOX =
  "flex h-14 items-center gap-2.5 rounded-full bg-[linear-gradient(#292a2d,#202124)] p-1.5 shadow-[inset_0_1px_0_rgb(255_255_255/0.17),inset_0_0_0_1px_rgb(255_255_255/0.055),0_2px_6px_-1px_rgb(0_0_0/0.4),0_24px_48px_-20px_rgb(0_0_0/0.8)] ring-1 ring-transparent transition-shadow focus-within:ring-white/30 max-sm:gap-2 in-data-[dashboard-theme=light]:bg-[#fff] in-data-[dashboard-theme=light]:bg-none in-data-[dashboard-theme=light]:shadow-[inset_0_0_0_1px_rgb(20_22_28/0.1),0_1px_2px_rgb(20_22_28/0.05),0_20px_44px_-20px_rgb(20_22_28/0.24)] in-data-[dashboard-theme=light]:focus-within:ring-black/20";
export const PILL_KNOB =
  "grid aspect-square h-full shrink-0 place-items-center rounded-full bg-[linear-gradient(#3b3c40,#2d2e32)] text-white/85 shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_3px_rgb(0_0_0/0.35)] in-data-[dashboard-theme=light]:bg-[linear-gradient(#f8f8f9,#ededef)] in-data-[dashboard-theme=light]:text-black/70 in-data-[dashboard-theme=light]:shadow-[inset_0_1px_0_#fff,inset_0_0_0_1px_rgb(20_22_28/0.06)]";
export const PILL_INPUT = "h-full min-w-0 flex-1 bg-transparent text-[16px] text-ellipsis text-foreground outline-none placeholder:text-(--plane-text-tertiary)";
export const PILL_BUTTON =
  "inline-flex h-full shrink-0 items-center gap-1.5 rounded-full bg-[linear-gradient(#fff_35%,#e4e4e8)] px-5.5 text-[15px] font-medium tracking-[-0.01em] whitespace-nowrap text-[#0e0f11] shadow-[0_1px_2px_rgb(0_0_0/0.4),0_8px_18px_-8px_rgb(0_0_0/0.7)] transition-[filter] hover:brightness-90 focus-ring disabled:opacity-60 max-sm:px-4.5 in-data-[dashboard-theme=light]:bg-[linear-gradient(#303237,#131417)] in-data-[dashboard-theme=light]:text-[#fff] in-data-[dashboard-theme=light]:hover:brightness-125";

/** VOD Studio's headline, after the homepage's, at the size Clip Studio opens with: two words on capsules, with the site the streams come from and the one they go to. */
export function VodTitle() {
  return (
    <h2 class={HEADLINE}>
      {rich("Turn <from>streams</from> into <pill>videos</pill>", {
        from: (word: string) => (
          <Capsule
            word={word}
            mark={<SourceMark id="twitch" class={`${MARK} rounded-[25%]! shadow-[inset_0_1px_0_rgb(255_255_255/0.38),0_0.03em_0.1em_rgb(0_0_0/0.38)]`} />}
          />
        ),
        pill: (word: string) => <Capsule word={word} mark={<YouTubeBare class={MARK} />} />,
      })}
    </h2>
  );
}

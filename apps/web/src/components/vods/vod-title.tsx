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

function Capsule(props: { mark: JSX.Element; word: string }) {
  return (
    <span class="inline-block rounded-full bg-[linear-gradient(#323337,#26272a)] pt-[0.04em] pr-[0.34em] pb-[0.1em] pl-[0.24em] leading-none whitespace-nowrap shadow-[inset_0_1px_0_rgb(255_255_255/0.17),inset_0_0_0_1px_rgb(255_255_255/0.035),0_0.1em_0.24em_-0.08em_rgb(0_0_0/0.7)] in-data-[dashboard-theme=light]:bg-[linear-gradient(#f8f8f9,#ededef)] in-data-[dashboard-theme=light]:shadow-[inset_0_1px_0_#fff,inset_0_0_0_1px_rgb(20_22_28/0.06),0_0.08em_0.2em_-0.1em_rgb(20_22_28/0.2)]">
      <span aria-hidden="true" class="relative mr-[0.2em] inline-block h-[1em] w-[0.7em] align-top">
        {props.mark}
      </span>
      {props.word}
    </span>
  );
}

const MARK = "absolute! top-[0.18em] left-0 size-[0.7em]";

/** VOD Studio's headline, after the homepage's, at the size Clip Studio opens with: two words on capsules, with the site the streams come from and the one they go to. */
export function VodTitle() {
  return (
    <h2 class="w-full max-w-[18em] text-center text-[clamp(30px,min(3cqw,5svh),46px)] leading-[1.34] font-normal tracking-[-0.03em] text-balance break-keep text-foreground">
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

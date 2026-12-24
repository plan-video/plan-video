/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show } from "solid-js";
import { YouTubeBare } from "@/components/brand/youtube-icon";
import { cx } from "@/lib/cva";

export type Platform = "twitch" | "kick" | "youtube";

const MARKS: Record<Platform, { tile: string; ink: string; path: string }> = {
  twitch: { tile: "#9146FF", ink: "#FFFFFF", path: "M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0 1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z" },
  kick: { tile: "#0B0E0F", ink: "#53FC18", path: "M1.333 0h8v5.333H12V2.667h2.667V0h8v8H20v2.667h-2.667v2.666H20V16h2.667v8h-8v-2.667H12v-2.666H9.333V24h-8Z" },
  youtube: { tile: "#FF0000", ink: "#FFFFFF", path: "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" },
};

/** The platform's own mark on its colour, from Simple Icons (CC0). */
export function SourceMark(props: { id: Platform; class?: string }) {
  const mark = () => MARKS[props.id];
  return (
    <span class={cx("grid shrink-0 place-items-center rounded-md", props.class)} style={{ background: mark().tile }} aria-hidden="true">
      <svg viewBox="0 0 24 24" class="size-[58%]" fill={mark().ink}>
        <path d={mark().path} />
      </svg>
    </span>
  );
}

export const PLATFORMS: Platform[] = ["twitch", "kick", "youtube"];

const GLYPH_INK: Record<Platform, string> = { twitch: "#9146FF", kick: "#53FC18", youtube: "#FF0000" };

/** Just the platform's mark, in its brand colour. */
export function SourceGlyph(props: { id: Platform; class?: string; plain?: boolean }) {
  return (
    <Show
      when={props.id === "youtube" && !props.plain}
      fallback={
        <svg viewBox="0 0 24 24" class={cx("shrink-0", props.class)} fill={props.plain ? "currentColor" : GLYPH_INK[props.id]} aria-hidden="true">
          <path d={MARKS[props.id].path} />
        </svg>
      }
    >
      <YouTubeBare class={props.class} />
    </Show>
  );
}

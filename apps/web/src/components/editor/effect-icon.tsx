/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import ActivityIcon from "lucide-solid/icons/activity";
import AudioLinesIcon from "lucide-solid/icons/audio-lines";
import ContrastIcon from "lucide-solid/icons/contrast";
import DropletIcon from "lucide-solid/icons/droplet";
import HandIcon from "lucide-solid/icons/hand";
import MaximizeIcon from "lucide-solid/icons/maximize-2";
import SunIcon from "lucide-solid/icons/sun";
import TurtleIcon from "lucide-solid/icons/turtle";
import VibrateIcon from "lucide-solid/icons/vibrate";
import WindIcon from "lucide-solid/icons/wind";
import ZoomInIcon from "lucide-solid/icons/zoom-in";

import { cx } from "@/lib/cva";

import type { EffectKind } from "@/engine/effects";

type Glyph = (props: { class?: string }) => JSX.Element;

const SOLID = { fill: "currentColor", stroke: "none" };

function glyph(draw: () => JSX.Element): Glyph {
  return (props) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={props.class}>
      {draw()}
    </svg>
  );
}

const GLYPHS: Record<EffectKind, Glyph> = {
  zoomIn: ZoomInIcon,
  autoZoom: AudioLinesIcon,
  slowZoom: MaximizeIcon,
  zoomBlur: glyph(() => (
    <>
      <circle cx="12" cy="12" r="2.5" {...SOLID} />
      <path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4M5.3 5.3l2.8 2.8M15.9 15.9l2.8 2.8M18.7 5.3l-2.8 2.8M8.1 15.9l-2.8 2.8" />
    </>
  )),
  shake: VibrateIcon,
  handheld: HandIcon,
  pulse: ActivityIcon,
  slowMotion: TurtleIcon,
  motionBlur: WindIcon,
  flash: glyph(() => <path d="M13.6 2.6 4.4 13.1a.9.9 0 0 0 .7 1.5h5.3l-1.3 6.3c-.2.9.9 1.4 1.5.7l9.1-10.6a.9.9 0 0 0-.7-1.5h-5.2l1.3-6.2c.2-.9-.9-1.4-1.5-.7Z" {...SOLID} />),
  fade: glyph(() => (
    <>
      <rect x="3" y="4" width="3.6" height="16" rx="1.2" {...SOLID} />
      <rect x="7.8" y="4" width="3.6" height="16" rx="1.2" {...SOLID} opacity="0.7" />
      <rect x="12.6" y="4" width="3.6" height="16" rx="1.2" {...SOLID} opacity="0.42" />
      <rect x="17.4" y="4" width="3.6" height="16" rx="1.2" {...SOLID} opacity="0.2" />
    </>
  )),
  glitch: glyph(() => (
    <>
      <path d="M5 3.5h10a2 2 0 0 1 2 2V11H3V5.5a2 2 0 0 1 2-2Z" {...SOLID} />
      <path d="M7 13h14v5.5a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2Z" {...SOLID} />
    </>
  )),
  blur: DropletIcon,
  rgbSplit: glyph(() => (
    <>
      <circle cx="12" cy="8.4" r="5.4" />
      <circle cx="8.2" cy="15" r="5.4" />
      <circle cx="15.8" cy="15" r="5.4" />
    </>
  )),
  glow: SunIcon,
  lightLeak: glyph(() => (
    <>
      <path d="M3 4a1 1 0 0 1 1-1h7.5A8.5 8.5 0 0 1 3 11.5Z" {...SOLID} />
      <path d="M15.4 6.3 21 7.8M12.6 12.6 19 19M6.3 15.4 7.8 21" />
    </>
  )),
  vignette: glyph(() => (
    <path d="M6 4h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Zm6 2.6c-4 0-7 2.3-7 5.4s3 5.4 7 5.4 7-2.3 7-5.4-3-5.4-7-5.4Z" fill-rule="evenodd" {...SOLID} />
  )),
  blackWhite: ContrastIcon,
  bars: glyph(() => (
    <>
      <path d="M3 7.6V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v1.6ZM3 16.4V18a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-1.6Z" {...SOLID} />
      <path d="M4 7v10M20 7v10" />
    </>
  )),
};

export function EffectIcon(props: { kind: EffectKind; class?: string }) {
  return (
    <span
      class={cx(
        "grid size-9 place-items-center rounded-[10px] bg-linear-to-b from-white/20 to-transparent text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2),inset_0_-1px_0_rgb(0_0_0/0.2),0_1px_2px_rgb(0_0_0/0.4)]",
        props.class,
      )}
      aria-hidden="true"
    >
      <Dynamic component={GLYPHS[props.kind]} class="size-5" />
    </span>
  );
}

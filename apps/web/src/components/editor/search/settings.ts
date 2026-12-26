/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Every setting in Properties the search can go to. `section` and `row` are the words the inspector shows, so it
// can point them out; `also` is other words people look for it by, in English like the library's.

import { ANIMATION_GROUPS } from "@/components/sidebar-right/inspector/animation-types";
import { EFFECT_OPTIONS } from "@/components/sidebar-right/inspector/effect-types";
import { SLIDER_GROUPS } from "@/components/sidebar-right/inspector/grade-looks";
import { msg } from "@/lib/i18n";

import type { SelectionTarget } from "@/components/sidebar-right/inspector";

export type SettingEntry = {
  section: string;
  row?: string;
  /** What it's called here, where the row's own label says too little. */
  name?: string;
  also?: string;
  /** For one that isn't always there: when it is. */
  when?: string;
  /** The layers that have it. */
  on: readonly SelectionTarget[];
};

const FOOTAGE = ["shape"] as const;
const SOUND = ["shape", "audio", "group"] as const;
const WORDS = ["text", "caption"] as const;
const CAPTIONS = ["caption"] as const;
const TIMED = ["shape", "text", "audio", "caption", "group", "adjustment", "scene"] as const;
const PLACED = ["shape", "text", "caption", "group", "mask", "adjustment", "scene"] as const;
const DRAWN = ["shape", "text", "caption", "group", "mask", "scene"] as const;
const PAINTED = ["shape", "text", "scene"] as const;
const GRADED = ["shape", "scene", "group", "adjustment"] as const;
const MOVING = ["shape", "text", "caption", "group"] as const;

const CAPTION = msg({ message: "Caption", context: "video subtitles" });
const COLOR = msg("Color");
const EFFECTS = msg("Effects");
const TYPOGRAPHY = msg("Typography");
const TRANSFORM = msg("Transform");

export const SETTINGS: SettingEntry[] = [
  { section: msg("Time"), row: msg("Length"), also: "duration how long shorter longer seconds", on: TIMED },
  { section: msg("Time"), row: msg("Speed"), also: "faster slower slow motion fast forward playback rate timelapse", on: ["shape", "audio"] },
  { section: msg("Time"), row: msg("In & Out"), also: "trim start end source", on: TIMED },

  { section: TRANSFORM, row: msg("Position"), also: "move place x y left right up down", on: PLACED },
  { section: TRANSFORM, row: msg("Rotate"), also: "rotation turn angle flip mirror tilt degrees", on: PLACED },
  { section: TRANSFORM, row: msg("Scale"), also: "resize bigger smaller size zoom crop", on: PLACED },
  { section: TRANSFORM, row: msg("Anchor"), also: "pivot origin center point", on: PLACED },
  { section: TRANSFORM, row: msg("Offset"), also: "shift nudge", on: PLACED },
  { section: TRANSFORM, row: msg("Skew"), also: "slant shear perspective", on: PLACED },
  { section: TRANSFORM, row: msg("Constraints"), also: "pin stick edges responsive", on: [...MOVING, "mask"] },

  { section: msg("Layout"), row: msg("Size"), also: "width height dimensions resize aspect ratio lock", on: ["shape", "text", "mask", "scene"] },

  { section: msg("Appearance"), row: msg("Opacity"), also: "transparent transparency see through alpha fade visible", on: DRAWN },
  { section: msg("Appearance"), row: msg("Blending"), also: "blend mode multiply screen overlay lighten darken", on: DRAWN },
  { section: msg("Appearance"), row: msg("Radius"), also: "rounded corners round border radius", on: ["shape", "scene"] },

  { section: CAPTION, name: msg("Caption styles"), also: "subtitle look karaoke preset", on: CAPTIONS },
  { section: CAPTION, row: msg("Motion"), name: msg("Caption motion"), also: "animation pop bounce subtitles", on: CAPTIONS },
  { section: CAPTION, row: msg("Words at once"), also: "words per line one word caption length subtitles", on: CAPTIONS },
  { section: msg("Transcript"), also: "cut by text silences pauses filler words um uh remove", on: CAPTIONS },
  { section: msg("Caption tools"), row: msg("Brand"), name: msg("Caption brand style"), also: "save default look subtitles", on: CAPTIONS },
  { section: msg("Caption tools"), row: msg("Emoji"), name: msg("Add emoji to captions"), also: "automatic emojis subtitles", on: CAPTIONS },
  { section: msg("Caption tools"), row: msg("Keywords"), name: msg("Highlight keywords"), also: "highlight color important words captions", on: CAPTIONS },
  { section: msg("Caption tools"), row: msg("Translate"), name: msg("Translate captions"), also: "language subtitles translation", on: CAPTIONS },
  { section: msg("Caption tools"), row: msg("Subtitles"), name: msg("Download subtitles"), also: "srt export captions file", on: CAPTIONS },
  { section: msg("Voices"), name: msg("Caption voices"), also: "speakers who speaks separate people", when: msg("They show when more than one person speaks."), on: CAPTIONS },
  { section: msg("Words"), name: msg("Fix caption words"), also: "misheard spelling edit correct typo timing", on: CAPTIONS },

  { section: TYPOGRAPHY, row: msg("Content"), name: msg("Edit the text"), also: "words write type change", on: ["text"] },
  { section: TYPOGRAPHY, row: msg("Font"), also: "typeface family lettering upload", on: WORDS },
  { section: TYPOGRAPHY, row: msg("Sizing"), name: msg("Font size and weight"), also: "bold bigger smaller text thin", on: WORDS },
  { section: TYPOGRAPHY, row: msg("Flow"), name: msg("Line height and letter spacing"), also: "leading tracking kerning gap", on: WORDS },
  { section: TYPOGRAPHY, row: msg("Grow"), name: msg("Text box resizing"), also: "wrap auto width fixed", on: ["text"] },
  { section: TYPOGRAPHY, row: msg("Align"), name: msg("Text alignment"), also: "left center right justify middle top bottom", on: WORDS },

  { section: msg("Fill"), also: "color background gradient paint image colour text color", on: PAINTED },
  { section: msg("Stroke"), also: "outline border line edge weight thickness", on: ["shape", "text", "caption", "scene"] },
  { section: msg("Shadow"), also: "drop shadow blur depth glow", on: PAINTED },
  { section: msg("Masks"), name: msg("Mask"), also: "crop cut out shape hide part circle", on: MOVING },

  { section: msg("Fill"), name: msg("Replace media"), also: "swap change picture video file source", on: FOOTAGE },
  { section: msg("Source"), row: msg("Remove background"), also: "cutout green screen transparent erase", on: FOOTAGE },

  { section: msg("Audio"), row: msg("Volume"), also: "louder quieter sound level mute solo decibel db loud silent", on: SOUND },

  { section: COLOR, name: msg("Color grade"), also: "color correction filter lut looks colour", on: GRADED },
  ...SLIDER_GROUPS.flatMap((group) =>
    group.sliders.map((slider): SettingEntry => ({ section: COLOR, row: slider.label, also: "color grade correction light bright dark colour", on: GRADED })),
  ),
  { section: COLOR, row: msg("Midtones"), name: msg("Color wheels"), also: "lift gamma gain shadows midtones highlights", on: GRADED },

  { section: EFFECTS, name: msg("Layer effects"), also: EFFECT_OPTIONS.map((effect) => effect.label).join(" "), on: ["shape", "text", "caption", "adjustment", "scene"] },
  { section: msg("Animations"), also: `keyframe motion in out loop ${ANIMATION_GROUPS.map((group) => group.label).join(" ")}`, on: [...MOVING, "mask"] },
  { section: msg("Transition"), also: "between clips easing direction duration", on: MOVING },
];

/** In the window the Export button opens. */
export const EXPORT_SETTINGS: { name: string; also: string; /** Its label there, where that isn't its name. */ row?: string }[] = [
  { name: msg("Resolution"), also: "4k 1080p 1440p 720p quality hd size" },
  { name: msg("Bitrate"), also: "quality file size mbps" },
  { name: msg("Frame rate"), also: "fps 60fps 30fps smooth" },
  { name: msg("Codec"), also: "h264 hevc h265 av1 vp9", row: msg("Video") },
  { name: msg("Format"), also: "mp4 mov webm wav audio only file type" },
  { name: msg("Sample rate"), also: "audio khz" },
];

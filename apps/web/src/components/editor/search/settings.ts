/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Every setting in Properties the search can go to. `section` and `row` are the words the inspector shows, so it
// can point them out; `also` is other words people look for it by, in English like the library's.

import { WebFonts } from "@plan.video/runtime";

import { ANIMATION_GROUPS } from "@/components/sidebar-right/inspector/animation-types";
import { BLEND_MODE_ORDER, displayBlendMode } from "@/components/sidebar-right/inspector/blend-modes";
import { CAPTION_MOTIONS } from "@/components/sidebar-right/inspector/caption-types";
import { EFFECT_OPTIONS } from "@/components/sidebar-right/inspector/effect-types";
import { SLIDER_GROUPS } from "@/components/sidebar-right/inspector/grade-looks";
import { TRANSLATE_LANGUAGES, languageLabel } from "@/lib/caption-tools";
import { msg } from "@/lib/i18n";

import type { SidebarTab } from "@/agent-chat/store";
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
const FRAMED = ["shape", "text", "mask", "scene"] as const;
const OUTLINED = ["shape", "text", "caption", "scene"] as const;
const ANIMATED = [...MOVING, "mask"] as const;
const OWN_SOUND = ["shape", "audio"] as const;

const CAPTION = msg({ message: "Caption", context: "video subtitles" });
const COLOR = msg("Color");
const EFFECTS = msg("Effects");
const TYPOGRAPHY = msg("Typography");
const TRANSFORM = msg("Transform");
const TIME = msg("Time");
const LAYOUT = msg("Layout");
const AUDIO = msg("Audio");
const FILL = msg("Fill");
const STROKE = msg("Stroke");
const SHADOW = msg("Shadow");
const ANIMATIONS = msg("Animations");
const TRANSITION = msg("Transition");
const TRANSCRIPT = msg("Transcript");
const CAPTION_TOOLS = msg("Caption tools");

export const SETTINGS: SettingEntry[] = [
  { section: TIME, row: msg("Length"), also: "duration how long shorter longer seconds", on: TIMED },
  { section: TIME, row: msg("Speed"), also: "faster slower slow motion fast forward playback rate timelapse keyframe", on: ["shape", "audio"] },
  { section: TIME, row: msg("In & Out"), also: "trim start end source", on: TIMED },
  { section: TIME, row: msg("Trim content"), also: "keep length video end cut off fixed duration", on: ["group", "scene"] },

  { section: TRANSFORM, row: msg("Position"), also: "move place x y left right up down keyframe", on: PLACED },
  { section: TRANSFORM, row: msg("Rotate"), also: "rotation turn angle flip mirror tilt degrees keyframe", on: PLACED },
  { section: TRANSFORM, row: msg("Scale"), also: "resize bigger smaller size zoom crop keyframe", on: PLACED },
  { section: TRANSFORM, row: msg("Anchor"), also: "pivot origin center point", on: PLACED },
  { section: TRANSFORM, row: msg("Offset"), also: "shift nudge", on: PLACED },
  { section: TRANSFORM, row: msg("Skew"), also: "slant shear perspective", on: PLACED },
  { section: TRANSFORM, row: msg("Constraints"), also: "pin stick edges responsive", on: [...MOVING, "mask"] },

  { section: LAYOUT, row: msg("Size"), also: "width height dimensions resize aspect ratio lock keyframe", on: FRAMED },
  { section: LAYOUT, name: msg("Lock aspect ratio"), also: "unlock keep proportions stretch size", on: FRAMED },
  { section: LAYOUT, row: msg("Clip content"), also: "overflow hide outside frame edges cut off", on: ["scene"] },

  { section: msg("Appearance"), row: msg("Opacity"), also: "transparent transparency see through alpha fade visible keyframe", on: DRAWN },
  { section: msg("Appearance"), row: msg("Blending"), also: `blend mode ${BLEND_MODE_ORDER.map(displayBlendMode).join(" ")}`, on: DRAWN },
  { section: msg("Appearance"), row: msg("Radius"), also: "rounded corners round border radius uniform separate keyframe", on: ["shape", "scene"] },

  { section: CAPTION, name: msg("Caption styles"), also: "subtitle look karaoke preset", on: CAPTIONS },
  { section: CAPTION, row: msg("Motion"), name: msg("Caption motion"), also: `animation subtitles ${CAPTION_MOTIONS.map((motion) => motion.label).join(" ")}`, on: CAPTIONS },
  { section: CAPTION, row: msg("Motion"), name: msg("Caption colors"), also: "colour highlight highlighter subtitles", on: CAPTIONS },
  { section: CAPTION, row: msg("Words at once"), also: "words per line one word caption length subtitles", on: CAPTIONS },
  { section: TRANSCRIPT, also: "cut by text silences pauses filler words um uh remove", on: CAPTIONS },
  { section: TRANSCRIPT, row: msg("Remove pauses"), also: "cut silences silence dead air jump cut gaps quiet", on: CAPTIONS },
  { section: TRANSCRIPT, row: msg("Remove filler words"), also: "cut um uh like", on: CAPTIONS },
  { section: CAPTION_TOOLS, row: msg("Brand"), name: msg("Caption brand style"), also: "save default look subtitles", on: CAPTIONS },
  { section: CAPTION_TOOLS, row: msg("Emoji"), name: msg("Add emoji to captions"), also: "automatic emojis subtitles", on: CAPTIONS },
  { section: CAPTION_TOOLS, row: msg("Keywords"), name: msg("Highlight keywords"), also: "highlight color important words captions", on: CAPTIONS },
  { section: CAPTION_TOOLS, row: msg("Keywords"), name: msg("Highlight color"), also: "colour keywords important words captions", on: CAPTIONS },
  { section: CAPTION_TOOLS, row: msg("Translate"), name: msg("Translate captions"), also: `language subtitles translation ${TRANSLATE_LANGUAGES.map((code) => languageLabel(code, "en")).join(" ")}`, on: CAPTIONS },
  { section: CAPTION_TOOLS, row: msg("Subtitles"), name: msg("Download subtitles"), also: "srt export captions file", on: CAPTIONS },
  { section: msg("Audio tracks"), also: "caption which track microphone game sound obs", when: msg("It shows when the video has more than one audio track."), on: CAPTIONS },
  { section: msg("Voices"), name: msg("Caption voices"), also: "speakers who speaks separate people", when: msg("They show when more than one person speaks."), on: CAPTIONS },
  { section: msg("Words"), name: msg("Fix caption words"), also: "misheard spelling edit correct typo timing", on: CAPTIONS },

  { section: TYPOGRAPHY, row: msg("Content"), name: msg("Edit the text"), also: "words write type change", on: ["text"] },
  { section: TYPOGRAPHY, row: msg("Font"), also: `typeface family lettering upload add ${Object.keys(WebFonts).join(" ")}`, on: WORDS },
  { section: TYPOGRAPHY, row: msg("Sizing"), name: msg("Font size and weight"), also: "bold bigger smaller text thin", on: WORDS },
  { section: TYPOGRAPHY, row: msg("Flow"), name: msg("Line height and letter spacing"), also: "leading tracking kerning gap", on: WORDS },
  { section: TYPOGRAPHY, row: msg("Grow"), name: msg("Text box resizing"), also: "wrap auto width fixed", on: ["text"] },
  { section: TYPOGRAPHY, row: msg("Align"), name: msg("Text alignment"), also: "left center right justify middle top bottom", on: WORDS },

  { section: FILL, also: "color background gradient paint image colour text color", on: PAINTED },
  { section: FILL, row: msg("Gradient"), also: "linear radial color stops fade colour", on: PAINTED },
  { section: FILL, row: msg("Fit mode"), also: "cover contain stretch crop image video picture", on: FOOTAGE },
  { section: FILL, row: msg("Blend mode"), also: "multiply screen overlay blending", on: PAINTED },
  { section: STROKE, also: "outline border line edge color colour", on: OUTLINED },
  { section: STROKE, row: msg("Weight"), also: "outline border thickness thick thin width", on: OUTLINED },
  { section: STROKE, row: msg("Join"), also: "outline border corners miter bevel round", on: OUTLINED },
  { section: STROKE, row: msg("Miter"), also: "outline border corners limit", on: OUTLINED },
  { section: SHADOW, also: "drop shadow depth glow color colour", on: PAINTED },
  { section: SHADOW, row: msg("Blur"), also: "drop shadow soft spread", on: PAINTED },
  { section: SHADOW, row: msg("Position"), also: "drop shadow offset distance x y", on: PAINTED },
  { section: msg("Masks"), name: msg("Mask"), also: "crop cut out shape hide part circle", on: MOVING },

  { section: FILL, name: msg("Replace media"), also: "swap change picture video file source", on: FOOTAGE },
  { section: msg("Source"), row: msg("Remove background"), also: "cutout green screen transparent erase", on: FOOTAGE },

  { section: AUDIO, row: msg("Volume"), also: "louder quieter sound level mute solo decibel db loud silent keyframe", on: SOUND },
  { section: AUDIO, row: msg("Fade in"), also: "audio sound volume start ease", on: OWN_SOUND },
  { section: AUDIO, row: msg("Fade out"), also: "audio sound volume end ease", on: OWN_SOUND },
  { section: AUDIO, row: msg("Reduce noise"), also: "denoise background hum hiss clean up microphone mic remove", on: OWN_SOUND },
  { section: AUDIO, row: msg("Even out loudness"), also: "normalize normalise level lufs balance volume", on: OWN_SOUND },

  { section: COLOR, name: msg("Color grade"), also: "color correction filter lut looks colour reset show hide", on: GRADED },
  ...SLIDER_GROUPS.flatMap((group) =>
    group.sliders.map((slider): SettingEntry => ({ section: COLOR, row: slider.label, also: "color grade correction light bright dark colour", on: GRADED })),
  ),
  { section: COLOR, row: msg("Saved grades"), name: msg("Save grade"), also: "preset my grade reuse colour", on: GRADED },
  { section: COLOR, row: msg("Strength"), also: "look amount intensity colour", on: GRADED },
  { section: COLOR, row: msg("Midtones"), name: msg("Color wheels"), also: "lift gamma gain shadows midtones highlights", on: GRADED },

  { section: EFFECTS, name: msg("Layer effects"), also: EFFECT_OPTIONS.map((effect) => effect.label).join(" "), on: ["shape", "text", "caption", "adjustment", "scene"] },
  { section: ANIMATIONS, also: `keyframe motion in out loop ${ANIMATION_GROUPS.map((group) => group.label).join(" ")}`, on: ANIMATED },
  { section: ANIMATIONS, row: msg("Phase"), also: "animation in out loop entrance exit", on: ANIMATED },
  { section: ANIMATIONS, row: msg("Duration"), also: "animation length seconds speed faster slower", on: ANIMATED },
  { section: ANIMATIONS, row: msg("Delay"), also: "animation wait later start", on: ANIMATED },
  { section: TRANSITION, also: "between clips", on: MOVING },
  { section: TRANSITION, row: msg("Duration"), also: "transition length seconds speed faster slower", on: MOVING },
  { section: TRANSITION, row: msg("Easing"), also: "transition linear ease in out smooth", on: MOVING },
  { section: TRANSITION, row: msg("Direction"), also: "transition left right up down", on: MOVING },
  { section: TRANSITION, row: msg("Color"), also: "transition colour flash fade", on: MOVING },
  { section: msg("Interpolation"), also: "keyframe easing ease linear hold steps bezier curve spring bounce", on: ["keyframe"] },
];

/** In the window the Export button opens. */
export const EXPORT_SETTINGS: { name: string; also: string; /** Its label there, where that isn't its name. */ row?: string }[] = [
  { name: msg("Quality"), also: "preset sharp size" },
  { name: msg("Resolution"), also: "4k 1080p 1440p 720p quality hd size" },
  { name: msg("Bitrate"), also: "quality file size mbps" },
  { name: msg("Frame rate"), also: "fps 60fps 30fps smooth" },
  { name: msg("Codec"), also: "h264 hevc h265 av1 vp9", row: msg("Video") },
  { name: msg("Format"), also: "mp4 mov webm wav audio only file type" },
  { name: msg("Audio"), also: "sound codec aac opus without mute off" },
  { name: msg("Sample rate"), also: "audio khz" },
];

/** In the tools' own tabs. `row` is the label there. */
export const TAB_SETTINGS: { tab: SidebarTab; row: string; name?: string; also: string }[] = [
  { tab: "hook", row: msg("What the hook says"), also: "title words opening text intro write" },
  { tab: "hook", row: msg("Comes in"), also: "hook animation motion entrance sound effects drop" },
  { tab: "hook", row: msg("Opening"), name: msg("Opening"), also: "hook camera zoom move intro start flash shake" },
  { tab: "hook", row: msg("Volume"), also: "hook opening sound level loudness mute" },
  { tab: "hook", row: msg("Style"), also: "hook title look font" },
  { tab: "hook", row: msg("Create a style"), also: "hook own custom title new edit" },
  { tab: "caption-styles", row: msg("Create a style"), also: "caption own custom subtitles new edit" },
  { tab: "voiceover", row: msg("Add captions"), also: "voiceover subtitles text to speech" },
  { tab: "mix", row: msg("Original audio"), also: "volume video sound level mute noise loudness" },
  { tab: "mix", row: msg("Added sounds"), also: "volume music voiceover level mute" },
];

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A stream's clips and everything changed on each, kept on this device per person, like projects.

import { openDB, type IDBPDatabase } from "idb";

import { captionLines, captioned, insideClip, voiceOff, type CaptionLine } from "@/lib/caption-lines";
import { clipCuts, clipLength, toClipTime, wordCut, type Cut } from "@/lib/clip-cuts";
import { layoutParts, layoutPieces, type LayoutPart } from "@/lib/clip-layouts";

export { captionLines, captioned, insideClip, voiceOff, type CaptionLine };
import { postTexts, type ClipText } from "@/lib/clip-texts";
import { clipVisuals, KILL_FLASH_SECONDS, KILL_HIT_SECONDS, type ClipVisualEffect, type PostVisual } from "@/lib/clip-visual-effects";
import { msg } from "@/lib/i18n";
import { KILLFEED_SECONDS, type KillfeedPlayer, type KillfeedSpec } from "@/lib/killfeed";
import { killfeedAgent } from "@/lib/killfeed-assets";
import { HOOK_PICTURES, HOOK_SECONDS, HOOK_SIZE, HOOK_SOUND_VOLUME, HOOK_Y, restyledLook, type HookAccent, type HookMotion, type KillPlace, type PostCaptions, type PostHook, type PostLines } from "@/lib/post-builder";
import { hideSwears } from "@/lib/swear-words";
import { segmentWords } from "@/lib/transcript-lines";
import { trackVoice, voiceTrack, withoutEchoes } from "@/lib/track-words";

import type { CleanSettings } from "@/lib/clean-sound";
import { pictureStyleOf, type PictureStyle } from "@/lib/clip-pictures";
import type { ShortBefore } from "@/lib/clip-short";
import type { ClipTag } from "@/lib/clip-tag";
import type { ClipChat, ClipChatLook } from "@/lib/clip-chat-messages";
import { captionTemplateOf, type CaptionTemplate } from "@/lib/caption-templates";
import { voiceoverWords, type CaptionVoice, type ClipSoundEffect, type HookVoice } from "@/lib/clip-sound-effects";

import { NEUTRAL_GRADE, getTextLook, gradePrimitives, type GradeValues, type TextLook } from "@plan.video/runtime";
import type { Transcript, TranscriptWord } from "@plan.video/assets";
import type { CaptionPreset, TextLookName, WrittenLook } from "@plan.video/jsx";
import { writtenLook, type OwnStyle, type TextFont } from "@/lib/text-styles";
import type { KillfeedAnimation } from "@/engine/killfeed";
import { LAYOUT_HEIGHT, LAYOUT_WIDTH, type Box, type CamSpots, type Crops, type LinePlaces } from "@/lib/stream-layouts";
import type { PostOptions } from "@/projects/post";
import type { ChannelClip, ChatPace, Heard, HeardWord, Listened, ScanFind, ScanRange, StreamMoment, StreamVideo, ViewerClip, ViralityMarks, ViralityParts } from "@/lib/stream-clips";
import { reportClips, type ClipWhy } from "@/lib/clip-feedback";

export type ClipCaptionStyle = {
  id: string;
  label: string;
  preset: CaptionPreset;
  look?: TextLookName | WrittenLook;
  colors?: string[];
  /** Px on the 1080-wide frame. */
  size: number;
  /** Words on screen at once. */
  words: number;
};

/** Two to a row in the Captions tab: lit words first, then boxes, one-word pops, plain lines. */
export const CLIP_CAPTION_STYLES: ClipCaptionStyle[] = [
  { id: "highlight", label: msg("Highlight"), preset: "spotlight", look: "hook", colors: ["#FFE14D"], size: 76, words: 3 },
  { id: "green", label: msg("Green"), preset: "spotlight", look: "heavy", colors: ["#4ADE80"], size: 72, words: 3 },
  { id: "purple", label: msg("Purple"), preset: "box", look: "heavy", colors: ["#7C3AED"], size: 70, words: 3 },
  { id: "pink", label: msg("Pink box"), preset: "box", look: "commentary", colors: ["#FF2D87"], size: 70, words: 3 },
  { id: "white-box", label: msg("White box"), preset: "classic", look: "white-box", size: 64, words: 4 },
  { id: "black-box", label: msg("Black box"), preset: "classic", look: "black-box", size: 60, words: 5 },
  { id: "gaming", label: msg("Gaming"), preset: "pop", look: "hook", size: 84, words: 1 },
  { id: "yellow", label: msg("Yellow"), preset: "pop", look: "yellow", size: 84, words: 1 },
  { id: "comic", label: msg("Comic"), preset: "pop", look: "comic", size: 72, words: 2 },
  { id: "cinema", label: msg("Cinema"), preset: "classic", look: "cinema", size: 74, words: 3 },
  { id: "bold", label: msg("Bold"), preset: "classic", look: "commentary", size: 78, words: 2 },
  { id: "punch", label: msg("Punch"), preset: "rise", look: "punch", size: 76, words: 2 },
  { id: "box", label: msg("Box"), preset: "box", look: "plain", colors: ["#000000"], size: 70, words: 3 },
  { id: "subtle", label: msg("Subtle"), preset: "whisper", size: 46, words: 6 },
];

export const CAPTION_COLORS = ["#FFFFFF", "#FFE14D", "#4ADE80", "#38BDF8", "#F472B6", "#FB923C"];

const EDITOR_STYLE = "editor:";
/** The id of a caption style from the editor's library, for a clip to start in. */
export const editorCaptionStyle = (template: CaptionTemplate) => `${EDITOR_STYLE}${template.look ?? ""}/${template.preset}`;

export function findCaptionStyle(id: string): ClipCaptionStyle | undefined {
  if (!id.startsWith(EDITOR_STYLE)) return CLIP_CAPTION_STYLES.find((style) => style.id === id);
  const [look, preset = ""] = id.slice(EDITOR_STYLE.length).split("/");
  const template = captionTemplateOf(look || undefined, preset);
  if (!template) return;
  // Sized as in the editor, where a style leaves the size a clip starts with alone.
  const { size, words } = CLIP_CAPTION_STYLES[0]!;
  return { ...template, id, label: "", size, words };
}

export const captionStyle = (id: string): ClipCaptionStyle => findCaptionStyle(id) ?? CLIP_CAPTION_STYLES[0]!;

/** The caption style id for one the person made, which the captions then carry in `own`. */
export const OWN_CAPTIONS = "own";

/** A style someone made: the word being said lights up when it has a colour for it. */
export const ownCaptionStyle = (own: OwnStyle): ClipCaptionStyle => ({
  id: OWN_CAPTIONS,
  label: msg("Your style"),
  preset: own.lit ? "spotlight" : "classic",
  look: writtenLook(own),
  ...(own.lit ? { colors: [own.lit] } : {}),
  size: 72,
  words: 3,
});

/** How caption words look under a style without a look of its own: white, as Subtle's draw. */
export const PLAIN_CAPTIONS: TextLook = { font: "Montserrat", weight: 500, size: 1, fill: "#FFFFFF", shadows: [{ color: "#000000", blur: 0.3, opacity: 0.7 }] };

/** A look set in another face, written out for the project. */
const inFont = (look: TextLook, font: TextFont): WrittenLook => JSON.stringify(restyledLook(look, { font })) as WrittenLook;

/** The captions' style, theirs included, in the face picked for them. */
export function captionStyleOf(captions: Pick<ClipEdit["captions"], "style" | "own" | "font">): ClipCaptionStyle {
  const style = captions.style === OWN_CAPTIONS && captions.own ? ownCaptionStyle(captions.own) : captionStyle(captions.style);
  if (!captions.font) return style;
  return { ...style, look: inFont(getTextLook(style.look) ?? PLAIN_CAPTIONS, captions.font) };
}

/**
 * Clean ones first, then serif, tall, boxed and loud. None has a gradient, so the preview draws them as the video does,
 * and no two share a face, colours, case and box: that's how the Hook tab tells which one is on.
 */
export const HOOK_LOOKS: { look: TextLookName; label: string }[] = [
  { look: "streamer", label: msg("Streamer") },
  { look: "italic", label: msg("Italic") },
  { look: "headline", label: msg("Headline") },
  { look: "social", label: msg("Social") },
  { look: "modern", label: msg("Modern") },
  { look: "commentary", label: msg("Clean") },
  { look: "wide", label: msg("Wide") },
  { look: "editorial", label: msg("Editorial") },
  { look: "story", label: msg("Story") },
  { look: "magazine", label: msg("Magazine") },
  { look: "elegant", label: msg("Elegant") },
  { look: "note", label: msg("Handwritten") },
  { look: "trailer", label: msg("Trailer") },
  { look: "documentary", label: msg("Documentary") },
  { look: "poster", label: msg("Poster") },
  { look: "yellow-poster", label: msg("Yellow poster") },
  { look: "sport", label: msg("Sport") },
  { look: "cinema", label: msg("Cinema") },
  { look: "block", label: msg("Block") },
  { look: "white-box", label: msg("White box") },
  { look: "black-box", label: msg("Black box") },
  { look: "red-box", label: msg("Red box") },
  { look: "yellow-box", label: msg("Yellow box") },
  { look: "blue-box", label: msg("Blue box") },
  { look: "green-box", label: msg("Green box") },
  { look: "pink-box", label: msg("Pink box") },
  { look: "news-box", label: msg("News") },
  { look: "cream-box", label: msg("Cream box") },
  { look: "typewriter-box", label: msg("Typewriter") },
  { look: "heavy", label: msg("Bold") },
  { look: "punch", label: msg("Punch") },
  { look: "yellow-caps", label: msg("Yellow caps") },
  { look: "yellow", label: msg("Yellow") },
  { look: "hook", label: msg("Gaming") },
  { look: "comic", label: msg("Comic") },
  { look: "alert", label: msg("Alert") },
  { look: "neon", label: msg("Neon") },
  { look: "sticker", label: msg("Sticker") },
];

export const HOOK_MOTIONS: { id: HookMotion; label: string }[] = [
  { id: "snap", label: msg({ message: "Snap", context: "animation" }) },
  { id: "drop", label: msg("Drop") },
  { id: "pop", label: msg("Pop") },
  { id: "slide", label: msg("Slide") },
  { id: "words", label: msg("Words") },
  { id: "fade", label: msg("Fade") },
  { id: "none", label: msg({ message: "None", context: "no animation" }) },
];

/** New clips' hook: bold italic words that pop in. */
const HOOK_LOOK: TextLookName = "italic";
const HOOK_MOTION: HookMotion = "pop";

type ClipHook = ClipEdit["hook"];

/** Hooks saved before these settings have none of them. */
export const hookLookOf = (hook: ClipHook): TextLookName => HOOK_LOOKS.find((entry) => entry.look === hook.look)?.look ?? "hook";
/** The hook's look as the project takes it: a style the person made, written out, or a look's name. */
export function hookLookKey(hook: ClipHook): TextLookName | WrittenLook {
  const look = hook.own ? writtenLook(hook.own) : hookLookOf(hook);
  return hook.font ? inFont(getTextLook(look)!, hook.font) : look;
}
/** Null when the hook places itself. Clips and templates saved before it could still hold the old fixed spot. */
export const hookYOf = (hook: ClipHook): number | null => (hook.y === null || hook.y === HOOK_Y ? null : hook.y);
export const hookMotionOf = (hook: ClipHook): HookMotion => HOOK_MOTIONS.find((entry) => entry.id === hook.motion)?.id ?? "pop";
export const hookVolumeOf = (hook: ClipHook): number => hook.volume ?? HOOK_SOUND_VOLUME;

/** What a clip can be fetched as: the server sends at most two minutes. */
export const MOST_CLIP_SECONDS = 120;
export const LEAST_CLIP_SECONDS = 3;
/** Room to lengthen a clip either side of what was found. */
const ROOM = 15;

export type ClipEdit = {
  id: string;
  /** Found by plan.video, or added by hand. */
  from: "found" | "added";
  /** Broadcast seconds. */
  start: number;
  end: number;
  /** Broadcast stretches cut out of the clip; see `clip-cuts.ts`. */
  cuts?: Cut[];
  /** Broadcast seconds split at; they only mark where parts begin. */
  splits?: number[];
  /** What can be fetched: trims stay inside. */
  range: { start: number; end: number };
  layout: string;
  /** Parts shown in a layout other than `layout`; see `clip-layouts.ts`. */
  layoutParts?: LayoutPart[];
  /** Between the cams and around floating ones. Never set, a game layout switches them on. */
  lines?: ClipLines;
  /** As shares of the source. Empty until the facecam has been looked for. */
  crops: Crops;
  /** The stream's picture inside black bars it kept through the clip, as shares of it. */
  picture?: Box;
  /** Where a floating cam was dragged in the preview; left out, it sits where the layout puts it. */
  camSpots?: CamSpots;
  looked: boolean;
  /**
   * `off`: speakers whose words stay out of the captions. `clean`: swear words show as "f***". `shake`: they shake slightly.
   * `tracks`: the upload's audio tracks the words are heard on, from 1, the first heard first; unset, its main one.
   * `track`: the one track saved before several could be picked. `font`: a face in place of the style's own.
   */
  captions: { on: boolean; style: string; size: number; color: string | null; words: number; y: number | null; off?: string[]; clean?: boolean; shake?: boolean; voice?: CaptionVoice; tracks?: number[]; track?: number; own?: OwnStyle; font?: TextFont };
  /** Broadcast time; only words inside [start, end] are captioned. */
  words: ClipWord[];
  /** False when nothing was heard yet: captions are then written when the clip is made. */
  heard: boolean;
  /** What was heard on the upload's audio tracks that are off, by track number, so turning one back on costs nothing. */
  heardTracks?: Record<string, { words: ClipWord[]; off?: string[] }>;
  /** `y`: its middle as a share of the frame, or null to sit clear of the layout's faces and UI. */
  /** `own`: a style the person made, in place of `look`. `font`: a face in place of the style's own. */
  hook: { on: boolean; text: string; seconds: number; size: number; y: number | null; look?: TextLookName; own?: OwnStyle; font?: TextFont; color?: string | null; accent?: HookAccent; lead?: HookAccent; motion?: HookMotion; sounds?: boolean; volume?: number; voice?: HookVoice };
  title: string;
  caption: string;
  score: number | null;
  parts?: ViralityParts;
  marks?: ViralityMarks;
  reason: string;
  /** The clip word the streamer said to ask for it. */
  said?: string;
  /** How many times chat typed a chat command for it, and which. */
  typed?: number;
  command?: string;
  /** A frame of it, when the stream has no storyboard. */
  thumb?: string;
  /** The streamer's kills in a row in it, as the scan read them off Valorant's killfeed. */
  kills?: number;
  /** When each of those kills came in, in broadcast seconds. */
  killTimes?: number[];
  /** Valorant's killfeed over the clip, read off the stream; `looked` once it has been read. Saved before the rest were. `zoom`: false when a `glow` only lights the picture. */
  killfeed?: { on: boolean; looked: boolean; kills: ClipKill[]; names?: KillNames; animation?: KillfeedAnimation; vibrate?: boolean; shine?: boolean; flash?: boolean; glow?: boolean; zoom?: boolean; x?: number | null; y?: number | null; size?: number };
  /** Pictures added to it: one riding the hook, others popping up over the captions. */
  images?: ClipImage[];
  /** The look new caption pictures start with: the one last used on all of them. */
  pictureStyle?: PictureStyle;
  /** The project last made from this clip, what it was made from and its title then, the stream's frame rate, and the layers it was made with. */
  project?: { key: string; made: string; title?: string; fps?: number | null; sources?: string[] };
  scheduled?: boolean;
  downloaded?: boolean;
  /** Changed by hand since it was found, so finding clips again keeps it. */
  edited?: true;
  /** Seconds it has played in the clip editor, in all. */
  watched?: number;
  /** Left out of the list until it's shown again; kept, so finding clips again doesn't bring the moment back. */
  hidden?: true;
  /** A weaker pick, folded under the best ones as More moments until it's made, sent or downloaded. */
  more?: true;
  /** Made from a viewer's clip of the stream: listed with theirs, not with the found ones. */
  viewer?: { id: string; views: number; by: string };
  /** Uploaded: the kept file it's read from, on its own clock; see `clip-uploads.ts`. */
  file?: string;
  /** Read from a clip of its own rather than the stream it's listed in: one chat made live; see `clip-chat.ts`. */
  video?: StreamVideo;
  /** Who in chat typed the command for it. */
  by?: string;
  /** Made into a finished short, and what that changed; see `clip-short.ts`. */
  short?: ShortBefore;
  /** Came in from chat and not opened yet. */
  fresh?: boolean;
  /** The clip's own sound, as a share of how loud the stream was; 1 when never set. */
  sound?: number;
  /** A sound of the person's own under the clip's, its file kept like an upload's. */
  music?: ClipMusic;
  /** Steady noise (hum, fans, hiss) taken out of the clip's own sound. */
  reduceNoise?: true;
  /** The clip's own sound brought to the loudness short videos play at. */
  evenLoudness?: true;
  /** An upload's audio tracks heard, 1-based and mixed; its first alone when unset. */
  soundTracks?: number[];
  /** The network's logo and the channel's name over the clip; see `clip-tag.ts`. */
  tag?: ClipTag;
  /** Sound effects dropped on it; see `clip-sound-effects.ts`. */
  effects?: ClipSoundEffect[];
  /** Zooms, shakes and flashes dropped on it; see `clip-visual-effects.ts`. */
  visuals?: ClipVisualEffect[];
  /** The colour grade on the stream's picture, as the editor's `<grade>` takes it: only what isn't neutral. */
  grade?: Partial<GradeValues>;
  /** Chat messages typed onto it, and how they all look; see `clip-chat-messages.ts`. */
  chats?: ClipChat[];
  chatLook?: Partial<ClipChatLook>;
  /** Text put anywhere on the clip. */
  texts?: ClipText[];
};

/**
 * `from`: seconds into the file it starts at; `at`: seconds into the post it comes in, 0 when left out; `length`: how long
 * it plays when shortened on the timeline. `volume`: a share of the file's own loudness. Fades in seconds.
 */
export type ClipMusic = { file: string; name: string; seconds: number; from: number; at?: number; length?: number; volume: number; fadeIn: number; fadeOut: number };

/** Music sits under the voices, quiet enough to talk over. */
export const MUSIC_VOLUME = 0.3;
/** New music comes in at once and eases out, so the clip doesn't end on a cut-off note. */
export const MUSIC_FADES = { fadeIn: 0, fadeOut: 1 };
export const MOST_FADE_SECONDS = 5;

export const soundOf = (clip: ClipEdit): number => clip.sound ?? 1;

export const soundTracksOf = (clip: ClipEdit): number[] => (clip.soundTracks?.length ? clip.soundTracks : [1]);

/** How the clip's own sound is changed: cleaned up, or mixed from other tracks. Null when it plays as it was, or isn't heard. */
export function cleaningOf(clip: ClipEdit): (CleanSettings & { tracks?: number[] }) | null {
  const tracks = soundTracksOf(clip);
  const mixed = tracks.length > 1 || tracks[0] !== 1;
  if (!(clip.reduceNoise || clip.evenLoudness || mixed) || soundOf(clip) <= 0) return null;
  return { noise: !!clip.reduceNoise, loudness: !!clip.evenLoudness, ...(mixed ? { tracks } : {}) };
}

/** Seconds of music a post of `length` plays: from where it comes in until it's cut short, or the post or the file ends. */
export const musicSeconds = (music: ClipMusic, length: number) => Math.max(0, Math.min(music.length ?? Infinity, length - (music.at ?? 0), music.seconds - music.from));

/** How much of the music's volume plays `at` seconds after it comes in, 0–1. Fades longer than the music share it. */
export function musicFade(music: ClipMusic, at: number, length: number): number {
  const end = musicSeconds(music, length);
  if (at < 0 || at >= end) return 0;
  const room = Math.min(1, end / ((music.fadeIn ?? 0) + (music.fadeOut ?? 0) || 1));
  const rise = (music.fadeIn ?? 0) * room;
  const fall = (music.fadeOut ?? 0) * room;
  return Math.max(0, Math.min(1, rise ? at / rise : 1, fall ? (end - at) / fall : 1));
}

/** A kill as the killfeed shows it, at broadcast seconds `at`. */
export type ClipKill = KillfeedSpec & { at: number };

/** Whether the killfeed shows the players' names or only their agents'; the names are kept either way. */
export type KillNames = "players" | "agents";

/** How the clip's kills come in, go and look while they're up. */
/** As each of your kills comes in, `flash` turns the gameplay white for a moment and `glow` zooms and lights up the picture. */
export type KillMotion = { animation: KillfeedAnimation; vibrate: boolean; shine: boolean; flash: boolean; glow: boolean };

export const killMotion = (clip: ClipEdit): KillMotion => ({
  animation: clip.killfeed?.animation ?? "fade",
  vibrate: !!clip.killfeed?.vibrate,
  shine: !!clip.killfeed?.shine,
  flash: !!clip.killfeed?.flash,
  glow: !!clip.killfeed?.glow,
});

/** Where the clip's kills were put and how big. */
export const killPlace = (clip: ClipEdit): KillPlace => ({ x: clip.killfeed?.x ?? null, y: clip.killfeed?.y ?? null, size: clip.killfeed?.size ?? 1 });

/** How small and big the kills can be made, against their usual size. */
export const KILL_SIZE = { min: 0.5, max: 1.5 };

/** Whether the kills were moved or resized from where they go by themselves. */
export const placedKills = (clip: ClipEdit): boolean => {
  const place = killPlace(clip);
  return place.x !== null || place.y !== null || place.size !== 1;
};

export type ClipStream = {
  video: StreamVideo;
  /** Opened to watch, with no clips looked for in it yet; a scan's result replaces the stream without it. */
  unscanned?: true;
  note?: string;
  listened?: Listened;
  /** How many clips chat asked for with a chat command. */
  chatAsked?: number;
  /** How busy chat was through the stream, for its timeline. */
  chatPace?: ChatPace;
  /** Everything transcribed of the stream so far, for searching it. Streams found before it was kept have none. */
  heard?: Heard;
  /** Asked once, on leaving a stream without taking any of its clips. */
  why?: ClipWhy;
  clips: ClipEdit[];
  createdAt: number;
  updatedAt: number;
};

const round = (value: number) => Math.round(value * 100) / 100;

function rangeAround(start: number, end: number, seconds: number, from = start, to = end): { start: number; end: number } {
  let a = Math.max(0, Math.min(from, start) - ROOM);
  let b = Math.min(seconds, Math.max(to, end) + ROOM);
  if (b - a > MOST_CLIP_SECONDS) {
    // Centred on the clip, so it can grow both ways.
    const middle = (start + end) / 2;
    a = Math.max(0, Math.min(start, middle - MOST_CLIP_SECONDS / 2));
    b = Math.min(seconds, a + MOST_CLIP_SECONDS);
    a = Math.max(0, b - MOST_CLIP_SECONDS);
  }
  return { start: round(a), end: round(b) };
}

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export function clipFromMoment(moment: StreamMoment, video: StreamVideo): ClipEdit {
  const style = CLIP_CAPTION_STYLES[0]!;
  return {
    id: newId(),
    from: "found",
    start: moment.start,
    end: moment.end,
    range: rangeAround(moment.start, moment.end, video.seconds, moment.window?.start, moment.window?.end),
    layout: "blurred",
    crops: {},
    looked: false,
    captions: { on: true, style: style.id, size: style.size, color: null, words: style.words, y: null, ...(moment.quiet?.length ? { off: moment.quiet } : {}) },
    words: moment.words,
    heard: moment.heard !== false,
    hook: { on: true, text: moment.title, seconds: HOOK_SECONDS, size: HOOK_SIZE, y: null, look: HOOK_LOOK, motion: HOOK_MOTION, sounds: true },
    title: moment.title,
    caption: moment.caption,
    score: moment.score,
    ...(moment.parts ? { parts: moment.parts } : {}),
    ...(moment.marks ? { marks: moment.marks } : {}),
    reason: moment.reason,
    ...(moment.said ? { said: moment.said } : {}),
    ...(moment.typed ? { typed: moment.typed, command: moment.command } : {}),
    ...(moment.thumb ? { thumb: moment.thumb } : {}),
    ...(moment.kills ? { kills: moment.kills } : {}),
    ...(moment.killTimes?.length ? { killTimes: moment.killTimes } : {}),
    ...(moment.more ? { more: true as const } : {}),
  };
}

/** Still listed under More moments: a weaker pick nobody has put to use. Left out of a stream's clip count. */
export const inMore = (clip: ClipEdit) => !!clip.more && !clip.edited && !clip.project && !clip.scheduled && !clip.downloaded;

/** A clip of `length` seconds at `at`, picked by hand. */
export function addedClip(at: number, length: number, video: StreamVideo, title: string): ClipEdit {
  const start = Math.max(0, Math.min(at, video.seconds - LEAST_CLIP_SECONDS));
  const end = Math.min(video.seconds, start + Math.max(LEAST_CLIP_SECONDS, Math.min(length, MOST_CLIP_SECONDS)));
  const style = CLIP_CAPTION_STYLES[0]!;
  return {
    id: newId(),
    from: "added",
    start: round(start),
    end: round(end),
    range: rangeAround(start, end, video.seconds),
    layout: "blurred",
    crops: {},
    looked: false,
    captions: { on: true, style: style.id, size: style.size, color: null, words: style.words, y: null },
    words: [],
    heard: false,
    hook: { on: false, text: title, seconds: HOOK_SECONDS, size: HOOK_SIZE, y: null, look: HOOK_LOOK, motion: HOOK_MOTION, sounds: true },
    title,
    caption: "",
    score: null,
    reason: "",
  };
}

/** The upload's audio tracks the captions are heard on, from 1, the first heard first; undefined for its main one alone. */
export const captionTracksOf = (clip: ClipEdit): number[] | undefined =>
  clip.captions.tracks ?? (clip.captions.track !== undefined ? [clip.captions.track] : undefined);

/** What one track says over the clip, broadcast time, as heard on its own; `quiet` its voices to start switched off. */
export type TrackHeard = { words: ClipWord[]; quiet: string[] };

const setTracks = (clip: ClipEdit, tracks: number[]) => {
  clip.captions.tracks = tracks;
  delete clip.captions.track;
};

/** Words heard before a second track joined carry none: they're the first track's. */
const trackOfWord = (clip: ClipEdit, word: ClipWord) => word.track ?? captionTracksOf(clip)?.[0] ?? 1;

/** Puts words among the clip's, leaving out those another track already has at the same moment. */
function joinWords(clip: ClipEdit, words: ClipWord[], off: string[]) {
  clip.words = [...clip.words, ...withoutEchoes(clip.words, words)].sort((a, b) => a.start - b.start);
  if (off.length) clip.captions.off = [...new Set([...(clip.captions.off ?? []), ...off])];
}

/**
 * Adds what a track says to the clip: its words carry the track, and its voices are its own, so it can be
 * turned off again. With no `track`, the upload has just the one and its words are the clip's.
 */
export function putTrackHeard(clip: ClipEdit, heard: TrackHeard, track?: number): void {
  if (track === undefined) return joinWords(clip, heard.words, heard.quiet);
  const tagged = heard.words.map((word) => ({ ...word, track, ...(word.speaker ? { speaker: trackVoice(track, word.speaker) } : {}) }));
  joinWords(clip, tagged, heard.quiet.map((speaker) => trackVoice(track, speaker)));
  const tracks = captionTracksOf(clip) ?? [];
  if (!tracks.includes(track)) setTracks(clip, [...tracks, track]);
}

/** Takes a track's words out of the captions, kept so turning it back on costs nothing. The last track stays. */
export function setTrackAside(clip: ClipEdit, track: number): void {
  const tracks = captionTracksOf(clip) ?? [1];
  if (tracks.length < 2 || !tracks.includes(track)) return;
  const first = tracks[0]!;
  const mine = (word: ClipWord) => trackOfWord(clip, word) === track;
  const myVoice = (speaker: string) => (voiceTrack(speaker) ?? first) === track;
  // Copied: in the editor's store they're proxies, which can't be saved.
  const words = copied(clip.words.filter(mine).map((word) => ({ ...word, track })));
  const off = (clip.captions.off ?? []).filter(myVoice);
  (clip.heardTracks ??= {})[track] = { words, ...(off.length ? { off: [...off] } : {}) };
  clip.words = clip.words.filter((word) => !mine(word));
  const rest = (clip.captions.off ?? []).filter((speaker) => !myVoice(speaker));
  if (rest.length) clip.captions.off = rest;
  else delete clip.captions.off;
  setTracks(clip, tracks.filter((entry) => entry !== track));
}

/** Turns a track heard before back on, with its fixes. False when it has to be heard first. */
export function bringTrackBack(clip: ClipEdit, track: number): boolean {
  const saved = clip.heardTracks?.[track];
  if (!saved) return false;
  const kept = copied(saved);
  delete clip.heardTracks![track];
  joinWords(clip, kept.words.map((word) => ({ ...word, track: word.track ?? track })), kept.off ?? []);
  setTracks(clip, [...(captionTracksOf(clip) ?? [1]), track]);
  return true;
}

/** [start, end) inside what's been heard. */
const covered = (spans: [number, number][], start: number, end: number) => spans.some(([a, b]) => a <= start + 0.5 && b >= end - 0.5);

const wordOf = ([text, start, end, speaker, unsure]: HeardWord): TranscriptWord => ({ text, start, end, ...(speaker ? { speaker } : {}), ...(unsure ? { unsure: true } : {}) });

function heardWord(word: TranscriptWord): HeardWord {
  const tuple: HeardWord = [word.text, word.start, word.end];
  if (word.speaker || word.unsure) tuple.push(word.speaker ?? "");
  if (word.unsure) tuple.push(1);
  return tuple;
}

/** The moment that shows best what a clip is: its last kill, or its middle. */
export const pictureMoment = (clip: Pick<ClipEdit, "start" | "end" | "killTimes">): number =>
  clip.killTimes?.findLast((at) => at >= clip.start && at < clip.end) ?? (clip.start + clip.end) / 2;

/** The words the transcript says were said in [start, end), on the broadcast's timeline. */
export const heardWords = (heard: Heard, start: number, end: number): TranscriptWord[] =>
  heard.words.filter(([, a]) => a >= start && a < end).map(wordOf);

/** What's been heard of a stream: kept with it, or for older streams, gathered from its found clips. */
export function heardOf(stream: ClipStream): Heard {
  if (stream.heard) return stream.heard;
  const words = new Map<string, HeardWord>();
  for (const clip of stream.clips) if (clip.heard) for (const word of clip.words) words.set(`${word.start}:${word.text}`, heardWord(word));
  return { words: [...words.values()].sort((a, b) => a[1] - b[1]), spans: [] };
}

/**
 * A stream's clips after finding them again: found clips of the kind and stretch looked in are found afresh,
 * unless they were edited, made, scheduled, downloaded or hidden. New moments mostly inside a clip that stays are left out.
 */
export function foundAgain(before: ClipEdit[], found: ClipEdit[], looked: { find?: ScanFind; range?: ScanRange }): ClipEdit[] {
  const { find = "both", range } = looked;
  const redone = (clip: ClipEdit) =>
    clip.from === "found" &&
    !clip.viewer && !clip.file && !clip.video &&
    !clip.edited && !clip.project && !clip.scheduled && !clip.downloaded && !clip.hidden &&
    (find === "both" || (find === "highlights") === !!clip.kills) &&
    (!range || (range.from <= (clip.start + clip.end) / 2 && (clip.start + clip.end) / 2 <= range.to));
  const kept = before.filter((clip) => !redone(clip));
  const repeats = (clip: ClipEdit) =>
    kept.some((old) => Math.min(old.end, clip.end) - Math.max(old.start, clip.start) > Math.min(old.end - old.start, clip.end - clip.start) / 2);
  return [...found.filter((clip) => !repeats(clip)), ...kept];
}

export function mergeHeard(a: Heard, b: Heard): Heard {
  const words = new Map<string, HeardWord>();
  for (const word of [...a.words, ...b.words]) words.set(`${word[1]}:${word[0]}`, word);
  const spans: [number, number][] = [];
  for (const span of [...a.spans, ...b.spans].sort((x, y) => x[0] - y[0])) {
    const last = spans.at(-1);
    if (last && span[0] <= last[1] + 0.5) last[1] = Math.max(last[1], span[1]);
    else spans.push([span[0], span[1]]);
  }
  const quiet = [...new Set([...(a.quiet ?? []), ...(b.quiet ?? [])])];
  return { words: [...words.values()].sort((x, y) => x[1] - y[1]), spans, ...(quiet.length ? { quiet } : {}) };
}

/** The words already heard around a new clip, captioned only when they cover all of it. */
export function withHeard(clip: ClipEdit, heard: Heard): ClipEdit {
  const words = heardWords(heard, clip.range.start, clip.range.end);
  const said = new Set(words.map((word) => word.speaker));
  const off = (heard.quiet ?? []).filter((speaker) => said.has(speaker));
  return { ...clip, captions: { ...clip.captions, ...(off.length ? { off } : {}) }, words, heard: covered(heard.spans, clip.start, clip.end) };
}

/** A viewer's title is the clip's hook, unless it's Twitch's default: the broadcast's own title. */
function withHook(clip: ClipEdit, title: string, broadcast?: string): ClipEdit {
  const own = title.trim();
  return own && own !== broadcast?.trim() ? { ...clip, hook: { ...clip.hook, on: true } } : clip;
}

/** A viewer's clip of this stream, as a clip of the stream's own stretch. */
export function clipOfViewer(viewer: ViewerClip, stream: ClipStream, fallbackTitle: string): ClipEdit {
  const clip = withHook(withHeard(addedClip(viewer.start, viewer.duration, stream.video, viewer.title.trim() || fallbackTitle), heardOf(stream)), viewer.title, stream.video.title);
  return { ...clip, viewer: { id: viewerKey(viewer), views: viewer.views, by: viewer.by }, ...(viewer.thumb ? { thumb: viewer.thumb } : {}) };
}

/** The viewer's clip's key, the same whether it's been opened yet or not. */
export const viewerKey = (viewer: ViewerClip) => viewer.id ?? `at:${viewer.start}`;

/** A viewer's clip opens as a stream of its own, one clip long, read from the clip's own file. */
export const isViewerClip = (id: string) => /^(twclip|kickclip):/.test(id);

export function viewerClipStream(clip: ChannelClip, fallbackTitle: string): ClipStream {
  const video: StreamVideo = {
    id: clip.id,
    source: clip.source,
    title: clip.title,
    seconds: clip.seconds,
    channel: clip.channel,
    login: clip.login,
    game: clip.game,
    createdAt: clip.createdAt,
    storyboard: null,
  };
  const edit = withHook(addedClip(0, clip.seconds, video, clip.title.trim() || fallbackTitle), clip.title);
  const now = Date.now();
  return { video, clips: [clip.thumb ? { ...edit, thumb: clip.thumb } : edit], createdAt: now, updatedAt: now };
}

/** A copy is the person's own, listed with the found clips. */
export const duplicateClip = (clip: ClipEdit): ClipEdit => ({ ...structuredClone(clip), id: newId(), project: undefined, scheduled: false, downloaded: false, watched: undefined, viewer: undefined, hidden: undefined });

/** What the clip editor's undo steps back through: the trim, cuts, splits and what's placed on the lanes. */
export type ClipTimeline = { start: number; end: number; cuts: Cut[]; splits: number[]; layouts: LayoutPart[]; chats: ClipChat[]; visuals: ClipVisualEffect[]; effects: ClipSoundEffect[]; texts: ClipText[]; hookSeconds: number };

// A JSON copy reads every field, so a reactive caller tracks them all, and works on a store proxy.
const copied = <T>(value: T): T => JSON.parse(JSON.stringify(value));

export const clipTimeline = (clip: ClipEdit): ClipTimeline =>
  copied({ start: clip.start, end: clip.end, cuts: clip.cuts ?? [], splits: clip.splits ?? [], layouts: clip.layoutParts ?? [], chats: clip.chats ?? [], visuals: clip.visuals ?? [], effects: clip.effects ?? [], texts: clip.texts ?? [], hookSeconds: clip.hook.seconds });

export function restoreTimeline(clip: ClipEdit, to: ClipTimeline): void {
  const { start, end, cuts, splits, layouts, chats, visuals, effects, texts, hookSeconds } = copied(to);
  clip.start = start;
  clip.end = end;
  clip.cuts = cuts;
  clip.hook.seconds = hookSeconds;
  if (splits.length) clip.splits = splits;
  else delete clip.splits;
  if (layouts.length) clip.layoutParts = layouts;
  else delete clip.layoutParts;
  if (chats.length) clip.chats = chats;
  else delete clip.chats;
  if (visuals.length) clip.visuals = visuals;
  else delete clip.visuals;
  if (effects.length) clip.effects = effects;
  else delete clip.effects;
  if (texts?.length) clip.texts = texts;
  else delete clip.texts;
}

/** [start, end] kept inside what can be fetched, at least a few seconds long. */
export function trimmed(clip: ClipEdit, start: number, end: number): { start: number; end: number } {
  const { range } = clip;
  let a = Math.max(range.start, Math.min(start, range.end - LEAST_CLIP_SECONDS));
  let b = Math.min(range.end, Math.max(end, a + LEAST_CLIP_SECONDS));
  // An upload is all on this device, so it can stay as long as it is.
  const most = clip.file ? range.end - range.start : MOST_CLIP_SECONDS;
  if (b - a > most) b = a + most;
  a = Math.min(a, b - LEAST_CLIP_SECONDS);
  return { start: round(a), end: round(b) };
}

/**
 * What a trim to [start, end] of a stream `seconds` long changes, which can go past what the clip was fetched with.
 * Its words come along, as corrected; `heard` fills in the new parts, and where nothing was heard yet the whole clip
 * is listened to when it's made.
 */
export function retrimmed(clip: ClipEdit, start: number, end: number, heard: Heard, seconds: number): Pick<ClipEdit, "start" | "end" | "range" | "words" | "heard" | "captions"> {
  const { range } = clip;
  const inside = start >= range.start && end <= range.end;
  const around = inside ? range : rangeAround(start, end, seconds);
  const said = heardWords(heard, around.start, around.end);
  const words = clip.heard
    ? [...clip.words.filter((word) => word.start >= around.start && word.start < around.end), ...said.filter((word) => word.start < range.start || word.start >= range.end)].sort((a, b) => a.start - b.start)
    : said;
  // As in the clip editor, a found clip is heard as far as it was fetched; one added by hand only where it is.
  const own: [number, number][] = clip.heard ? [clip.from === "found" ? [range.start, range.end] : [clip.start, clip.end]] : [];
  const known = mergeHeard(heard, { words: [], spans: own }).spans;
  const speakers = new Set(words.map((word) => word.speaker));
  const off = [...new Set([...(clip.captions.off ?? []), ...(heard.quiet ?? []).filter((speaker) => speakers.has(speaker) && !clip.words.some((word) => word.speaker === speaker))])];
  return { start: round(start), end: round(end), range: around, words, heard: covered(known, start, end), captions: { ...clip.captions, ...(off.length ? { off } : {}) } };
}

/** `y`: where the word's caption was moved on its own, as a share of the height; unset, it sits with the rest. */
/** `track`: the upload's audio track it was heard on, when the captions hear several. */
export type ClipWord = TranscriptWord & { y?: number; track?: number };


const fromClipStart = (clip: ClipEdit, word: ClipWord): ClipWord => ({
  ...word,
  start: round(toClipTime(clip, word.start)),
  end: round(toClipTime(clip, word.end)),
});

/** The words captioned inside the clip and not cut, on the clip's own clock. */
export function clipWords(clip: ClipEdit): ClipWord[] {
  const words = clip.words.filter((word) => captioned(clip, word)).map((word) => fromClipStart(clip, word));
  return clip.captions.clean ? words.map((word) => ({ ...word, text: hideSwears(word.text) })) : words;
}

/** What the captions show, on the clip's clock: the words heard, and the voiceovers' words where they play. */
export function captionedWords(clip: ClipEdit): ClipWord[] {
  const spoken = voiceoverWords(clip);
  const words = clipWords(clip);
  return spoken.length ? [...words, ...spoken].sort((a, b) => a.start - b.start) : words;
}

/** Moves the captioned words starting `from`–`to` on the clip's clock to `y`, or back with the rest when undefined. */
export function placeCaptionWords(clip: ClipEdit, from: number, to: number, y: number | undefined) {
  clip.words.forEach((word, index) => {
    if (!captioned(clip, word)) return;
    const at = round(toClipTime(clip, word.start));
    if (at < from || at > to || word.y === y) return;
    const { y: _, ...rest } = word;
    clip.words[index] = y === undefined ? rest : { ...rest, y };
  });
}

/** Where the caption said `start`–`end` on the clip's clock was moved on its own, if it was. */
export const ownCaptionPlace = (clip: ClipEdit, start: number, end: number): number | undefined =>
  clipWords(clip).find((word) => word.y !== undefined && word.start >= start && word.start < end)?.y;

/** The captions moved on their own, one editor caption layer per place, on the clip's clock. */
export function movedCaptions(clip: ClipEdit): { y: number; transcript: Transcript }[] {
  const places = new Map<number, TranscriptWord[]>();
  for (const { y, ...word } of clipWords(clip)) if (y !== undefined) places.set(y, [...(places.get(y) ?? []), word]);
  return [...places].map(([y, words]) => ({ y, transcript: segmentWords(words) }));
}

/** The words of switched-off voices inside the clip, on its clock: the editor shows them as voices switched off. */
export function clipAside(clip: ClipEdit): TranscriptWord[] {
  return clip.words.filter((word) => insideClip(clip, word) && !wordCut(clip, word) && voiceOff(clip, word)).map((word) => fromClipStart(clip, word));
}

export type ClipVoice = { speaker: string; words: number; opening: string; off: boolean };

/** The voices heard inside the clip, in the order they first speak. */
export function clipVoices(clip: ClipEdit): ClipVoice[] {
  const said = new Map<string, TranscriptWord[]>();
  for (const word of clip.words) {
    if (!word.speaker || !insideClip(clip, word)) continue;
    const list = said.get(word.speaker) ?? [];
    list.push(word);
    said.set(word.speaker, list);
  }
  return [...said].map(([speaker, words]) => ({
    speaker,
    words: words.length,
    opening: words.slice(0, 8).map((word) => word.text).join(" "),
    off: !!clip.captions.off?.includes(speaker),
  }));
}

export const clipTranscript = (clip: ClipEdit): Transcript => segmentWords(captionedWords(clip).filter((word) => word.y === undefined).map(({ y: _, ...word }) => word));

export function postCaptions(clip: ClipEdit): PostCaptions | null {
  if (!clip.captions.on) return null;
  const style = captionStyleOf(clip.captions);
  return {
    preset: style.preset,
    ...(style.look ? { look: style.look } : {}),
    ...(style.colors ? { colors: style.colors } : {}),
    fontSize: clip.captions.size,
    ...(clip.captions.color ? { fill: clip.captions.color } : {}),
    words: clip.captions.words,
    ...(clip.captions.y !== null ? { y: clip.captions.y } : {}),
    ...(clip.captions.shake ? { shake: true } : {}),
  };
}

export function postHook(clip: ClipEdit): PostHook | null {
  const { hook } = clip;
  if (!hook.on || !hook.text.trim()) return null;
  return {
    text: hook.text.trim(),
    seconds: hook.seconds,
    size: hook.size,
    ...(hookYOf(hook) !== null ? { y: hookYOf(hook)! } : {}),
    look: hookLookKey(hook),
    ...(hook.color ? { fill: hook.color } : {}),
    ...(hook.accent ? { accent: hook.accent } : {}),
    ...(hook.lead ? { lead: hook.lead } : {}),
    motion: hookMotionOf(hook),
    ...(hook.sounds ? { sounds: true, ...(hook.volume !== undefined ? { volume: hook.volume } : {}) } : {}),
  };
}

/**
 * The project options for a clip, given where its start falls in the fetched file. Captions without
 * words heard are left to transcribe when the project is made.
 */
export function clipPostOptions(clip: ClipEdit, offset: number): PostOptions {
  const pieces = layoutPieces(clip);
  return {
    name: clip.title.trim() || undefined,
    layoutId: clip.layout,
    captions: postCaptions(clip),
    hook: postHook(clip),
    trims: [clipCuts(clip).length || pieces.length > 1 ? pieces.map((piece) => ({ start: round(offset + piece.start - clip.start), duration: round(piece.end - piece.start), ...(piece.layout !== clip.layout ? { layoutId: piece.layout } : {}) })) : { start: offset, duration: round(clip.end - clip.start) }],
    ...(clip.heard && clip.captions.on ? { transcript: clipTranscript(clip), aside: clipAside(clip), movedCaptions: movedCaptions(clip) } : {}),
    crops: clip.crops,
    ...(clip.picture ? { picture: clip.picture } : {}),
    ...(clip.camSpots ? { camSpots: clip.camSpots } : {}),
    lines: clipLines(clip),
    ...(soundOf(clip) !== 1 ? { sound: soundOf(clip) } : {}),
    ...(postVisuals(clip).length ? { visuals: postVisuals(clip) } : {}),
    ...(postGrade(clip) ? { grade: postGrade(clip)! } : {}),
    ...(postTexts(clip).length ? { texts: postTexts(clip) } : {}),
  };
}

/** One video of several clips, one after another, each cut and framed as it is. Its looks and hook are the first's. */
export function joinedPostOptions(clips: { clip: ClipEdit; offset: number }[]): PostOptions {
  const each = clips.map(({ clip, offset }) => ({ clip, options: clipPostOptions(clip, offset) }));
  const [first] = each;
  if (!first) throw new Error("No clips to join.");
  // Words heard for only some of them would leave the rest without: then the whole video is listened to.
  const captioned = first.options.captions && clips.every(({ clip }) => clip.heard);
  let at = 0;
  const transcript = each.flatMap(({ clip }) => {
    const shift = at;
    at += clipLength(clip);
    return clipTranscript(clip).map((line) => ({ ...line, words: line.words.map((word) => ({ ...word, start: round(word.start + shift), end: round(word.end + shift) })) }));
  });
  return {
    name: first.options.name,
    layoutId: first.options.layoutId,
    captions: first.options.captions,
    hook: first.options.hook,
    lines: first.options.lines,
    crops: first.options.crops,
    ...(first.options.picture ? { picture: first.options.picture } : {}),
    ...(first.options.camSpots ? { camSpots: first.options.camSpots } : {}),
    ...(captioned ? { transcript } : {}),
    trims: each.map(({ clip, options }) =>
      (options.trims?.flat() ?? []).flatMap((piece) => (piece ? [{ ...piece, layoutId: piece.layoutId ?? clip.layout, framed: { crops: clip.crops, picture: clip.picture, camSpots: clip.camSpots } }] : [])),
    ),
  };
}

/** Kept while switched off, so switching back on brings them back as they were. Saved before `on` was, width 0 was off. */
export type ClipLines = PostLines & { on?: boolean };

export const linesOn = (lines: ClipLines | undefined): lines is ClipLines => !!lines && (lines.on ?? true) && lines.width > 0;

/** The clip's lines, when switched on. */
export const clipLines = (clip: ClipEdit): PostLines | null => {
  if (!linesOn(clip.lines)) return null;
  const { on: _on, ...lines } = clip.lines;
  return lines;
};

/** Px on the 1080-wide frame. */
export const LINE_WIDTH = { least: 1, most: 24 };

export const LINE_COLORS: { color: string; label: string }[] = [
  { color: "#FFFFFF", label: msg("White") },
  { color: "#000000", label: msg("Black") },
  { color: "#FFE14D", label: msg("Yellow") },
  { color: "#38BDF8", label: msg("Blue") },
  { color: "#F472B6", label: msg("Pink") },
  { color: "#4ADE80", label: msg("Green") },
];

export const LINE_PLACES: { id: LinePlaces; label: string }[] = [
  { id: "both", label: msg("Both") },
  { id: "between", label: msg("Cams") },
  { id: "around", label: msg("Boxes") },
];

/** What lines start as when first switched on. */
export const GAME_LINES: ClipLines = { on: true, width: 4, color: "#FFFFFF" };

/** What the project depends on, so an unchanged clip reuses the project it already made. */
export const clipMade = (clip: ClipEdit): string =>
  JSON.stringify([clip.start, clip.end, clipCuts(clip), clip.layout, ...(layoutParts(clip).length ? [layoutParts(clip)] : []), clip.crops, ...(clip.camSpots ? [{ camSpots: clip.camSpots }] : []), clip.captions, clip.hook, clip.title, clip.heard ? clipWords(clip) : null, clipKills(clip), killMotion(clip), ...(placedKills(clip) ? [{ killPlace: killPlace(clip) }] : []), ...(clip.picture ? [clip.picture] : []), ...(clipLines(clip) ? [clipLines(clip)] : []), ...(clip.images?.length ? [clip.images.map(({ blob: _blob, ...image }) => image)] : []), ...(soundOf(clip) !== 1 ? [{ sound: soundOf(clip) }] : []), ...(cleaningOf(clip) ? [{ clean: cleaningOf(clip) }] : []), ...(clip.music ? [clip.music] : []), ...(clip.tag?.on ? [{ tag: clip.tag }] : []), ...(clip.effects?.length ? [{ effects: clip.effects }] : []), ...(clip.visuals?.length ? [{ visuals: clip.visuals }] : []), ...(postGrade(clip) ? [{ grade: postGrade(clip) }] : []), ...(clip.chats?.length ? [{ chats: clip.chats, look: clip.chatLook }] : []), ...(clip.texts?.length ? [{ texts: clip.texts }] : [])]);

/** Whether the clip's project still shows it as it is. Its title only names the project, so another one changes nothing. */
export const madeStill = (clip: ClipEdit): boolean => !!clip.project && clip.project.made === clipMade({ ...clip, title: clip.project.title ?? clip.title });

/**
 * A picture added to a clip, kept with it on this device. `at` is the broadcast time of its caption line's first word,
 * or for one put anywhere ("free") the moment it comes up, staying `seconds` of the post; a hook's picture has none.
 * Ones of the same `row` never overlap, and share a row of that name on the editor's timeline.
 */
export type ClipImage = { id: string; blob: Blob; width: number; height: number; on: "hook" | "captions" | "free"; at: number; seconds?: number; style?: PictureStyle; moving?: MovingPicture; row?: string };

/**
 * A GIF (its file is the picture's `blob`) or a video, kept with the clip's own files as `video`, `blob` its first frame.
 * `seconds`: a GIF's one pass, a video's length. `sound`: whether a video plays its sound; left out for one without any.
 */
export type MovingPicture = { seconds: number; video?: string; sound?: boolean };

/** A picture as the post shows it: a moving one isn't drawn in a look, as each of its frames would have to be. */
export const imageStyle = (image: Pick<ClipImage, "style" | "moving">): PictureStyle => {
  const style = pictureStyleOf(image.style);
  return image.moving ? { ...style, look: "plain" } : style;
};

/** How long a picture put anywhere can stay up: a video no longer than itself. */
export const pictureLength = (image: Pick<ClipImage, "moving">): { least: number; most: number } =>
  image.moving?.video ? { least: FREE_PICTURE_LENGTH.least, most: Math.max(FREE_PICTURE_LENGTH.least, Math.floor(image.moving.seconds * 10) / 10) } : FREE_PICTURE_LENGTH;

/** How long a picture put anywhere first stays: a video all the way through, a GIF a pass if that's longer than a still's. */
function firstSeconds(image: Pick<ClipImage, "moving">): number {
  const { least, most } = pictureLength(image);
  const wanted = image.moving ? Math.max(image.moving.video ? 0 : FREE_PICTURE_SECONDS, image.moving.seconds) : FREE_PICTURE_SECONDS;
  return Math.round(Math.min(most, Math.max(least, wanted)) * 10) / 10;
}

/** The most pictures one caption line carries. */
export const LINE_PICTURES = 3;
export const FREE_PICTURE_SECONDS = 2;
export const FREE_PICTURE_LENGTH = { least: 0.5, most: 15 };
/** Where a picture put anywhere first goes: its middle, as shares of the frame. */
export const FREE_PICTURE_SPOT = { x: 0.5, y: 0.4 };

/** The pictures riding the hook, in the order they were added. */
export const hookImages = (clip: ClipEdit): ClipImage[] => (clip.hook.on && clip.hook.text.trim() ? (clip.images ?? []).filter((image) => image.on === "hook").slice(0, HOOK_PICTURES) : []);

/** Whether a picture at broadcast time `at` belongs to the line. A line often ends as the next starts; that moment is the next one's. */
export function onLine(clip: ClipEdit, line: CaptionLine, at: number): boolean {
  const start = clip.words[line.from]!.start;
  const next = clip.words[line.to + 1];
  return at >= start - 0.01 && at <= clip.words[line.to]!.end && (!next || next.start <= start || at < next.start - 0.01);
}

/** The line's pictures, in the order they were put on it: the latest few. */
export const lineImages = (clip: ClipEdit, line: CaptionLine): ClipImage[] => (clip.images ?? []).filter((image) => image.on === "captions" && onLine(clip, line, image.at)).slice(-LINE_PICTURES);

type Picked = Omit<ClipImage, "id" | "on" | "at" | "seconds" | "style">;

/** Adds the picture to each line that starts at one of the broadcast times `starts`, beside its own (a full line lets its oldest go); null takes theirs off. */
export function setLinePictures(clip: ClipEdit, starts: number[], picked: Picked | null) {
  const lines = captionLines(clip).filter((line) => starts.some((at) => onLine(clip, line, at)));
  if (!picked) {
    clip.images = (clip.images ?? []).filter((image) => image.on !== "captions" || !lines.some((line) => onLine(clip, line, image.at)));
    return;
  }
  const full = new Set(lines.flatMap((line) => (lineImages(clip, line).length >= LINE_PICTURES ? [lineImages(clip, line)[0]!.id] : [])));
  const style = () => (clip.pictureStyle ? { style: { ...clip.pictureStyle } } : {});
  clip.images = [...(clip.images ?? []).filter((image) => !full.has(image.id)), ...lines.map((line) => ({ ...picked, id: newImageId(), on: "captions" as const, at: clip.words[line.from]!.start, ...style() }))];
}

/** Adds a picture anywhere on the clip from broadcast second `at`, set a little aside from any already in that spot then. */
export function addFreePicture(clip: ClipEdit, picked: Picked, at: number): ClipImage {
  const base = pictureStyleOf(clip.pictureStyle);
  const now = toClipTime(clip, at);
  const halfOf = (size: { width: number; height: number }, style: PictureStyle) => drawnSize(size, style).height / LAYOUT_HEIGHT / 2;
  const showing = clipPictures(clip)
    .filter(({ image, start, end }) => image.on === "free" && now >= start && now < end)
    .map(({ image }) => {
      const style = imageStyle(image);
      return { y: style.y ?? FREE_PICTURE_SPOT.y, half: halfOf(image, style) };
    });
  const half = halfOf(picked, picked.moving ? { ...base, look: "plain" } : base);
  const gap = ROW_GAP / LAYOUT_HEIGHT;
  let y = FREE_PICTURE_SPOT.y;
  const covered = () => showing.find((other) => Math.abs(other.y - y) < other.half + half);
  for (let clash = covered(); clash && y + half <= 1; clash = covered()) y = clash.y + clash.half + half + gap;
  if (y + half > 1) y = FREE_PICTURE_SPOT.y;
  y = Math.round(y * 1000) / 1000;
  const image: ClipImage = { ...picked, id: newImageId(), on: "free", at, seconds: firstSeconds(picked), style: { ...base, x: FREE_PICTURE_SPOT.x, y } };
  clip.images = [...(clip.images ?? []), image];
  return image;
}

/** A breath after a line's last word before its picture goes, as the captions linger. */
const LINE_LINGER = 0.3;

/** A picture on the post's clock; `x` places a caption line's picture in its row when the line has a few and it wasn't put anywhere. */
export type TimedPicture = { image: ClipImage; start: number; end: number; x?: number };

const ROW_GAP = 24;

/** A picture's size in px on the 1080 frame at its style: its longer side at the style's size, a circle as wide as it is tall. */
function drawnSize(image: { width: number; height: number }, style: PictureStyle): { width: number; height: number } {
  if (style.look === "circle") return { width: style.size, height: style.size };
  const longer = Math.max(image.width, image.height, 1);
  return { width: (image.width * style.size) / longer, height: (image.height * style.size) / longer };
}

/** Middles, as shares of the frame's width, of pictures in one row centred across it, at their styled sizes. */
function rowShares(images: ClipImage[]): number[] {
  const widths = images.map((image) => drawnSize(image, imageStyle(image)).width);
  let left = (LAYOUT_WIDTH - widths.reduce((sum, width) => sum + width, 0) - ROW_GAP * (widths.length - 1)) / 2;
  return widths.map((width) => {
    const middle = left + width / 2;
    left += width + ROW_GAP;
    return Math.round((middle / LAYOUT_WIDTH) * 1000) / 1000;
  });
}

/** The caption lines' pictures on the post's clock: each up from its line's first word until the next line starts or a breath after its last. */
export function captionImages(clip: ClipEdit): TimedPicture[] {
  if (!clip.captions.on || !clip.images?.some((image) => image.on === "captions")) return [];
  const lines = captionLines(clip);
  const length = clipLength(clip);
  return lines.flatMap((line, i) => {
    const images = lineImages(clip, line);
    if (!images.length) return [];
    const next = lines[i + 1];
    const start = toClipTime(clip, clip.words[line.from]!.start);
    const end = Math.min(length, toClipTime(clip, clip.words[line.to]!.end) + LINE_LINGER, next ? toClipTime(clip, clip.words[next.from]!.start) : Infinity);
    if (end <= start) return [];
    const row = images.filter((image) => pictureStyleOf(image.style).x === null);
    const shares = row.length > 1 ? rowShares(row) : [];
    return images.map((image) => {
      const place = row.indexOf(image);
      return { image, start: round(start), end: round(playsUntil(image, start, end)), ...(shares[place] !== undefined ? { x: shares[place] } : {}) };
    });
  });
}

/** A video goes once it has played through; a GIF plays over again. */
const playsUntil = (image: ClipImage, start: number, end: number): number => (image.moving?.video ? Math.min(end, start + image.moving.seconds) : end);

/** The pictures put anywhere, on the post's clock; one placed in a cut or outside the trim doesn't show. */
export function freeImages(clip: ClipEdit): TimedPicture[] {
  const length = clipLength(clip);
  const cuts = clipCuts(clip);
  return (clip.images ?? []).flatMap((image) => {
    if (image.on !== "free" || image.at < clip.start || image.at >= clip.end || cuts.some(([from, to]) => image.at >= from && image.at < to)) return [];
    const start = toClipTime(clip, image.at);
    const end = playsUntil(image, start, Math.min(length, start + (image.seconds ?? FREE_PICTURE_SECONDS)));
    return end > start ? [{ image, start: round(start), end: round(end) }] : [];
  });
}

/** Every picture over the clip but the hook's, as the post shows them: caption lines' first, then ones put anywhere on top. */
export const clipPictures = (clip: ClipEdit): TimedPicture[] => [...captionImages(clip), ...freeImages(clip)];

/** Reads a picture's size; null when it isn't one the browser can draw. */
export async function readImage(file: Blob): Promise<{ width: number; height: number } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size.width && size.height ? size : null;
  } catch {
    return null;
  }
}

export const newImageId = newId;

/** The kills the post shows, as drawn, on its own clock: each up for as long as the game shows one, or until the clip ends. */
export function clipKills(clip: ClipEdit): { kill: ClipKill; start: number; end: number }[] {
  return shownKills(clip).map(({ index: _index, ...kill }) => kill);
}

/** As `clipKills`, each with its place in the clip's own list of kills. */
export function shownKills(clip: ClipEdit): { kill: ClipKill; start: number; end: number; index: number }[] {
  if (!clip.killfeed?.on) return [];
  const length = clipLength(clip);
  const agents = clip.killfeed.names === "agents";
  const named = (player: KillfeedPlayer): KillfeedPlayer => (agents ? { ...player, name: killfeedAgent(player.agent)?.name ?? player.agent } : player);
  return clip.killfeed.kills
    .map((kill, index) => ({ kill, index }))
    .filter(({ kill }) => kill.at >= clip.start && kill.at < clip.end && !clipCuts(clip).some(([from, to]) => kill.at >= from && kill.at < to))
    .sort((a, b) => a.kill.at - b.kill.at)
    .map(({ kill, index }) => {
      const start = toClipTime(clip, kill.at);
      return { kill: { ...kill, killer: named(kill.killer), victim: named(kill.victim) }, start: round(start), end: round(Math.min(length, start + KILLFEED_SECONDS)), index };
    });
}

/** The clip's grade, or null when it leaves the picture as it was. */
export const postGrade = (clip: ClipEdit): Partial<GradeValues> | null =>
  clip.grade && gradePrimitives({ ...NEUTRAL_GRADE, ...clip.grade }) ? clip.grade : null;

/** The effects the post shows: the ones put on it, then a flash or a glow as each of your kills comes in (not your deaths). */
export function postVisuals(clip: ClipEdit): PostVisual[] {
  const visuals = clipVisuals(clip);
  if (!clip.killfeed?.flash && !clip.killfeed?.glow) return visuals;
  const length = clipLength(clip);
  const own = clipKills(clip).filter(({ kill }) => !kill.enemyKill);
  const starts = own.map(({ start }) => start);
  const flashes = starts.map((start): PostVisual => ({ kind: "killFlash", strength: "medium", start, end: round(Math.min(length, start + KILL_FLASH_SECONDS)) }));
  return [...visuals, ...(clip.killfeed.flash ? flashes : []), ...(clip.killfeed.glow ? killHits(starts, length, visuals, clip.killfeed.zoom ?? true) : [])].filter(({ start, end }) => end - start >= 0.05).sort((a, b) => a.start - b.start);
}

/** Between two kills this far apart the picture stays zoomed in. */
const ZOOMED_SECONDS = { least: 0.65, most: 2.5 };

/** A glow on each kill, the last of them the brightest. With `zooms` and another kill coming, the picture zooms in on the one and back out on the next. */
function killHits(starts: number[], length: number, visuals: PostVisual[], zooms: boolean): PostVisual[] {
  // Two at once would light it twice over.
  const kills = starts.reduce<number[]>((kept, start) => (kept.length && start - kept.at(-1)! < KILL_HIT_SECONDS ? kept : [...kept, start]), []);
  let close = false;
  return kills.map((start, index): PostVisual => {
    const next = kills[index + 1];
    const strength = index > 0 && next === undefined ? "strong" : "medium";
    const over = round(Math.min(length, start + KILL_HIT_SECONDS));
    if (close) {
      close = false;
      return { kind: "killZoomOut", strength, start, end: over };
    }
    const back = (next ?? Infinity) + KILL_HIT_SECONDS;
    close = zooms && next !== undefined && next - start >= ZOOMED_SECONDS.least && next - start <= ZOOMED_SECONDS.most && back <= length && !visuals.some((visual) => visual.start < back && visual.end > start);
    return close ? { kind: "killZoomIn", strength, start, end: next! } : { kind: "killGlow", strength, start, end: over };
  });
}

// Saved per person; a guest's clips last only while the page is open.
type ClipsDB = IDBPDatabase<{ streams: { key: string; value: ClipStream } }>;
const databases = new Map<string, Promise<ClipsDB>>();

function database(userId: string): Promise<ClipsDB> {
  let open = databases.get(userId);
  if (!open) {
    open = openDB(`plan-video-clips.${userId}`, 1, {
      upgrade(db) {
        db.createObjectStore("streams", { keyPath: "video.id" });
      },
    }) as Promise<ClipsDB>;
    databases.set(userId, open);
  }
  return open;
}

export const openedStream = (video: StreamVideo, now = Date.now()): ClipStream => ({ video, unscanned: true, clips: [], createdAt: now, updatedAt: now });
/** Opened and nothing more: neither searched for clips nor given any by hand. */
export const isUntouched = (stream: Pick<ClipStream, "unscanned" | "clips">) => !!stream.unscanned && !stream.clips.length;

/** A guest's, for this visit only. */
const visit = new Map<string, ClipStream>();

export async function loadStreams(userId: string | undefined): Promise<ClipStream[]> {
  if (!userId) return structuredClone([...visit.values()]).sort((a, b) => b.updatedAt - a.updatedAt);
  try {
    const all = await (await database(userId)).getAll("streams");
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveStream(userId: string | undefined, stream: ClipStream): Promise<void> {
  if (!userId) return void visit.set(stream.video.id, structuredClone(stream));
  const tx = (await database(userId)).transaction("streams", "readwrite");
  const saved = tx.store.put(structuredClone(stream));
  // Committed at once, so a save made as the page goes isn't dropped with it.
  tx.commit();
  await Promise.all([saved, tx.done]);
  reportClips(userId, stream);
}

export async function deleteStream(userId: string | undefined, vod: string): Promise<void> {
  if (!userId) return void visit.delete(vod);
  await (await database(userId)).delete("streams", vod);
}

/** "1:02:03" or "2:03". */
export function clock(seconds: number, tenths = false): string {
  const whole = Math.max(0, seconds);
  const s = Math.floor(whole);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, "0");
  const tail = tenths ? `.${Math.floor((whole - s) * 10)}` : "";
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}${tail}` : `${m}:${rest}${tail}`;
}

/** Reads "1:02:03", "62:03", "3723" or "1h2m3s" as seconds; null when it can't. */
export function readClock(text: string): number | null {
  const value = text.trim().toLowerCase();
  if (!value) return null;
  const units = /^(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+(?:\.\d+)?)s)?$/.exec(value);
  if (units && (units[1] || units[2] || units[3])) return Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0);
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(value)) return null;
  return value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The tools services/agent/editor-tools.json offers the editor's Assistant. Every time in them is in seconds of
// the scene. What it reads can hold words written by others, so it can only load files the project already has.

import {
  Caption,
  Computed,
  Library,
  Playback,
  Selected,
  Transition,
  TransitionIn,
  getEntityTree,
  getSceneAncestor,
  getSourceFailure,
  isScene,
  setPlayhead,
  store,
  togglePlayback,
} from "@plan.video/runtime";
import { ANIMATION_TYPES, EFFECT_TYPES } from "@plan.video/reconciler";

import { aimAt } from "@/engine/aim";
import { addAutoZoom, DEFAULT_AUTO_ZOOM, type AimAt, type AutoZoomOptions } from "@/engine/auto-zoom";
import { getDocumentEditor } from "@/engine/editor";
import { addEffect, DEFAULT_EFFECTS, type EffectFailure, type EffectKind } from "@/engine/effects";
import { getEditHistory } from "@/engine/history";
import { HOOK_CAMERAS, hasFootage, putHookCamera } from "@/engine/hook-camera";
import { assetSize, insertAsset } from "@/engine/insert-asset";
import { resizeScene } from "@/engine/scene-size";
import { addSocialSticker } from "@/engine/social-sticker";
import { addTextStyle } from "@/engine/text-presets";
import { textStyles } from "@/engine/title-styles";
import { clipSpots, joinSpot, removeTransitions, sceneJoins, spotAt, clearTransition, spotTransition, transitionSeconds, writeTransition } from "@/engine/transitions";
import { addTwitchEmote } from "@/engine/twitch-emote";
import { cutByCaption, cutSceneSeconds } from "@/lib/caption-cut";
import { listWords, mergeRanges, type TimeRange } from "@/lib/caption-edit";
import { clipsWithSound } from "@/lib/caption-parts";
import { CAPTION_TEMPLATES, wearCaptionTemplate, type CaptionTemplate } from "@/lib/caption-templates";
import { captionWritesSettled } from "@/lib/caption-transcript";
import { msg } from "@/lib/i18n";
import { sceneSound } from "@/lib/scene-audio";
import { SOCIAL_STICKERS, STICKER_NETWORKS, stickerName } from "@/lib/social-stickers";
import { fillerRanges, pauseRanges, quietRanges } from "@/lib/transcript-cuts";
import { searchRows, transcriptRows } from "@/lib/transcript-rows";
import { twitchLogin } from "@/lib/twitch-clips";
import { emoteNamed, twitchEmotes } from "@/lib/twitch-emotes";

import { captionFile, readCaptionWords } from "./caption-words";
import { activeScene, captureFrames, describe, frameRate, gesture, idOf, resolve, resolveAll, round, runTool, toBase64, type NodeView } from "./tools";

import type { TransitionType } from "@plan.video/jsx";
import type { Entity, World } from "koota";
import type { ImageBlock } from "@/lib/agent-stream";

export type AssistantToolContext = {
  world: World;
  dir: string;
  signal: AbortSignal;
  /** How many more the chat can hold. */
  picturesLeft: number;
  pastChats(query: { chat?: string; search?: string }): Promise<string>;
  /** Adds captions to a scene without any, or with `clips`, what's said in those alone. False when it didn't. */
  captionScene(scene: Entity, template?: CaptionTemplate, clips?: Entity[]): Promise<boolean>;
  /** The Twitch channel whose emotes the person uses, when that's known. */
  emoteChannel(): Promise<string | null>;
};

export type AssistantToolOutput = { text: string; images?: ImageBlock[] };

type Input = Record<string, unknown>;

/** About a seventh of what a chat may hold. */
const MAX_TEXT = 40_000;
/** The state sent along with each message. */
const MAX_STATE = 14_000;
const MAX_LINES = 600;
const MAX_WORDS = 1200;
const FRAME_SIDE = 768;

const number = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const oneOf = <T extends string>(value: unknown, options: readonly T[]): T | undefined => options.find((option) => option === value);
const seconds = (value: number) => `${round(value)} s`;

const sceneLength = (world: World, scene: Entity) => (store(world, Computed).end[scene.id()] ?? 0) / frameRate(world);
const captionsOf = (world: World, scene: Entity) => world.query(Caption).find((entity) => getSceneAncestor(entity) === scene) ?? null;

function moment(value: unknown, name: string): number {
  const time = number(value);
  if (time === undefined || time < 0) throw new Error(`${name} must be a number of seconds, 0 or more.`);
  return time;
}

const countInside = (view: NodeView): number => (view.children ?? []).reduce((sum, child) => sum + 1 + countInside(child), 0);

type PrunedView = Omit<NodeView, "children"> & { children?: PrunedView[]; more?: number };

/** Only these have a place on the timeline. A paint or an effect lasts as long as what it's on. */
const TIMED: ReadonlySet<string> = new Set(["text", "rect", "group", "sequence", "video", "image", "audio", "adjustmentLayer", "captions", "html", "surface"]);

function pruned(view: NodeView, depth: number): PrunedView {
  const { children, time, ...rest } = view;
  const own = time && TIMED.has(view.tag) ? { ...rest, time } : rest;
  if (!children?.length) return own;
  return depth > 0 ? { ...own, children: children.map((child) => pruned(child, depth - 1)) } : { ...own, more: countInside(view) };
}

/** As deep as fits in `room` characters; `more` says how many elements were left out inside one. */
export function fitted(view: NodeView, room: number): string {
  for (const depth of [12, 4, 3, 2, 1]) {
    const json = JSON.stringify(pruned(view, depth));
    if (json.length <= room) return json;
  }
  const { children = [], ...own } = pruned(view, 1);
  const kept: PrunedView[] = [];
  let left = room - JSON.stringify(own).length;
  for (const child of children) {
    left -= JSON.stringify(child).length + 1;
    if (left < 0) break;
    kept.push(child);
  }
  return JSON.stringify({ ...own, children: kept, more: `${children.length - kept.length} more elements after these` });
}

/** What the Assistant is told of the video: `id` for one element and what's inside it. */
export function readState(world: World, id?: string, room = MAX_TEXT): string {
  const scene = activeScene(world);
  const element = id ? resolve(world, id) : scene;
  const view = describe(world, element, 0);
  if (!view) throw new Error("That element can't be read.");
  if (id) return fitted(view, room);
  const at = (store(world, Computed).localTime[scene.id()] ?? 0) / frameRate(world);
  const picked = [...world.query(Selected)].filter((entity) => !isScene(entity)).map(idOf);
  return [
    `Video: ${view.props.width}x${view.props.height}, ${seconds(sceneLength(world, scene))} long, playhead at ${seconds(at)}`,
    `Selected: ${picked.length ? picked.join(", ") : "nothing"}`,
    `Elements: ${fitted(view, room).replace(/</g, "\\u003c")}`,
  ].join("\n");
}

export const stateForContext = (world: World) => readState(world, undefined, MAX_STATE);

// A caption element starts a transcription, which costs the person's hours, so only set_captions adds one.
const TAGS: ReadonlySet<string> = new Set([
  "text", "textRange", "rect", "group", "sequence", "video", "image", "audio", "adjustmentLayer",
  "solidPaint", "linearGradientPaint", "radialGradientPaint", "colorStop", "imagePaint", "videoPaint",
  "stroke", "shadow", "effect", "grade", "animation", "keyframeTrack", "keyframe",
]);

const PROPS: ReadonlySet<string> = new Set([
  "name", "x", "y", "offsetX", "offsetY", "width", "height", "keepAspectRatio", "constrainX", "constrainY", "rotation", "scale", "scaleX", "scaleY", "opacity",
  "cornerRadius", "cornerRadiusTopLeft", "cornerRadiusTopRight", "cornerRadiusBottomRight", "cornerRadiusBottomLeft", "blendMode", "hidden",
  "start", "end", "sourceIn", "sourceOut", "playbackRate", "src", "objectFit", "cropX", "cropY", "cropWidth", "cropHeight", "volume", "muted", "fadeIn", "fadeOut", "reduceNoise", "evenLoudness", "fill", "mask", "scope", "spill",
  "color", "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "textCase", "textAlign", "textBaseline", "leading",
  "look", "preset", "colors", "verticalAlign", "words", "chars", "linger",
  "type", "value", "phase", "duration", "delay", "property", "time", "easing", "offset", "blur", "join", "cap", "miterLimit",
  "lookAmount", "exposure", "contrast", "highlights", "shadows", "whites", "blacks", "temperature", "tint", "saturation",
  "liftHue", "liftAmount", "liftLevel", "gammaHue", "gammaAmount", "gammaLevel", "gainHue", "gainAmount", "gainLevel",
]);

const INSTEAD: Record<string, string> = {
  transition: "Use set_transitions.",
  transitionIn: "Use set_transitions.",
  text: "Pass text beside props, not in them.",
  children: "Use insert_elements to add something inside an element.",
};

function checkedProps(world: World, tag: string, value: unknown): Record<string, unknown> {
  const props = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  for (const [name, given] of Object.entries(props)) {
    if (name === "id") continue;
    if (!PROPS.has(name)) throw new Error(`There is no prop ${JSON.stringify(name)} on <${tag}>. ${INSTEAD[name] ?? ""}`.trim());
    if (name === "src" && given !== null) {
      const path = text(given);
      if (!world.get(Library)?.list().some((asset) => asset.type !== "SCRIPT" && (asset.path === path || asset.id === path))) {
        throw new Error(`${JSON.stringify(given)} isn't a file in the project. Call list_files for the ones there are.`);
      }
    }
    if (name === "type" && tag === "animation" && !Object.hasOwn(ANIMATION_TYPES, String(given))) throw new Error(`There is no animation ${JSON.stringify(given)}. There are: ${Object.keys(ANIMATION_TYPES).join(", ")}.`);
    if (name === "type" && tag === "effect" && !Object.hasOwn(EFFECT_TYPES, String(given))) throw new Error(`There is no effect ${JSON.stringify(given)}. There are: ${Object.keys(EFFECT_TYPES).join(", ")}.`);
    // The document spells a prop's absence as false.
    out[name] = given === null ? false : given;
  }
  return out;
}

type Written = { tag: string; props: Record<string, unknown>; text?: string; children: Written[] };

export function checkedElement(world: World, value: unknown): Written {
  const entry = (value && typeof value === "object" ? value : {}) as { tag?: unknown; props?: unknown; text?: unknown; children?: unknown };
  const tag = text(entry.tag);
  if (tag === "captions") throw new Error("Captions are added with set_captions.");
  if (!TAGS.has(tag)) throw new Error(`There is no element ${JSON.stringify(entry.tag)}. There are: ${[...TAGS].join(", ")}.`);
  return {
    tag,
    props: checkedProps(world, tag, entry.props),
    ...(typeof entry.text === "string" ? { text: entry.text } : {}),
    children: (Array.isArray(entry.children) ? entry.children : []).map((child) => checkedElement(world, child)),
  };
}

async function toJpeg(png: string): Promise<string> {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (char) => char.charCodeAt(0))], { type: "image/png" }));
  const scale = Math.min(1, FRAME_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return toBase64(new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 })).arrayBuffer()));
}

async function look({ world, dir, picturesLeft }: AssistantToolContext, input: Input): Promise<AssistantToolOutput> {
  const length = sceneLength(world, activeScene(world));
  if (length <= 0) throw new Error("The video is empty: there's nothing to see yet.");
  if (picturesLeft <= 0) throw new Error("This chat can't hold more pictures. Carry on without looking, and tell the person a new chat can look again.");
  // The last frame starts a frame before the end.
  const times = (Array.isArray(input.times) ? input.times : []).map(number).filter((time) => time !== undefined).slice(0, Math.min(4, picturesLeft))
    .map((time) => Math.min(Math.max(0, time), Math.max(0, length - 1 / frameRate(world))));
  if (!times.length) throw new Error("Pass times: up to 4 moments, in seconds of the video.");
  const shots = await captureFrames({ world, dir }, times);
  const images = await Promise.all((shots.images ?? []).map(async (shot): Promise<ImageBlock> => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: await toJpeg(shot.data) } })));
  return { text: `The video at ${times.map(seconds).join(", ")}, in that order.`, images };
}

async function captionsWithWords(world: World) {
  const captions = captionsOf(world, activeScene(world));
  if (!captions) throw new Error("The video has no captions, so its words aren't known. Add them with set_captions, then try again.");
  const file = await captionFile(world, captions);
  await captionWritesSettled(file.asset.id);
  // Read again: a write that was still landing changes the words.
  return { captions, ...(await captionFile(world, captions)) };
}

const within = (input: Input) => {
  const from = number(input.from) ?? 0;
  const to = number(input.to) ?? Infinity;
  return (row: { start: number; end: number }) => row.end > from && row.start < to;
};

async function readTranscript(world: World, input: Input): Promise<string> {
  const { captions, transcript, offset } = await captionsWithWords(world);
  const computed = store(world, Computed);
  const shown = { from: (computed.start[captions.id()] ?? 0) / frameRate(world), to: (computed.end[captions.id()] ?? 0) / frameRate(world) };
  const rows = transcriptRows(listWords(transcript)).map((row) => ({ ...row, start: row.start + offset, end: row.end + offset })).filter(within(shown));
  if (!rows.length) return "Nobody speaks in this video.";
  const found = searchRows(rows, text(input.search)).filter(within(input));
  if (!found.length) return "No line matches.";
  const lines = found.slice(0, MAX_LINES).map((row) => `${row.start.toFixed(2)}-${row.end.toFixed(2)} ${row.text}`);
  if (found.length > lines.length) lines.push(`${found.length - lines.length} more lines after ${seconds(found[lines.length - 1]!.end)}: pass from to read on.`);
  return lines.join("\n");
}

async function readWords(world: World, input: Input): Promise<string> {
  const { captions } = await captionsWithWords(world);
  const { words } = (await readCaptionWords(world, captions)) as { words: { index: number; text: string; start: number; end: number }[] };
  const found = words.filter(within(input));
  const shown = found.slice(0, MAX_WORDS);
  return JSON.stringify({ words: shown.map((word) => [word.index, word.text, word.start, word.end]), ...(found.length > shown.length ? { more: `${found.length - shown.length} more after ${shown.at(-1)!.end}: pass from to read on` } : {}) });
}

const shorter = (world: World, scene: Entity, taken: number) => `The video is ${seconds(taken)} shorter: it's ${seconds(sceneLength(world, scene))} long now.`;

async function cutVideo(world: World, input: Input): Promise<string> {
  const scene = activeScene(world);
  const ranges = (Array.isArray(input.ranges) ? input.ranges : []).map((range: { from?: unknown; to?: unknown }): TimeRange => {
    const from = moment(range?.from, "from");
    const to = moment(range?.to, "to");
    if (to <= from) throw new Error(`A stretch ends after it starts: ${from} to ${to} doesn't.`);
    return [from, to];
  });
  const length = sceneLength(world, scene);
  if (mergeRanges(ranges).some(([from, to]) => from <= 0 && to >= length)) throw new Error("That would cut the whole video.");
  const result = await cutSceneSeconds(world, scene, ranges);
  if (!result) throw new Error("Another cut is still running. Try again.");
  if (!result.count) throw new Error(`Nothing was cut: the video is ${seconds(length)} long, and those stretches are outside it or too short.`);
  return `Cut ${result.count}. ${shorter(world, scene, result.seconds)}`;
}

async function tidySpeech(world: World, input: Input): Promise<string> {
  const scene = activeScene(world);
  if (input.pauses !== true && input.filler_words !== true) throw new Error("Pass pauses, filler_words or both as true.");
  if (!captionsOf(world, scene)) {
    if (input.filler_words === true) throw new Error("The video has no captions, so its filler words aren't known. Add them with set_captions first, or cut only the pauses.");
    const quiet = quietRanges((await sceneSound(world, scene).catch(() => null)) ?? []);
    const result = quiet.length ? await cutSceneSeconds(world, scene, quiet) : { count: 0, seconds: 0 };
    if (!result) throw new Error("Another cut is still running. Try again.");
    return result.count ? `Cut ${result.count} pauses. ${shorter(world, scene, result.seconds)}` : "There was nothing to cut: no such pauses.";
  }
  const { captions, offset } = await captionsWithWords(world);
  const sound = input.pauses === true ? await sceneSound(world, scene).catch(() => null) : null;
  const { transcript } = await captionsWithWords(world);
  // Quiet before the first word counts from where the captions start.
  const shownFrom = Math.max(0, (store(world, Computed).start[captions.id()] ?? 0) / frameRate(world) - offset);
  const pauses = input.pauses === true ? pauseRanges(transcript, shownFrom, sound?.map(([from, to]): TimeRange => [from - offset, to - offset])) : [];
  const fillers = input.filler_words === true ? fillerRanges(transcript) : [];
  if (!pauses.length && !fillers.length) return "There was nothing to cut: no such pauses or filler words.";
  const result = await cutByCaption(world, captions, mergeRanges([...pauses, ...fillers]));
  if (!result) throw new Error("Another cut is still running. Try again.");
  if (!result.count) return "There was nothing to cut: no such pauses or filler words.";
  const parts = [...(pauses.length ? [`${pauses.length} pauses`] : []), ...(fillers.length ? [`${fillers.length} filler words`] : [])];
  return `Cut ${parts.join(" and ")}. ${shorter(world, scene, result.seconds)}`;
}

export const captionStyleId = (template: CaptionTemplate) => (template.look ? `${template.look}-${template.preset}` : template.preset);

const CAPTION_WAIT_MS = 10 * 60 * 1000;

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new Error("Stopped by the person."));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
}

async function setCaptions(ctx: AssistantToolContext, input: Input): Promise<string> {
  const { world, signal } = ctx;
  const scene = activeScene(world);
  const template = input.style === undefined ? undefined : CAPTION_TEMPLATES.find((option) => captionStyleId(option) === input.style);
  if (input.style !== undefined && !template) throw new Error(`There is no caption style ${JSON.stringify(input.style)}.`);
  const existing = captionsOf(world, scene);
  const only = Array.isArray(input.clip_ids) && input.clip_ids.length > 0 ? clipsWithSound(world, resolveAll(world, input.clip_ids)) : null;
  if (only) {
    if (only.length === 0) throw new Error("None of these clips has sound to caption.");
    if (!(await ctx.captionScene(scene, template, only))) throw new Error("No captions were added: nobody speaks there, the person backed out, or their caption time for this month is used up. plan.video has told them which.");
    if (existing?.isAlive() && template) gesture(world, () => wearCaptionTemplate(getDocumentEditor(world), existing, template));
    return "What's said in these clips is captioned. The rest of the video is as it was.";
  }
  if (existing) {
    if (!template) throw new Error("The video already has captions. Pass a style to change how they look.");
    gesture(world, () => wearCaptionTemplate(getDocumentEditor(world), existing, template));
    return "The captions have the new style.";
  }
  if (sceneLength(world, scene) <= 0) throw new Error("The video is empty: there's nothing to caption yet.");
  if (!(await ctx.captionScene(scene, template))) throw new Error("No captions were added: the person backed out, or their caption time for this month is used up. plan.video has told them which.");
  for (const until = Date.now() + CAPTION_WAIT_MS; Date.now() < until; await pause(400, signal)) {
    const captions = captionsOf(world, scene);
    if (!captions) throw new Error("The captions were taken off again before they were ready.");
    const failure = getSourceFailure(captions);
    if (failure) throw new Error(`The captions couldn't be made: ${failure}`);
    const words = await captionFile(world, captions).then(({ transcript }) => listWords(transcript).length, () => null);
    if (words !== null) return words ? `Captions added, ${words} words.` : "Captions added, but nobody speaks in this video.";
  }
  throw new Error("The captions are still being made. They'll show up on their own; try again in a few minutes.");
}

function listFiles(world: World, input: Input): string {
  const wanted = text(input.search).toLowerCase().split(/\s+/).filter(Boolean);
  const files = (world.get(Library)?.list() ?? [])
    .filter((asset) => ["VIDEO", "IMAGE", "AUDIO", "SEQUENCE"].includes(asset.type) && wanted.every((word) => asset.path.toLowerCase().includes(word)))
    .map((asset) => ({
      path: asset.path,
      type: asset.type.toLowerCase(),
      ...("duration" in asset ? { seconds: round(asset.duration) } : {}),
      ...("width" in asset ? { width: asset.width, height: asset.height } : {}),
    }));
  return files.length ? JSON.stringify(files) : "No files match.";
}

function addFile(world: World, input: Input): string {
  const scene = activeScene(world);
  const path = text(input.path);
  const asset = world.get(Library)?.list().find((entry) => entry.path === path);
  if (!asset || !["VIDEO", "IMAGE", "AUDIO", "SEQUENCE"].includes(asset.type)) throw new Error(`${JSON.stringify(input.path)} isn't a video, picture or sound in the project. Call list_files for the ones there are.`);
  const computed = store(world, Computed);
  const start = input.start === undefined ? (computed.localTimeInSeconds[scene.id()] ?? 0) : moment(input.start, "start");
  const end = input.end === undefined ? undefined : moment(input.end, "end");
  if (end !== undefined && end <= start) throw new Error("end must be after start.");
  const from = input.from === undefined ? 0 : moment(input.from, "from");

  const plays = asset.type === "VIDEO" || asset.type === "AUDIO";
  const length = "duration" in asset ? asset.duration : 0;
  if (plays && from >= length) throw new Error(`That file is ${seconds(length)} long.`);
  const part = plays && (end !== undefined || from > 0) ? { from, seconds: Math.min(end === undefined ? Infinity : end - start, length - from) } : undefined;

  const own = asset.type === "AUDIO" ? undefined : assetSize(world, scene, asset);
  const frame = { width: computed.width[scene.id()] || 1920, height: computed.height[scene.id()] || 1080 };
  let box = {};
  if (own) {
    const fill = Math.max(frame.width / own.width, frame.height / own.height);
    const fit = Math.min(1, frame.width / own.width, frame.height / own.height);
    const scale = (number(input.width) ?? 0) > 0 ? number(input.width)! / own.width : asset.type === "IMAGE" ? fit : fill;
    const width = own.width * scale;
    const height = own.height * scale;
    box = { width, height, x: number(input.x) ?? (frame.width - width) / 2, y: number(input.y) ?? (frame.height - height) / 2 };
  }

  const editor = getDocumentEditor(world);
  const entity = gesture(world, () => {
    const added = insertAsset(world, asset, { parent: scene, start, ...box, ...(part ? { part } : {}) });
    if (added && !part && end !== undefined) editor.editProperty(added, "end", round(end));
    if (added && number(input.volume) !== undefined) editor.editProperty(added, "volume", number(input.volume)!);
    return added;
  });
  if (!entity) throw new Error("That file couldn't be added.");
  return JSON.stringify({ added: idOf(entity) });
}

const EFFECT_FAILURES: Record<EffectFailure, string> = {
  "no-face": "There is no facecam to fill the screen with there: the video has to be in a layout with a facecam and its game first.",
  "no-clip": "There is no clip there to put it on.",
  "no-scene": "There is no video open.",
  "no-video": "There is no video clip there to slow down.",
  "too-short": "There is too little of the clip left there. Start it earlier.",
};

const AIMS: AimAt[] = ["face", "game", "all"];

/** The effect's own settings, with what was asked for in their place. */
export function effectOptions(kind: Exclude<EffectKind, "autoZoom">, input: Input): Record<string, unknown> {
  const options: Record<string, unknown> = { ...DEFAULT_EFFECTS[kind] };
  const strength = oneOf(input.strength, ["subtle", "medium", "strong"]);
  const length = number(input.length);
  const motion = oneOf(input.motion, ["snap", "smooth", "quick"]);
  const color = oneOf(input.color, kind === "lightLeak" ? ["warm", "pink"] : ["white", "black"]);
  const set = (name: string, value: unknown) => {
    if (value !== undefined && name in options) options[name] = value;
  };
  set("strength", strength);
  set("size", strength);
  set("length", length !== undefined && length > 0 ? length : undefined);
  set("motion", motion);
  set("ramp", motion === "quick" ? undefined : motion);
  set("on", oneOf(input.on, AIMS));
  set("direction", oneOf(input.direction, ["in", "out"]));
  set("tempo", oneOf(input.tempo, ["slow", "normal", "fast"]));
  set("color", color);
  const speed = oneOf(input.speed, ["0.25", "0.5", "0.75"]);
  set("speed", speed === undefined ? undefined : Number(speed));
  return options;
}

function putEffect(world: World, input: Input): string {
  const scene = activeScene(world);
  const kind = oneOf(input.kind, Object.keys(DEFAULT_EFFECTS) as EffectKind[]);
  if (!kind || kind === "autoZoom") throw new Error(`There is no effect ${JSON.stringify(input.kind)}.`);
  const at = moment(input.at, "at");
  const editor = getDocumentEditor(world);
  if (input.clip_id) editor.select(resolve(world, input.clip_id));
  else editor.clearSelection();
  setPlayhead(world, scene, Math.round(at * frameRate(world)));
  const result = gesture(world, () => addEffect(world, kind, effectOptions(kind, input) as never));
  if (!result.ok) throw new Error(EFFECT_FAILURES[result.reason]);
  return JSON.stringify({ added: idOf(result.entity) });
}

async function putAutoZoom(world: World, input: Input): Promise<string> {
  activeScene(world);
  if (input.clip_id) getDocumentEditor(world).select(resolve(world, input.clip_id));
  const aim = aimAt(world, oneOf(input.on, AIMS) ?? "face");
  if (!aim) throw new Error("There is no clip at the playhead. Pass clip_id.");
  const options: AutoZoomOptions = {
    strength: oneOf(input.strength, ["subtle", "medium", "strong"]) ?? DEFAULT_AUTO_ZOOM.strength,
    frequency: oneOf(input.frequency, ["fewer", "normal", "more"]) ?? DEFAULT_AUTO_ZOOM.frequency,
    motion: oneOf(input.motion, ["snap", "smooth"]) ?? DEFAULT_AUTO_ZOOM.motion,
  };
  const result = await addAutoZoom(world, aim.slot, options, aim);
  if (!result.ok) throw new Error(result.reason === "no-clip" ? "Auto zoom can't go on that." : "The clip is too short to zoom in and out of.");
  return `Added ${result.count} zooms${result.followedVoice ? " that follow the voice" : " on a steady beat, as no voice was heard"}.`;
}

function setTransitions(world: World, input: Input): string {
  const scene = activeScene(world);
  const clips = Array.isArray(input.clip_ids) && input.clip_ids.length ? resolveAll(world, input.clip_ids) : null;
  const edges = input.edge === "start" ? (["in"] as const) : input.edge === "end" ? (["out"] as const) : null;
  const spots = !clips ? sceneJoins(world, scene).map(joinSpot) : edges ? clips.flatMap((clip) => edges.map((edge) => spotAt(world, clip, edge))) : clipSpots(world, clips);

  if (input.type === "none") {
    const removed = gesture(world, () => {
      if (!clips) return removeTransitions(world, getEntityTree(world, scene).filter((entity) => entity.has(Transition) || entity.has(TransitionIn)));
      const worn = spots.filter((spot) => spotTransition(spot));
      for (const spot of worn) clearTransition(world, spot);
      return worn.length;
    });
    return removed ? `Took off ${removed}.` : "There were no transitions there.";
  }
  if (!spots.length) throw new Error("There are no cuts where one clip follows another. Pass clip_ids to put it on a clip's own start or end.");
  const type = input.type as TransitionType;
  const length = number(input.seconds);
  gesture(world, () => {
    for (const spot of spots) writeTransition(world, spot, type, length ?? transitionSeconds(type, spot), {});
  });
  return `Put it in ${spots.length} place${spots.length === 1 ? "" : "s"}.`;
}

function show(world: World, input: Input): string {
  const scene = activeScene(world);
  if (input.time !== undefined) setPlayhead(world, scene, Math.round(Math.min(moment(input.time, "time"), sceneLength(world, scene)) * frameRate(world)));
  if (Array.isArray(input.ids)) getDocumentEditor(world).select(resolveAll(world, input.ids));
  if (typeof input.play === "boolean" && input.play !== !!scene.get(Playback)?.playing) togglePlayback(world, scene);
  return "Done.";
}

async function addText(world: World, input: Input): Promise<string> {
  activeScene(world);
  const style = textStyles("all").find((option) => option.id === input.style);
  if (!style) throw new Error(`There is no text style ${JSON.stringify(input.style)}.`);
  const words = text(input.text);
  const start = moment(input.start, "start");
  const end = moment(input.end, "end");
  if (!words || end <= start) throw new Error("Pass the words, and an end after the start.");
  const entity = await addTextStyle(world, style, { text: words, start: round(start), end: round(end), y: number(input.y) });
  if (!entity) throw new Error("The text couldn't be added.");
  return JSON.stringify({ added: idOf(entity) });
}

async function addSticker(world: World, input: Input): Promise<string> {
  activeScene(world);
  const sticker = SOCIAL_STICKERS.find((option) => option.id === input.style);
  if (!sticker) throw new Error(`There is no social sticker ${JSON.stringify(input.style)}.`);
  const name = stickerName(text(input.name));
  const networks = STICKER_NETWORKS.map((network) => network.id).filter((id) => Array.isArray(input.networks) && input.networks.includes(id));
  if ((!name && !sticker.nameless) || !networks.length) throw new Error("Pass the name and at least one network.");
  const entity = await addSocialSticker(world, sticker, { name, networks }, { still: input.still === true, ...(input.start === undefined ? {} : { start: moment(input.start, "start") }) });
  if (!entity) throw new Error("The sticker couldn't be added.");
  return JSON.stringify({ added: idOf(entity) });
}

/** A channel can have a thousand on 7TV. */
const MOST_EMOTE_NAMES = 200;

async function addEmote({ world, emoteChannel }: AssistantToolContext, input: Input): Promise<string> {
  activeScene(world);
  const channel = text(input.channel) ? twitchLogin(text(input.channel)) : await emoteChannel();
  if (!channel) throw new Error("Pass the name of the Twitch channel the emote is from. Ask when you don't know it.");
  const { channel: known, emotes } = await twitchEmotes(channel);
  if (!known) throw new Error(`Twitch has no channel named ${JSON.stringify(channel)}.`);
  const emote = emoteNamed(emotes, text(input.emote));
  if (!emote) {
    if (!emotes.length) throw new Error(`${known.name} has no emotes yet.`);
    const close = emotes.filter((option) => option.name.toLowerCase().includes(text(input.emote).trim().toLowerCase()));
    const some = close.length ? close : emotes;
    throw new Error(`${known.name} has no single emote by that name. ${close.length ? "Close ones" : "Some it has"}: ${some.slice(0, MOST_EMOTE_NAMES).map((option) => option.name).join(", ")}${some.length > MOST_EMOTE_NAMES ? `, and ${some.length - MOST_EMOTE_NAMES} more. Pass part of a name to narrow them` : ""}.`);
  }
  const entity = await addTwitchEmote(world, emote, input.start === undefined ? {} : { start: moment(input.start, "start") });
  if (!entity) throw new Error("The emote couldn't be added.");
  return JSON.stringify({ added: idOf(entity), emote: emote.name });
}

async function setCamera(world: World, input: Input): Promise<string> {
  activeScene(world);
  const camera = HOOK_CAMERAS.find((option) => option.id === input.move);
  if (!camera && input.move !== "none") throw new Error(`There is no camera move ${JSON.stringify(input.move)}.`);
  if (camera && !hasFootage(world)) throw new Error("The video has no clip to move yet.");
  const layer = await putHookCamera(world, camera ?? null);
  if (!camera) return "The camera stays still under the hook.";
  if (!layer) throw new Error("The camera move couldn't be added.");
  return JSON.stringify({ added: idOf(layer) });
}

function undo(world: World, input: Input): string {
  const history = getEditHistory(world);
  const wanted = Math.min(20, Math.max(1, Math.round(number(input.steps) ?? 1)));
  let done = 0;
  while (done < wanted && history.canUndo()) {
    history.undo();
    done++;
  }
  if (!done) throw new Error("There is nothing to take back.");
  return `Took back ${done}. Element ids may have changed.`;
}

type Tool = (ctx: AssistantToolContext, input: Input) => Promise<string | AssistantToolOutput> | string;

const shared = (name: string, ready: (ctx: AssistantToolContext, input: Input) => Input = (_, input) => input): Tool =>
  async (ctx, input) => (await runTool(ctx, name, ready(ctx, input))).text;

export const ASSISTANT_TOOLS: Record<string, Tool> = {
  get_editor_state: ({ world }, input) => readState(world, text(input.id) || undefined),
  look_at_frames: look,
  get_transcript: ({ world }, input) => readTranscript(world, input),
  list_files: ({ world }, input) => listFiles(world, input),
  add_file: ({ world }, input) => addFile(world, input),
  update_elements: shared("update_elements", ({ world }, input) => ({
    updates: (Array.isArray(input.updates) ? input.updates : []).map((update: { id?: unknown; props?: unknown; text?: unknown }) => {
      const view = describe(world, resolve(world, update.id), 12);
      if (typeof update.text === "string" && view?.tag !== "text") throw new Error(`<${view?.tag}> has no words to change. For captions, use edit_caption_words.`);
      return { ...update, props: checkedProps(world, view?.tag ?? "", update.props) };
    }),
  })),
  insert_elements: shared("insert_elements", ({ world }, input) => ({ ...input, elements: (Array.isArray(input.elements) ? input.elements : []).map((element) => checkedElement(world, element)) })),
  delete_elements: shared("delete_elements", ({ world }, input) => {
    if (resolveAll(world, input.ids).some(isScene)) throw new Error("The scene is the whole video. Delete the elements in it instead.");
    return input;
  }),
  duplicate_elements: shared("duplicate_elements"),
  move_layer: shared("move_element"),
  move_clip: shared("move_clip_to"),
  trim_clip: shared("trim_clip"),
  split_clips: shared("split_clips"),
  cut_video: ({ world }, input) => cutVideo(world, input),
  tidy_speech: ({ world }, input) => tidySpeech(world, input),
  set_captions: setCaptions,
  get_caption_words: ({ world }, input) => readWords(world, input),
  edit_caption_words: shared("edit_caption_words", ({ world }, input) => ({
    id: idOf(captionsOf(world, activeScene(world)) ?? noCaptions()),
    edits: (Array.isArray(input.edits) ? input.edits : []).map((edit: { index?: unknown; text?: unknown }) => ({ index: edit?.index, text: edit?.text })),
    remove: input.remove,
  })),
  add_effect: ({ world }, input) => putEffect(world, input),
  auto_zoom: ({ world }, input) => putAutoZoom(world, input),
  set_transitions: ({ world }, input) => setTransitions(world, input),
  resize_video: ({ world }, input) => {
    const [width, height] = [number(input.width), number(input.height)];
    if (!width || !height || width < 100 || height < 100 || width > 4096 || height > 4096) throw new Error("width and height must be between 100 and 4096 pixels.");
    const scene = activeScene(world);
    gesture(world, () => resizeScene(world, scene, width, height));
    return `The video is ${Math.round(width)}x${Math.round(height)} now.`;
  },
  add_styled_text: ({ world }, input) => addText(world, input),
  add_social_sticker: ({ world }, input) => addSticker(world, input),
  add_twitch_emote: addEmote,
  set_hook_camera: ({ world }, input) => setCamera(world, input),
  show: ({ world }, input) => show(world, input),
  undo: ({ world }, input) => undo(world, input),
  past_chats: ({ pastChats }, input) => pastChats({ chat: text(input.chat) || undefined, search: text(input.search) || undefined }),
  read_docs: async (_, input) => JSON.stringify(await (await import("@/lib/docs-search")).readDocs({ query: text(input.query) || undefined, page: text(input.page) || undefined })),
};

function noCaptions(): never {
  throw new Error("The video has no captions.");
}

const LABELS: Record<string, { running: string; done: string }> = {
  video: { running: msg("Looking through your video"), done: msg("Looked through your video") },
  picture: { running: msg("Watching a few moments"), done: msg("Watched a few moments") },
  words: { running: msg("Reading what's said"), done: msg("Read what's said") },
  change: { running: msg("Changing the video"), done: msg("Changed the video") },
  file: { running: msg("Adding a file"), done: msg("Added a file") },
  clips: { running: msg("Moving clips"), done: msg("Moved clips") },
  cut: { running: msg("Cutting the video"), done: msg("Cut the video") },
  captions: { running: msg("Working on the captions"), done: msg("Worked on the captions") },
  effects: { running: msg("Adding effects"), done: msg("Added effects") },
  text: { running: msg("Adding text"), done: msg("Added text") },
  sticker: { running: msg("Adding a sticker"), done: msg("Added a sticker") },
  undo: { running: msg("Taking back a change"), done: msg("Took back a change") },
  docs: { running: msg("Reading the docs"), done: msg("Read the docs") },
  chats: { running: msg("Looking back at earlier chats"), done: msg("Looked back at earlier chats") },
};

const LABEL_OF: Record<string, string> = {
  get_editor_state: "video", list_files: "video", look_at_frames: "picture", get_transcript: "words", get_caption_words: "words",
  add_file: "file", move_clip: "clips", trim_clip: "clips", split_clips: "clips", cut_video: "cut", tidy_speech: "cut",
  set_captions: "captions", edit_caption_words: "captions", add_effect: "effects", auto_zoom: "effects", set_hook_camera: "effects", set_transitions: "effects",
  add_styled_text: "text", add_social_sticker: "sticker", add_twitch_emote: "sticker", undo: "undo", read_docs: "docs", past_chats: "chats",
};

export function assistantToolLabel(name: string, status: "running" | "done" | "error"): string {
  if (status === "error") return msg("That didn't work");
  return LABELS[LABEL_OF[name] ?? "change"]![status];
}

export async function runAssistantTool(ctx: AssistantToolContext, name: string, input: unknown): Promise<AssistantToolOutput & { error: boolean }> {
  const tool = Object.hasOwn(ASSISTANT_TOOLS, name) ? ASSISTANT_TOOLS[name] : undefined;
  if (!tool) return { text: `There is no tool named ${name}.`, error: true };
  try {
    const output = await tool(ctx, input && typeof input === "object" ? (input as Input) : {});
    const { text: said, images } = typeof output === "string" ? { text: output, images: undefined } : output;
    return { text: said.length > MAX_TEXT ? `${said.slice(0, MAX_TEXT)}… (cut short)` : said, images, error: false };
  } catch (error) {
    return { text: (error as Error).message || String(error), error: true };
  }
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Zooms, shakes and flashes dropped on a clip. They move the stream's picture, never the words over it.

import { cubicBezier } from "animejs";

import { clipCuts, clipLength, toClipTime, type CutClip } from "@/lib/clip-cuts";
import { msg } from "@/lib/i18n";
import { OPENINGS, openingFrames, openingLength, type Opening } from "@/engine/openings";

/** Never from the Effects tab: the `kill…` ones are put on by the killfeed, on your kills, and `focus` by Auto-edit, as `swoosh` was before. */
export type VisualKind = "zoomIn" | "punchIn" | "slowZoom" | "zoomBlur" | "shake" | "pulse" | "flash" | "blackWhite" | "killFlash" | "killGlow" | "killZoomIn" | "killZoomOut" | "swoosh" | "focus";
export type VisualStrength = "subtle" | "medium" | "strong";

/** `at`: broadcast seconds it starts at. */
export type ClipVisualEffect = { id: string; kind: VisualKind; at: number; seconds: number; strength: VisualStrength; tracks?: VisualTracks };

/** On the post's clock. `tracks` are played in place of its kind's own. */
export type PostVisual = { kind: VisualKind; strength: VisualStrength; start: number; end: number; tracks?: VisualTracks };

/** Two to a row; `seconds` is how long a new one lasts. */
export const VISUAL_EFFECTS: { kind: VisualKind; label: string; summary: string; seconds: number }[] = [
  { kind: "zoomIn", label: msg("Zoom in"), summary: msg("Push in on a moment, then back out."), seconds: 1.5 },
  { kind: "punchIn", label: msg("Punch in"), summary: msg("Cut straight in close, then straight back out."), seconds: 1 },
  { kind: "slowZoom", label: msg("Slow zoom"), summary: msg("A slow push in that keeps the shot moving."), seconds: 4 },
  { kind: "shake", label: msg("Shake"), summary: msg("Shake the shot on a hit, a drop or a punchline."), seconds: 1 },
  { kind: "flash", label: msg("Flash"), summary: msg("A white flash, on a beat or a cut."), seconds: 0.6 },
  { kind: "blackWhite", label: msg("Black and white"), summary: msg("Take the colour out of the shot."), seconds: 2 },
];

const SWOOSH = OPENINGS.find((opening) => opening.id === "swoosh")!;
/** How Auto-edit opens a video. */
export const USUAL_OPENING = OPENINGS.find((opening) => opening.id === "focus")!;
export const USUAL_OPENING_SECONDS = openingLength(USUAL_OPENING);

// Not offered, but played and named on the clips that have one.
const RETIRED_VISUALS: typeof VISUAL_EFFECTS = [
  { kind: "zoomBlur", label: msg("Zoom blur"), summary: msg("A fast zoom with motion blur, for a hit or a reveal."), seconds: 0.5 },
  { kind: "pulse", label: msg("Pulse"), summary: msg("Bump the shot in time with the beat."), seconds: 2 },
  { kind: "swoosh", label: SWOOSH.label, summary: "", seconds: openingLength(SWOOSH) },
  { kind: "focus", label: USUAL_OPENING.label, summary: "", seconds: USUAL_OPENING_SECONDS },
];

export const visualEffectInfo = (kind: VisualKind) => [...VISUAL_EFFECTS, ...RETIRED_VISUALS].find((entry) => entry.kind === kind) ?? VISUAL_EFFECTS[0]!;

/** Whether its strength can be picked. */
export const hasStrength = (kind: VisualKind) => kind !== "blackWhite" && kind !== "swoosh" && kind !== "focus";

export const VISUAL_SECONDS = { least: 0.2, most: 10 };

/** The editor's names for its effects (engine/effects.tsx EFFECT_NAMES), so an opened project reads these back as its own. */
export const EDITOR_EFFECT_NAMES: Record<Exclude<VisualKind, "punchIn">, string> = {
  zoomIn: "Zoom in",
  slowZoom: "Slow zoom",
  zoomBlur: "Zoom blur",
  shake: "Shake",
  pulse: "Pulse",
  flash: "Flash",
  blackWhite: "Black and white",
  killFlash: "Kill flash",
  killGlow: "Kill glow",
  killZoomIn: "Kill zoom in",
  killZoomOut: "Kill zoom out",
  swoosh: "Swoosh opening",
  focus: "Focus opening",
};

// The editor's own amounts (engine/effects.tsx), so its inspector reads the same strength back.
const ZOOM_SCALES: Record<VisualStrength, number> = { subtle: 1.1, medium: 1.2, strong: 1.42 };
const SLOW_ZOOM_SCALES: Record<VisualStrength, number> = { subtle: 1.08, medium: 1.15, strong: 1.3 };
const ZOOM_BLURS: Record<VisualStrength, { scale: number; blur: number }> = { subtle: { scale: 1.12, blur: 6 }, medium: { scale: 1.25, blur: 12 }, strong: { scale: 1.45, blur: 22 } };
/** `x` and `y` are shares of the frame, mostly up and down as a hit does; `scale` is the punch that hides the edges. */
const SHAKES: Record<VisualStrength, { x: number; y: number; turn: number; scale: number }> = {
  subtle: { x: 0.004, y: 0.011, turn: 0.15, scale: 1.08 },
  medium: { x: 0.008, y: 0.021, turn: 0.35, scale: 1.14 },
  strong: { x: 0.016, y: 0.03, turn: 0.6, scale: 1.22 },
};
const PULSES: Record<VisualStrength, number> = { subtle: 1.04, medium: 1.08, strong: 1.14 };
const FLASHES: Record<VisualStrength, number> = { subtle: 0.5, medium: 0.8, strong: 1 };
const PULSE_EVERY = 0.5;
// Measured off a Valorant clip editor's kill flash: half-white over the gameplay, held three frames at 60 fps, then a straight fade.
const KILL_FLASH_OPACITY = 0.5;
const KILL_FLASH_HOLD = 0.05;
export const KILL_FLASH_SECONDS = 0.27;
// Measured frame by frame off Valorant edits on TikTok. Each thirtieth of a second of a kill's glow, as a share of its brightest.
const KILL_GLOW = [0.07, 0.27, 0.54, 0.84, 1, 1, 0.93, 0.84, 0.7, 0.54, 0.38, 0.23, 0.09, 0];
/** How much brighter it gets, and how far it softens and its highlights bloom on a 1080-wide frame. */
const KILL_GLOWS: Record<VisualStrength, { light: number; soft: number; bloom: number }> = { subtle: { light: 0.4, soft: 2, bloom: 10 }, medium: { light: 0.6, soft: 3, bloom: 16 }, strong: { light: 1.2, soft: 6, bloom: 26 } };
const KILL_ZOOM = 1.3;
const KILL_ZOOM_IN = "cubicBezier(0.4,0.3,0,0.9)";
const KILL_ZOOM_OUT = "cubicBezier(0.4,0.3,0.2,0.9)";
/** A kill's glow lasts this long, and its zoom takes this long to get there. */
export const KILL_HIT_SECONDS = 0.5;
/** A zoom goes in and comes back this fast. */
const QUICK = { seconds: 4 / 30, easing: "cubicBezier(0.06,0,0.64,1)" };
const QUICK_BACK = { seconds: 5 / 30, easing: "cubicBezier(0.54,0,0.31,1)" };
const FRAME = { width: 1080, height: 1920 };

// CSS's curves, written out so the preview eases exactly as the project does.
const EASE_IN = "cubicBezier(0.42,0,1,1)";
const EASE_OUT = "cubicBezier(0,0,0.58,1)";

/** `easing` shapes the stretch from this key to the next, as the project's keyframes do. */
export type EffectKey = { time: number; value: number; easing?: string };
export type MoveTrack = "scale" | "x" | "y" | "rotation";

/** What an effect does to the picture, on its own clock. `blur` is px on the 1080-wide frame; `flash` a white frame's opacity; `veil` a white box's over the gameplay alone; `hit` lights and zooms the whole picture, `soft` and `bloom` in px as `blur`. `light` is a gain and `smear` a blur left and right, for a picture that comes into focus. */
export type VisualTracks = { scale?: number; moves: Partial<Record<MoveTrack, EffectKey[]>>; blur?: EffectKey[]; light?: EffectKey[]; smear?: EffectKey[]; gray?: boolean; flash?: EffectKey[]; veil?: EffectKey[]; hit?: { light: EffectKey[]; soft: EffectKey[]; bloom: EffectKey[]; scale?: EffectKey[] } };

const round = (value: number) => Math.round(value * 1000) / 1000;
const key = (time: number, value: number, easing?: string): EffectKey => ({ time: round(time), value, ...(easing ? { easing } : {}) });

/** A ready-made opening as an effect on the clip. */
export function openingTracks(opening: Opening, seconds: number): VisualTracks {
  const frames = openingFrames(opening, seconds, 30, FRAME.width, FRAME.height);
  const keys = (value: (frame: (typeof frames)[number]) => number) => frames.map((frame) => key(frame.time, round(value(frame))));
  const does = (...what: string[]) => opening.parts.some((part) => what.includes(part.does));
  return {
    moves: {
      scale: keys(({ scale }) => scale),
      ...(does("shake") ? { x: keys(({ x }) => x * FRAME.width), y: keys(({ y }) => y * FRAME.height), rotation: keys(({ turn }) => turn) } : {}),
    },
    ...(does("light", "focus") ? { light: keys(({ light }) => light) } : {}),
    ...(does("focus") ? { smear: keys(({ smear }) => smear) } : {}),
  };
}

export function visualTracks(kind: VisualKind, strength: VisualStrength, seconds: number): VisualTracks {
  switch (kind) {
    case "punchIn":
      return { scale: ZOOM_SCALES[strength], moves: {} };
    case "zoomIn": {
      const scale = ZOOM_SCALES[strength];
      const back = Math.min(QUICK_BACK.seconds, seconds / 3);
      return { moves: { scale: [key(0, 1, QUICK.easing), key(Math.min(QUICK.seconds, seconds / 3), scale), key(seconds - back, scale, QUICK_BACK.easing), key(seconds, 1)] } };
    }
    case "swoosh":
      return openingTracks(SWOOSH, seconds);
    case "focus":
      return openingTracks(USUAL_OPENING, seconds);
    case "slowZoom":
      return { moves: { scale: [key(0, 1), key(seconds, SLOW_ZOOM_SCALES[strength])] } };
    case "zoomBlur": {
      const { scale, blur } = ZOOM_BLURS[strength];
      const peak = seconds * 0.45;
      return {
        moves: { scale: [key(0, 1, EASE_IN), key(peak, scale, EASE_OUT), key(seconds, 1)] },
        blur: [key(0, 0, EASE_IN), key(peak, blur, EASE_OUT), key(seconds, 0)],
      };
    }
    case "shake": {
      const { x, y, turn, scale } = SHAKES[strength];
      return { scale, moves: shakeKeys(seconds, x * FRAME.width, y * FRAME.height, turn) };
    }
    case "pulse":
      return { moves: { scale: pulseKeys(seconds, PULSES[strength]) } };
    case "flash": {
      // A camera's flash: half white, all white, then a haze that thins out.
      const white = FLASHES[strength];
      const haze = [0.15, 0.3, 0.45, 0.6, 0.8, 1].map((share) => key(seconds * share, share === 1 ? 0 : round(white * (1 - share) ** 1.9)));
      return { moves: {}, flash: [key(0, white / 2), key(Math.min(1 / 30, seconds / 8), white), ...haze] };
    }
    case "blackWhite":
      return { moves: {}, gray: true };
    case "killFlash": {
      const hold = Math.min(KILL_FLASH_HOLD, seconds / 4);
      return { moves: {}, veil: [key(0, KILL_FLASH_OPACITY), key(hold, KILL_FLASH_OPACITY), key(seconds, 0)] };
    }
    case "killGlow":
    case "killZoomIn":
    case "killZoomOut": {
      const { light, soft, bloom } = KILL_GLOWS[strength];
      const thirtieths = (value: (share: number) => number) => KILL_GLOW.map((share, frame) => key(frame / 30, round(value(share))));
      const there = Math.min(KILL_HIT_SECONDS, seconds);
      const scale = { killGlow: undefined, killZoomIn: [key(0, 1, KILL_ZOOM_IN), key(there, KILL_ZOOM)], killZoomOut: [key(0, KILL_ZOOM, KILL_ZOOM_OUT), key(there, 1)] }[kind];
      return { moves: {}, hit: { light: thirtieths((share) => 1 + light * share), soft: thirtieths((share) => soft * share), bloom: thirtieths((share) => bloom * share), ...(scale ? { scale } : {}) } };
    }
  }
}

/** Fixed seed, so the same shake comes out each time. Up, then down, a frame each; its second half settles. */
function shakeKeys(seconds: number, sideways: number, upright: number, turn: number): Record<"x" | "y" | "rotation", EffectKey[]> {
  const random = seeded(7);
  const x: EffectKey[] = [];
  const y: EffectKey[] = [];
  const rotation: EffectKey[] = [];
  const frames = Math.max(1, Math.round(seconds * 30));
  for (let frame = 0; frame <= frames; frame++) {
    const time = Math.min(seconds, frame / 30);
    const left = 1 - 0.75 * Math.max(0, (frame / frames - 0.5) * 2);
    x.push(key(time, round((random() * 2 - 1) * sideways * left)));
    y.push(key(time, round((frame % 2 ? 1 : -1) * (0.55 + 0.45 * random()) * upright * left)));
    rotation.push(key(time, round((random() * 2 - 1) * turn * left)));
  }
  return { x, y, rotation };
}

/** A punch in on each beat that eases back before the next. */
function pulseKeys(seconds: number, peak: number): EffectKey[] {
  const keys: EffectKey[] = [];
  for (let beat = 0; beat < seconds - 1e-6; beat += PULSE_EVERY) {
    keys.push(key(beat, peak, EASE_OUT));
    const rest = Math.min(beat + PULSE_EVERY - 1 / 30, seconds);
    if (rest > beat + 1e-6) keys.push(key(rest, 1));
  }
  if ((keys.at(-1)?.time ?? 0) < seconds - 1e-6) keys.push(key(seconds, 1));
  return keys;
}

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

type EffectClip = CutClip & { visuals?: ClipVisualEffect[] };

/** The effects the post shows, on its own clock and in order; ones starting in a cut or outside the trim are left out. */
export function clipVisuals(clip: EffectClip): PostVisual[] {
  const cuts = clipCuts(clip);
  const length = clipLength(clip);
  return (clip.visuals ?? [])
    .filter((effect) => effect.at >= clip.start && effect.at < clip.end && !cuts.some(([from, to]) => effect.at >= from && effect.at < to))
    .map((effect) => {
      const start = toClipTime(clip, effect.at);
      return { kind: effect.kind, strength: effect.strength, start, end: round(Math.min(length, start + effect.seconds)), ...(effect.tracks ? { tracks: effect.tracks } : {}) };
    })
    .filter((entry) => entry.end - entry.start >= 0.05)
    .sort((a, b) => a.start - b.start);
}

/** How the picture is moved and filtered at one moment. `x`/`y`/`blur` in px on the 1080-wide frame; `rotation` in degrees. */
export type VisualPose = { moves: { scale: number; x: number; y: number; rotation: number }[]; blur: number; light: number; smear: number; gray: boolean; flash: number; veil: number; hit: { light: number; soft: number; bloom: number; scale: number } | null };

const easings = new Map<string, (progress: number) => number>();

function easing(name: string | undefined): (progress: number) => number {
  if (!name) return (progress) => progress;
  let fn = easings.get(name);
  if (!fn) {
    const [x1, y1, x2, y2] = /^cubicBezier\((.+)\)$/.exec(name)?.[1]?.split(",").map(Number) ?? [];
    fn = x1 === undefined ? (progress: number) => progress : cubicBezier(x1, y1!, x2!, y2!);
    easings.set(name, fn);
  }
  return fn;
}

/** A keyed value at `time`, holding the first and last keys outside them. */
export function sampleEffectKeys(keys: EffectKey[], time: number): number {
  const first = keys[0]!;
  if (time <= first.time) return first.value;
  for (let i = 0; i < keys.length - 1; i++) {
    const from = keys[i]!;
    const to = keys[i + 1]!;
    if (time < to.time) return from.value + (to.value - from.value) * easing(from.easing)((time - from.time) / (to.time - from.time));
  }
  return keys.at(-1)!.value;
}

/** Every effect up at `time` seconds into the post, in the order the project stacks them: moves bottom first. */
export function visualPose(visuals: PostVisual[], time: number): VisualPose | null {
  const pose: VisualPose = { moves: [], blur: 0, light: 1, smear: 0, gray: false, flash: 0, veil: 0, hit: null };
  let any = false;
  for (const visual of visuals) {
    if (time < visual.start || time >= visual.end) continue;
    any = true;
    const tracks = visual.tracks ?? visualTracks(visual.kind, visual.strength, round(visual.end - visual.start));
    const at = time - visual.start;
    const read = (track: MoveTrack, rest: number) => (tracks.moves[track] ? sampleEffectKeys(tracks.moves[track]!, at) : rest);
    if (tracks.scale !== undefined || Object.keys(tracks.moves).length) pose.moves.push({ scale: read("scale", tracks.scale ?? 1), x: read("x", 0), y: read("y", 0), rotation: read("rotation", 0) });
    if (tracks.blur) pose.blur += sampleEffectKeys(tracks.blur, at);
    if (tracks.light) pose.light *= sampleEffectKeys(tracks.light, at);
    if (tracks.smear) pose.smear += sampleEffectKeys(tracks.smear, at);
    if (tracks.gray) pose.gray = true;
    if (tracks.flash) pose.flash = Math.max(pose.flash, sampleEffectKeys(tracks.flash, at));
    if (tracks.veil) pose.veil = Math.max(pose.veil, sampleEffectKeys(tracks.veil, at));
    if (tracks.hit) pose.hit = { light: sampleEffectKeys(tracks.hit.light, at), soft: sampleEffectKeys(tracks.hit.soft, at), bloom: sampleEffectKeys(tracks.hit.bloom, at), scale: tracks.hit.scale ? sampleEffectKeys(tracks.hit.scale, at) : 1 };
  }
  return any ? pose : null;
}

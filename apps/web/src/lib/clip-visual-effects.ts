/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Zooms, shakes and flashes dropped on a clip. They move the stream's picture, never the words over it.

import { cubicBezier } from "animejs";

import { clipCuts, clipLength, toClipTime, type CutClip } from "@/lib/clip-cuts";
import { msg } from "@/lib/i18n";

/** `killFlash` is put on by the killfeed, one on each of your kills, never from the Effects tab. */
export type VisualKind = "zoomIn" | "punchIn" | "slowZoom" | "zoomBlur" | "shake" | "pulse" | "flash" | "blackWhite" | "killFlash";
export type VisualStrength = "subtle" | "medium" | "strong";

/** `at`: broadcast seconds it starts at. */
export type ClipVisualEffect = { id: string; kind: VisualKind; at: number; seconds: number; strength: VisualStrength };

/** On the post's clock. */
export type PostVisual = { kind: VisualKind; strength: VisualStrength; start: number; end: number };

/** Two to a row; `seconds` is how long a new one lasts. */
export const VISUAL_EFFECTS: { kind: VisualKind; label: string; summary: string; seconds: number }[] = [
  { kind: "zoomIn", label: msg("Zoom in"), summary: msg("Push in on a moment, then back out."), seconds: 1.5 },
  { kind: "punchIn", label: msg("Punch in"), summary: msg("Cut straight in close, then straight back out."), seconds: 1 },
  { kind: "slowZoom", label: msg("Slow zoom"), summary: msg("A slow push in that keeps the shot moving."), seconds: 4 },
  { kind: "zoomBlur", label: msg("Zoom blur"), summary: msg("A fast zoom with motion blur, for a hit or a reveal."), seconds: 0.5 },
  { kind: "shake", label: msg("Shake"), summary: msg("Shake the shot on a hit, a drop or a punchline."), seconds: 1 },
  { kind: "pulse", label: msg("Pulse"), summary: msg("Bump the shot in time with the beat."), seconds: 2 },
  { kind: "flash", label: msg("Flash"), summary: msg("A white flash, on a beat or a cut."), seconds: 0.5 },
  { kind: "blackWhite", label: msg("Black and white"), summary: msg("Take the colour out of the shot."), seconds: 2 },
];

export const visualEffectInfo = (kind: VisualKind) => VISUAL_EFFECTS.find((entry) => entry.kind === kind) ?? VISUAL_EFFECTS[0]!;

/** Whether its strength can be picked. */
export const hasStrength = (kind: VisualKind) => kind !== "blackWhite";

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
};

// The editor's own amounts, so its inspector reads the same strength back.
const ZOOM_SCALES: Record<VisualStrength, number> = { subtle: 1.12, medium: 1.25, strong: 1.45 };
const SLOW_ZOOM_SCALES: Record<VisualStrength, number> = { subtle: 1.06, medium: 1.12, strong: 1.2 };
const ZOOM_BLURS: Record<VisualStrength, { scale: number; blur: number }> = { subtle: { scale: 1.12, blur: 6 }, medium: { scale: 1.25, blur: 12 }, strong: { scale: 1.45, blur: 22 } };
/** `move` is a share of the frame's width; `scale` zooms in enough to hide the edges. */
const SHAKES: Record<VisualStrength, { move: number; turn: number; scale: number }> = {
  subtle: { move: 0.008, turn: 0.4, scale: 1.04 },
  medium: { move: 0.016, turn: 0.8, scale: 1.07 },
  strong: { move: 0.03, turn: 1.5, scale: 1.12 },
};
const PULSES: Record<VisualStrength, number> = { subtle: 1.04, medium: 1.08, strong: 1.14 };
const FLASHES: Record<VisualStrength, number> = { subtle: 0.5, medium: 0.8, strong: 1 };
const PULSE_EVERY = 0.5;
// Measured off a Valorant clip editor's kill flash: half-white over the gameplay, held three frames at 60 fps, then a straight fade.
const KILL_FLASH_OPACITY = 0.5;
const KILL_FLASH_HOLD = 0.05;
export const KILL_FLASH_SECONDS = 0.27;
const RAMP = 0.35;
/** Two frames at 30 fps: a flash's rise and a shake's step. */
const BEAT = 2 / 30;
const FRAME_WIDTH = 1080;

// CSS's curves, written out so the preview eases exactly as the project does.
const EASE_IN = "cubicBezier(0.42,0,1,1)";
const EASE_OUT = "cubicBezier(0,0,0.58,1)";
const EASE_IN_OUT = "cubicBezier(0.42,0,0.58,1)";

/** `easing` shapes the stretch from this key to the next, as the project's keyframes do. */
export type EffectKey = { time: number; value: number; easing?: string };
export type MoveTrack = "scale" | "x" | "y" | "rotation";

/** What an effect does to the picture, on its own clock. `blur` is px on the 1080-wide frame; `flash` a white frame's opacity; `veil` a white box's over the gameplay alone. */
export type VisualTracks = { scale?: number; moves: Partial<Record<MoveTrack, EffectKey[]>>; blur?: EffectKey[]; gray?: boolean; flash?: EffectKey[]; veil?: EffectKey[] };

const round = (value: number) => Math.round(value * 1000) / 1000;
const key = (time: number, value: number, easing?: string): EffectKey => ({ time: round(time), value, ...(easing ? { easing } : {}) });

export function visualTracks(kind: VisualKind, strength: VisualStrength, seconds: number): VisualTracks {
  switch (kind) {
    case "punchIn":
      return { scale: ZOOM_SCALES[strength], moves: {} };
    case "zoomIn": {
      const scale = ZOOM_SCALES[strength];
      const ramp = Math.min(RAMP, seconds / 3);
      return { moves: { scale: [key(0, 1, EASE_IN_OUT), key(ramp, scale), key(seconds - ramp, scale, EASE_IN_OUT), key(seconds, 1)] } };
    }
    case "slowZoom":
      return { moves: { scale: [key(0, 1, EASE_IN_OUT), key(seconds, SLOW_ZOOM_SCALES[strength])] } };
    case "zoomBlur": {
      const { scale, blur } = ZOOM_BLURS[strength];
      const peak = seconds * 0.45;
      return {
        moves: { scale: [key(0, 1, EASE_IN), key(peak, scale, EASE_OUT), key(seconds, 1)] },
        blur: [key(0, 0, EASE_IN), key(peak, blur, EASE_OUT), key(seconds, 0)],
      };
    }
    case "shake": {
      const shake = SHAKES[strength];
      const zoom = Math.min(BEAT, seconds / 4);
      return { moves: { scale: [key(0, 1), key(zoom, shake.scale), key(seconds - zoom, shake.scale), key(seconds, 1)], ...shakeKeys(seconds, shake.move * FRAME_WIDTH, shake.turn) } };
    }
    case "pulse":
      return { moves: { scale: pulseKeys(seconds, PULSES[strength]) } };
    case "flash": {
      const peak = Math.min(BEAT, seconds / 4);
      return { moves: {}, flash: [key(0, 0), key(peak, FLASHES[strength], EASE_OUT), key(seconds, 0)] };
    }
    case "blackWhite":
      return { moves: {}, gray: true };
    case "killFlash": {
      const hold = Math.min(KILL_FLASH_HOLD, seconds / 4);
      return { moves: {}, veil: [key(0, KILL_FLASH_OPACITY), key(hold, KILL_FLASH_OPACITY), key(seconds, 0)] };
    }
  }
}

/** Fixed seed, so the same shake comes out each time; it eases off over the last four fifths. */
function shakeKeys(seconds: number, move: number, turn: number): Record<"x" | "y" | "rotation", EffectKey[]> {
  const random = seeded(7);
  const x: EffectKey[] = [];
  const y: EffectKey[] = [];
  const rotation: EffectKey[] = [];
  // From rest, so the first frame doesn't jump before the zoom hides the edges.
  for (let time = 0; time < seconds - 1e-6; time += BEAT) {
    if (time === 0) {
      for (const keys of [x, y, rotation]) keys.push(key(0, 0, EASE_IN_OUT));
      continue;
    }
    const progress = time / seconds;
    const envelope = progress < 0.2 ? 1 : Math.pow(1 - (progress - 0.2) / 0.8, 1.5);
    x.push(key(time, Math.round((random() * 2 - 1) * move * envelope * 10) / 10, EASE_IN_OUT));
    y.push(key(time, Math.round((random() * 2 - 1) * move * envelope * 10) / 10, EASE_IN_OUT));
    rotation.push(key(time, Math.round((random() * 2 - 1) * turn * envelope * 100) / 100, EASE_IN_OUT));
  }
  return { x: [...x, key(seconds, 0)], y: [...y, key(seconds, 0)], rotation: [...rotation, key(seconds, 0)] };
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
      return { kind: effect.kind, strength: effect.strength, start, end: round(Math.min(length, start + effect.seconds)) };
    })
    .filter((entry) => entry.end - entry.start >= 0.05)
    .sort((a, b) => a.start - b.start);
}

/** How the picture is moved and filtered at one moment. `x`/`y`/`blur` in px on the 1080-wide frame; `rotation` in degrees. */
export type VisualPose = { moves: { scale: number; x: number; y: number; rotation: number }[]; blur: number; gray: boolean; flash: number; veil: number };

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
  const pose: VisualPose = { moves: [], blur: 0, gray: false, flash: 0, veil: 0 };
  let any = false;
  for (const visual of visuals) {
    if (time < visual.start || time >= visual.end) continue;
    any = true;
    const tracks = visualTracks(visual.kind, visual.strength, round(visual.end - visual.start));
    const at = time - visual.start;
    const read = (track: MoveTrack, rest: number) => (tracks.moves[track] ? sampleEffectKeys(tracks.moves[track]!, at) : rest);
    if (tracks.scale !== undefined || Object.keys(tracks.moves).length) pose.moves.push({ scale: read("scale", tracks.scale ?? 1), x: read("x", 0), y: read("y", 0), rotation: read("rotation", 0) });
    if (tracks.blur) pose.blur += sampleEffectKeys(tracks.blur, at);
    if (tracks.gray) pose.gray = true;
    if (tracks.flash) pose.flash = Math.max(pose.flash, sampleEffectKeys(tracks.flash, at));
    if (tracks.veil) pose.veil = Math.max(pose.veil, sampleEffectKeys(tracks.veil, at));
  }
  return any ? pose : null;
}

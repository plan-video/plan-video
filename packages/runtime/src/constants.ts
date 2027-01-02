/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export const CONONICAL_TIME_BASE = 1e6;

export const DEFAULT_DURATION_FRAMES = 16 * 30;

// Stage camera zoom limits (1 = 100%).
export const MIN_CAMERA_ZOOM = 0.01;
export const MAX_CAMERA_ZOOM = 10;

export enum BlendModeType {
  SOURCE_OVER,
  MULTIPLY,
  SCREEN,
  OVERLAY,
  DARKEN,
  LIGHTEN,
  COLOR_DODGE,
  COLOR_BURN,
  HARD_LIGHT,
  SOFT_LIGHT,
  DIFFERENCE,
  EXCLUSION,
  HUE,
  SATURATION,
  COLOR,
  LUMINOSITY,
};

export const COMPOSITE_OPERATIONS = Object.keys(BlendModeType)
  .filter(key => isNaN(Number(key)))
  .map(key => key.toLowerCase().replace(/_/g, '-')) as GlobalCompositeOperation[];

export enum StrokeJoin {
  MITER,
  ROUND,
  BEVEL,
}

export enum StrokeCap {
  BUTT,
  ROUND,
  SQUARE,
}

// Named ScaleModeType (not ScaleMode) so the enum and the ScaleMode trait can
// coexist in one export surface, matching the Geometry/GeometryType pattern.
export enum ScaleModeType {
  COVER,
  FILL,
  FIT,
  NONE,
}

export enum ConstraintType {
  MIN,
  MAX,
  CENTER,
  STRETCH,
  SCALE,
}

export enum GeometryType {
  RECT,
  TEXT,
}

export enum PaintType {
  SOLID,
  IMAGE,
  VIDEO,
  LINEAR_GRADIENT,
  RADIAL_GRADIENT,
  WAVEFORM,
  HTML,
  SURFACE,
  SHADER,
}

export enum EffectType {
  DROP_SHADOW,
  LAYER_BLUR,
  BRIGHTNESS,
  CONTRAST,
  GRAYSCALE,
  HUE_ROTATION,
  INVERT,
  SATURATE,
  SEPIA,
  RGB_SPLIT,
  GLOW,
  MOTION_BLUR,
  SIDE_BLUR,
}

export enum MotionType {
  ANIMATION,
  KEYFRAME,
}

export enum AnimationType {
  FADE,
  GAIN,
  GROW,
  SHRINK,
  BLUR,
  SLIDE_LEFT,
  SLIDE_RIGHT,
  SLIDE_UP,
  SLIDE_DOWN,
  SPIN,
  TWIST,
  APPEAR_WORD,
  APPEAR_CHAR,
  SCRAMBLE,
  POP,
  BOUNCE,
  FLOAT,
  PULSE,
  WIGGLE,
  SHAKE,
  FLICKER,
  BREATHE,
  VIBRATE,
  JITTER,
  SNAP,
}

export enum AnimationPhase {
  IN,
  OUT,
  /** Repeats every `duration` from the head (plus delay) to the tail. */
  LOOP,
}

export enum TextAlign {
  LEFT,
  CENTER,
  RIGHT,
}

export enum TextBaseline {
  TOP,
  MIDDLE,
  BOTTOM,
  ALPHABETIC,
}

export enum TextCase {
  ORIGINAL,
  UPPER,
  LOWER,
}

export enum FontStyle {
  NORMAL,
  ITALIC,
  OBLIQUE,
}

export enum TransitionType {
  DISSOLVE,
  SLIDE_FROM_RIGHT,
  SLIDE_FROM_LEFT,
  FADE_TO_BLACK,
  FADE_TO_WHITE,
  PUSH_LEFT,
  PUSH_UP,
  ZOOM_IN,
  ZOOM_OUT,
  CROSS_ZOOM,
  SPIN,
  WHIP,
  FLASH,
  BLUR,
  WIPE,
  IRIS,
  LIGHT_LEAK,
  BLOOM,
  SPLIT,
  STRIPES,
  CLOCK,
  GLITCH,
  IMPACT,
  SNAP,
  GLOW_ZOOM,
  FILM_BURN,
}

/** Which way a transition that moves goes: AUTO is the style's own way. */
export enum TransitionDirection {
  AUTO,
  LEFT,
  RIGHT,
  UP,
  DOWN,
}

/** The curve a transition plays along: AUTO is the style's own. */
export enum TransitionEasing {
  AUTO,
  LINEAR,
  EASE_IN,
  EASE_OUT,
  EASE_IN_OUT,
}

export enum CaptionType {
  CLASSIC,
  CASCADE,
  SPOTLIGHT,
  WHISPER,
  PAPER,
  GUINEA,
  STARK,
  POP,
  BOX,
  MARKER,
  DEEP,
  RISE,
  FOCUS,
  // Subtle's styles (media/caption/subtle), drawn by SubtleCaptionDecoder.
  ACCENT,
  BLOCK,
  BOTTOM,
  CARDS,
  CHIP,
  CINEMA,
  DUO,
  EDITORIAL,
  FLIP,
  GLASS,
  GLIDE,
  HAIKU,
  HOP,
  HYPE,
  IMPACT,
  KARAOKE,
  MAGAZINE,
  NEWSROOM,
  PUNCH,
  QUIET,
  SERIF,
  SHINE,
  STACK,
  STICKER,
  TERMINAL,
  TICKET,
  TITLE,
  WIPE,
  // plan.video's own (media/caption/originals), drawn the same way.
  KEYNOTE,
  INTERVIEW,
  DOCUMENTARY,
  LOWER,
  MONEY,
  LUXE,
  POSTER,
  UNDERLINE,
  ARCADE,
  DIALOGUE,
  BOSS,
  VICTORY,
  GLITCH,
  HUD,
  COMBO,
  HEALTH,
  ACHIEVEMENT,
  CHAT,
  LIVE,
  ALERT,
  TRAIN,
  NEONSIGN,
  VOICE,
  MEME,
  JELLY,
  WOBBLY,
  RANSOM,
  BURST,
  BUBBLE,
  RAGE,
  VIOLET,
}

export enum CaptionAlign {
  TOP,
  CENTER,
  BOTTOM,
}

export enum ToolType {
  MOVE,
  HAND,
  BLADE,
  SCENE,
  RECT,
  TEXT,
  TEXT_EDIT,
}

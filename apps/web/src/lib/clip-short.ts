/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A clip made into a finished short in one go: what was heard and seen in it decides what's cut, and its kills and the
// teammates talking are put on it. Its framing and captions are the clip's own already, and so is
// its hook when it has one; otherwise its kills say what the title is.

import { getTextLook, type GradeValues } from "@plan.video/runtime";

import { mergeRanges, type TimeRange } from "@/lib/caption-edit";
import { clipLength, toClipTime, withCuts, type Cut } from "@/lib/clip-cuts";
import { clipOfUpload } from "@/lib/clip-uploads";
import { clipKills, hookLookKey, hookMotionOf, newImageId, trimmed, type ClipEdit, type ClipImage, type ClipKill, type KillNames } from "@/lib/clip-studio";
import { USUAL_OPENING, USUAL_OPENING_SECONDS } from "@/lib/clip-visual-effects";
import { t } from "@/lib/i18n";
import { HOOK_SECONDS, HOOK_SIZE, hookAccentRange } from "@/lib/post-builder";
import { isSiteSound, soundFx } from "@/lib/sound-fx";

import type { HookCameraId } from "@/engine/hook-camera";
import type { KillfeedAnimation } from "@/engine/killfeed";
import type { CaptionTemplate } from "@/lib/caption-templates";
import type { ClipLook } from "@/lib/clip-templates";
import type { Talk } from "@/lib/voice-read";

/** What was read off a clip, at broadcast time. `camera`: the streamer is the show, as in Just Chatting. */
export type ShortRead = { kills: ClipKill[]; talks: Talk[]; camera: boolean };

/** What goes into it, each left out when it isn't wanted. `layout` is only for a video that's in none yet. */
export const SHORT_PARTS = ["layout", "opening", "cuts", "captions", "shake", "title", "kills", "zoom", "teammates"] as const;
export type ShortPart = (typeof SHORT_PARTS)[number];
export type ShortParts = Record<ShortPart, boolean>;
export const EVERY_PART = Object.fromEntries(SHORT_PARTS.map((part) => [part, true])) as ShortParts;
/** As nobody has chosen anything yet. Teammates are only named when asked for. */
export const USUAL_PARTS: ShortParts = { ...EVERY_PART, teammates: false };
/** How a teammate is named: in their agent's colour, or beside its picture. */
export const TALKER_TAGS = ["name", "picture"] as const;
export type TalkerTag = (typeof TALKER_TAGS)[number];

/** The part each of these needs to have something to work on. */
export const PART_NEEDS: Partial<Record<ShortPart, ShortPart>> = { shake: "captions", teammates: "captions", zoom: "kills" };
const wanted = (parts: ShortParts, part: ShortPart): boolean => parts[part] && (!PART_NEEDS[part] || parts[PART_NEEDS[part]!]);

/** What has to be read off the video for the parts wanted. */
export const shortNeeds = (parts: ShortParts) => ({
  words: parts.captions || parts.cuts,
  kills: parts.kills || parts.title || parts.cuts,
  // The voice list also says which agent is yours.
  talks: wanted(parts, "teammates") || parts.kills || parts.cuts,
});

/** What the clip had before, to go back to. */
export type ShortBefore = { start: number; end: number; cuts?: Cut[]; captions: boolean; shake?: boolean; killfeed: ClipEdit["killfeed"]; hook?: ClipEdit["hook"] };

/** YouTube's longest short. Only an upload gets this long. */
export const MOST_SHORT_SECONDS = 180;

export const canBeShort = (clip: ClipEdit): boolean => clipLength(clip) <= MOST_SHORT_SECONDS;

/** Seconds kept around what happens. A kill needs its lead-up, and a moment to land. */
const AROUND = { word: [0.25, 0.4], kill: [1.5, 1.5], talk: [0, 0.2] } as const;
/** The shortest quiet stretch cut: a round's quiet is suspense for a while, a streamer's to the camera is dead air. */
const QUIET = { game: 4, camera: 0.7 };
/** How much shorter or longer a quiet stretch has to be for it. */
const PACES = { light: 1.75, normal: 1, tight: 0.55 };
export type ShortPace = keyof typeof PACES;
/** The last kill stays up this long before the short ends, and the last word has this long to sink in. */
const LANDS = { kill: 2.5, word: 1 };
/** Cut down to less than this, there's no story left: the clip is kept whole. */
const LEAST_LEFT = 6;

/**
 * The clip's start, end and cuts with its dead time gone. Only where that's known: a clip with your kills in it, or one
 * where you're the show. In any other game a quiet stretch may be the best part. Never inside a word.
 */
export function tightened(clip: ClipEdit, { kills, talks, camera }: ShortRead, pace: ShortPace = "normal"): { start: number; end: number; cuts?: Cut[] } {
  const as = { start: clip.start, end: clip.end, ...(clip.cuts ? { cuts: clip.cuts } : {}) };
  const inside = (from: number, to: number) => to > clip.start && from < clip.end;
  const shown = kills.filter((kill) => inside(kill.at, kill.at));
  const words = clip.words.filter((word) => inside(word.start, word.end));
  if (!clip.heard || !words.length || !(shown.length || camera)) return as;

  const around = ([before, after]: readonly [number, number], from: number, to: number): TimeRange => [from - before, to + after];
  const busy = mergeRanges([
    ...words.map((word) => around(AROUND.word, word.start, word.end)),
    ...talks.filter((talk) => inside(talk.start, talk.end)).map((talk) => around(AROUND.talk, talk.start, talk.end)),
    ...shown.map((kill) => around(AROUND.kill, kill.at, kill.at)),
  ]);
  const least = (shown.length ? QUIET.game : QUIET.camera) * PACES[pace];
  const quiet: TimeRange[] = busy.slice(1).flatMap(([from], i): TimeRange[] => (from - busy[i]![1] >= least ? [[busy[i]![1], from]] : []));
  const first = busy[0]![0];
  const last = Math.max(busy.at(-1)![1], ...words.map((word) => word.end + LANDS.word), ...shown.map((kill) => kill.at + LANDS.kill));
  // The way in and out is only ever shortened.
  const edges = trimmed(clip, Math.max(clip.start, first), Math.min(clip.end, last));
  const next = { ...clip, ...edges };
  const cuts = quiet.length ? withCuts(next, quiet) : clip.cuts;
  if (!cuts && quiet.length) return as;
  return clipLength({ ...next, cuts: cuts ?? undefined }) < Math.min(LEAST_LEFT, clipLength(clip)) ? as : { ...edges, ...(cuts ? { cuts } : {}) };
}

const TALKER = "talker:";
/** Seconds: a word this close to someone's talk is in it, as their icon is read a few times a second. */
const NEAR = 0.15;
/** Someone who goes on this soon never stopped. */
const STAYS = 1.2;
const LINGERS = 0.3;
const LEAST_TAG = 0.4;
/** Of a voice's words, this much is in teammates' talk when it's a teammate's. Yours is now and then, talking over them. */
const TEAMMATES = 0.5;

/** A teammate's name tag, drawn. `size`: its longer side on the frame. */
export type TalkerPicture = Pick<ClipImage, "blob" | "width" | "height"> & { size: number };

/**
 * Who says what's on screen: a teammate's tag over the captions while they show that teammate's words, one at a time.
 * Talk no caption shows gets none, and neither does an agent without a tag.
 */
export function talkerImages(clip: ClipEdit, talks: Talk[], tags: ReadonlyMap<string, TalkerPicture>): ClipImage[] {
  const words = clip.words.filter((word) => word.end > clip.start && word.start < clip.end && !(word.speaker && clip.captions.off?.includes(word.speaker)));
  const talkOver = (word: (typeof words)[number]) => {
    const middle = (word.start + word.end) / 2;
    return talks.filter((talk) => middle >= talk.start - NEAR && middle <= talk.end + NEAR).sort((a, b) => a.start - b.start)[0];
  };
  const voices = new Map<string, { all: number; talked: number }>();
  for (const word of words) {
    if (!word.speaker) continue;
    const voice = voices.get(word.speaker) ?? { all: 0, talked: 0 };
    voices.set(word.speaker, { all: voice.all + 1, talked: voice.talked + (talkOver(word) ? 1 : 0) });
  }
  const aTeammates = (speaker: string | undefined) => {
    const voice = speaker && voices.get(speaker);
    return !voice || voice.talked >= voice.all * TEAMMATES;
  };

  const runs: { agent: string | null; start: number; end: number }[] = [];
  for (const word of words) {
    const talk = aTeammates(word.speaker) ? talkOver(word) : undefined;
    const agent = talk?.agent ?? null;
    // A word can be heard as lasting through the quiet around it.
    const start = Math.max(clip.start, word.start, talk ? talk.start - NEAR : 0);
    const end = Math.min(word.end, talk ? talk.end + NEAR : Infinity);
    const last = runs.at(-1);
    if (last && last.agent === agent && start - last.end < STAYS) last.end = Math.max(last.end, end);
    else runs.push({ agent, start, end });
  }
  return runs.flatMap(({ agent, start, end }, i): ClipImage[] => {
    const tag = agent && tags.get(agent);
    if (!tag) return [];
    const until = Math.min(clip.end, end + LINGERS, runs[i + 1]?.start ?? Infinity);
    const seconds = Math.round((toClipTime(clip, until) - toClipTime(clip, start)) * 10) / 10;
    if (seconds < LEAST_TAG) return [];
    const { size, ...picture } = tag;
    return [{ ...picture, id: `${TALKER}${newImageId()}`, on: "free", row: agent, at: start, seconds, style: { x: null, y: null, size, look: "plain", animation: "fade" } }];
  });
}

/** A new round starts at least this long after the last one's kills. */
const ROUND = 35;
/** Kills this close together, on average, came fast. */
const FAST = 3;
/** What's worth a title: fewer kills than this only with the one weapon. */
const SEVERAL = 3;

/** What happens in the clip, said by its kills alone: how many, and what's special about them. `accent` is the count, `weapon` the one they were all made with. */
export function shortTitle(kills: ClipKill[]): { text: string; accent: string; weapon?: string } | null {
  const own = kills.filter((kill) => !kill.enemyKill).sort((a, b) => a.at - b.at);
  const count = own.length;
  if (count < 2) return null;
  const weapons = new Set(own.map((kill) => kill.weapon));
  const weapon = weapons.size === 1 ? /^weapons\/(.+)\.\w+$/.exec(own[0]!.weapon)?.[1]?.replace(/_/g, " ") : undefined;
  if (count < SEVERAL && !weapon) return null;
  const round = own.every((kill, i) => !i || kill.at - own[i - 1]!.at < ROUND);
  const ace = round && count === 5 && new Set(own.map(({ victim }) => `${victim.name} ${victim.agent}`)).size === 5;
  const seconds = Math.ceil(own.at(-1)!.at - own[0]!.at);
  const fast = count >= SEVERAL && seconds > 1 && seconds <= FAST * (count - 1);

  // The stars go around the count; what's outside them is the title's other line.
  const said = ace
    ? fast ? t("*Ace* in {seconds} seconds", { seconds }) : weapon ? t("*Ace* with the {weapon}", { weapon }) : t("*Ace*")
    : fast ? t("*{count} kills* in {seconds} seconds", { count, seconds }) : weapon ? t("*{count} kills* with the {weapon}", { count, weapon }) : round ? t("*{count} kills* in one round", { count }) : t("*{count} kills*", { count });
  const [before = "", accent = "", after = ""] = said.split("*").map((part) => part.trim());
  const text = [before, accent, after].filter(Boolean).join("\n");
  return { text, accent, ...(weapon && text.includes(weapon) ? { weapon } : {}) };
}

/** There from the first frame, which is also the cover. */
const TITLE: Pick<ClipEdit["hook"], "seconds" | "size" | "y" | "look" | "motion"> = { seconds: HOOK_SECONDS, size: HOOK_SIZE, y: null, look: "streamer", motion: "snap" };
const TITLE_ACCENT = "#FAE80C";
const TITLE_LEAD = "#7CFDFC";
/** It has to be read before the first kill takes its place. */
const LEAST_TITLE_SECONDS = 1.2;

export type TitleLook = Partial<Pick<ClipLook["hook"], "look" | "own" | "motion" | "size">>;
/** What the picture does as each of your kills lands. */
export type KillHit = "flash" | "glow" | "zoom";
/** How each part is done. What's left out is as new captions and titles are, and as Auto-edit does it by itself. */
export type ShortLooks = {
  /** A layout's id. */
  layout?: string;
  grade?: Partial<GradeValues>;
  pace?: ShortPace;
  /** `size` against the usual one. */
  captions?: { wear?: CaptionTemplate; words?: number; size?: number };
  /** `text` in place of what the kills say. */
  title?: TitleLook & { text?: string; color?: string };
  opening?: HookCameraId;
  tag?: TalkerTag;
  /** `sound`: a sound effect's id. */
  kills?: { hit?: KillHit; motion?: KillfeedAnimation; names?: KillNames; size?: number; shine?: boolean; sound?: string };
};

/** How a title that's wanted looks: as new clips' do, in the look picked for it. Whether there is one is asked, so it's on. */
export function titleStyle(style: ClipLook["hook"] | undefined, { look, own: picked, motion, size }: TitleLook = {}): ClipLook["hook"] {
  const { own, font, ...rest } = style ?? { ...TITLE, on: true };
  const wear = look || picked ? { ...(look ? { look } : {}), ...(picked ? { own: picked } : {}) } : { ...(own ? { own } : {}), ...(font ? { font } : {}) };
  return { ...rest, ...wear, ...(motion ? { motion } : {}), ...(size ? { size } : {}), on: true };
}

/** A title typed by hand has its last line in the colour; one that's a single line only when a colour was picked. */
const typedTitle = (text: string, color?: string) => {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  return { text: lines.join("\n"), accent: lines.length > 1 || color ? lines.at(-1)! : "" };
};

/** In the streamers' look what leads up to the highlight has a colour too: the kills' count before the weapon, or a start like "POV:". */
function inTwoColors({ text, accent, weapon }: { text: string; accent: string; weapon?: string }): { accent: string; lead?: string } {
  if (weapon) return { accent: weapon, lead: accent };
  const lead = /^[^:\n]{1,16}:(?=\s)/.exec(text)?.[0];
  return lead ? { accent: accent.startsWith(lead) ? accent.slice(lead.length).trim() : accent, lead } : { accent };
}

const OPENING = "opening:";

/** How it opens: a title, unless it has one, and a picture that snaps into focus with a shine. `style`: the look the person's new clips start with. */
function openShort(clip: ClipEdit, found: ClipKill[], parts: ShortParts, style: ClipLook["hook"] | undefined, { text, color }: NonNullable<ShortLooks["title"]>): void {
  const shown = clipKills(clip);
  const first = Math.min(...shown.map(({ start }) => start));
  const kills = shown.length ? shown : clipKills({ ...clip, killfeed: { on: true, looked: true, kills: found } });
  const written = () => (first >= LEAST_TITLE_SECONDS ? shortTitle(kills.map(({ kill }) => kill)) : null);
  const title = parts.title && !clip.hook.on && (style?.on ?? true) ? (text?.trim() ? typedTitle(text, color) : written()) : null;
  if (title) {
    clip.short!.hook = clip.hook;
    const hook = { ...(style ?? TITLE), on: true, text: title.text };
    const { accent, lead } = hook.look === TITLE.look && !("own" in hook && hook.own) ? inTwoColors(title) : { accent: title.accent, lead: undefined };
    clip.hook = { ...hook, ...(accent ? { accent: { text: accent, color: color ?? TITLE_ACCENT } } : {}), ...(lead ? { lead: { text: lead, color: TITLE_LEAD } } : {}) };
    // A look whose own colours leave no room for an accent takes the colour itself.
    if (color && !hookAccentRange(getTextLook(hookLookKey(clip.hook))!, clip.hook)) clip.hook.color = color;
  }
  const opens = clip.start + USUAL_OPENING_SECONDS;
  if (!parts.opening || first < USUAL_OPENING_SECONDS || (clip.hook.on && clip.hook.sounds && hookMotionOf(clip.hook) === "drop") || clip.visuals?.some((effect) => effect.at < opens && effect.at + effect.seconds > clip.start)) return;
  const { sounds, freeSounds } = USUAL_OPENING;
  const { id: sound, volume, end } = (sounds.every(({ id }) => isSiteSound(id)) ? sounds : freeSounds)[0]!;
  clip.visuals = [...(clip.visuals ?? []), { id: `${OPENING}zoom`, kind: "focus", at: clip.start, seconds: USUAL_OPENING_SECONDS, strength: "medium" }];
  clip.effects = [...(clip.effects ?? []), { id: `${OPENING}sound`, at: clip.start, volume: Math.round(10 ** (volume / 20) * 100) / 100, sound, seconds: end ?? soundFx(sound).seconds }];
}

/** Makes the clip a finished short from what was read off it. Made again, it starts over from the clip as it was. */
export function makeShort(clip: ClipEdit, read: ShortRead, tags: ReadonlyMap<string, TalkerPicture>, style?: ClipLook["hook"], parts: ShortParts = EVERY_PART, looks: ShortLooks = {}): void {
  undoShort(clip);
  clip.short = { start: clip.start, end: clip.end, ...(clip.cuts ? { cuts: clip.cuts } : {}), captions: clip.captions.on, ...(clip.captions.shake !== undefined ? { shake: clip.captions.shake } : {}), killfeed: clip.killfeed };
  clip.edited = true;
  clip.captions.on = parts.captions;
  // Off is a choice, which new clips can start with.
  if (wanted(parts, "shake")) clip.captions.shake ??= true;
  if (parts.kills && read.kills.length) clip.killfeed = { animation: "slide", ...clip.killfeed, ...killLooks(clip, parts, looks.kills), on: true, looked: true, kills: read.kills };
  if (parts.cuts) Object.assign(clip, tightened(clip, read, looks.pace));
  const talkers = wanted(parts, "teammates") ? talkerImages(clip, read.talks, tags) : [];
  if (talkers.length) clip.images = [...(clip.images ?? []), ...talkers];
  openShort(clip, read.kills, parts, style, looks.title ?? {});
}

function killLooks(clip: ClipEdit, parts: ShortParts, { hit, motion, names, size, shine }: NonNullable<ShortLooks["kills"]> = {}): Partial<ClipEdit["killfeed"]> {
  const lit = hit ? { glow: parts.zoom && hit !== "flash", flash: parts.zoom && hit === "flash", zoom: hit === "zoom" } : { glow: parts.zoom && (clip.killfeed?.glow ?? true) };
  return { ...lit, ...(motion ? { animation: motion } : {}), ...(names ? { names } : {}), ...(size ? { size } : {}), ...(shine ? { shine } : {}) };
}

/** The clip as it was before it was made a short. What was heard in it stays, and so does anything changed since elsewhere. */
export function undoShort(clip: ClipEdit): void {
  const before = clip.short;
  if (!before) return;
  delete clip.short;
  clip.start = before.start;
  clip.end = before.end;
  if (before.cuts) clip.cuts = before.cuts;
  else delete clip.cuts;
  clip.captions.on = before.captions;
  if (before.shake !== undefined) clip.captions.shake = before.shake;
  else delete clip.captions.shake;
  if (before.killfeed) clip.killfeed = before.killfeed;
  else delete clip.killfeed;
  if (before.hook) clip.hook = before.hook;
  if (clip.images) clip.images = clip.images.filter((image) => !image.id.startsWith(TALKER));
  for (const list of ["visuals", "effects"] as const) {
    const kept = (clip[list] as { id: string }[] | undefined)?.filter(({ id }) => !id.startsWith(OPENING));
    if (kept?.length) Object.assign(clip, { [list]: kept });
    else delete clip[list];
  }
}

/** Less than this left at an edge isn't worth a cut. */
const SLIVER = 0.1;

/**
 * The short a video in the editor becomes: `made` is it as a clip, its kills and teammates timed for after `cuts`, which
 * are in seconds of the video as it is now.
 */
export function planShort(seconds: number, words: ClipEdit["words"], read: ShortRead, tags: ReadonlyMap<string, TalkerPicture>, style?: ClipLook["hook"], parts: ShortParts = EVERY_PART, looks: ShortLooks = {}): { made: ClipEdit; cuts: TimeRange[] } {
  const made = { ...clipOfUpload("video", { seconds, width: 16, height: 9, thumb: undefined }, ""), words, heard: words.length > 0 };
  makeShort(made, read, tags, style, parts, looks);
  const cuts = [[0, made.start] as const, ...(made.cuts ?? []), [made.end, seconds] as const].filter(([from, to]) => to - from >= SLIVER);
  return { made, cuts };
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Ready-made openings: what the picture does in the video's first second or two, and the sounds under it.

import { msg } from '@/lib/i18n';

import type { SavedSoundFxId, SoundFxId } from '@/lib/sound-fx';

export type OpeningId =
	| 'focus' | 'flash' | 'cleanPunch' | 'whiteout' | 'shockwave' | 'swoosh' | 'click'
	| 'arcade' | 'silentPunch' | 'notification' | 'doubleTap' | 'riser' | 'rewind';

/** `x` and `y` in px on a 1080 × 1920 frame, `turn` in degrees. */
type Shake = { x: number; y: number; turn: number };

/** Seconds from where the opening starts. `light` is in stops: 1 doubles it, below 0 darkens. */
type Part = { at: number; length: number } & (
	| { does: 'punch'; scale: number }
	| { does: 'closeIn'; scale: number }
	| { does: 'light'; stops: number }
	| { does: 'shake'; by: Shake }
	/** Starts bright and smeared sideways, `smear` px on a 1080-wide frame, and clears. */
	| { does: 'focus'; stops: number; smear: number }
);

/** `end` cuts it short, or with `builds` starts it late, so it peaks there. `volume` in dB. */
export type OpeningSound = { id: SavedSoundFxId; at: number; end?: number; builds?: boolean; volume: number };

export type Opening = {
	id: OpeningId;
	label: string;
	parts: Part[];
	/** The site's own recordings, and what plays in a copy without them. */
	sounds: OpeningSound[];
	freeSounds: OpeningSound[];
	/** Seconds of the whole video played backwards, before the rest. */
	rewind?: number;
};

const punch = (scale: number, at: number, length: number): Part => ({ does: 'punch', scale, at, length });
const light = (stops: number, at: number, length: number): Part => ({ does: 'light', stops, at, length });
const shake = (x: number, y: number, turn: number, at: number, length: number): Part => ({ does: 'shake', by: { x, y, turn }, at, length });

const sound = (id: SavedSoundFxId, volume: number, at = 0, rest: Partial<OpeningSound> = {}): OpeningSound => ({ id, volume, at, ...rest });
const free = (id: SoundFxId, at = 0, rest: Partial<OpeningSound> = {}): OpeningSound => ({ id, volume: -13, at, ...rest });

const REWIND = 0.733;

export const OPENINGS: readonly Opening[] = [
	// Measured frame by frame off a Valorant edit on TikTok.
	{
		id: 'focus', label: msg({ message: 'Focus', context: 'opening' }),
		parts: [punch(1.265, 0, 0.7), { does: 'focus', stops: 0.55, smear: 37, at: 0, length: 0.14 }],
		sounds: [sound('shine', -12.5)],
		freeSounds: [free('ding')],
	},
	{ id: 'flash', label: msg('Flash'), parts: [light(3, 0, 0.383)], sounds: [sound('boom', -8)], freeSounds: [free('shutter')] },
	{ id: 'cleanPunch', label: msg('Clean punch'), parts: [punch(1.168, 0, 0.45)], sounds: [sound('punch', -9.5)], freeSounds: [free('pop')] },
	{ id: 'whiteout', label: msg('Whiteout'), parts: [light(3, 0, 0.85), punch(1.072, 0, 1.35)], sounds: [sound('cameraFlash', -1.5)], freeSounds: [free('shutter')] },
	{ id: 'shockwave', label: msg('Shockwave'), parts: [punch(1.36, 0, 1.8), light(1.95, 0, 0.15), shake(17, 45, 0.98, 0.1, 1.25)], sounds: [sound('boom', -8)], freeSounds: [free('impact', 0, { end: 1.8 })] },
	{ id: 'swoosh', label: msg('Swoosh'), parts: [punch(1.24, 0, 0.45)], sounds: [sound('fastWhoosh', -3)], freeSounds: [free('swipe')] },
	{ id: 'click', label: msg('Click'), parts: [light(-3, 0, 0.3), punch(1.084, 0, 0.4)], sounds: [sound('mouse', 0)], freeSounds: [free('click')] },
	{ id: 'arcade', label: msg('Arcade'), parts: [punch(1.12, 0, 0.5), light(1.35, 0, 0.3), shake(8, 10, 0.32, 0, 0.5)], sounds: [sound('arcadeBonus', -9)], freeSounds: [free('ding', 0, { end: 1 })] },
	{ id: 'silentPunch', label: msg('Silent punch'), parts: [punch(1.15, 0, 1.1)], sounds: [], freeSounds: [] },
	{ id: 'notification', label: msg('Notification'), parts: [punch(1.072, 0, 0.5), shake(5, 8, 0.16, 0, 0.45)], sounds: [sound('messageDing', -10.5)], freeSounds: [free('notification')] },
	{
		id: 'doubleTap', label: msg('Double tap'),
		parts: [punch(1.072, 0, 0.25), punch(1.192, 0.25, 0.6), light(1.2, 0.25, 0.25), shake(6, 6, 0.19, 0.25, 0.4)],
		sounds: [sound('boom', -8, 0, { end: 0.25 }), sound('boom', -8, 0.25)],
		freeSounds: [free('click'), free('click', 0.25)],
	},
	{
		id: 'riser', label: msg('Riser'),
		parts: [{ does: 'closeIn', scale: 1.18, at: 0, length: 0.8 }, punch(1.18, 0.8, 0.7), light(3, 0.8, 0.45), shake(6, 7, 0.28, 0.8, 0.5)],
		sounds: [sound('riser', -8, 0, { end: 0.8, builds: true }), sound('boom', -8, 0.8)],
		freeSounds: [free('riser', 0, { end: 0.8, builds: true }), free('impact', 0.8, { end: 1.9 })],
	},
	{
		id: 'rewind', label: msg('Rewind'), rewind: REWIND,
		parts: [shake(2, 7, 0.14, 0, REWIND), light(1.65, REWIND, 0.3), punch(1.132, REWIND, 0.5)],
		sounds: [sound('scratch', -8)],
		freeSounds: [free('whoosh')],
	},
];

/** `x` and `y` are shares of the frame, `turn` in degrees, `light` a gain, `smear` px on a 1080-wide frame. */
export type OpeningPose = { scale: number; light: number; smear: number; x: number; y: number; turn: number };

/** Seconds a shake takes to reach its full swing. */
const ATTACK = 0.07;
const wave = (time: number, beats: number, from: number) => Math.sin(2 * Math.PI * (beats * time + from));

export function openingPose({ parts }: Pick<Opening, 'parts'>, time: number): OpeningPose {
	const pose: OpeningPose = { scale: 1, light: 1, smear: 0, x: 0, y: 0, turn: 0 };
	for (const part of parts) {
		const since = time - part.at;
		if (since < -1e-6 || since >= part.length - 1e-6) continue;
		const t = Math.max(0, since) / part.length;
		const left = (1 - t) ** 5;
		if (part.does === 'punch') pose.scale *= 1 + (part.scale - 1) * left;
		else if (part.does === 'closeIn') pose.scale *= 1 + (part.scale - 1) * t * t * (3 - 2 * t);
		else if (part.does === 'light') pose.light *= 2 ** (part.stops * left);
		else if (part.does === 'focus') {
			const blurred = (1 + Math.cos(Math.PI * t)) / 2;
			pose.light *= 2 ** (part.stops * blurred);
			pose.smear += part.smear * blurred;
		}
		else {
			const swing = Math.min(1, Math.max(0, since) / ATTACK) * Math.min(1, ((1 - t) / 0.45) ** 1.5);
			pose.x += (part.by.x / 1080) * swing * wave(since, 2.8, 0.55);
			pose.y += (part.by.y / 1920) * swing * wave(since, 3.1, 0);
			pose.turn += part.by.turn * swing * wave(since, 2.5, 0.5);
		}
	}
	return pose;
}

/** How large the picture has to be for a shaken frame to show none of what is past its edges. */
export function coverOf({ x, y, turn }: OpeningPose, width: number, height: number): number {
	const angle = (Math.abs(turn) * Math.PI) / 180;
	const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
	const across = width / 2 + Math.abs(x) * width;
	const down = height / 2 + Math.abs(y) * height;
	return Math.max((across * cos + down * sin) / (width / 2), (across * sin + down * cos) / (height / 2));
}

export const openingLength = ({ parts }: Opening) => Math.max(...parts.map((part) => part.at + part.length));

/** `held` keeps it as it is until the next one, for what hits part of the way through. */
export type OpeningFrame = OpeningPose & { time: number; held: boolean };

/** One for each frame of the video, as keyframes fall on those. The last is the picture as it was. */
export function openingFrames(opening: Opening, seconds: number, fps: number, width: number, height: number): OpeningFrame[] {
	const count = Math.max(1, Math.round(seconds * fps));
	const whole = Math.round(openingLength(opening) * fps);
	const hits = opening.parts.filter((part) => part.at > 0).map((part) => Math.ceil(part.at * fps - 1e-6));
	return Array.from({ length: count + 1 }, (_, frame) => {
		const pose = openingPose(frame >= whole ? { parts: [] } : opening, frame / fps);
		return { time: frame / fps, held: hits.includes(frame + 1), ...pose, scale: Math.max(pose.scale, coverOf(pose, width, height)) };
	});
}

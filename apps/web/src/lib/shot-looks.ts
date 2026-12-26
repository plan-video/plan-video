/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Which frames of a video show an effect best (engine/own-shots.ts), told from small grey copies of them.

/** Brightness, 0 to 255, row by row. */
export type Look = { width: number; height: number; light: Float32Array };

const average = (values: Float32Array) => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);

/** Past this a step between neighbours counts no more, so detail all over beats one hard edge, as in a flash or a menu. */
const MOST_STEP = 24;

/** Full of detail, and neither dark nor washed out. */
function shows({ width, light }: Look): number {
	const detail = average(light.map((value, index) => {
		const right = index % width < width - 1 ? Math.abs(value - light[index + 1]!) : 0;
		const below = index + width < light.length ? Math.abs(value - light[index + width]!) : 0;
		return Math.min(MOST_STEP, right) + Math.min(MOST_STEP, below);
	}));
	return detail * (1 - (Math.abs(average(light) - 120) / 135) ** 2);
}

const apart = (a: Look, b: Look) => average(a.light.map((value, index) => Math.abs(value - b.light[index]!)));

/** The indexes of the clearest one, and of the one least like it among the few next clearest. */
export function pickLooks(looks: Look[]): [number, number] {
	const clearest = looks.map((look, index) => ({ index, score: shows(look) })).sort((a, b) => b.score - a.score);
	const first = clearest[0]!.index;
	const distance = (index: number) => apart(looks[first]!, looks[index]!);
	const [next] = clearest.slice(1, 1 + Math.ceil(looks.length / 3)).sort((a, b) => distance(b.index) - distance(a.index));
	return [first, next?.index ?? first];
}

/** In an upright video with a facecam stacked on its gameplay, the share of the height where the gameplay starts; else 0. */
export function seamOf(looks: Look[]): number {
	const { width, height } = looks[0]!;
	if (height <= width) return 0;
	// A seam is in every frame; an edge in the footage moves.
	const steps = Array.from({ length: height - 1 }, (_, row) => Math.min(...looks.map(({ light }) => {
		let step = 0;
		for (let x = 0; x < width; x++) step += Math.abs(light[(row + 1) * width + x]! - light[row * width + x]!);
		return step / width;
	})));
	const usual = [...steps].sort((a, b) => a - b)[steps.length >> 1]!;
	const from = Math.round(height * 0.2);
	const near = steps.slice(from, Math.round(height * 0.6));
	const most = Math.max(...near);
	return most > 14 && most > usual * 4 ? (from + near.indexOf(most) + 1) / height : 0;
}

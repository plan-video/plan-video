/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { store } from '../world/store';
import { ScaleModeType } from '../constants';
import { MediaCrop } from '../traits';

import type { Entity, World } from 'koota';

export function getScaledImageProps(
	mode: number,
	imgW: number,
	imgH: number,
	targetW: number,
	targetH: number,
): [dx: number, dy: number, sw: number, sh: number] {
	if (mode === ScaleModeType.FILL) {
		return [0, 0, targetW, targetH];
	}
	if (mode === ScaleModeType.FIT) {
		const scale = Math.min(targetW / imgW, targetH / imgH);
		const sw = imgW * scale;
		const sh = imgH * scale;
		return [(targetW - sw) / 2, (targetH - sh) / 2, sw, sh];
	}
	if (mode === ScaleModeType.COVER) {
		const scale = Math.max(targetW / imgW, targetH / imgH);
		const sw = imgW * scale;
		const sh = imgH * scale;
		return [(targetW - sw) / 2, (targetH - sh) / 2, sw, sh];
	}
	return [0, 0, imgW, imgH];
}

/** In the frame's pixels; the whole frame when there is no crop. */
export function mediaCropPixels(world: World, source: Entity, frameWidth: number, frameHeight: number): { x: number; y: number; width: number; height: number } {
	const full = { x: 0, y: 0, width: frameWidth, height: frameHeight };
	if (!source.has(MediaCrop) || frameWidth <= 0 || frameHeight <= 0) return full;

	const crop = store(world, MediaCrop);
	const id = source.id();
	const x = (crop.x[id] ?? 0) * frameWidth;
	const y = (crop.y[id] ?? 0) * frameHeight;
	const width = (crop.width[id] ?? 1) * frameWidth;
	const height = (crop.height[id] ?? 1) * frameHeight;
	if (width <= 0 || height <= 0) return full;

	const sx = Math.max(0, Math.min(frameWidth, x));
	const sy = Math.max(0, Math.min(frameHeight, y));
	const sw = Math.max(0, Math.min(frameWidth - sx, width));
	const sh = Math.max(0, Math.min(frameHeight - sy, height));
	if (sw < 1 || sh < 1) return full;
	return { x: sx, y: sy, width: sw, height: sh };
}

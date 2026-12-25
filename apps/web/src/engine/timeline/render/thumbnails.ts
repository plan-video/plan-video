/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
	Computed,
	getSourceWindow,
	store,
} from '@plan.video/runtime';

import { pickFrame, requestFrames, resolveStill } from '../media';
import { framesToPixels, getFrameRate, getResolution, getViewport } from '../view';
import { renderWaveform } from './waveform';

import type { Asset, VideoAsset } from '@plan.video/assets';
import type { Entity, World } from 'koota';
import type { RowBody } from '../layout';
import type { TimelineSurfaceState } from '../surface';

/** Tiles come in a few fixed sizes, so dragging a row taller re-decodes its pictures twice at most and never slides them along. */
const TILE_STEPS = [
	{ upTo: 42, height: 36 },
	{ upTo: 66, height: 56 },
	{ upTo: Infinity, height: 84 },
] as const;

/** Never narrower than 4:3, or an upright video would need a decode every few pixels. */
const NARROWEST_TILE = 4 / 3;
const WIDEST_TILE = 16 / 9;
/** A picture repeats whole, so a wide one like a killfeed entry is never cut down to its middle. */
const WIDEST_STILL_TILE = 24;

/** A video's sound stands on the clip's lower edge, under its name. */
const MIN_HEIGHT_WITH_WAVEFORM = 30;
const WAVEFORM_SHARE = 0.55;
/** The picture gives way in a clip too short to show both it and some of the sound. */
const MOST_PICTURE_SHARE = 0.6;

/** Returns whether pictures were drawn, so the caller knows what its label sits on. */
export function renderStillThumbnails(
	world: World,
	scene: Entity,
	surface: TimelineSurfaceState,
	entity: Entity,
	asset: Asset,
	body: RowBody,
): boolean {
	const ctx = surface.ctx!;

	// createImageBitmap does not take SVGs on every browser, so they get no strip.
	if (asset.mimeType === 'image/svg+xml') return false;

	const tile = tileFor(body.height, 'width' in asset ? asset.width / asset.height : WIDEST_TILE, WIDEST_STILL_TILE);
	const still = resolveStill(asset, tile.width);
	if (!still) return false;

	const eid = entity.id();
	const computed = store(world, Computed);
	const resolution = getResolution(world, scene);

	const clipLeft = framesToPixels(computed.start[eid] ?? 0, resolution);
	const clipWidth = framesToPixels(computed.end[eid] ?? 0, resolution) - clipLeft;

	// Sized to the row, not the tile, so the whole picture shows instead of a crop of it.
	const step = Math.max(1, Math.round((body.height * tile.width) / tile.height));
	const [viewportLeft, viewportRight] = getViewport(world, scene, surface.layout.width);
	const tiles = Math.ceil(clipWidth / step);
	const first = Math.max(0, Math.floor((viewportLeft - clipLeft) / step));
	const last = Math.min(tiles - 1, Math.floor((viewportRight - clipLeft) / step));

	for (let i = first; i <= last; i++) {
		drawCover(ctx, still.canvas, clipLeft + i * step, body.top, step, body.height);
	}

	return true;
}

/** The clip's first picture at its start, then its sound. Returns the picture's width, which the clip's name starts after. */
export function renderVideo(
	world: World,
	scene: Entity,
	surface: TimelineSurfaceState,
	entity: Entity,
	asset: VideoAsset,
	body: RowBody,
	waveform: string,
): number {
	const eid = entity.id();
	const computed = store(world, Computed);
	const resolution = getResolution(world, scene);
	const fps = getFrameRate(world);
	const clipLeft = framesToPixels(computed.start[eid] ?? 0, resolution);
	const clipWidth = framesToPixels(computed.end[eid] ?? 0, resolution) - clipLeft;

	if (asset.sampleRate && body.height >= MIN_HEIGHT_WITH_WAVEFORM) {
		const band = Math.round(body.height * WAVEFORM_SHARE);
		renderWaveform(world, scene, surface, entity, { asset, color: waveform, top: body.top + body.height - band, height: band, centred: false });
	}

	const tile = tileFor(body.height, asset.width / asset.height);
	const width = Math.min(Math.round((body.height * tile.width) / tile.height), clipWidth * MOST_PICTURE_SHARE);
	const [viewportLeft] = getViewport(world, scene, surface.layout.width);
	if (width < 4 || clipLeft + width < viewportLeft) return 0;

	const first = getSourceWindow(entity).in;
	requestFrames({ clip: eid, asset, fps, firstFrame: first, lastFrame: first, width: tile.width, height: tile.height, interval: fps });
	const frame = pickFrame(eid, asset.id, first, fps);
	if (!frame) return 0;
	drawCover(surface.ctx!, frame.canvas, clipLeft, body.top, width, body.height);
	return width;
}

function tileFor(stripHeight: number, aspect: number, widest = WIDEST_TILE): { width: number; height: number } {
	const { height } = TILE_STEPS.find((step) => stripHeight <= step.upTo)!;
	const ratio = Math.min(widest, Math.max(NARROWEST_TILE, aspect > 0 ? aspect : WIDEST_TILE));

	return { width: Math.round(height * ratio), height };
}

/** A picture decoded for one tile size still fills another: it is cropped around its middle, never stretched. */
function drawCover(
	ctx: CanvasRenderingContext2D,
	image: OffscreenCanvas | HTMLCanvasElement,
	x: number,
	y: number,
	width: number,
	height: number,
): void {
	const source = image.width / image.height;
	const target = width / height;

	if (source > target) {
		const cropped = image.height * target;
		ctx.drawImage(image, (image.width - cropped) / 2, 0, cropped, image.height, x, y, width, height);
	} else {
		const cropped = image.width / target;
		ctx.drawImage(image, 0, (image.height - cropped) / 2, image.width, cropped, x, y, width, height);
	}
}

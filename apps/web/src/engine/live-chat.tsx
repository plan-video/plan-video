/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Animation, ImagePaint, Rect } from '@plan.video/reconciler';
import { getNextName, Library } from '@plan.video/runtime';

import { chatFile, lookInfo, renderChat, type ChatLine, type ChatSettings } from '@/lib/chat-art';
import { t } from '@/lib/i18n';

import { importFiles } from './asset-actions';
import { getDocumentEditor } from './editor';
import { stackColumn, type KillfeedAnimation } from './killfeed';
import { CHAT_FOLDER, killfeedUnit } from './killfeed-picture';
import { insertTarget } from './new-scene';

import type { Entity, World } from 'koota';

/** How many times its size in the app a message is placed at, in a 1080-wide frame. */
const CHAT_SIZE = 3;
/** Of the frame, at most: comments are wider in their apps than a phone's frame. */
const MOST_WIDTH = 0.92;
const MOST_HEIGHT = 0.8;
/** Drawn this many times larger than placed, so it scales up and stays sharp. */
const DETAIL = 2;
const MOST_PIXELS = 4096;
const CHAT_SECONDS = 5;
const SPACING = 1;
const GAP = 8;
const MARGIN = 40;
/** How far down the frame a message comes in when it isn't dropped somewhere. */
const DROP_LINE = 0.62;

export type ChatDrag = { lines: ChatLine[]; settings: ChatSettings; animation: KillfeedAnimation };

/** Bubbles and bare lines go on one by one; a chat box and comments are one picture. */
export function comesInOneByOne(settings: ChatSettings): boolean {
	const look = lookInfo(settings.look);
	return look.kind === 'chat' && settings.look !== 'discord' && settings.background !== 'box';
}

type Box = { left: number; right: number; top: number; bottom: number };

/** At the playhead, in one undo step; one by one, they come in a second apart, one under the other. */
export async function insertChat(world: World, { lines, settings, animation }: ChatDrag, options: { parent?: Entity; center?: { x: number; y: number } } = {}): Promise<Entity[]> {
	const target = insertTarget(world, options.parent);
	const library = world.get(Library);
	if (!library || !lines.length) return [];

	const { width: sceneWidth, height: sceneHeight } = target.size;
	const unit = killfeedUnit(sceneWidth, sceneHeight);

	const groups = comesInOneByOne(settings) ? lines.map((line) => [line]) : [lines];
	const natural = await Promise.all(groups.map((group) => renderChat(group, settings, 1)));
	const size = Math.min(
		CHAT_SIZE * unit,
		...natural.map((picture) => (sceneWidth * MOST_WIDTH) / picture.width),
		(sceneHeight * MOST_HEIGHT) / natural.reduce((sum, picture) => sum + picture.height, 0),
	);
	const sizes = natural.map((picture) => ({ width: Math.round(picture.width * size), height: Math.round(picture.height * size) }));
	const assets = [];
	// One at a time: two of the same name share a file name.
	for (const [index, group] of groups.entries()) {
		const { width, height } = natural[index]!;
		const { canvas } = await renderChat(group, settings, Math.min(size * DETAIL, MOST_PIXELS / Math.max(width, height)));
		const blob = await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob((png) => (png ? resolve(png) : reject(new Error(t('Could not draw the chat message')))), 'image/png');
		});
		const [asset] = await importFiles(library, [new File([blob], chatFile(settings.look), { type: 'image/png' })], CHAT_FOLDER);
		if (!asset) return [];
		assets.push(asset);
	}
	const parent = target.scene();
	if (!parent) return [];

	const widest = Math.max(...sizes.map(({ width }) => width));
	const column = sizes.reduce((sum, { height }) => sum + height, 0) + GAP * unit * (sizes.length - 1);
	const stackName = lookInfo(settings.look).name;
	const first = target.start;

	const editor = getDocumentEditor(world);
	const placed: { box: Box; start: number; end: number }[] = [];
	const entities: Entity[] = [];

	for (const [index, { width, height }] of sizes.entries()) {
		const start = first + index * SPACING;
		const end = start + CHAT_SECONDS;

		// Messages put in just now aren't on the scene's clock yet, so the ones still up join the column by hand.
		let stack: Box | null = options.center ? null : stackColumn(world, parent, start, stackName);
		for (const entry of placed) {
			if (start < entry.start || start >= entry.end) continue;
			stack = stack ? union(stack, entry.box) : entry.box;
		}

		let x: number;
		let y: number;
		if (stack) {
			x = stack.left;
			y = stack.bottom + GAP * unit;
		} else if (options.center) {
			x = options.center.x - widest / 2;
			y = options.center.y - height / 2;
		} else {
			x = (sceneWidth - widest) / 2;
			y = Math.min(sceneHeight * DROP_LINE, sceneHeight - MARGIN * unit - column);
		}
		x = Math.round(Math.max(0, Math.min(x, sceneWidth - width)));
		y = Math.round(Math.max(0, Math.min(y, sceneHeight - MARGIN * unit - height)));

		const name = getNextName(world, stackName);
		const src = assets[index]!.path;
		const [entity] = editor.insertElement(parent, () => (
			<Rect name={name} keepAspectRatio x={x} y={y} width={width} height={height} start={round(start)} end={round(end)}>
				<ImagePaint src={src} objectFit="fill" />
				{animation === 'slide' && <Animation type="slideUp" duration={0.25} />}
				{animation === 'fade' && <Animation type="fade" duration={0.25} />}
				{animation !== 'none' && <Animation type="fade" phase="out" duration={0.3} />}
			</Rect>
		));
		if (!entity) break;
		entities.push(entity);
		placed.push({ box: { left: x, right: x + width, top: y, bottom: y + height }, start, end });
	}

	if (entities.length) editor.select(entities);
	return entities;
}

const union = (a: Box, b: Box): Box => ({
	left: Math.min(a.left, b.left),
	right: Math.max(a.right, b.right),
	top: Math.min(a.top, b.top),
	bottom: Math.max(a.bottom, b.bottom),
});

const round = (value: number) => Math.round(value * 1000) / 1000;

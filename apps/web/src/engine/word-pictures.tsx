/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Pictures up while words are said. A picture is an ordinary layer: it goes with the words it starts on.

import { Sequence } from '@plan.video/reconciler';
import {
	AssetId, Caption, ChildOf, Computed, FrameRate, Geometry, Library, Name, Position, findGeometryAssetSource, getEntityChildren, getParentEntity, getSceneAncestor,
	getTimelineOrigin, isGroup, isSequence, isShape, resolveCaptionDecoder, secondsToFrames, store,
} from '@plan.video/runtime';

import { listWords, mergeRanges, type ListedWord } from '@/lib/caption-edit';

import { getDocumentEditor } from './editor';
import { getEditHistory, setWordPictureKeeper } from './history';
import { assetSize, insertAsset } from './insert-asset';
import { isKillfeedPicture } from './killfeed-picture';
import { captionWordSelection, setCaptionWordSelection } from './timeline/caption-word-selection';
import { editTime } from './timing';

import type { Asset, Transcript } from '@plan.video/assets';
import type { Entity, World } from 'koota';

/** `start` and `end` in frames of the scene. */
export type WordPicture = { entity: Entity; asset: Asset; start: number; end: number };
/** Positions of the first and last word it's up for. */
export type WordSpan = { first: number; last: number };

/** A word can be over in a tenth of a second, too short to see a picture in. */
const LEAST_SECONDS = 0.5;
/** Captions gone for less than this only blink, and a picture stays up through it. */
const BLINK_SECONDS = 0.25;
/** As most caption styles stay after a line's last word. */
const LINGER_SECONDS = 0.3;
/** Of the frame's shorter side. */
const PICTURE_SIZE = 0.45;
/** Of the frame's height, between the picture and the captions. */
const GAP = 0.02;

export const isPictureAsset = (asset: Asset) => (asset.type === 'IMAGE' || asset.type === 'SEQUENCE') && !isKillfeedPicture(asset);

const fpsOf = (world: World) => world.get(FrameRate)?.value ?? 30;

export function pictureOf(world: World, entity: Entity): Asset | null {
	if (!entity.isAlive() || !isShape(entity)) return null;
	const id = findGeometryAssetSource(world, entity)?.get(AssetId)?.value;
	const asset = id ? world.get(Library)?.get(id) : undefined;
	return asset && isPictureAsset(asset) ? asset : null;
}

export function scenePictures(world: World, caption: Entity): WordPicture[] {
	const scene = caption.isAlive() ? getSceneAncestor(caption) : null;
	if (!scene) return [];
	const computed = store(world, Computed);
	const pictures: WordPicture[] = [];
	for (const entity of world.query(Geometry)) {
		if (getSceneAncestor(entity) !== scene) continue;
		const asset = pictureOf(world, entity);
		if (asset) pictures.push({ entity, asset, start: computed.start[entity.id()] ?? 0, end: computed.end[entity.id()] ?? 0 });
	}
	return pictures.sort((a, b) => a.start - b.start);
}

export const samePictures = (a: WordPicture[], b: WordPicture[]) =>
	a.length === b.length && a.every((picture, index) => {
		const other = b[index]!;
		return picture.entity === other.entity && picture.asset === other.asset && picture.start === other.start && picture.end === other.end;
	});

export const captionOrigin = (world: World, caption: Entity) => store(world, Computed).origin[caption.id()] ?? 0;

const near = (a: number, b: number) => Math.abs(a - b) <= 1;

/** The words a picture starts with and covers whole, or null when it starts on none. */
export function spanOf(picture: Pick<WordPicture, 'start' | 'end'>, words: readonly ListedWord[], origin: number, fps: number): WordSpan | null {
	const frame = (time: number) => origin + secondsToFrames(time, fps);
	let first = -1;
	for (const word of words) {
		const off = Math.abs(frame(word.start) - picture.start);
		if (off <= 1 && (first < 0 || off < Math.abs(frame(words[first]!.start) - picture.start))) first = word.position;
	}
	if (first < 0) return null;
	let last = first;
	// One kept up past its words so it can be seen covers more than it is for.
	const stretched = near(picture.end - picture.start, secondsToFrames(LEAST_SECONDS, fps)) && !words.some((word) => word.position >= first && near(frame(word.end), picture.end));
	while (!stretched && last + 1 < words.length && frame(words[last + 1]!.end) <= picture.end + 1) last++;
	return { first, last };
}

/** Up until the next word or until the captions leave, at the frame `gone`, so the two never leave apart. */
function timesOf(words: readonly ListedWord[], span: WordSpan, origin: number, fps: number, gone: number): { start: number; end: number } {
	const frame = (time: number) => origin + secondsToFrames(time, fps);
	const start = frame(words[span.first]!.start);
	const next = words[span.last + 1];
	const wanted = Math.max(next ? frame(next.start) : gone, start + secondsToFrames(LEAST_SECONDS, fps));
	return { start, end: Math.max(frame(words[span.last]!.end), Math.min(gone, wanted)) };
}

function editTimes(world: World, entity: Entity, { start, end }: { start: number; end: number }): void {
	const parent = getTimelineOrigin(entity);
	editTime(world, entity, 'end', end - parent);
	editTime(world, entity, 'start', start - parent);
}

function inOneStep<T>(world: World, edit: () => T): T {
	const history = getEditHistory(world);
	history.beginGesture();
	try {
		return edit();
	} finally {
		history.endGesture();
	}
}

/** Splits a span where the captions leave the screen between two of its words. `shown` is when they're on it, in the words' seconds. */
export function partsOf(words: readonly ListedWord[], span: WordSpan, shown: ReadonlyArray<readonly [number, number]>): WordSpan[] {
	const up = mergeRanges(shown);
	const parts: WordSpan[] = [{ first: span.first, last: span.first }];
	for (let position = span.first + 1; position <= span.last; position++) {
		const from = words[position - 1]!.end;
		const to = words[position]!.start;
		const gone = up.reduce((left, [start, end]) => left - Math.max(0, Math.min(end, to) - Math.max(start, from)), to - from);
		if (up.length > 0 && gone > BLINK_SECONDS) parts.push({ first: position, last: position });
		else parts.at(-1)!.last = position;
	}
	return parts;
}

/** Splits a span at words, so a moving picture `seconds` long starts over before it runs out. `end` is when the span leaves, in the words' seconds. */
export function replaysOf(words: readonly ListedWord[], span: WordSpan, end: number, seconds: number): WordSpan[] {
	const plays: WordSpan[] = [{ first: span.first, last: span.first }];
	for (let position = span.first + 1; position <= span.last; position++) {
		const play = plays.at(-1)!;
		const until = position < span.last ? words[position + 1]!.start : end;
		if (until - words[play.first]!.start > seconds) plays.push({ first: position, last: position });
		else play.last = position;
	}
	return plays;
}

/** A picture and its other parts, first to last: it's in several when the captions leave the screen in between, or a moving one starts over. */
export function piecesOf(world: World, picture: Entity): Entity[] {
	const asset = pictureOf(world, picture);
	const parent = asset && getParentEntity(picture);
	if (!parent || !isSequence(parent)) return [picture];
	const { start } = store(world, Computed);
	return [...world.query(Geometry, ChildOf(parent))]
		.filter((entity) => pictureOf(world, entity) === asset)
		.sort((a, b) => (start[a.id()] ?? 0) - (start[b.id()] ?? 0));
}

function removeLayers(world: World, pictures: readonly Entity[]): void {
	const doomed = new Set(pictures);
	const emptied = new Set(pictures.flatMap((picture) => {
		const parent = getParentEntity(picture);
		return parent && isSequence(parent) && getEntityChildren(world, parent).every((child) => doomed.has(child)) ? [parent] : [];
	}));
	getDocumentEditor(world).remove([...doomed, ...emptied]);
}

export function removePictures(world: World, pictures: readonly Entity[]): void {
	inOneStep(world, () => removeLayers(world, pictures));
}

/** Words by position, as stretches with none left out in between. */
export function wordRuns(positions: Iterable<number>): WordSpan[] {
	const runs: WordSpan[] = [];
	for (const position of [...positions].sort((a, b) => a - b)) {
		const run = runs.at(-1);
		if (run && position <= run.last + 1) run.last = position;
		else runs.push({ first: position, last: position });
	}
	return runs;
}

/** Takes the pictures on these words off them; one that is on other words too stays up with those. */
function makeWay(world: World, caption: Entity, words: readonly ListedWord[], pictures: ReadonlyArray<WordPicture & WordSpan>, spans: readonly WordSpan[]): void {
	const gone: Entity[] = [];
	for (const { entity, first, last } of pictures) {
		const all = Array.from({ length: last - first + 1 }, (_, index) => first + index);
		const kept = all.filter((position) => !spans.some((span) => position >= span.first && position <= span.last));
		if (kept.length === 0) gone.push(entity);
		else if (kept.length < all.length) spread(world, caption, words, entity, wordRuns(kept));
	}
	if (gone.length > 0) removeLayers(world, gone);
}

export function takePicturesOffWords(world: World, caption: Entity, words: readonly ListedWord[], spans: readonly WordSpan[]): void {
	inOneStep(world, () => makeWay(world, caption, words, picturesOnWords(world, caption, words), spans));
}

function picturesOnWords(world: World, caption: Entity, words: readonly ListedWord[]): Array<WordPicture & WordSpan> {
	const origin = captionOrigin(world, caption);
	return scenePictures(world, caption).flatMap((picture) => {
		const on = spanOf(picture, words, origin, fpsOf(world));
		return on ? [{ ...picture, ...on }] : [];
	});
}

/** Has a picture up with these words and gone while the captions are, all on one row of the timeline. */
function spread(world: World, caption: Entity, words: readonly ListedWord[], picture: Entity, spans: readonly WordSpan[], asset = pictureOf(world, picture)): void {
	const fps = fpsOf(world);
	const origin = captionOrigin(world, caption);
	const shown = mergeRanges(resolveCaptionDecoder(world, caption)?.shownSpans(world, caption) ?? []);
	const clipEnd = store(world, Computed).end[caption.id()] ?? Infinity;
	const timed = (part: WordSpan) => {
		const said = words[part.last]!.end;
		const until = shown.find(([from, to]) => from <= said && to >= said)?.[1] ?? said + LINGER_SECONDS;
		return timesOf(words, part, origin, fps, Math.min(clipEnd, origin + secondsToFrames(until, fps)));
	};
	const times = spans.flatMap((span) => partsOf(words, span, shown)).flatMap((part) => {
		if (asset?.type !== 'SEQUENCE') return [timed(part)];
		return replaysOf(words, part, (timed(part).end - origin) / fps, asset.duration).map(timed);
	});
	editTimes(world, picture, times[0]!);
	if (times.length === 1) return;

	const editor = getDocumentEditor(world);
	// Last first: each copy lands right after the original.
	const copies = times.slice(1).reverse().flatMap((time) => {
		const copy = editor.duplicateInPlace(picture)[0]?.copy;
		if (copy) editTimes(world, copy, time);
		return copy ? [copy] : [];
	});
	const parent = getParentEntity(picture);
	if (parent && !isGroup(parent)) editor.wrap([picture, ...copies], () => <Sequence name={picture.get(Name)?.value} />);
}

const allThere = (words: readonly ListedWord[], spans: readonly WordSpan[]) => spans.length > 0 && spans.every((span) => words[span.first] && words[span.last]);

/** Has a picture come up with these words and leave after them. `others` are parts of it that make way. */
export function showPictureWith(world: World, caption: Entity, words: readonly ListedWord[], picture: Entity, wanted: WordSpan | readonly WordSpan[], others: readonly Entity[] = []): void {
	const spans = [wanted].flat();
	if (!picture.isAlive() || !allThere(words, spans)) return;
	inOneStep(world, () => {
		removeLayers(world, others.filter((other) => other !== picture));
		spread(world, caption, words, picture, spans);
	});
}

/** The middle of the picture before it, so moving one moves where the next go; over the captions at first. */
function placeFor(world: World, caption: Entity, start: number, size: { width: number; height: number }, others: readonly WordPicture[]): { x: number; y: number } {
	const scene = getSceneAncestor(caption)!;
	const computed = store(world, Computed);
	const frame = { width: computed.width[scene.id()] || 1080, height: computed.height[scene.id()] || 1920 };
	const like = others.findLast((picture) => picture.start < start) ?? others[0];
	const at = like?.entity.get(Position);
	if (like && at) {
		return { x: at.x + ((computed.width[like.entity.id()] ?? 0) - size.width) / 2, y: at.y + ((computed.height[like.entity.id()] ?? 0) - size.height) / 2 };
	}
	const gap = frame.height * GAP;
	const top = caption.get(Position)?.y ?? frame.height / 2;
	const above = top - gap - size.height;
	const below = top + (computed.height[caption.id()] ?? 0) + gap;
	const y = above >= gap ? above : Math.min(below, frame.height - size.height - gap);
	return { x: (frame.width - size.width) / 2, y: Math.max(0, y) };
}

/** `share` is its longer side, of the frame's shorter one. Words inside a picture's get this one in its place, for as long as that one was up; given as a list, only the words asked for change. */
export function putPictureOnWords(world: World, caption: Entity, words: readonly ListedWord[], wanted: WordSpan | readonly WordSpan[], asset: Asset, share = PICTURE_SIZE): Entity | null {
	const scene = caption.isAlive() ? getSceneAncestor(caption) : null;
	const asked = [wanted].flat();
	if (!scene || !isPictureAsset(asset) || !allThere(words, asked)) return null;
	const own = assetSize(world, scene, asset);
	if (!own) return null;

	const fps = fpsOf(world);
	const origin = captionOrigin(world, caption);
	const computed = store(world, Computed);
	const side = Math.min(computed.width[scene.id()] || 1080, computed.height[scene.id()] || 1920) * share;
	const editor = getDocumentEditor(world);
	const others = picturesOnWords(world, caption, words);
	const over = Array.isArray(wanted) ? undefined : others.find((picture) => picture.first <= asked[0]!.first && picture.last >= asked[0]!.last);
	const spans = over ? [over] : asked;
	const start = origin + secondsToFrames(words[spans[0]!.first]!.start, fps);
	// Two at once would sit on top of each other.
	const replaced = others.filter((picture) => spans.some((span) => picture.first <= span.last && picture.last >= span.first));
	const old = replaced[0]?.entity;
	const oldSide = old ? Math.max(computed.width[old.id()] ?? 0, computed.height[old.id()] ?? 0) : 0;
	const scale = (oldSide || side) / Math.max(own.width, own.height);
	const size = { width: own.width * scale, height: own.height * scale };
	const picked = captionWordSelection();

	return inOneStep(world, () => {
		const place = placeFor(world, caption, start, size, old ? [replaced[0]!] : others);
		const added = insertAsset(world, asset, { parent: scene, start: start / fps, ...size, x: place.x, y: place.y });
		if (!added) return null;
		makeWay(world, caption, words, replaced, spans);
		// The new layer doesn't know its file until it has loaded.
		spread(world, caption, words, added, spans, asset);
		// Adding a layer selects it; the words stay picked, for the next thing done to them.
		if (picked) {
			editor.clearSelection();
			setCaptionWordSelection(picked.entity, [...picked.indices]);
		}
		return added;
	});
}

/** Where each word is after an edit, or -1 for one that's gone or was rewritten. */
export function matchWords(before: readonly ListedWord[], after: readonly ListedWord[]): (position: number) => number {
	if (before.length === after.length) return (position) => position;
	const most = Math.min(before.length, after.length);
	let head = 0;
	while (head < most && before[head]!.text === after[head]!.text && before[head]!.start === after[head]!.start) head++;
	let tail = 0;
	while (tail < most - head && before[before.length - 1 - tail]!.text === after[after.length - 1 - tail]!.text) tail++;
	return (position) => (position < head ? position : position >= before.length - tail ? position + after.length - before.length : -1);
}

/** When words move in time, the pictures that go with them move along, in the same undo step. */
export function keepPicturesWithWords(world: World, assetId: string, before: Transcript, after: Transcript): void {
	const from = listWords(before);
	const to = listWords(after);
	const matched = matchWords(from, to);
	const fps = fpsOf(world);
	const done = new Set<Entity>();
	for (const caption of [...world.query(Caption)]) {
		if (caption.get(AssetId)?.value !== assetId) continue;
		const origin = captionOrigin(world, caption);
		const frame = (time: number) => origin + secondsToFrames(time, fps);
		const clipEnd = store(world, Computed).end[caption.id()] ?? Infinity;
		for (const picture of scenePictures(world, caption)) {
			const span = done.has(picture.entity) ? null : spanOf(picture, from, origin, fps);
			if (!span) continue;
			done.add(picture.entity);
			const first = matched(span.first);
			const last = matched(span.last);
			if (first < 0) continue;
			const start = frame(to[first]!.start);
			const said = frame(from[span.last]!.end);
			const next = from[span.last + 1];
			const cutShort = !!next && near(picture.end, frame(next.start));
			const leastLong = near(picture.end - picture.start, secondsToFrames(LEAST_SECONDS, fps));
			let end = picture.end + start - picture.start;
			if (last >= first && picture.end >= said - 1 && (!next || leastLong || picture.end <= frame(next.start) + 1)) {
				const { end: over, hold } = to[last]!;
				// The next word, or the shortest time a picture is up for, hid how long the captions stay.
				const linger = secondsToFrames(hold ?? caption.get(Caption)?.linger ?? LINGER_SECONDS, fps);
				const stay = hold !== from[span.last]!.hold ? linger : cutShort || leastLong ? Math.max(linger, picture.end - said) : picture.end - said;
				end = timesOf(to, { first, last }, origin, fps, Math.min(Math.max(clipEnd, frame(over)), frame(over) + stay)).end;
			}
			// Not to the frame: a rounding apart is where it already was.
			if (near(start, picture.start) && near(end, picture.end) && frame(from[span.first]!.start) === start) continue;
			editTimes(world, picture.entity, { start, end });
		}
	}
}

setWordPictureKeeper(keepPicturesWithWords);

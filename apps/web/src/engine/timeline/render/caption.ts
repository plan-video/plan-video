/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { AssetId, ClipDragOrigin, Computed, Library, Selected, getSceneAncestor, resolveCaptionDecoder, secondsToFrames, setPlayhead, store } from '@plan.video/runtime';

import { getDocumentEditor } from '../../editor';
import { getEditHistory } from '../../history';
import { applyClipDrag } from '../drag';
import { editCaptionWord } from '@/lib/caption-canvas-edit';
import { dragWordTimes, mergeRanges, type WordTime } from '@/lib/caption-edit';
import { saveCaptionTranscript } from '@/lib/caption-transcript';
import { addCaptionWord, captionWordSelection, isSoleCaptionWord, setCaptionWordSelection, clearCaptionWordSelection } from '../caption-word-selection';
import { CLIP_CORNER_RADIUS, CLIP_FONT, CLIP_LABEL_X, TRIM_HANDLE_WIDTH } from '../config';
import { truncateText } from '../text';
import { framesToPixels, getFrameRate, pixelsToFrames } from '../view';

import type { Transcript, TranscriptWord, WordGroup } from '@plan.video/assets';
import type { Entity, World } from 'koota';
import type { ClipStyle } from '../style';
import { getRowBody } from '../layout';

import type { RowCursor } from '../layout';
import type { TimelineSurfaceState } from '../surface';

const HOLD_HANDLE_WIDTH = 10;

type WordGesture = {
	entity: Entity;
	index: number;
	mode: 'in' | 'out' | 'move' | 'hold';
	/** By place in the timeline's numbering. */
	moving: number[];
	/** Every word's time when the gesture began; each frame is worked out from these, so pushed words spring back. */
	origin: WordTime[];
	/** For `hold`: how long the words stayed up after the word when the gesture began. */
	originHold: number;
	before: Transcript;
	dirty: boolean;
};

let gesture: WordGesture | null = null;

// Returns false when the transcript has no words yet, so the caller can draw the pending bar.
export function renderCaptionWords(
	world: World,
	surface: TimelineSurfaceState,
	entity: Entity,
	row: RowCursor,
	style: ClipStyle,
	resolution: number,
): boolean {
	const ctx = surface.ctx;
	const pointer = surface.pointer;
	if (!ctx || !pointer) return false;

	const decoder = resolveCaptionDecoder(world, entity);
	const groups = decoder?.groups;
	const words = groups?.flat() ?? [];
	if (!decoder || !groups || words.length === 0) return false;

	// Before the origin is read, so the words are drawn where the drag put them.
	if (entity.has(ClipDragOrigin)) applyClipDrag(world, surface, entity, resolution);

	const computed = store(world, Computed);
	const fps = getFrameRate(world);
	const origin = computed.origin[entity.id()] ?? 0;
	const clipStart = computed.start[entity.id()] ?? 0;
	const clipEnd = computed.end[entity.id()] ?? 0;
	const editor = getDocumentEditor(world);
	const box = getRowBody(row);
	const hits: number[] = [];

	// Words stay up a little after they are said; the faint band is all the time the caption is on screen.
	// Clicking it picks every word, so a drag then moves them all; its end drags to change how long they stay.
	ctx.save();
	ctx.globalAlpha = 0.35;
	ctx.fillStyle = style.background;
	for (const [band, [start, shownEnd]] of mergeRanges(decoder.shownSpans(world, entity)).entries()) {
		const owner = words.findLastIndex((word) => word.start < shownEnd);
		const ownerWord = words[owner];
		let end = shownEnd;
		if (ownerWord && gesture?.mode === 'hold' && gesture.entity === entity && gesture.index === owner) end = ownerWord.end + (ownerWord.hold ?? 0);

		const from = Math.max(origin + secondsToFrames(start, fps), clipStart);
		const to = Math.min(origin + secondsToFrames(end, fps), clipEnd);
		if (to <= from) continue;
		const left = framesToPixels(from, resolution);
		const width = framesToPixels(to, resolution) - left - 1;
		if (width < 2) continue;
		const region = pointer.region(left, 0, width, row.height, `band-${band}`);
		// Straddles the end, so it can still be grabbed when the words leave the moment their last is said.
		const holdEnd = ownerWord ? pointer.region(left + width - HOLD_HANDLE_WIDTH / 2, 0, HOLD_HANDLE_WIDTH, row.height, `band-${band}-end`) : null;
		if (holdEnd?.hovering || holdEnd?.dragging) surface.cursor = 'trim-left';
		if (!surface.marquee) {
			if (region.clicked && !pointer.shiftPressed) {
				editor.clearSelection();
				setCaptionWordSelection(entity, words.map((_, index) => index));
			}
			if (holdEnd?.dragging && ownerWord) {
				beginGesture(entity, owner, 'hold', groups, Math.max(0, shownEnd - ownerWord.end));
				applyGesture(surface, words, resolution, fps);
			}
		}
		ctx.beginPath();
		ctx.roundRect(left, box.top, width, box.height, CLIP_CORNER_RADIUS);
		ctx.fill();
	}
	ctx.restore();

	for (let index = 0; index < words.length; index++) {
		const word = words[index]!;
		// A split or trimmed captions clip still holds every word; it only plays those inside it.
		const from = Math.max(origin + secondsToFrames(word.start, fps), clipStart);
		const to = Math.min(origin + secondsToFrames(word.end, fps), clipEnd);
		if (to <= from) continue;

		const left = framesToPixels(from, resolution);
		const right = framesToPixels(to, resolution);
		const width = right - left - 1;
		if (width < 2) continue;

		const body = pointer.region(left, 0, width, row.height, `word-${index}`);
		if (body.intersectsMarquee) hits.push(index);

		const handle = Math.min(Math.max(width / 3, 3), width / 2, TRIM_HANDLE_WIDTH);
		const trimIn = width > handle * 2
			? pointer.region(left, 0, handle, row.height, `word-${index}-in`)
			: null;
		const trimOut = width > handle * 2
			? pointer.region(left + width - handle, 0, handle, row.height, `word-${index}-out`)
			: null;

		if (trimIn?.hovering || trimIn?.dragging) surface.cursor = 'trim-right';
		else if (trimOut?.hovering || trimOut?.dragging) surface.cursor = 'trim-left';

		if (!surface.marquee) {
			// A word already picked keeps the others until the press turns out to be a click, so the pick can be dragged together.
			const picked = isPicked(entity, index);
			const pick = () => {
				editor.clearSelection();
				if (setCaptionWordSelection(entity, [index])) showWord(world, entity, origin, word.start, fps);
			};
			if (body.pressed || trimIn?.pressed || trimOut?.pressed) {
				if (pointer.shiftPressed) {
					addCaptionWord(entity, index);
					if (entity.has(Selected)) editor.deselect(entity);
				} else if (!picked || entity.has(Selected)) {
					pick();
				}
			}
			if (!pointer.shiftPressed && picked && !isSoleCaptionWord(entity, index) && (body.clicked || trimIn?.clicked || trimOut?.clicked)) pick();

			if (!pointer.shiftPressed && (body.doubleClicked || trimIn?.doubleClicked || trimOut?.doubleClicked)) {
				void editCaptionWord(world, entity, index);
			}

			// A word's middle moves it (with the rest of the pick) in time; its edges retime it.
			const mode = trimIn?.dragging ? 'in' : trimOut?.dragging ? 'out' : body.dragging ? 'move' : null;
			if (mode) {
				beginGesture(entity, index, mode, groups);
				applyGesture(surface, words, resolution, fps);
			}
		}

		ctx.save();
		ctx.beginPath();
		ctx.roundRect(left, box.top, width, box.height, CLIP_CORNER_RADIUS);
		ctx.fillStyle = style.background;
		ctx.fill();
		ctx.clip();

		ctx.fontStretch = 'ultra-condensed';
		ctx.font = CLIP_FONT;
		ctx.textAlign = 'left';
		ctx.textBaseline = 'middle';
		ctx.fillStyle = style.foreground;
		const text = truncateText(ctx, word.text, width - CLIP_LABEL_X * 2, CLIP_FONT);
		if (text) ctx.fillText(text, left + CLIP_LABEL_X, Math.round(row.height / 2));

		// Clipped to the word, so half of each stroke shows: a hairline at rest, two pixels when picked.
		const picked = captionWordSelection();
		const selected = picked?.entity === entity && picked.indices.has(index);
		ctx.strokeStyle = selected ? surface.colors.border.ring : style.border ?? surface.colors.border.darker;
		ctx.lineWidth = selected ? 4 : 2;
		ctx.stroke();
		ctx.restore();
	}

	if (surface.marquee) {
		if (hits.length > 0) {
			setCaptionWordSelection(entity, hits);
			if (entity.has(Selected)) editor.deselect(entity);
		} else if (captionWordSelection()?.entity === entity) {
			clearCaptionWordSelection();
		}
		if (hits.length === 0 && entity.has(Selected)) editor.deselect(entity);
	}

	return true;
}

export function settleCaptionWordEdits(world: World): void {
	const pending = gesture;
	if (!pending) return;
	gesture = null;
	if (!pending.dirty || !pending.entity.isAlive()) return;

	const groups = resolveCaptionDecoder(world, pending.entity)?.groups;
	const assetId = pending.entity.get(AssetId)?.value;
	const library = world.get(Library);
	if (!groups || !assetId || !library) return;

	const asset = library.get(assetId);
	if (!asset) return;

	const after = transcriptFromGroups(groups);
	getEditHistory(world).recordTranscript(asset.id, pending.before, after);
	void saveCaptionTranscript(world, library, asset, after, 'timeline');
}

function showWord(world: World, entity: Entity, origin: number, start: number, fps: number): void {
	const scene = getSceneAncestor(entity);
	if (scene) setPlayhead(world, scene, origin + start * fps);
}

function isPicked(entity: Entity, index: number): boolean {
	const picked = captionWordSelection();
	return picked?.entity === entity && picked.indices.has(index);
}

function beginGesture(entity: Entity, index: number, mode: WordGesture['mode'], groups: WordGroup[], originHold = 0): void {
	if (gesture && gesture.entity === entity && gesture.index === index && gesture.mode === mode) return;

	const words = groups.flat();
	if (!words[index]) return;

	const picked = captionWordSelection();
	const moving = mode === 'move' && picked?.entity === entity && picked.indices.has(index) ? [...picked.indices] : [index];
	const origin = words.map(({ start, end }) => ({ start, end }));
	gesture = { entity, index, mode, moving, origin, originHold, before: transcriptFromGroups(groups), dirty: false };
}

function applyGesture(
	surface: TimelineSurfaceState,
	words: TranscriptWord[],
	resolution: number,
	fps: number,
): void {
	if (!gesture) return;

	const position = surface.pointer?.position;
	const deltaPx = position && position.state !== 'idle' ? position.deltaX : 0;

	if (gesture.mode === 'hold') {
		const word = words[gesture.index];
		const hold = Math.round(Math.max(0, gesture.originHold + pixelsToFrames(deltaPx, resolution) / fps) * 100) / 100;
		if (!word || word.hold === hold) return;
		word.hold = hold;
		gesture.dirty = true;
		return;
	}

	const times = dragWordTimes(gesture.origin, gesture.moving, gesture.mode, pixelsToFrames(deltaPx, resolution) / fps);

	times.forEach(({ start, end }, at) => {
		const word = words[at];
		if (!word || (word.start === start && word.end === end)) return;
		word.start = start;
		word.end = end;
		gesture!.dirty = true;
	});
}

function transcriptFromGroups(groups: WordGroup[]) {
	return groups
		.filter((group) => group.length > 0)
		.map((group) => ({
			text: group.map((word) => word.text).join(' '),
			words: group.map((word) => ({ ...word })),
		}));
}

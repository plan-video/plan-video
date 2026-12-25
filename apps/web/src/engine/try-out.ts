/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Shows an edit on the live video without making it: the file, the undo history, the selection
 * and the timeline's rows never hear of it, and any real edit or save takes it back first.
 */

import { Computed, FrameRate, Playback, Silent, Source, getEntityChildren, holdConstraints, setPlayhead, stopPlayback, store, togglePlayback } from '@plan.video/runtime';
import { authoredElement, renderAuthored } from '@plan.video/reconciler';

import { sceneOf } from './clip-sound';
import { getDocumentEditor } from './editor';
import { TriedOut } from './traits';

import type { AuthoredTree } from '@plan.video/reconciler';
import type { PropValue } from '@plan.video/jsx';
import type { Entity, World } from 'koota';
import type { CapturedNode, EntityEdit } from './editor';

const live = new WeakMap<World, () => void>();

export const isTryingOut = (world: World): boolean => live.has(world);

/** Nothing when nothing is being tried out. */
export function endTryOut(world: World): void {
	live.get(world)?.();
}

function find(world: World, source: string): Entity | undefined {
	return [...world.query(Source)].find((entity) => entity.isAlive() && entity.get(Source)!.value === source);
}

const toAuthored = (node: CapturedNode): AuthoredTree => ({
	tag: node.tag,
	props: { ...node.props },
	...(node.text === undefined ? {} : { text: node.text }),
	children: node.children.map(toAuthored),
});

/** The file and the history know the element by its old source, so the reborn one takes it back. */
function takeSources(world: World, node: CapturedNode, entity: Entity): void {
	entity.set(Source, { value: node.source });
	const children = getEntityChildren(world, entity).filter((child) => authoredElement(child) !== undefined);
	node.children.forEach((child, index) => {
		const reborn = children[index];
		if (reborn) takeSources(world, child, reborn);
	});
}

function takeBack(world: World, edit: EntityEdit): void {
	const editor = getDocumentEditor(world);
	switch (edit.kind) {
		case 'unroll':
			return editor.unsettle(edit);
		case 'prop': {
			const entity = find(world, edit.source);
			if (entity) editor.editProperty(entity, edit.name, edit.previous as PropValue);
			return;
		}
		case 'insert': {
			const entity = find(world, edit.source);
			if (entity) editor.remove(entity);
			return;
		}
		case 'remove': {
			const parent = edit.parent === undefined ? undefined : find(world, edit.parent);
			if (!parent || !edit.node) return;
			const [reborn] = editor.insertElement(parent, () => renderAuthored(toAuthored(edit.node!)), edit.before === undefined ? undefined : find(world, edit.before));
			if (reborn) takeSources(world, edit.node, reborn);
			return;
		}
	}
}

/** `change` may only insert, remove and set props. The answer takes it back; later calls do nothing. */
export function tryOut(world: World, change: () => void, onEnd?: () => void): () => void {
	endTryOut(world);
	const editor = getDocumentEditor(world);
	const edits: EntityEdit[] = [];

	const end = () => {
		if (live.get(world) !== end) return;
		live.delete(world);
		release();
		editor.apart(() => undefined, () => holdConstraints(world, () => {
			for (const edit of edits.toReversed()) takeBack(world, edit);
		}));
		onEnd?.();
	};
	const release = editor.onBeforeEdit(end);
	live.set(world, end);

	try {
		editor.apart((edit) => {
			edits.push(edit);
			if (edit.kind === 'insert') find(world, edit.source)?.add(TriedOut);
		}, change);
	} catch (error) {
		end();
		throw error;
	}
	return end;
}

/** In the scene's frames. */
export type Span = { start: number; end: number };

const LEAD_SECONDS = 0.4;
const LONGEST_SECONDS = 3;

/**
 * Tries `change` out and plays the stretch it answers, silent and over and over, then leaves the playhead
 * where it was. A video already playing just plays on. Null when there is nothing for `change` to act on.
 */
export function playTryOut(world: World, change: () => Span | null): (() => void) | null {
	const scene = sceneOf(world);
	if (!scene?.has(Playback)) return null;

	let span: Span | null = null;
	let release = () => {};
	const end = tryOut(world, () => (span = change()), () => release());
	if (!span) {
		end();
		return null;
	}
	if (scene.get(Playback)!.playing) return end;

	const { start, end: to } = span as Span;
	const computed = store(world, Computed);
	const fps = world.get(FrameRate)?.value || 30;
	const playhead = computed.localTime[scene.id()] ?? 0;
	const lead = Math.round(LEAD_SECONDS * fps);
	const last = (computed.duration[scene.id()] ?? 0) - 1;
	const from = Math.max(0, start - lead);
	const until = Math.min(to + lead, start + LONGEST_SECONDS * fps, last);
	const silenced = !world.has(Silent);
	if (silenced) world.add(Silent);

	const play = () => {
		setPlayhead(world, scene, from);
		if (!scene.get(Playback)!.playing) togglePlayback(world, scene);
	};
	let frame = 0;
	const loop = () => {
		if (!scene.isAlive()) return end();
		if (!scene.get(Playback)?.playing || (computed.localTime[scene.id()] ?? 0) >= until) play();
		frame = requestAnimationFrame(loop);
	};
	release = () => {
		cancelAnimationFrame(frame);
		if (silenced) world.remove(Silent);
		if (!scene.isAlive()) return;
		stopPlayback(world, scene);
		setPlayhead(world, scene, playhead);
	};
	play();
	frame = requestAnimationFrame(loop);
	return end;
}

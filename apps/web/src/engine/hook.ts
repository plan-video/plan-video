/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The hook: the words over the video's first seconds, a text layer known by its name, as Clip Studio's clips carry it.

import { authoredElement, renderAuthored } from '@plan.video/reconciler';
import { Computed, FrameRate, Name, getEntityChildren, getEntityTree, getTextLook, isText, setPlayhead, store } from '@plan.video/runtime';

import { HOOK_LOOKS } from '@/lib/clip-studio';
import { t } from '@/lib/i18n';
import { HOOK_SECONDS, HOOK_SIZE, HOOK_Y, hookSoundNodes, hookText, type HookMotion, type HookSounds, type PostNode } from '@/lib/post-builder';

import { sceneOf } from './clip-sound';
import { getDocumentEditor } from './editor';
import { openScene } from './new-scene';

import type { PropValue, TextLookName, WrittenLook } from '@plan.video/jsx';
import type { Entity, World } from 'koota';
import type { Size } from './new-scene';

export type HookLook = TextLookName | WrittenLook;

export const NEW_HOOK: { look: HookLook; motion: HookMotion } = { look: 'italic', motion: 'pop' };

const LOOK_PROPS = ['fontFamily', 'fontWeight', 'fontStyle', 'letterSpacing', 'textCase', 'leading', 'color', 'box'];
const LOOK_TAGS = new Set(['stroke', 'shadow', 'solidPaint', 'linearGradientPaint', 'radialGradientPaint']);
const DROP_TRACKS = new Set(['offsetX', 'offsetY', 'blur']);
export const DROP_SOUND = 'Hook sound';

export const named = (entity: Entity, name: string) => entity.get(Name)?.value === name || entity.get(Name)?.value === t(name);

export function sceneHook(world: World): Entity | null {
	const scene = sceneOf(world);
	return (scene && getEntityTree(world, scene).find((node) => isText(node) && named(node, 'Hook'))) ?? null;
}

const dropSounds = (world: World): Entity[] => {
	const scene = sceneOf(world);
	return scene ? getEntityTree(world, scene).filter((node) => named(node, DROP_SOUND)) : [];
};

const fpsOf = (world: World) => world.get(FrameRate)?.value ?? 30;

const secondsOf = (world: World, hook: Entity) => (hook.get(Computed)?.duration ?? 0) / fpsOf(world) || HOOK_SECONDS;

const partsOf = (world: World, hook: Entity) =>
	getEntityChildren(world, hook).flatMap((entity) => {
		const element = authoredElement(entity);
		return element ? [{ entity, ...element }] : [];
	});

/** A hook where a new one goes on a video of this size, `length` seconds long. */
export function newHook(text: string, look: HookLook, { width, height }: Size, length: number): PostNode {
	const node = hookText({ text, look, motion: NEW_HOOK.motion, seconds: length > 0 ? Math.min(HOOK_SECONDS, length) : HOOK_SECONDS, size: Math.round((HOOK_SIZE * Math.min(width, height)) / 1080) });
	const box = node.props.height as number;
	const side = Math.round(width * 0.065);
	Object.assign(node.props, { x: side, y: Math.round(height * HOOK_Y - box / 2), width: Math.round(width) - side * 2 });
	return node;
}

export function addHook(world: World, text: string, look: HookLook = NEW_HOOK.look): Entity | null {
	const scene = openScene(world);
	if (!scene) return null;
	const { width = 1080, height = 1920, duration = 0 } = scene.get(Computed) ?? {};
	const node = newHook(text, look, { width, height }, duration / fpsOf(world));
	const editor = getDocumentEditor(world);
	const [hook] = editor.insertElement(scene, () => renderAuthored(node));
	if (hook) editor.select(hook);
	return hook ?? null;
}

const styleOf = (look: HookLook): PostNode => hookText({ text: '', seconds: 1, look });

// A prop taken back off reads `false`.
const same = (a: unknown, b: unknown) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

type Part = { tag: string; props: Record<string, unknown> };

const isEdge = ({ tag }: Part) => tag === 'stroke' || tag === 'shadow';

const edgesOf = (parts: Part[]) => parts.filter(isEdge).map(({ tag, props }) => `${tag} ${props.color}`.toLowerCase()).join();

/** Letter spacing and the edges' lengths in ems, then their opacity. */
const measuresOf = (props: Record<string, unknown>, parts: Part[]): number[] => {
	const em = (value: unknown) => (Number(value) || 0) / (Number(props.fontSize) || HOOK_SIZE);
	return [em(props.letterSpacing), ...parts.filter(isEdge).flatMap((part) => [em(part.props.width), em(part.props.blur), em(part.props.offsetX), em(part.props.offsetY), Number(part.props.opacity ?? 1)])];
};

/** The look of `looks` a hook has on, whatever its size. Outlines, shadows and letter spacing only settle it between looks alike in the rest. */
export function wornHookLook<T extends { look: HookLook }>(world: World, hook: Entity, looks: readonly T[]): T | null {
	const props = authoredElement(hook)?.props;
	if (!props) return null;
	const alike = looks.filter(({ look }) => {
		const { props: wanted } = styleOf(look);
		return LOOK_PROPS.every((name) => name === 'letterSpacing' || same(props[name], wanted[name]));
	});
	if (alike.length < 2) return alike[0] ?? null;
	const parts = partsOf(world, hook);
	const edges = edgesOf(parts);
	const mine = measuresOf(props, parts);
	const offBy = ({ look }: T) => {
		const { props: wanted, children } = styleOf(look);
		return measuresOf(wanted, children).reduce((sum, value, index) => sum + Math.abs(value - mine[index]!), 0);
	};
	const edged = alike.filter(({ look }) => edgesOf(styleOf(look).children) === edges).map((entry) => ({ entry, off: offBy(entry) }));
	return edged.length ? edged.reduce((best, next) => (next.off < best.off ? next : best)).entry : alike[0]!;
}

/** Changes the face, colour, outlines and box; the words, their place, time and motion stay. */
export function wearHookLook(world: World, hook: Entity, look: HookLook, looks: readonly { look: HookLook }[] = HOOK_LOOKS): void {
	const editor = getDocumentEditor(world);
	const next = getTextLook(look);
	if (!next) return;
	const props = authoredElement(hook)?.props ?? {};
	const worn = wornHookLook(world, hook, looks);
	const was = worn ? getTextLook(worn.look) : null;
	const size = Number(props.fontSize) || HOOK_SIZE;
	const node = hookText({ text: '', seconds: 1, look, size: size / (was?.size ?? next.size) });
	for (const name of [...LOOK_PROPS, 'fontSize']) {
		const value = (node.props[name] ?? false) as PropValue;
		if ((props[name] ?? false) !== value) editor.editProperty(hook, name, value);
	}
	const parts = partsOf(world, hook);
	for (const part of parts) if (LOOK_TAGS.has(part.tag)) editor.remove(part.entity);
	const anchor = parts.find((part) => !LOOK_TAGS.has(part.tag))?.entity;
	for (const child of node.children) if (LOOK_TAGS.has(child.tag)) editor.insertElement(hook, () => renderAuthored(child), anchor);
	editor.select(hook);
}

const isMotion = (part: { tag: string; props: Record<string, unknown> }) =>
	part.tag === 'animation' ? part.props.phase !== 'loop' : part.tag === 'keyframeTrack' && DROP_TRACKS.has(String(part.props.property));

export function hookMotion(world: World, hook: Entity): HookMotion | null {
	const parts = partsOf(world, hook).filter(isMotion);
	if (parts.some((part) => part.tag === 'keyframeTrack' && part.props.property === 'blur')) return 'drop';
	const type = parts.find((part) => part.tag === 'animation' && part.props.phase !== 'out')?.props.type;
	return ({ pop: 'pop', slideDown: 'slide', appearWord: 'words', fade: 'fade' } as Record<string, HookMotion>)[String(type)] ?? null;
}

export function setHookMotion(world: World, hook: Entity, motion: HookMotion): void {
	const editor = getDocumentEditor(world);
	const text = authoredElement(hook)?.text ?? '';
	const node = hookText({ text, motion, seconds: secondsOf(world, hook) });
	for (const part of partsOf(world, hook)) if (isMotion(part)) editor.remove(part.entity);
	for (const child of node.children) if (isMotion(child)) editor.insertElement(hook, () => renderAuthored(child));
	if (motion !== 'drop') removeHookSounds(world);
}

export const hasHookSounds = (world: World) => dropSounds(world).length > 0;

export function removeHookSounds(world: World): void {
	const editor = getDocumentEditor(world);
	for (const sound of dropSounds(world)) editor.remove(sound);
}

/** The drop's swish as the hook starts and its whoosh as it leaves. */
export function addHookSounds(world: World, hook: Entity, sounds: HookSounds): void {
	const scene = sceneOf(world);
	if (!scene) return;
	const editor = getDocumentEditor(world);
	const start = ((hook.get(Computed)?.start ?? 0) - (scene.get(Computed)?.origin ?? 0)) / fpsOf(world);
	for (const node of hookSoundNodes({ text: '', seconds: secondsOf(world, hook) }, sounds)) {
		const at = (name: 'start' | 'end') => Math.round((start + (node.props[name] as number)) * 1000) / 1000;
		editor.insertElement(scene, () => renderAuthored({ ...node, props: { ...node.props, start: at('start'), end: at('end') } }));
	}
}

/** Goes to a moment the hook is fully in, unless the playhead is on it already. */
export function showHook(world: World, hook: Entity): void {
	const scene = sceneOf(world);
	const at = hook.get(Computed);
	if (!scene || !at) return;
	const now = store(world, Computed).localTime[scene.id()] ?? 0;
	if (now > at.start && now < at.end) return;
	setPlayhead(world, scene, Math.round(at.start + at.duration / 2));
}

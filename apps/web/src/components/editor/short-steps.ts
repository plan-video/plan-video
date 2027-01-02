/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What Auto-edit does to the open video, each part on its own, so it can be watched happening.

import { authoredElement, authoredTree, renderAuthored } from '@plan.video/reconciler';
import { AssetId, Cache, Caption, Chars, Computed, FrameRate, Geometry, GeometryType, Grade, Library, Name, Position, Size, getEntityBounds, getEntityTree, getSceneAncestor, getSourceFailure, isGenerating, resolveCaptionDecoder, resolveTranscript, store, textCaretLines } from '@plan.video/runtime';

import { templateForNewClips } from '@/components/clips/clip-templates';
import { clipImageFiles } from '@/components/clips/clip-actions';
import { clipKillFiles } from '@/components/clips/clip-killfeed';
import { ownKills } from '@/components/clips/make-short';
import { foundSpec } from '@/components/sidebar-left/killfeed-panel';
import { nextCaptionLook } from '@/components/sidebar-left/scene-captions';
import { captionPresetOption } from '@/components/sidebar-right/inspector/caption-types';
import { captionBrandStyle } from '@/lib/caption-brand';
import { DEFAULT_CAPTION_TEMPLATE, wearCaptionTemplate, type CaptionTemplate } from '@/lib/caption-templates';
import { SHORT_PARTS } from '@/lib/clip-short';
import { HOOK_LOOKS, killMotion, killPlace, postHook, postVisuals } from '@/lib/clip-studio';
import { OWN_PICK, myTextStyles, styledLook } from '@/lib/clip-templates';
import { t } from '@/lib/i18n';
import { captionHalf, captionImageBox, captionShake, captionsAt, captionsClearOfKills, hookHalf, hookMiddle, hookSecondsBeside, hookText, imageNode, killHitNode, killHitRow, killNode, killfeedBoxes, pictureMotionNodes, tagRoom, veilNodes, type PostHook, type PostNode } from '@/lib/post-builder';
import { pictureClips } from '@/lib/scene-audio';
import { soundFx, soundFxFile } from '@/lib/sound-fx';
import { LAYOUT_HEIGHT, LAYOUT_WIDTH, toPixels, wholeVideoSlots } from '@/lib/stream-layouts';
import { TAG_HEIGHT } from '@/lib/talker-tag';
import { writtenLook } from '@/lib/text-styles';
import { colorToHex } from '@/utils/color';

import { importFiles } from '@/engine/asset-actions';
import { getDocumentEditor } from '@/engine/editor';
import { footageIn } from '@/engine/footage';
import { keptAsset } from '@/engine/generated-asset';
import { KILLFEED_FOLDER } from '@/engine/killfeed-picture';
import { findKills } from '@/engine/kill-scan';
import { lookAtVideo, mainVideo, putStreamLayout } from '@/engine/stream-layout';
import { hasHookSounds, hookMotion, hookSizeAndColor, removeHookSounds, sceneHook, wornHookLook } from '@/engine/hook';
import { HOOK_CAMERAS, putHookCamera, sceneHookCamera, setHookCamera } from '@/engine/hook-camera';
import { findTalksInFile } from '@/engine/voice-scan';

import type { ClipEdit, ClipKill } from '@/lib/clip-studio';
import type { ShortLooks, ShortPart } from '@/lib/clip-short';
import type { PostVisual } from '@/lib/clip-visual-effects';
import type { Box, Crops, Slot } from '@/lib/stream-layouts';
import type { Talk } from '@/lib/voice-read';
import type { GradeValues } from '@plan.video/runtime';
import type { Entity, World } from 'koota';

const fpsOf = (world: World) => world.get(FrameRate)?.value || 30;

/** A wide video that's in no layout yet. */
function unlaidVideo(world: World) {
	const main = mainVideo(world);
	return main && !main.drawn && main.source.width > main.source.height ? main : null;
}

export const needsLayout = (world: World): boolean => !!unlaidVideo(world);

/** The layout the video is in, or the one new clips start in, framed for it; null when nothing could be seen in it, or it isn't wide. */
export async function shortLayout(world: World): Promise<{ layout: string; crops: Crops } | null> {
	const main = mainVideo(world);
	if (!main || main.source.width <= main.source.height) return null;
	if (main.drawn?.crops.facecam) return { layout: main.drawn.id, crops: main.drawn.crops };
	const look = await lookAtVideo(world, main.video);
	if (main.drawn) return { layout: main.drawn.id, crops: { ...look?.crops, ...main.drawn.crops } };
	const template = templateForNewClips();
	return look && styledLook(look, template?.layout, template?.crops);
}

/** What there is for Auto-edit to do here. */
export function shortOffer(world: World, valorant: boolean, camera: boolean): ShortPart[] {
	return SHORT_PARTS.filter((part) => {
		if (part === 'layout') return needsLayout(world);
		if (part === 'cuts') return valorant || camera;
		return valorant || !['kills', 'zoom', 'teammates'].includes(part);
	});
}

const gradeOf = (footage: Entity) => footage.get(Cache)?.grades?.at(-1);

/** What the video has of it already, which stays as it is until something else is picked. */
export function shortHas(world: World, scene: Entity) {
	const hook = sceneHook(world);
	const own = myTextStyles().map((row) => ({ look: writtenLook(row.style), id: OWN_PICK + row.id }));
	const worn = hook && wornHookLook(world, hook, [...own, ...HOOK_LOOKS.map(({ look }) => ({ look, id: look as string }))]);
	const grade = footageIn(world, scene).map(({ entity }) => gradeOf(entity)?.get(Grade)).find(Boolean);
	return {
		captions: !!sceneCaption(world, scene),
		title: hook && { text: hook.get(Chars)?.value ?? '', style: worn?.id, motion: hookMotion(world, hook) ?? undefined, ...hookSizeAndColor(world, hook, worn ?? null) },
		opening: sceneHookCamera(world)?.id,
		/** An opening's own sound would play over it. */
		hookSounds: hasHookSounds(world),
		grade: grade && { ...grade },
	};
}

/** Every piece of the footage in one look; an empty one takes it off. */
export function gradeShort(world: World, scene: Entity, grade: Partial<GradeValues>): void {
	const editor = getDocumentEditor(world);
	for (const { entity } of footageIn(world, scene)) {
		const worn = gradeOf(entity);
		if (worn) editor.remove([worn]);
		if (Object.keys(grade).length) editor.insertElement(entity, () => renderAuthored({ tag: 'grade', props: { ...grade }, children: [] }));
	}
}

export function removeTitle(world: World): void {
	const hook = sceneHook(world);
	if (!hook) return;
	removeHookSounds(world);
	getDocumentEditor(world).remove([hook]);
}

/** The video as it's shown now, for the preview: where its picture comes from, and how it's framed. */
export async function shortVideo(world: World, scene: Entity) {
	const main = mainVideo(world);
	const [clip] = await pictureClips(world, scene);
	const size = scene.get(Size);
	if (!main || !clip || !size) return null;
	return { file: clip.file, from: clip.trimStart, drawn: main.drawn, source: main.source, wide: size.width > size.height };
}

/** Puts the video in the layout picked, or the one found for it. False when that couldn't be done. */
export async function layOutShort(world: World, found: ReturnType<typeof shortLayout>, picked: string | undefined, signal: AbortSignal): Promise<boolean> {
	const main = mainVideo(world);
	if (!main) return false;
	// Looking changes nothing, so a stop needn't wait for it.
	const stopped = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true }));
	const look = await Promise.race([found, stopped]);
	if (!(picked || look) || !main.video.isAlive()) return false;
	// Another layout's boxes are its own; the facecam is known from the look.
	return putStreamLayout(world, !picked || picked === look?.layout ? { id: look!.layout, crops: look!.crops } : { id: picked });
}

/** Your kills and the teammates talking, in seconds of the scene, read off Valorant's screen. What can't be read is left out. */
export async function readShort(world: World, scene: Entity, needs: { kills: boolean; talks: boolean }, onProgress: (share: number) => void, signal: AbortSignal): Promise<{ kills: ClipKill[]; talks: Talk[] }> {
	const shares = { kills: 0, talks: 0 };
	const at = (part: keyof typeof shares) => (share: number) => {
		shares[part] = share;
		onProgress(needs.kills && needs.talks ? (shares.kills + shares.talks) / 2 : shares[part]);
	};
	const without = <T,>(what: string, fallback: T) => (error: unknown) => {
		signal.throwIfAborted();
		console.warn(`[short] made without ${what}`, error);
		return fallback;
	};
	const clips = await pictureClips(world, scene);
	const listen = async () => {
		const talks: Talk[] = [];
		let me: string | null = null;
		for (const [index, clip] of clips.entries()) {
			const time = (media: number) => (clip.at ? clip.at(media) : clip.origin + media / (clip.rate || 1));
			const read = await findTalksInFile(clip.file, clip.trimStart, clip.trimEnd, (share) => at('talks')((index + share) / clips.length));
			talks.push(...read.talks.map((talk) => ({ ...talk, start: time(talk.start), end: time(talk.end) })));
			me ??= read.me;
		}
		return { talks, me };
	};
	const [found, { talks, me }] = await Promise.all([
		needs.kills ? findKills(world, scene, at('kills')).catch(without('kills', null)) : null,
		!needs.talks ? { talks: [], me: null } : listen().catch(without('teammates', { talks: [] as Talk[], me: null })),
	]);
	// A highlight shows the kills you get, never your death.
	const kills = (found ?? []).filter((kill) => !kill.death).map((kill) => ({ ...foundSpec(kill, undefined), at: kill.at }));
	return { kills: ownKills(kills, me), talks };
}

export const sceneCaption = (world: World, scene: Entity): Entity | null =>
	[...world.query(Caption)].find((entity) => getSceneAncestor(entity) === scene) ?? null;

/** Captions that couldn't be made, such as when nobody talks. */
export const captionsFailed = (world: World, scene: Entity): boolean => {
	const caption = sceneCaption(world, scene);
	return !!caption && getSourceFailure(caption) !== undefined;
};

/** How the scene's captions look, or how new ones would. */
export function captionsWear(world: World, scene: Entity): CaptionTemplate {
	const data = sceneCaption(world, scene)?.get(Caption);
	if (data) return { look: (data.look || undefined) as CaptionTemplate['look'], preset: captionPresetOption(data.type).name, ...(data.colors[0] !== undefined ? { colors: [colorToHex(data.colors[0])] } : {}) };
	const { look, preset, colors } = (nextCaptionLook(world) ?? captionBrandStyle())?.props ?? DEFAULT_CAPTION_TEMPLATE;
	return { look: (look || undefined) as CaptionTemplate['look'], preset: (preset || 'classic') as CaptionTemplate['preset'], ...(Array.isArray(colors) ? { colors: colors as string[] } : {}) };
}

export function dressCaptions(world: World, scene: Entity, { wear, words, size }: NonNullable<ShortLooks['captions']>): void {
	const caption = sceneCaption(world, scene);
	if (!caption) return;
	const editor = getDocumentEditor(world);
	if (wear) wearCaptionTemplate(editor, caption, wear);
	if (words) editor.editProperty(caption, 'words', words);
	if (size) editor.editProperty(caption, 'fontSize', Math.round(captionSize(world, scene) * frameOf(scene).scale * size));
}

export function removeCaptions(world: World, scene: Entity): void {
	const captions = [...world.query(Caption)].filter((entity) => getSceneAncestor(entity) === scene);
	if (captions.length) getDocumentEditor(world).remove(captions);
}

/** Where the 1080×1920 frame things are placed on sits in the scene: all of an upright one, the middle of a wide one. */
function frameOf(scene: Entity): { scale: number; left: number } {
	const { width, height } = scene.get(Size) ?? { width: LAYOUT_WIDTH, height: LAYOUT_HEIGHT };
	const scale = Math.min(width / LAYOUT_WIDTH, height / LAYOUT_HEIGHT);
	return { scale, left: (width - LAYOUT_WIDTH * scale) / 2 };
}

/** The boxes of the video's layout; a wide video in none is one box, wider than the frame. */
function slotsOf(world: World, scene: Entity): Slot[] {
	const main = mainVideo(world);
	const size = scene.get(Size);
	return main?.drawn?.slots ?? (main && size && size.width > size.height ? wholeVideoSlots(main.source) : []);
}

/** What the scene's captions say, in its seconds; null while they're still being made, empty when they couldn't be. */
export async function captionedWords(world: World, scene: Entity): Promise<ClipEdit['words'] | null> {
	const caption = sceneCaption(world, scene);
	if (!caption || getSourceFailure(caption)) return [];
	const asset = world.get(Library)?.get(caption.get(AssetId)?.value ?? '');
	if (isGenerating(caption) || asset?.type !== 'TRANSCRIPT') return null;
	const transcript = await resolveTranscript(asset).catch(() => []);
	const origin = (store(world, Computed).origin[caption.id()] ?? 0) / fpsOf(world);
	return transcript.flatMap((segment) => segment.words).map((word) => ({ ...word, start: word.start + origin, end: word.end + origin }));
}

/** Half the height of the caption on screen, on the 1920 frame; null while there's none. */
export function shownCaptionHalf(world: World, scene: Entity): number | null {
	const caption = sceneCaption(world, scene);
	if (!caption) return null;
	const decoder = resolveCaptionDecoder(world, caption);
	const height = decoder?.shownHeight ? decoder.shownHeight(world, caption) : textCaretLines(world, caption).reduce((sum, line) => sum + line.height, 0);
	return height ? height / 2 / frameOf(scene).scale : null;
}

const captionSize = (world: World, scene: Entity): number => {
	const caption = sceneCaption(world, scene);
	const { scale } = frameOf(scene);
	return Number((caption && authoredElement(caption)?.props.fontSize) ?? 80 * scale) / scale;
};

/** Where the captions' middle is, and where it has to be for captions of `half` and `over`, a teammate's tag, to clear the kills; on the 1920 frame. */
function captionPlace(world: World, scene: Entity, kills: Box[], half: number, over: number | undefined, fresh: boolean, title: PostHook | null): { now: number | null; clear: number | null } {
	const caption = sceneCaption(world, scene);
	if (!caption || !scene.has(Size)) return { now: null, clear: null };
	const { scale } = frameOf(scene);
	const props = authoredElement(caption)?.props ?? {};
	const centred = props.verticalAlign === 'center' && typeof props.y !== 'number';
	if (!centred && !fresh) {
		// Dragged somewhere, or still where their style puts them: they stay, and what goes with them goes by where that is.
		const computed = store(world, Computed);
		const at = caption.get(Position)?.y;
		const shown = at === undefined ? null : (at + Number(props.offsetY || 0) + (computed.height[caption.id()] ?? 0) / 2) / scale;
		return { now: shown, clear: shown };
	}
	const now = centred ? LAYOUT_HEIGHT / 2 + Number(props.offsetY ?? 0) / scale : null;
	const slots = slotsOf(world, scene);
	const usual = captionsAt(slots);
	// Ones nobody has moved go where the layout wants them, under a title it's getting.
	const placed = fresh || (now !== null && usual !== null && Math.abs(now - usual) < 2);
	const middle = (placed ? captionsAt(slots, title) : null) ?? now;
	return { now, clear: middle === null ? null : captionsClearOfKills(middle, half, kills, over) };
}

/** Puts the captions' middle at `middle` of the 1920 frame. */
function moveCaptions(world: World, scene: Entity, middle: number): void {
	const caption = sceneCaption(world, scene);
	if (!caption || !scene.has(Size)) return;
	const editor = getDocumentEditor(world);
	editor.editProperty(caption, 'verticalAlign', 'center');
	editor.editProperty(caption, 'offsetY', Math.round((middle - LAYOUT_HEIGHT / 2) * frameOf(scene).scale));
}

/** Gives the captions their slight shake, unless something keeps them moving already. */
function shakeCaptions(world: World, scene: Entity): void {
	const caption = sceneCaption(world, scene);
	if (!caption || authoredTree(world, caption)?.children.some((child) => child.tag === 'animation' && child.props.phase === 'loop')) return;
	getDocumentEditor(world).insertElement(caption, () => renderAuthored(captionShake()));
}

/** Between the title and the captions, on the 1920 frame. */
const TITLE_GAP = 64;
/** Under what's said as it plays. */
const KILL_SOUND_DB = -10;

/** One thing that goes on the video. `box` is in the scene's own pixels, `start` in its seconds. Words have no `file`. */
export type ShortPiece = { kind: 'hook' | 'kill' | 'teammate'; file?: File; box: Box; start: number; put(): void | Promise<void> };

/** The pictures of its kills and teammates. Drawing them takes a moment, so it can start before they're wanted. */
export const shortFiles = (made: ClipEdit) => Promise.all([clipKillFiles(made), clipImageFiles(made)]);

/**
 * The short's title and opening, its kills and teammates, in the order they come up, ready to put in. Ones the video has already are left out.
 * `settleCaptions` makes room over the captions for the last two, and has them shake. `halfAt`: half the tallest caption between two moments, where known.
 */
export async function shortPieces(world: World, scene: Entity, made: ClipEdit, files: ReturnType<typeof shortFiles>, fresh: boolean, { opening, kills: { sound } = {} }: ShortLooks, halfAt: (from: number, to: number) => number | null): Promise<{ pieces: ShortPiece[]; settleCaptions(): void }> {
	const library = world.get(Library);
	if (!library) return { pieces: [], settleCaptions: () => {} };
	const [killFiles, pictureFiles] = await files;
	const assetOf = async (file: File, folder: string) => {
		const [asset] = await importFiles(library, [file], folder);
		return asset?.type === 'IMAGE' ? { src: asset.path, width: asset.width, height: asset.height } : null;
	};

	const editor = getDocumentEditor(world);
	const { scale, left } = frameOf(scene);
	const sized = (box: Box): Box => ({ x: Math.round(left + box.x * scale), y: Math.round(box.y * scale), width: Math.round(box.width * scale), height: Math.round(box.height * scale) });
	const computed = store(world, Computed);
	const has = (name: string, start: number) =>
		getEntityTree(world, scene).some((entity) => entity !== scene && !!entity.get(Name)?.value?.startsWith(name) && Math.abs((computed.start[entity.id()] ?? -Infinity) / fpsOf(world) - start) < 0.5);
	const insert = (parent: Entity, node: PostNode, under?: Entity) => editor.insertElement(parent, () => renderAuthored(node), under)[0];
	const pieces: ShortPiece[] = [];
	const length = (computed.end[scene.id()] ?? 0) / fpsOf(world);

	// One at a time: two of the same kill share a file name.
	const kills: { src: string; width: number; height: number; file: File; start: number; end: number }[] = [];
	for (const { file, start, end } of killFiles) {
		const picture = await assetOf(file, KILLFEED_FOLDER);
		if (picture) kills.push({ ...picture, file, start, end });
	}
	const main = mainVideo(world);
	const slots = slotsOf(world, scene);
	const crops = main?.drawn ? toPixels(main.drawn.crops, main.source.width, main.source.height) : main && { gameplay: { x: 0, y: 0, ...main.source } };
	const frame = crops ? { crops, source: main!.source } : undefined;
	const killBoxes = killfeedBoxes(slots, kills, frame, killPlace(made));
	const hits = postVisuals(made);
	const game = slots.find((slot) => slot.crop === 'gameplay' && !slot.blur);
	const flashed = game && { ...game, box: sized(game.box), radius: game.radius && game.radius * scale };
	const hitNode = (visual: PostVisual) => killHitNode(visual, scale) ?? veilNodes([visual], flashed ?? null)[0];
	const heard = sound ? await keptAsset(library, JSON.stringify({ type: 'sound-effect', recording: sound }), async () => new File([await soundFxFile(sound)], `${t(soundFx(sound).label)}.wav`, { type: 'audio/wav' })).catch(() => null) : null;
	// What each kill does to the picture goes under the kills, and both go under the words.
	const words = () => scene.get(Cache)?.children.find((entity) => entity.has(Caption) || entity.get(Geometry)?.value === GeometryType.TEXT);
	let hitRow: Entity | undefined;
	const alive = (entity: Entity | undefined) => (entity?.isAlive() ? entity : undefined);
	const putHit = (hit: PostNode) => {
		if (alive(hitRow)) insert(hitRow!, hit);
		else hitRow = insert(scene, killHitRow([hit], made.killfeed?.flash ? t('Kill flash') : undefined), words());
	};
	let soundRow: Entity | undefined;
	/** Cut short by the next kill's, as they share a row. */
	const putSound = (start: number, until: number) => {
		const end = Math.round(Math.min(until, start + soundFx(sound!).seconds) * 1000) / 1000;
		const node: PostNode = { tag: 'audio', props: { name: t('Kill sound'), src: heard!.path, start, end, volume: KILL_SOUND_DB }, children: [] };
		if (alive(soundRow)) insert(soundRow!, node);
		else soundRow = insert(scene, { tag: 'sequence', props: { name: t('Kill sound') }, children: [node] });
	};
	killBoxes.forEach((box, i) => {
		const kill = kills[i]!;
		const place = sized(box);
		const node = killNode(kill, { ...box, ...place, rises: box.rises?.map((rise) => ({ ...rise, y: Math.round(rise.y * scale) })) }, i + 1, killMotion(made));
		const hit = hits.flatMap((visual) => (visual.start === kill.start ? (hitNode(visual) ?? []) : []))[0];
		if (!has(String(node.props.name).replace(/ \d+$/, ''), kill.start)) pieces.push({ kind: 'kill', file: kill.file, box: place, start: kill.start, put: () => {
			if (hit) putHit(hit);
			if (heard) putSound(kill.start, Math.min(length, kills[i + 1]?.start ?? length));
			insert(scene, node, words());
		} });
	});

	const title = sceneHook(world) ? null : postHook(made);
	const talkers = pictureFiles.flatMap((image) => (image.on === 'captions' && 'row' in image && image.row ? [{ ...image, row: image.row, half: halfAt(image.start, image.end) ?? captionHalf(captionSize(world, scene)) }] : []));
	const over = talkers.length ? Math.max(...talkers.map(({ half }) => tagRoom(half, TAG_HEIGHT))) : undefined;
	const tallest = Math.max(captionSize(world, scene), ...kills.map(({ start, end }) => halfAt(start, end) ?? 0));
	const captions = captionPlace(world, scene, killBoxes, tallest, over && Math.max(over, tallest), fresh, title);

	let titleBox: Box = { x: 0, y: 0, width: LAYOUT_WIDTH, height: LAYOUT_HEIGHT };
	let hook: PostNode | undefined;
	if (title) {
		const half = hookHalf(title);
		const spoken = halfAt(0, title.seconds);
		const auto = hookMiddle(slots, title);
		const clear = captions.clear !== null && spoken !== null ? spoken + TITLE_GAP + half : 0;
		// Under what's said while it's up.
		const middle = captions.clear !== null && Math.abs(auto - captions.clear) < clear ? captions.clear + clear : auto;
		const y = middle / LAYOUT_HEIGHT;
		hook = hookText({ ...title, y, seconds: hookSecondsBeside(slots, { ...title, y }, killBoxes), size: title.size! * scale });
		const { x, width } = hook.props as { x: number; width: number };
		titleBox = { x, y: middle - half, width, height: half * 2 };
		const height = Number(hook.props.height);
		Object.assign(hook.props, sized({ x, y: middle, width, height: 0 }), { height });
		hook.props.y = Math.round(middle * scale - height / 2);
	}
	const usual = made.visuals?.some(({ kind }) => kind === 'focus') && !sceneHookCamera(world) && !hasHookSounds(world) ? 'focus' : undefined;
	const camera = HOOK_CAMERAS.find(({ id }) => id === (opening ?? usual));
	if (hook || camera) {
		pieces.push({ kind: 'hook', box: sized(titleBox), start: 0, put: async () => {
			if (hook) insert(scene, hook);
			if (camera) await putHookCamera(world, camera).catch(() => scene.isAlive() && setHookCamera(world, camera));
		} });
	}

	const rows = new Map<string, Entity>();
	for (const image of talkers) {
		const { file, start, end, row: name } = image;
		const picture = has(name, start) ? null : await assetOf(new File([file], `${name}.png`, { type: file.type }), 'pictures');
		if (!picture) continue;
		const box = sized(captionImageBox(captions.clear, { ...picture, x: image.x, y: image.y, row: name }, image.half));
		const node = imageNode(name, { ...picture, ...image }, box, start, end, pictureMotionNodes(image));
		pieces.push({
			kind: 'teammate',
			file,
			box,
			start,
			put: () => {
				const row = rows.get(name);
				if (row?.isAlive()) return void insert(row, node);
				const made = insert(scene, { tag: 'sequence', props: { name }, children: [node] });
				if (made) rows.set(name, made);
			},
		});
	}
	return {
		pieces: pieces.sort((a, b) => a.start - b.start),
		settleCaptions: () => {
			if (captions.clear !== null && captions.clear !== captions.now) moveCaptions(world, scene, captions.clear);
			if (made.captions.shake) shakeCaptions(world, scene);
		},
	};
}

/** A box of the scene on the stage, in its own pixels. */
export function onStage(world: World, scene: Entity, box: Box): Box | null {
	const bounds = getEntityBounds(world, [scene]);
	return bounds && { ...box, x: bounds.x + box.x, y: bounds.y + box.y };
}

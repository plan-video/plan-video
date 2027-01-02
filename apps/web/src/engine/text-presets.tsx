/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Animation, ColorStop, LinearGradientPaint, Shadow, Stroke, Text } from '@plan.video/reconciler';
import { Computed, getNextName, layoutTextPreset, loadTextPreset, loadWebFont, store, TEXT_LOOKS, textPresetSize } from '@plan.video/runtime';

import { msg, t } from '@/lib/i18n';

import { getDocumentEditor } from './editor';
import { openScene } from './new-scene';

import type { AnimationType, TextPreset } from '@plan.video/jsx';
import type { Entity, World } from 'koota';
import type { TextLook, TextLookId } from '@plan.video/runtime';

const SECONDS = 4;

const WHITE = '#FFFFFF';

/** Seconds. An in plays once from the text's start; a loop repeats until its end. */
export type StyleMotion = { type: AnimationType; duration: number };

type Motion = { in?: StyleMotion; loop?: StyleMotion };

/** The looks a text moves in, first in the Text tab. The `id` is what the Assistant calls it. */
const MOVING: ({ name: string } & Motion & ({ id: TextLookId; look?: undefined } | { id: string; look: TextLookId }))[] = [
	{ id: 'synthwave', name: msg('Synthwave'), in: { type: 'slideUp', duration: 0.6 }, loop: { type: 'float', duration: 2.4 } },
	{ id: 'slow-morning', name: msg('Slow morning'), in: { type: 'fade', duration: 1.2 } },
	{ id: 'letterpress', name: msg('Letterpress'), in: { type: 'pop', duration: 0.25 } },
	{ id: 'doodle', name: msg('Doodle'), loop: { type: 'wiggle', duration: 1.2 } },
	{ id: 'scorcher', name: msg('Scorcher'), loop: { type: 'shake', duration: 1 } },
	{ id: 'goo', name: msg('Goo'), in: { type: 'bounce', duration: 0.3 }, loop: { type: 'pulse', duration: 1.4 } },
	{ id: 'splash', name: msg('Splash'), loop: { type: 'float', duration: 2 } },
	{ id: 'bronze', name: msg('Bronze'), in: { type: 'grow', duration: 0.8 } },
	{ id: 'rough-draft', name: msg('Rough draft'), in: { type: 'appearChar', duration: 0.8 } },
	{ id: 'stardust', name: msg('Stardust'), loop: { type: 'breathe', duration: 2.4 } },
	{ id: 'puffy', name: msg('Puffy'), in: { type: 'pop', duration: 0.25 }, loop: { type: 'float', duration: 2.8 } },
	{ id: 'memo', name: msg('Memo'), in: { type: 'appearChar', duration: 1 } },
	{ id: 'invitation', name: msg('Invitation'), in: { type: 'blur', duration: 0.8 } },
	{ id: 'scholar', name: msg('Scholar'), in: { type: 'slideUp', duration: 0.6 } },
	{ id: 'loud', look: 'electric', name: msg('Loud'), loop: { type: 'shake', duration: 0.8 } },
	{ id: 'fizz', name: msg('Fizz'), loop: { type: 'pulse', duration: 0.8 } },
	{ id: 'royal', name: msg('Royal'), loop: { type: 'float', duration: 3 } },
	{ id: 'heartbeat', name: msg('Heartbeat'), loop: { type: 'pulse', duration: 1 } },
	{ id: 'roller', name: msg('Roller'), in: { type: 'bounce', duration: 0.3 }, loop: { type: 'wiggle', duration: 2 } },
	{ id: 'fuzzy', name: msg('Fuzzy'), loop: { type: 'breathe', duration: 1.8 } },
	{ id: 'cupid', name: msg('Cupid'), loop: { type: 'pulse', duration: 1 } },
	{ id: 'bloom', name: msg('Bloom'), loop: { type: 'wiggle', duration: 1.6 } },
	{ id: 'after-hours', name: msg('After hours'), loop: { type: 'flicker', duration: 2 } },
	{ id: 'blue-note', name: msg('Blue note'), loop: { type: 'float', duration: 2.2 } },
	{ id: 'bubble', name: msg('Bubble'), loop: { type: 'float', duration: 1.6 } },
	{ id: 'serious', name: msg('Serious'), in: { type: 'pop', duration: 0.25 } },
	{ id: 'squish', name: msg('Squish'), in: { type: 'bounce', duration: 0.3 }, loop: { type: 'pulse', duration: 0.9 } },
	{ id: 'metal', name: msg('Metal'), loop: { type: 'shake', duration: 1.2 } },
	{ id: 'static', name: msg('Static'), loop: { type: 'flicker', duration: 1.5 } },
	{ id: 'dance-floor', name: msg('Dance floor'), loop: { type: 'wiggle', duration: 1 } },
	{ id: 'spooky', name: msg('Spooky'), loop: { type: 'shake', duration: 0.5 } },
	{ id: 'headline', look: 'tabloid', name: msg('Headline'), in: { type: 'pop', duration: 0.25 } },
];

/** What a tile draws: a look and the words it shows. */
export type LookSample = TextLook & { name: string; sample: string };

/** A look captions can wear. */
export type TextStyle = LookSample & { id: TextLookId };

/** The caption looks, in the order the pickers show them, two to a row. */
export const TEXT_STYLES: TextStyle[] = ([
	{ id: 'commentary', name: msg('Commentary'), sample: msg('Each time') },
	{ id: 'streamer', name: msg('Streamer'), sample: msg('Each time') },
	{ id: 'hook', name: msg('Hook'), sample: msg('The hook.') },
	{ id: 'punch', name: msg('Punch'), sample: msg('Watch this') },
	{ id: 'yellow-caps', name: msg('Yellow caps'), sample: msg('No way') },
	{ id: 'yellow', name: msg('Yellow'), sample: msg('No way') },
	{ id: 'glow', name: msg('Glow'), sample: msg('Shine') },
	{ id: 'neon', name: msg('Neon'), sample: msg('Let it bloom.') },
	{ id: 'cinema', name: msg('Cinema'), sample: msg('Chapter one') },
	{ id: 'teal', name: msg('Teal'), sample: msg('Here we go') },
	{ id: 'fire', name: msg('Fire'), sample: msg('On fire') },
	{ id: 'alert', name: msg('Alert'), sample: msg('Breaking') },
	{ id: 'sticker', name: msg('Sticker'), sample: msg('Sing it back') },
	{ id: 'slime', name: msg('Slime'), sample: msg('The secret') },
	{ id: 'bubblegum', name: msg('Bubblegum'), sample: msg('the good part.') },
	{ id: 'magenta', name: msg('Magenta'), sample: msg('Vibes') },
	{ id: 'lime', name: msg('Lime'), sample: msg('Fresh') },
	{ id: 'chrome', name: msg('Chrome'), sample: msg('Main event') },
	{ id: 'gold', name: msg('Gold'), sample: msg('Level up') },
	{ id: 'retro', name: msg('Retro'), sample: msg('Cute chaos.') },
	{ id: 'comic', name: msg('Comic'), sample: msg('Boom!') },
	{ id: 'cute', name: msg('Cute'), sample: msg('So cute') },
	{ id: 'plain', name: msg('Plain'), sample: msg('The spotlight finds you.') },
	{ id: 'soft', name: msg('Soft'), sample: msg('stack ’em up.') },
	{ id: 'handwritten', name: msg('Handwritten'), sample: msg('Wait for it') },
	{ id: 'ink', name: msg('Ink'), sample: msg('Plot twist') },
	{ id: 'italic', name: msg('Italic') },
	{ id: 'headline', name: msg('Headline') },
	{ id: 'social', name: msg('Social') },
	{ id: 'modern', name: msg('Modern') },
	{ id: 'wide', name: msg('Wide') },
	{ id: 'editorial', name: msg('Editorial') },
	{ id: 'story', name: msg('Story') },
	{ id: 'magazine', name: msg('Magazine') },
	{ id: 'elegant', name: msg('Elegant') },
	{ id: 'note', name: msg('Note') },
	{ id: 'trailer', name: msg('Trailer') },
	{ id: 'documentary', name: msg('Documentary') },
	{ id: 'poster', name: msg('Poster') },
	{ id: 'yellow-poster', name: msg('Yellow poster') },
	{ id: 'sport', name: msg('Sport') },
	{ id: 'block', name: msg('Block') },
	{ id: 'heavy', name: msg('Bold') },
	{ id: 'white-box', name: msg('White box') },
	{ id: 'black-box', name: msg('Black box') },
	{ id: 'red-box', name: msg('Red box') },
	{ id: 'yellow-box', name: msg('Yellow box') },
	{ id: 'blue-box', name: msg('Blue box') },
	{ id: 'green-box', name: msg('Green box') },
	{ id: 'pink-box', name: msg('Pink box') },
	{ id: 'news-box', name: msg('News') },
	{ id: 'cream-box', name: msg('Cream box') },
	{ id: 'typewriter-box', name: msg('Typewriter') },
	...MOVING.map((style) => ({ id: style.look ?? style.id, name: style.name })),
] satisfies { id: TextLookId; name: string; sample?: string }[]).map((style) => ({ sample: style.name, ...TEXT_LOOKS[style.id], ...style }));

/** Pixels per em of a style at size 1, on a frame whose short side is 1080. */
const EM = 112;

type Font = { family: string; weight: number; italic?: boolean; size: number; letterSpacing?: number };

let measureCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;

/** Measured once the font has loaded, the way the renderer lays out a line. */
function measure(text: string, font: Font): { width: number; height: number } {
	if (!measureCtx) {
		measureCtx = typeof OffscreenCanvas !== 'undefined'
			? new OffscreenCanvas(1, 1).getContext('2d')
			: document.createElement('canvas').getContext('2d');
	}
	if (!measureCtx) return { width: text.length * font.size * 0.6, height: font.size * 1.2 };
	measureCtx.font = `${font.italic ? 'italic ' : ''}${font.weight} ${font.size}px "${font.family}"`;
	measureCtx.letterSpacing = `${font.letterSpacing ?? 0}px`;
	const metrics = measureCtx.measureText(text);
	return { width: metrics.width, height: metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent };
}

export function textStyleWords(style: TextLook, text: string): string {
	if (style.textCase === 'upper') return text.toUpperCase();
	if (style.textCase === 'lower') return text.toLocaleLowerCase();
	return text;
}

const r = (value: number) => Math.round(value);

function target(world: World) {
	const scene = openScene(world);
	if (!scene) return null;

	const computed = store(world, Computed);
	const width = r(computed.width[scene.id()] || 1920);
	const height = r(computed.height[scene.id()] || 1080);
	const start = Math.round((computed.localTimeInSeconds[scene.id()] ?? 0) * 1000) / 1000;
	const end = Math.round((start + SECONDS) * 1000) / 1000;
	return { scene, width, height, start, end };
}

export async function addTextBox(world: World): Promise<Entity | null> {
	// Measured in the face the scene draws with, so the box fits its words.
	await loadWebFont(world, 'Inter').catch(() => {});

	const at = target(world);
	if (!at) return null;

	// The text tool's size, a 22.5th of the scene's height, centred on it.
	const font: Font = { family: 'Inter', weight: 400, size: Math.max(8, r(at.height / 22.5)) };
	const label = t('Text');
	const name = getNextName(world, t('Text'));
	const editor = getDocumentEditor(world);
	const [entity] = editor.insertElement(at.scene, () => (
		<Text
			name={name}
			x={r((at.width - measure(label, font).width) / 2)}
			y={r((at.height - font.size * 1.2) / 2)}
			start={at.start}
			end={at.end}
			fontSize={font.size}
			color={WHITE}
		>
			{label}
		</Text>
	));
	if (entity) editor.select(entity);
	return entity ?? null;
}

/** What a text wears: a look, moving or still, or a preset that draws the words itself. */
export type TitleStyle = Motion & { id: string; name: string; /** What a new one says; its name when left out. */ words?: string } & ({ look: TextLook; preset?: undefined } | { preset: TextPreset; look?: undefined });

/** How a look moves in the Text tab, by look, in the tab's order. */
export const TEXT_MOTIONS = new Map<string, Motion & { id: string; index: number }>(
	MOVING.map(({ id, look, in: comesIn, loop }, index) => [look ?? id, { id, index, in: comesIn, loop }]),
);

/** The style's own name in the middle, from the playhead, unless told otherwise. `y` is the text's middle. */
export type StyledText = { text: string; start: number; end: number; y?: number };

/** A frame's width that words may take before they shrink or wrap. */
const ROOM = 0.9;

export async function addTextStyle(world: World, style: TitleStyle, own?: StyledText): Promise<Entity | null> {
	if (style.preset) return addPresetText(world, style, style.preset, own);
	const { look } = style;
	await loadWebFont(world, look.font).catch(() => {});

	const found = target(world);
	if (!found) return null;
	const at = own ? { ...found, start: own.start, end: own.end } : found;

	let size = Math.max(8, r((Math.min(at.width, at.height) / 1080) * EM * look.size));
	const em = (value: number) => Math.round(value * size * 100) / 100;
	const font: Font = { family: look.font, weight: look.weight, italic: look.italic, size, letterSpacing: em(look.letterSpacing ?? 0) };
	const label = own?.text ?? style.name;
	let box = measure(textStyleWords(look, label), font);
	// Words of the person's own can be longer than the frame is wide.
	const room = at.width * ROOM;
	if (own && box.width > room) {
		size = Math.max(8, Math.floor((size * room) / box.width));
		font.size = size;
		font.letterSpacing = em(look.letterSpacing ?? 0);
		box = measure(textStyleWords(look, label), font);
	}
	const name = getNextName(world, style.name);
	const fill = look.fill;

	const editor = getDocumentEditor(world);
	const [entity] = editor.insertElement(at.scene, () => (
		<Text
			name={name}
			x={r((at.width - box.width) / 2)}
			y={r((own?.y ?? at.height / 2) - box.height / 2)}
			start={at.start}
			end={at.end}
			fontFamily={look.font}
			fontWeight={look.weight}
			fontStyle={look.italic ? 'italic' : undefined}
			fontSize={size}
			letterSpacing={look.letterSpacing ? font.letterSpacing : undefined}
			textCase={look.textCase}
			box={look.box}
			color={typeof fill === 'string' ? fill : fill.from}
		>
			{label}
			{typeof fill === 'string' ? null : (
				<LinearGradientPaint rotation={90}>
					<ColorStop offset={0} color={fill.from} />
					<ColorStop offset={1} color={fill.to} />
				</LinearGradientPaint>
			)}
			{(look.strokes ?? []).map((stroke) => (
				<Stroke color={stroke.color} width={em(stroke.width)} join="round" />
			))}
			{(look.shadows ?? []).map((shadow) => (
				<Shadow
					color={shadow.color}
					opacity={shadow.opacity ?? 1}
					blur={em(shadow.blur)}
					offsetX={shadow.x ? em(shadow.x) : undefined}
					offsetY={shadow.y ? em(shadow.y) : undefined}
				/>
			))}
			{style.in ? <Animation type={style.in.type} duration={style.in.duration} /> : null}
			{style.loop ? <Animation type={style.loop.type} phase="loop" duration={style.loop.duration} /> : null}
		</Text>
	));
	if (entity) editor.select(entity);
	return entity ?? null;
}

/** In a box about its middle, as a hook is: these styles are centred, so typing grows them both ways. */
async function addPresetText(world: World, style: TitleStyle, preset: TextPreset, own?: StyledText): Promise<Entity | null> {
	await loadTextPreset(preset)?.loaded;
	const found = target(world);
	if (!found) return null;
	const at = own ? { ...found, start: own.start, end: own.end } : found;

	const size = Math.max(8, r((Math.min(at.width, at.height) / 1080) * EM * textPresetSize(preset)));
	const label = own?.text ?? style.words ?? style.name;
	const width = r(at.width * ROOM);
	const height = r(Math.max(size * 2.6, layoutTextPreset(preset, label, size, width, at.end - at.start).height));
	const name = getNextName(world, style.name);
	const editor = getDocumentEditor(world);
	const [entity] = editor.insertElement(at.scene, () => (
		<Text
			name={name}
			x={r((at.width - width) / 2)}
			y={r((own?.y ?? at.height / 2) - height / 2)}
			width={width}
			height={height}
			start={at.start}
			end={at.end}
			fontSize={size}
			fontWeight={800}
			textAlign="center"
			textBaseline="middle"
			color={WHITE}
			preset={preset}
		>
			{label}
		</Text>
	));
	if (entity) editor.select(entity);
	return entity ?? null;
}

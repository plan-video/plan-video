/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createComponent } from 'solid-js';
import { beforeEach, expect, it, vi } from 'vitest';
import { createRuntimeDocument } from '@plan.video/reconciler';
import { AssetId, Caption, CaptionDecoderHandle, Library, Root, Source, createRuntimeWorld, findGeometryAssetSource, getParentEntity } from '@plan.video/runtime';

import { listWords, removeWords } from '@/lib/caption-edit';

import { getEditHistory } from './history';
import { insertAsset } from './insert-asset';
import { openScene } from './new-scene';
import { piecesOf, putPictureOnWords, removePictures, scenePictures, showPictureWith, spanOf, takePicturesOffWords, wordRuns } from './word-pictures';

import type { Asset, Transcript } from '@plan.video/assets';
import type { Entity, World } from 'koota';

// The runtime tells hosts apart by `instanceof`; there is no DOM here.
for (const name of ['Element', 'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLVideoElement']) vi.stubGlobal(name, class {});

// Tests don't run Solid's compiler, so JSX arrives as React calls.
vi.stubGlobal('React', {
	createElement: (type: Parameters<typeof createComponent>[0], props: object, ...children: unknown[]) => createComponent(type, { ...props, children }),
});

const FPS = 30;
const said = (shift = 0): Transcript => ['so i pushed mid', 'one tap'].map((text, line) => ({
	text,
	words: text.split(' ').map((word, index) => ({ text: word, start: line * 5 + index + shift, end: line * 5 + index + shift + 0.8 })),
})) as Transcript;
const picture = (id: string) => ({ id, path: `${id}.png`, type: 'IMAGE', width: 100, height: 50 }) as unknown as Asset;
const captions = { id: 'captions', path: 'captions.json', type: 'TRANSCRIPT' } as unknown as Asset;
const sticker = { ...picture('sticker'), type: 'SEQUENCE', duration: 2.5, frameRate: 30 } as unknown as Asset;
const files = [captions, picture('fire'), picture('skull'), sticker];

let world: World;
let caption: Entity;
const words = listWords(said());

// What the runtime does once a layer's file has loaded.
const loaded = () => {
	for (const entity of world.query(Source)) {
		const asset = files.find((file) => file.path === entity.get(Source)?.value);
		if (asset && !entity.has(AssetId)) entity.add(AssetId({ value: asset.id }));
	}
};
const put = (first: number, last: number, file = 'fire') => {
	const added = putPictureOnWords(world, caption, words, { first, last }, files.find((entry) => entry.id === file)!);
	loaded();
	return added!;
};
const shown = () => scenePictures(world, caption).map(({ asset, start, end }) => [asset.id, start / FPS, end / FPS]);
/** When the captions are on screen. */
const showing = (...shown: Array<[number, number]>) => {
	caption.add(CaptionDecoderHandle);
	caption.set(CaptionDecoderHandle, { type: caption.get(Caption)!.type, styled: false, pacing: {}, applyStyles: () => false, shownSpans: () => shown } as never);
};

beforeEach(() => {
	world = createRuntimeWorld('word-pictures');
	createRuntimeDocument(world);
	world.get(Root)!.add(Source({ value: 'root' }));
	const library = { get: (key: string) => files.find((file) => file.id === key || file.path === key), list: () => files };
	world.add(Library);
	world.set(Library, library as never);
	caption = insertAsset(world, captions, { parent: openScene(world)!, start: 0 })!;
	loaded();
	showing([0, 4.1], [5, 7.1]);
});

it('shows a picture from its first word until the one after its last, in one undo step', () => {
	const added = put(1, 2);
	expect(findGeometryAssetSource(world, added)).not.toBeNull();
	expect(shown()).toEqual([['fire', 1, 3]]);
	getEditHistory(world).undo();
	expect(shown()).toEqual([]);
});

it('swaps the picture the words have instead of stacking another on it', () => {
	put(0, 3);
	put(1, 1, 'skull');
	expect(shown()).toEqual([['skull', 0, 4.1]]);
	put(4, 4);
	put(4, 5, 'skull');
	expect(shown()).toEqual([['skull', 0, 4.1], ['skull', 5, 7.1]]);
});

it('knows the words a picture goes with, also when it is kept up past a short one', () => {
	const quick = listWords([{ text: 'a b c', words: ['a', 'b', 'c'].map((text, index) => ({ text, start: index * 0.2, end: index * 0.2 + 0.15 })) }] as Transcript);
	expect(spanOf({ start: 0, end: 15 }, quick, 0, FPS)).toEqual({ first: 0, last: 0 });
	expect(spanOf({ start: 30, end: 84 }, words, 0, FPS)).toEqual({ first: 1, last: 2 });
	expect(spanOf({ start: 40, end: 84 }, words, 0, FPS)).toBeNull();
});

it('moves a picture along when its words move, but not after a cut, which moves layers itself', () => {
	put(1, 2);
	const history = getEditHistory(world);
	history.recordTranscript('captions', said(), said(0.5));
	expect(shown()).toEqual([['fire', 1.5, 3.5]]);
	history.recordTranscript('captions', said(0.5), said(), { cut: true });
	expect(shown()).toEqual([['fire', 1.5, 3.5]]);
});

it('stays on its words when a word before them is removed', () => {
	const added = put(4, 5);
	getEditHistory(world).recordTranscript('captions', said(), removeWords(said(), new Set([0])));
	expect(shown()).toEqual([['fire', 5, 7.1]]);
	showPictureWith(world, caption, words, added, { first: 0, last: 0 });
	expect(shown()).toEqual([['fire', 0, 1]]);
});

it('leaves while the captions are off the screen, as one row and one undo step', () => {
	// Off for a blink after the first word, and for good between the lines.
	showing([0, 0.9], [1, 4.1], [5, 7]);
	put(0, 5);
	expect(shown()).toEqual([['fire', 0, 4.1], ['fire', 5, 7]]);
	const pieces = () => scenePictures(world, caption).map((entry) => entry.entity);
	const row = getParentEntity(pieces()[0]!)!;
	expect(getParentEntity(pieces()[1]!)).toBe(row);
	expect(piecesOf(world, pieces()[1]!)).toEqual(pieces());

	const [first, ...others] = pieces();
	showPictureWith(world, caption, words, first!, { first: 1, last: 2 }, others);
	loaded();
	expect(shown()).toEqual([['fire', 1, 3]]);
	getEditHistory(world).undo();
	loaded();
	expect(shown()).toEqual([['fire', 0, 4.1], ['fire', 5, 7]]);

	put(0, 5, 'skull');
	expect(shown()).toEqual([['skull', 0, 4.1], ['skull', 5, 7]]);
	const last = getParentEntity(pieces()[0]!)!;
	removePictures(world, pieces());
	expect(shown()).toEqual([]);
	expect(last.isAlive()).toBe(false);
	getEditHistory(world).undo();
	getEditHistory(world).undo();
	loaded();
	expect(shown()).toEqual([['fire', 0, 4.1], ['fire', 5, 7]]);
	getEditHistory(world).undo();
	expect(shown()).toEqual([]);
});

it('starts a moving picture over at a word when it is shorter than what is said', () => {
	put(0, 5, 'sticker');
	expect(shown()).toEqual([['sticker', 0, 2], ['sticker', 2, 4.1], ['sticker', 5, 7.1]]);
	expect(piecesOf(world, scenePictures(world, caption)[1]!.entity)).toHaveLength(3);
});

it('stays exactly as long as the captions, also after how long they stay is changed', () => {
	put(3, 3);
	expect(shown()).toEqual([['fire', 3, 4.1]]);
	const held = said();
	held[0]!.words.at(-1)!.hold = 0.7;
	getEditHistory(world).recordTranscript('captions', said(), held);
	expect(shown()).toEqual([['fire', 3, 4.5]]);

	// A short last word is no reason to outstay them.
	showing([0, 3.3], [5, 7.1]);
	const quick = said();
	quick[0]!.words.at(-1)!.end = 3.1;
	putPictureOnWords(world, caption, listWords(quick), { first: 3, last: 3 }, files[2]!);
	loaded();
	expect(shown()).toEqual([['skull', 3, 3.3]]);
});

it('gives only the words asked for another picture, and leaves it up with the rest', () => {
	expect(wordRuns([5, 0, 1, 3])).toEqual([{ first: 0, last: 1 }, { first: 3, last: 3 }, { first: 5, last: 5 }]);
	put(0, 5);
	const mine = [{ first: 1, last: 1 }, { first: 4, last: 5 }];
	putPictureOnWords(world, caption, words, mine, files[2]!);
	loaded();
	expect(shown()).toEqual([['fire', 0, 1], ['skull', 1, 2], ['fire', 2, 4.1], ['skull', 5, 7.1]]);
	takePicturesOffWords(world, caption, words, [{ first: 3, last: 4 }]);
	loaded();
	expect(shown()).toEqual([['fire', 0, 1], ['skull', 1, 2], ['fire', 2, 3], ['skull', 6, 7.1]]);
	getEditHistory(world).undo();
	getEditHistory(world).undo();
	loaded();
	expect(shown()).toEqual([['fire', 0, 4.1], ['fire', 5, 7.1]]);
});

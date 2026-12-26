/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The library's emojis and characters as files of the project, and as something dragged out of it.

import { Computed, store } from '@plan.video/runtime';

import { t } from '@/lib/i18n';
import { PICTURE_SHELVES, type LibraryPicture } from '@/lib/picture-library';

import { keptAsset } from './generated-asset';
import { insertAsset } from './insert-asset';

import type { Asset, AssetLibrary } from '@plan.video/assets';
import type { Entity, World } from 'koota';

export const LIBRARY_PICTURE_DRAG_TYPE = 'application/x-library-picture';

/** Of the frame's shorter side. */
const EMOJI_SIZE = 0.28;
const CHARACTER_SIZE = 0.6;

export const pictureShare = (picture: LibraryPicture) => (picture.emoji ? EMOJI_SIZE : CHARACTER_SIZE);

export const draggedLibraryPicture = (transfer: DataTransfer | null): LibraryPicture | undefined => {
	const id = transfer?.getData(LIBRARY_PICTURE_DRAG_TYPE);
	return id ? PICTURE_SHELVES.flatMap((shelf) => shelf.pictures).find((picture) => picture.id === id) : undefined;
};

async function pictureFile(picture: LibraryPicture): Promise<File> {
	const response = await fetch(picture.url);
	if (!response.ok) throw new Error(t("That picture couldn't be loaded"));
	const blob = await response.blob();
	const type = blob.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png';
	return new File([blob], `${(picture.words ?? picture.name).replace(/[/\\]/g, '')}.${type}`, { type: blob.type });
}

const pictureKey = (picture: LibraryPicture) => JSON.stringify({ type: 'library-picture', id: picture.id });

export const libraryPictureAsset = (library: AssetLibrary, picture: LibraryPicture): Promise<Asset> =>
	keptAsset(library, pictureKey(picture), () => pictureFile(picture));

export const isLibraryPicture = (asset: Asset, picture: LibraryPicture): boolean => asset.generation?.key === pictureKey(picture);

export function insertLibraryPicture(world: World, picture: LibraryPicture, asset: Asset, at: { scene: Entity; start?: number; size?: { width: number; height: number }; center?: { x: number; y: number } }): Entity | null {
	if (!('width' in asset)) return null;
	const computed = store(world, Computed);
	const frame = at.size ?? { width: computed.width[at.scene.id()] || 1080, height: computed.height[at.scene.id()] || 1920 };
	const scale = (Math.min(frame.width, frame.height) * pictureShare(picture)) / Math.max(asset.width, asset.height);
	const size = { width: asset.width * scale, height: asset.height * scale };
	const place = at.center ? { x: at.center.x - size.width / 2, y: at.center.y - size.height / 2 } : {};
	return insertAsset(world, asset, { parent: at.scene, start: at.start, ...size, ...place });
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { GENERATED_DIR, isPartialAsset, type Asset, type AssetLibrary } from '@plan.video/assets';

/** Added twice, a picture or sound is one file in the project. */
export async function keptAsset(library: AssetLibrary, key: string, file: () => File | Promise<File>): Promise<Asset> {
	const known = library.generated(key);
	if (known && !isPartialAsset(known)) return known;
	const made = await file();
	return library.store(made, { name: made.name, folder: GENERATED_DIR, generation: { key } });
}

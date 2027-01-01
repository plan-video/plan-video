/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { KILLFEED_AGENTS } from '@/lib/killfeed-assets';
import { VOICE_ICON, type VoiceRead } from '@/lib/voice-read';

import { once, pixels, scan } from './scan';

const loadArt = once(() => Promise.all(KILLFEED_AGENTS.map(async (agent) => ({ name: agent.name, picture: await pixels(agent.icon, VOICE_ICON, VOICE_ICON) }))));

/** When each teammate talks between `from` and `to` seconds of `file`, read off Valorant's voice list; times are the file's. */
export async function findTalksInFile(file: Blob, from: number, to: number, onProgress?: (done: number) => void): Promise<VoiceRead> {
	return scan({ kind: 'talks', clip: { file, asset: '', from, to }, art: await loadArt() }, onProgress);
}

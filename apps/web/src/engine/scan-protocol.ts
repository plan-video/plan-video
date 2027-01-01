/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { FoundKill, KillArt, Rgba } from '@/lib/kill-read';
import type { VoiceRead } from '@/lib/voice-read';

/** A stretch of a video; clips with the same `asset` are cut from one video. */
export type ScanClip = { file: Blob; asset: string; from: number; to: number };

export type ScanRequest =
	| { kind: 'kills'; clips: ScanClip[]; art: KillArt }
	| { kind: 'talks'; clip: ScanClip; art: { name: string; picture: Rgba }[] };

/** Each kill's `time` is in its own clip's video. */
export type ClipsKill = { clip: number; kill: FoundKill };

export type ScanResult = { kills: ClipsKill[]; talks: VoiceRead };
export type ScanAnswer = { progress: number } | { error: string } | { result: ScanResult[keyof ScanResult] };

/** Of the progress: watching the feed is most of the work, then timing each kill to its frame. */
export const WATCH_SHARE = 0.75;

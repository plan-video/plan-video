/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { Rgba } from '@/lib/kill-read';
import type { ScanAnswer, ScanRequest, ScanResult } from './scan-protocol';

/** One scan in a worker of its own, so two run side by side. `onProgress` stops it by throwing. */
export function scan<Kind extends keyof ScanResult>(request: Extract<ScanRequest, { kind: Kind }>, onProgress?: (done: number) => void): Promise<ScanResult[Kind]> {
	const worker = new Worker(new URL('./scan-worker.ts', import.meta.url), { type: 'module' });
	return new Promise<ScanResult[Kind]>((resolve, reject) => {
		worker.onmessage = ({ data }: MessageEvent<ScanAnswer>) => {
			if ('error' in data) return reject(new Error(data.error));
			if ('result' in data) return resolve(data.result as ScanResult[Kind]);
			try {
				onProgress?.(data.progress);
			} catch (error) {
				reject(error);
			}
		};
		worker.onerror = (event) => reject(new Error(event.message || "The video couldn't be read."));
		worker.postMessage(request);
	}).finally(() => worker.terminate());
}

function loadImage(url: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error(`Could not load ${url}`));
		image.src = url;
	});
}

/** The picture at `url`, drawn `height` tall. */
export async function pixels(url: string, width: number | null, height: number, mirror = false): Promise<Rgba> {
	const image = await loadImage(url);
	const canvas = document.createElement('canvas');
	canvas.width = width ?? Math.max(1, Math.round((image.naturalWidth * height) / image.naturalHeight));
	canvas.height = height;
	const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
	ctx.imageSmoothingQuality = 'high';
	if (mirror) {
		ctx.translate(canvas.width, 0);
		ctx.scale(-1, 1);
	}
	ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
	const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
	return { data, width: canvas.width, height: canvas.height };
}

/** Loads once; a load that failed is tried again. */
export function once<T>(load: () => Promise<T>): () => Promise<T> {
	let loaded: Promise<T> | undefined;
	return () => {
		loaded ??= load();
		loaded.catch(() => (loaded = undefined));
		return loaded;
	};
}

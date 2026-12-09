export function isBlankPixels(data: Uint8ClampedArray): boolean {
	let low = 255;
	let high = 0;
	for (let i = 0; i < data.length; i += 4) {
		if (data[i + 3]! < 16) continue;
		low = Math.min(low, data[i]!, data[i + 1]!, data[i + 2]!);
		high = Math.max(high, data[i]!, data[i + 1]!, data[i + 2]!);
	}
	return high - low <= 8;
}

/** A picture that can't be read counts as blank too. */
export async function isBlankPicture(blob: Blob): Promise<boolean> {
	try {
		const bitmap = await createImageBitmap(blob, { resizeWidth: 32, resizeHeight: 18, resizeQuality: 'low' });
		const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
		const context = canvas.getContext('2d');
		if (!context) return false;
		context.drawImage(bitmap, 0, 0);
		bitmap.close();
		return isBlankPixels(context.getImageData(0, 0, canvas.width, canvas.height).data);
	} catch {
		return true;
	}
}

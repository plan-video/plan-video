/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export type SequenceSpan = { start: number; end: number; dropped: boolean };

/**
 * Where each clip of a sequence starts once dropped clips have landed, in the order given.
 * Nothing is cut: a dropped clip goes before a clip whose first half it lands in, or else
 * after it, and the clips behind it slide later only as far as they must.
 */
export function makeRoom(spans: readonly SequenceSpan[]): number[] {
	const starts = spans.map((span) => span.start);
	if (!spans.some((span, i) => span.dropped && spans.some((other, j) => j !== i && !other.dropped && overlaps(span, other)))) {
		return starts;
	}

	// Dropped clips that touch travel as one block, keyed by where the block starts.
	const key = spans.map((span) => (span.start + span.end) / 2);
	const droppedOrder = spans.map((_, i) => i).filter((i) => spans[i]!.dropped).sort((a, b) => spans[a]!.start - spans[b]!.start);
	let block = Number.NaN;
	let blockEnd = Number.NEGATIVE_INFINITY;
	for (const i of droppedOrder) {
		if (spans[i]!.start > blockEnd) block = spans[i]!.start;
		blockEnd = Math.max(blockEnd, spans[i]!.end);
		key[i] = block;
	}

	const order = spans.map((_, i) => i).sort((a, b) =>
		key[a]! - key[b]! || Number(spans[a]!.dropped) - Number(spans[b]!.dropped) || spans[a]!.start - spans[b]!.start);

	// Dropped a little into a clip's first half, it takes that clip's place rather than leave a gap before it.
	const wanted = [...starts];
	let run: number[] = [];
	for (const i of order) {
		if (spans[i]!.dropped) {
			run.push(i);
			continue;
		}
		const next = spans[i]!;
		const runStart = Math.min(...run.map((r) => spans[r]!.start));
		if (run.some((r) => overlaps(spans[r]!, next)) && runStart > next.start) {
			for (const r of run) wanted[r] = spans[r]!.start - (runStart - next.start);
		}
		run = [];
	}

	let cursor = Number.NEGATIVE_INFINITY;
	for (const i of order) {
		starts[i] = Math.max(wanted[i]!, cursor);
		cursor = starts[i]! + spans[i]!.end - spans[i]!.start;
	}
	return starts;
}

function overlaps(a: SequenceSpan, b: SequenceSpan): boolean {
	return a.start < b.end && b.start < a.end;
}

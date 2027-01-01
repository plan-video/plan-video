/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** Where a stretch of `before` is once it was typed into `after`; null when none of it is left. What's typed right before it joins it, as a number typed anew does. */
export function rangeAfterTyping(before: string, after: string, { start, end }: { start: number; end: number }): { start: number; end: number } | null {
  const most = Math.min(before.length, after.length);
  let head = 0;
  while (head < most && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < most - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  const moved = (at: number) => (at <= head ? at : at >= before.length - tail ? at + after.length - before.length : head);
  const next = { start: moved(start), end: moved(end) };
  return next.end > next.start ? next : null;
}

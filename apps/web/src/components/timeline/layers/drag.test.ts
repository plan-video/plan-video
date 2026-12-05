/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createWorld } from 'koota';
import { describe, expect, it } from 'vitest';
import { AdjustmentLayer, ChildOf, type TimelineNode } from '@plan.video/runtime';

import { clipDropTarget, movingBottomFirst, resolveGap, type FlatRow, type GapContext } from './drag';

const ROW = 40;

describe('resolveGap', () => {
  const world = createWorld();
  const scene = world.spawn();
  const layer = world.spawn(AdjustmentLayer);
  const shake = world.spawn(AdjustmentLayer);
  const zoom = world.spawn(AdjustmentLayer);
  const video = world.spawn();

  const node = (entity: ReturnType<typeof world.spawn>, children: TimelineNode[] = []): TimelineNode =>
    ({ entity, kind: 'geometry', expanded: children.length > 0, expandable: children.length > 0, children });
  const rect = (index: number) => ({ top: index * ROW, bottom: (index + 1) * ROW, height: ROW, left: 0 }) as DOMRect;

  // The timeline reads top-down: the layer, its two effects, then the video under it.
  const rows: FlatRow[] = [
    { node: node(layer, [node(zoom), node(shake)]), depth: 0, parent: scene, ancestors: [], rect: rect(0) },
    { node: node(zoom), depth: 1, parent: layer, ancestors: [layer], rect: rect(1) },
    { node: node(shake), depth: 1, parent: layer, ancestors: [layer], rect: rect(2) },
    { node: node(video), depth: 0, parent: scene, ancestors: [], rect: rect(3) },
  ];
  const context = (dragged: ReturnType<typeof world.spawn>): GapContext => ({
    root: scene,
    dragged,
    forbidden: new Set([dragged]),
    draggedIsMask: false,
    containerRect: { top: 0, left: 0 } as DOMRect,
    listBottom: 4 * ROW,
  });

  it('never drops a clip inside an adjustment layer, even between its effects', () => {
    for (const gap of [1, 2]) {
      for (const x of [0, 40, 80]) {
        const target = resolveGap(gap, rows, x, context(video));
        if (target?.kind === 'line') expect(target.parent).not.toBe(layer);
      }
    }
  });

  it('still lets an effect move between the others inside it', () => {
    const target = resolveGap(2, rows, 80, context(zoom));
    expect(target).toMatchObject({ kind: 'line', parent: layer });
  });

  it('leaves a clip dragged along its own row where it is in the stack', () => {
    expect(clipDropTarget(rows, 3.5 * ROW, rows[3], context(video))).toBeNull();
  });

  it('moves a clip dragged onto another row to that spot, at that row\'s level', () => {
    expect(clipDropTarget(rows, 0.2 * ROW, rows[3], context(video))).toMatchObject({ kind: 'line', parent: scene, anchor: undefined });

    const title = world.spawn();
    const withTitle = [...rows, { node: node(title), depth: 0, parent: scene, ancestors: [], rect: rect(4) }];
    const under = clipDropTarget(withTitle, 3.1 * ROW, withTitle[4], { ...context(title), listBottom: 5 * ROW });
    expect(under).toMatchObject({ kind: 'line', parent: scene, anchor: layer });
  });
});

describe('movingBottomFirst', () => {
  const world = createWorld();
  const scene = world.spawn();
  const top = world.spawn(ChildOf(scene));
  const middle = world.spawn(ChildOf(scene));
  const row = world.spawn(ChildOf(scene));
  const first = world.spawn(ChildOf(row));
  const second = world.spawn(ChildOf(row));
  const rowOf = (entity: ReturnType<typeof world.spawn>, index: number): FlatRow => ({
    node: { entity, kind: 'geometry', expanded: false, expandable: false, children: [] },
    depth: 0,
    parent: scene,
    ancestors: [],
    rect: { top: index * 40, bottom: (index + 1) * 40, height: 40, left: 0 } as DOMRect,
  });
  const rows = [rowOf(top, 0), rowOf(middle, 1), rowOf(row, 2)];

  it('moves clips from the lowest row up, so they land in the order they were in', () => {
    expect(movingBottomFirst(rows, [top, middle])).toEqual([middle, top]);
    expect(movingBottomFirst(rows, [first, top])).toEqual([first, top]);
  });

  it('moves a row of clips whole rather than its clips one by one', () => {
    expect(movingBottomFirst(rows, [second, row, top])).toEqual([row, top]);
  });
});


/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { barHeights, busiestOf, flight, following, heightsIn, lineAt, livelyLine, markedStretch, movedEdge, rulerStep, viewAt, viewOf, zoomed, type View } from "./stream-timeline";

const HOURS = 7 * 3600;

describe("the stream timeline's view", () => {
  it("stays inside the stream, and shows all of one shorter than the span", () => {
    expect(viewAt(HOURS - 60, 600, HOURS)).toEqual({ from: HOURS - 600, span: 600 });
    expect(viewAt(50, 600, 240)).toEqual({ from: 0, span: 240 });
  });

  it("shows a clip large, with both of its ends", () => {
    expect(viewOf({ start: 1000, end: 1030 }, HOURS)).toEqual({ from: 985, span: 60 });
    expect(viewOf({ start: 5, end: 27 }, HOURS)).toEqual({ from: 0, span: 60 });
    expect(viewOf({ start: 1000, end: 1058 }, HOURS).span).toBe(120);
    expect(viewOf({ start: 1000, end: 1120 }, HOURS).span).toBe(300);
  });

  it("glides to another view without a jump, out and back in when it's far", () => {
    const steps = (a: View, b: View) => Array.from({ length: 201 }, (_, i) => flight(a, b, HOURS).at(i / 200));
    const middle = (view: View) => view.from + view.span / 2;
    for (const [a, b] of [
      [{ from: 1000, span: 600 }, { from: 1300, span: 60 }],
      [{ from: 1000, span: 60 }, { from: 1000, span: 60 }],
      [{ from: 1000, span: 60 }, { from: 9000, span: 120 }],
      [{ from: 20000, span: 3600 }, { from: 0, span: 60 }],
      [{ from: 0, span: HOURS }, { from: 1300, span: 60 }],
    ] as const) {
      const way = steps(a, b);
      expect(way[0]!.from).toBeCloseTo(a.from, 3);
      expect(way[0]!.span).toBeCloseTo(a.span, 3);
      expect(way.at(-1)).toEqual(b);
      for (const [i, view] of way.entries()) {
        expect(view.from).toBeGreaterThanOrEqual(0);
        expect(view.from + view.span).toBeLessThanOrEqual(HOURS + 1e-6);
        const last = way[i - 1];
        // No step crosses more than a fraction of what's on screen.
        if (last) expect(Math.abs(middle(view) - middle(last))).toBeLessThan(0.1 * Math.max(view.span, last.span));
      }
    }
    expect(Math.max(...steps({ from: 1000, span: 60 }, { from: 9000, span: 60 }).map((view) => view.span))).toBeGreaterThan(3000);
  });

  it("zooms around the spot pointed at, up to the whole stream and back", () => {
    const view = viewAt(1000, 600, HOURS);
    const near = zoomed(view, -1, 1150, HOURS);
    expect((1150 - near.from) / near.span).toBeCloseTo(0.25);
    let out = view;
    for (let i = 0; i < 12; i++) out = zoomed(out, 1, 1150, HOURS);
    expect(out).toEqual({ from: 0, span: HOURS });
    expect(zoomed(out, -1, 1150, HOURS).span).toBe(3600);
  });

  it("turns the page as playing runs off its end, and centres where a jump lands", () => {
    const view = viewAt(600, 600, HOURS);
    expect(following(view, 900, HOURS)).toBe(view);
    expect(following(view, 1201, HOURS).from).toBeCloseTo(1171);
    expect(following(view, 9000, HOURS).from).toBe(8700);
  });

  it("names the ruler no closer than there's room for", () => {
    for (const span of [60, 600, 3600, HOURS]) expect((rulerStep(span, 1000) / span) * 1000).toBeGreaterThanOrEqual(84);
  });
});

describe("the sound's bars", () => {
  it("fills the height with the stream's loud parts, and keeps silence flat", () => {
    const bytes = Uint8Array.from({ length: 4000 }, (_, i) => (i < 2000 ? 180 : 90));
    const heights = barHeights(bytes);
    expect(heights[180]).toBe(1);
    expect(heights[90]).toBeLessThan(0.5);
    expect(heights[0]).toBe(0);
  });

  it("reads nothing past what has been read so far", () => {
    const bytes = new Uint8Array(16).fill(200);
    expect(heightsIn(bytes, barHeights(bytes), 0, 1)).toEqual([1, 1]);
    expect(heightsIn(bytes, barHeights(bytes), 100, 101)).toEqual([0, 0]);
  });
});

describe("the stream's line", () => {
  const chat = { every: 15, counts: Array.from({ length: 40 }, (_, i) => (i === 20 ? 90 : 3)) };
  const quiet = { bytes: new Uint8Array(600 * 8), heights: new Float32Array(256) };
  const line = (from: number, sound: typeof quiet | null, pace?: typeof chat) => livelyLine({ from, span: 120 }, 5, sound, pace, busiestOf(pace?.counts ?? []));
  const top = (points: { at: number; tall: number }[]) => points.reduce((best, point) => (point.tall > best.tall ? point : best));

  it("peaks where chat did, with or without the stream's sound", () => {
    for (const sound of [null, quiet]) expect(Math.abs(top(line(250, sound, chat)).at - 307.5)).toBeLessThanOrEqual(5);
    expect(top(line(250, null, chat)).tall).toBeGreaterThan(top(line(250, quiet, chat)).tall);
    expect(line(250, null)).toEqual([]);
  });

  it("reads the drawn line between its points, without a jump", () => {
    const points = [0, 0, 1, 0, 0].map((tall, index) => ({ at: index * 10, tall }));
    expect(lineAt(points, 20)).toBeCloseTo(0.75);
    expect(lineAt(points, 15)).toBeCloseTo(0.5);
    expect(lineAt(points, 14.999)).toBeCloseTo(lineAt(points, 15.001), 2);
    expect(lineAt(points, 0)).toBe(0);
  });

  it("keeps its points at the same seconds as the view moves, and covers the view", () => {
    const [here, moved] = [line(250, null, chat), line(253, null, chat)];
    const same = new Map(here.map((point) => [point.at, point.tall]));
    expect(moved.filter((point) => same.get(point.at) === point.tall).length).toBeGreaterThan(20);
    expect(here[0]!.at).toBeLessThan(250);
    expect(here.at(-1)!.at).toBeGreaterThan(370);
  });
});

describe("a clip marked by hand", () => {
  const limits = { least: 3, most: 120 };
  const made = (marked: Parameters<typeof markedStretch>[0], position: number, total = HOURS) => markedStretch(marked, position, 30, total, limits);

  it("takes the last seconds when nothing is marked", () => {
    expect(made({}, 100)).toEqual({ at: 70, seconds: 30 });
    expect(made({}, 10)).toEqual({ at: 0, seconds: 30 });
  });

  it("takes what's marked, and up to the playhead from a start alone", () => {
    expect(made({ start: 50, end: 62 }, 900)).toEqual({ at: 50, seconds: 12 });
    expect(made({ start: 50 }, 75)).toEqual({ at: 50, seconds: 25 });
    expect(made({ start: 50 }, 50)).toEqual({ at: 50, seconds: 30 });
    expect(made({ end: 90 }, 400)).toEqual({ at: 60, seconds: 30 });
  });

  it("is never too short, too long or past the stream's end", () => {
    expect(made({ start: 50, end: 51 }, 0).seconds).toBe(3);
    expect(made({ start: 0, end: 900 }, 0).seconds).toBe(120);
    expect(made({ start: HOURS - 1 }, HOURS)).toEqual({ at: HOURS - 3, seconds: 3 });
    expect(made({}, 5, 12)).toEqual({ at: 0, seconds: 12 });
  });

  it("moves one edge of a clip and keeps the other", () => {
    const moved = (edge: "start" | "end", at: number) => Object.values(movedEdge({ start: 200, end: 230 }, edge, at, 300, limits));
    expect(moved("start", 190)).toEqual([190, 230]);
    expect(moved("start", 229)).toEqual([227, 230]);
    expect(moved("start", 0)).toEqual([110, 230]);
    expect(moved("end", 201)).toEqual([200, 203]);
    expect(moved("end", 999)).toEqual([200, 300]);
    expect(Object.values(movedEdge({ start: 10, end: 30 }, "start", -5, 300, limits))).toEqual([0, 30]);
  });
});

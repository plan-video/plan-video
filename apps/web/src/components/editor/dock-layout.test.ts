/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";
import {
  LAYOUT_PRESET_IDS,
  PANEL_IDS,
  autoDock,
  dropTargetAt,
  movePanel,
  placeDock,
  presetLayout,
  readDock,
  readHidden,
  readSavedLayouts,
  resizeDock,
  spareHeight,
  withRestoredLayout,
  withSavedLayout,
  withTimelineHeight,
  type LayoutSnapshot,
  type DockNode,
  type DockSide,
  type PanelId,
  type Rect,
  type Size,
} from "./dock-layout";

const FRAME: Size = { width: 1600, height: 900 };
/** Panels either side of the canvas, over the timeline. */
const DEFAULT_DOCK: DockNode = {
  dir: "col",
  size: 0,
  children: [
    { dir: "row", size: 0, children: [{ panel: "assets", size: 264 }, { panel: "canvas", size: 0 }, { panel: "inspector", size: 308 }] },
    { dir: "row", size: 234, children: [{ panel: "timeline", size: 0 }, { panel: "mixer", size: 308 }] },
  ],
};
const SIDES: DockSide[] = ["left", "right", "top", "bottom", "center"];

function rectsOf(dock: DockNode, frame: Size = FRAME): Record<PanelId, Rect> {
  return placeDock(dock, frame).panels as Record<PanelId, Rect>;
}

function expectTiled(panels: Partial<Record<PanelId, Rect>>, frame: Size, count: number = PANEL_IDS.length) {
  const rects = Object.values(panels);
  expect(rects).toHaveLength(count);
  const area = rects.reduce((total, rect) => total + rect.width * rect.height, 0);
  expect(area).toBe(frame.width * frame.height);
  for (const rect of rects) {
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(frame.width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(frame.height);
    for (const other of rects) {
      if (other === rect) continue;
      const apart = rect.x + rect.width <= other.x || other.x + other.width <= rect.x
        || rect.y + rect.height <= other.y || other.y + other.height <= rect.y;
      expect(apart).toBe(true);
    }
  }
}

describe("placeDock", () => {
  it("gives the canvas whatever the fixed panels leave", () => {
    const wide = rectsOf(DEFAULT_DOCK);
    expect(wide.assets.width).toBe(264);
    expect(wide.inspector.width).toBe(308);
    expect(wide.timeline.height).toBe(234);
    expect(wide.canvas.width).toBe(1600 - 264 - 308);

    const narrow = rectsOf(DEFAULT_DOCK, { width: 1200, height: 900 });
    expect(narrow.assets.width).toBe(264);
    expect(narrow.canvas.width).toBe(1200 - 264 - 308);
  });

  it("shrinks the fixed panels only once the canvas reaches its minimum", () => {
    const panels = rectsOf(DEFAULT_DOCK, { width: 850, height: 900 });
    expect(panels.canvas.width).toBe(320);
    expect(panels.assets.width).toBeLessThan(264);
    expect(panels.assets.width).toBeGreaterThanOrEqual(240);
    expectTiled(panels, { width: 850, height: 900 });
  });

  it("still tiles the frame when it is smaller than every minimum", () => {
    const frame = { width: 300, height: 200 };
    expectTiled(placeDock(DEFAULT_DOCK, frame).panels, frame);
  });

  it("collapses the timeline to its ruler and steps the mixer out", () => {
    const { panels, handles } = placeDock(DEFAULT_DOCK, FRAME, { foldedHeight: 40 });
    expect(panels.timeline).toEqual({ x: 0, y: 860, width: 1600, height: 40 });
    expect(panels.mixer).toBeUndefined();
    expect(panels.canvas!.height).toBe(860);
    expect(handles.filter((handle) => handle.dir === "col")).toEqual([expect.objectContaining({ folded: "b" })]);
    expectTiled(panels, FRAME, 4);
  });

  it("drags a collapsed timeline open from its edge", () => {
    const handle = placeDock(DEFAULT_DOCK, FRAME, { foldedHeight: 40 }).handles.find((candidate) => candidate.dir === "col")!;
    const opened = rectsOf(resizeDock(DEFAULT_DOCK, handle, -260));
    expect(opened.timeline.height).toBe(300);
    expect(opened.mixer.height).toBe(300);
    expectTiled(opened, FRAME);
  });

  it("collapses a timeline that sits alone in a column, keeping the mixer", () => {
    const dock = movePanel(DEFAULT_DOCK, "mixer", { panel: "assets", side: "bottom" }, FRAME);
    const { panels } = placeDock(dock, FRAME, { foldedHeight: 40 });
    expect(panels.timeline!.height).toBe(40);
    expect(panels.mixer).toBeDefined();
    expectTiled(panels, FRAME);
  });

  it("leaves the timeline open when collapsing it would crush the panels beside it", () => {
    const dock = movePanel(DEFAULT_DOCK, "timeline", { panel: "canvas", side: "left" }, FRAME);
    const { panels } = placeDock(dock, FRAME, { foldedHeight: 40 });
    expect(panels.canvas!.height).toBe(panels.timeline!.height);
    expect(panels.timeline!.height).toBeGreaterThan(40);
    expectTiled(panels, FRAME);
  });

  it("widens a panel to a required width and hands the room back afterwards", () => {
    expect(placeDock(DEFAULT_DOCK, FRAME, { minWidths: { inspector: 360 } }).panels.inspector!.width).toBe(360);
    expect(rectsOf(DEFAULT_DOCK).inspector.width).toBe(308);
  });
});

describe("resizeDock", () => {
  const handleBetween = (dock: DockNode, a: PanelId, b: PanelId) => {
    const { handles, panels } = placeDock(dock, FRAME);
    const edge = panels[a]!.x + panels[a]!.width;
    const handle = handles.find((h) => h.dir === "row" && Math.abs(h.rect.x + h.rect.width / 2 - edge) < 1
      && h.rect.y === panels[a]!.y && panels[b]!.x === edge);
    if (!handle) throw new Error(`no handle between ${a} and ${b}`);
    return handle;
  };

  it("moves the shared edge and leaves the other panels alone", () => {
    const next = resizeDock(DEFAULT_DOCK, handleBetween(DEFAULT_DOCK, "assets", "canvas"), 100);
    const panels = rectsOf(next);
    expect(panels.assets.width).toBe(364);
    expect(panels.canvas.x).toBe(364);
    expect(panels.inspector.width).toBe(308);
  });

  it("stops at both panels' minimum sizes", () => {
    const handle = handleBetween(DEFAULT_DOCK, "assets", "canvas");
    expect(rectsOf(resizeDock(DEFAULT_DOCK, handle, -9999)).assets.width).toBe(240);
    expect(rectsOf(resizeDock(DEFAULT_DOCK, handle, 9999)).canvas.width).toBe(320);
  });

  it("keeps the shared width when both panels hold a fixed size", () => {
    const dock = movePanel(DEFAULT_DOCK, "inspector", { panel: "canvas", side: "left" }, FRAME);
    const panels = rectsOf(resizeDock(dock, handleBetween(dock, "assets", "inspector"), 9999));
    expect(panels.inspector.width).toBe(260);
    expect(panels.assets.width).toBe(264 + 308 - 260);
    expect(panels.canvas.width).toBe(rectsOf(dock).canvas.width);
  });

  it("never saves a negative size, even in a window too small for both panels", () => {
    const frame = { width: 300, height: 200 };
    for (const handle of placeDock(DEFAULT_DOCK, frame).handles) {
      for (const delta of [9999, -9999]) {
        const next = resizeDock(DEFAULT_DOCK, handle, delta);
        expect(readDock(next)).toBe(next);
      }
    }
  });

  it("resizes the timeline row from the handle above it", () => {
    const { handles } = placeDock(DEFAULT_DOCK, FRAME);
    const handle = handles.find((h) => h.dir === "col")!;
    expect(rectsOf(resizeDock(DEFAULT_DOCK, handle, -100)).timeline.height).toBe(334);
    expect(rectsOf(resizeDock(DEFAULT_DOCK, handle, 9999)).timeline.height).toBe(120);
    expect(rectsOf(resizeDock(DEFAULT_DOCK, handle, -9999)).canvas.height).toBe(200);
  });
});

describe("movePanel", () => {
  it("keeps every panel exactly once and tiles the frame after any move", () => {
    for (const panel of PANEL_IDS) {
      for (const target of [...PANEL_IDS, null]) {
        for (const side of SIDES) {
          const next = movePanel(DEFAULT_DOCK, panel, { panel: target, side }, FRAME);
          expect(readDock(next)).toBe(next);
          expectTiled(placeDock(next, FRAME).panels, FRAME);
        }
      }
    }
  });

  it("keeps tiling across a chain of moves", () => {
    let dock: DockNode = DEFAULT_DOCK;
    const steps = PANEL_IDS.flatMap((panel, i) => SIDES.map((side, j) => ({
      panel,
      target: PANEL_IDS[(i + j + 1) % PANEL_IDS.length]!,
      side,
    })));
    for (const { panel, target, side } of steps) {
      dock = movePanel(dock, panel, { panel: target, side }, FRAME);
      expect(readDock(dock)).toBe(dock);
      expectTiled(placeDock(dock, FRAME).panels, FRAME);
    }
  });

  it("swaps two sidebars when dropped in the middle, each keeping its width", () => {
    const panels = rectsOf(movePanel(DEFAULT_DOCK, "assets", { panel: "inspector", side: "center" }, FRAME));
    expect(panels.inspector).toMatchObject({ x: 0, width: 308 });
    expect(panels.assets).toMatchObject({ x: 1600 - 264, width: 264 });
  });

  it("keeps the canvas big when it swaps with the timeline", () => {
    const panels = rectsOf(movePanel(DEFAULT_DOCK, "timeline", { panel: "canvas", side: "center" }, FRAME));
    expect(panels.timeline).toMatchObject({ y: 0, height: 234 });
    expect(panels.canvas).toMatchObject({ y: 234, height: 900 - 234 });
  });

  it("puts a panel beside its target, taking the room from that target", () => {
    const panels = rectsOf(movePanel(DEFAULT_DOCK, "inspector", { panel: "canvas", side: "left" }, FRAME));
    expect(panels.assets).toMatchObject({ x: 0, width: 264 });
    expect(panels.inspector).toMatchObject({ x: 264, width: 308 });
    expect(panels.canvas).toMatchObject({ x: 264 + 308, width: 1600 - 264 - 308 });
  });

  it("stacks a panel over its target when dropped on the top edge", () => {
    const panels = rectsOf(movePanel(DEFAULT_DOCK, "mixer", { panel: "inspector", side: "top" }, FRAME));
    expect(panels.mixer).toMatchObject({ x: 1600 - 308, y: 0, width: 308 });
    expect(panels.inspector.y).toBe(panels.mixer.height);
    expect(panels.timeline.width).toBe(1600);
  });

  it("spans a panel along the whole frame edge", () => {
    const panels = rectsOf(movePanel(DEFAULT_DOCK, "inspector", { panel: null, side: "right" }, FRAME));
    expect(panels.inspector).toEqual({ x: 1600 - 308, y: 0, width: 308, height: 900 });
    expect(panels.mixer.x + panels.mixer.width).toBe(1600 - 308);
  });

  it("lets the panel left behind fill the gap", () => {
    const panels = rectsOf(movePanel(DEFAULT_DOCK, "mixer", { panel: null, side: "left" }, FRAME));
    expect(panels.timeline.x).toBe(panels.mixer.width);
    expect(panels.timeline.width).toBe(1600 - panels.mixer.width);
  });

  it("does not touch the layout when dropped on itself", () => {
    expect(movePanel(DEFAULT_DOCK, "canvas", { panel: "canvas", side: "left" }, FRAME)).toBe(DEFAULT_DOCK);
  });

  it("stays out of the saved sizes of a collapsed timeline", () => {
    const moved = movePanel(DEFAULT_DOCK, "assets", { panel: "inspector", side: "center" }, FRAME);
    expect(placeDock(moved, FRAME).panels.timeline!.height).toBe(234);
  });
});

describe("dropTargetAt", () => {
  const panels = rectsOf(DEFAULT_DOCK);

  it("reads the frame's outer edge as a whole-side drop", () => {
    expect(dropTargetAt(panels, FRAME, { x: 4, y: 300 }, "inspector")).toEqual({ panel: null, side: "left" });
    expect(dropTargetAt(panels, FRAME, { x: 2000, y: 300 }, "assets")).toEqual({ panel: null, side: "right" });
  });

  it("reads a panel's edges as beside it and its middle as a swap", () => {
    const { canvas } = panels;
    const at = (fx: number, fy: number) => ({ x: canvas.x + canvas.width * fx, y: canvas.y + canvas.height * fy });
    expect(dropTargetAt(panels, FRAME, at(0.1, 0.5), "assets")).toEqual({ panel: "canvas", side: "left" });
    expect(dropTargetAt(panels, FRAME, at(0.5, 0.9), "assets")).toEqual({ panel: "canvas", side: "bottom" });
    expect(dropTargetAt(panels, FRAME, at(0.5, 0.5), "assets")).toEqual({ panel: "canvas", side: "center" });
  });

  it("offers nothing over the panel being dragged", () => {
    expect(dropTargetAt(panels, FRAME, { x: 100, y: 200 }, "assets")).toBeNull();
  });
});

describe("readDock", () => {
  const leaves = (names: string[]) => names.map((panel) => ({ panel, size: 100 }));

  it("keeps a saved layout that holds every panel once", () => {
    const saved = { dir: "row", size: 0, children: leaves([...PANEL_IDS]) };
    expect(readDock(saved)).toBe(saved);
  });

  it.each([
    ["nothing", null],
    ["an old format", { timelineHeight: 200 }],
    ["a missing panel", { dir: "row", size: 0, children: leaves(["assets", "canvas", "inspector", "timeline"]) }],
    ["a repeated panel", { dir: "row", size: 0, children: leaves(["assets", "canvas", "inspector", "timeline", "mixer", "mixer"]) }],
    ["an unknown panel", { dir: "row", size: 0, children: leaves(["assets", "canvas", "inspector", "timeline", "mixer", "chat"]) }],
    ["a broken size", { dir: "row", size: 0, children: [...leaves(["assets", "canvas", "inspector", "timeline"]), { panel: "mixer", size: "wide" }] }],
    ["a negative size", { dir: "row", size: 0, children: [...leaves(["assets", "canvas", "inspector", "timeline"]), { panel: "mixer", size: -5 }] }],
    ["an unknown direction", { dir: "diagonal", size: 0, children: leaves([...PANEL_IDS]) }],
    ["a split of one", { dir: "row", size: 0, children: [{ dir: "col", size: 0, children: leaves([...PANEL_IDS]) }] }],
  ])("turns away %s", (_name, saved) => {
    expect(readDock(saved)).toBeNull();
  });
});

describe("withTimelineHeight", () => {
  const colHandle = (dock: DockNode) => placeDock(dock, FRAME).handles.find((handle) => handle.dir === "col")!;

  it("gives a squeezed timeline its height back and leaves the other panels alone", () => {
    const squeezed = resizeDock(DEFAULT_DOCK, colHandle(DEFAULT_DOCK), 400);
    expect(rectsOf(squeezed).timeline.height).toBe(120);
    const panels = rectsOf(withTimelineHeight(squeezed, 300));
    expect(panels.timeline.height).toBe(300);
    expect(panels.mixer.height).toBe(300);
    expect(panels.assets.width).toBe(264);
    expect(panels.inspector.width).toBe(308);
    expectTiled(panels, FRAME);
  });

  it("finds the timeline's own column in a layout someone rearranged", () => {
    const { dock } = presetLayout("sidebars", FRAME);
    const panels = rectsOf(withTimelineHeight(dock, 300));
    expect(panels.timeline.height).toBe(300);
    expect(panels.mixer.height).toBe(234);
    expect(panels.assets.width).toBe(264);
  });

  it("leaves a timeline that fills its column as it is", () => {
    const dock: DockNode = { dir: "row", size: 0, children: [{ panel: "canvas", size: 0 }, { panel: "timeline", size: 500 }] };
    expect(withTimelineHeight(dock, 300)).toBe(dock);
  });
});

describe("autoDock", () => {
  const frames = [{ width: 1024, height: 640 }, { width: 1440, height: 850 }, { width: 1728, height: 1000 }, { width: 2560, height: 1380 }];

  it("gives an upright video the window's full height, wide enough for it", () => {
    for (const frame of frames) {
      const panels = rectsOf(autoDock(frame, false), frame);
      expect(panels.canvas).toMatchObject({ y: 0, height: frame.height });
      expect(panels.canvas.x + panels.canvas.width).toBe(frame.width);
      expect(panels.canvas.width).toBeLessThanOrEqual(Math.max(320, frame.width * 0.33));
      expect(panels.timeline.width + panels.mixer.width).toBe(frame.width - panels.canvas.width);
      expectTiled(panels, frame);
    }
  });

  it("keeps the tools centred beside an upright video, over a timeline that fits four layers", () => {
    for (const frame of frames) {
      const { inspector, canvas, timeline } = placeDock(autoDock(frame, false), frame, { hidden: ["mixer"] }).panels;
      expect(Math.abs(inspector!.width - canvas!.width)).toBeLessThanOrEqual(1);
      expect(timeline!.height).toBeGreaterThanOrEqual(290);
      expect(timeline!.height).toBeLessThan(inspector!.height);
    }
  });

  it("gives a wide video the biggest share of the width, over the timeline", () => {
    for (const frame of frames) {
      const panels = rectsOf(autoDock(frame, true), frame);
      expect(panels.canvas.width).toBeGreaterThan(panels.inspector.width);
      expect(panels.canvas.width).toBeGreaterThan(rectsOf(autoDock(frame, false), frame).canvas.width);
      expect(panels.timeline.width + panels.mixer.width).toBe(frame.width);
      expectTiled(panels, frame);
    }
  });

  it("fits a 16:9 video to its panel on both sides at once", () => {
    for (const frame of [...frames, { width: 1728, height: 890 }, { width: 1280, height: 620 }]) {
      const { canvas, timeline } = rectsOf(autoDock(frame, true), frame);
      expect(Math.abs(spareHeight(canvas, 16 / 9))).toBeLessThanOrEqual(1.5);
      expect(timeline.height).toBeGreaterThanOrEqual(290);
    }
  });

  it("has Properties and the Library first, then the tools, then the preview", () => {
    for (const wide of [false, true]) {
      const { inspector, assets, canvas } = rectsOf(autoDock(FRAME, wide));
      expect(inspector.x).toBe(0);
      expect(assets.x).toBe(inspector.width);
      expect(canvas.x).toBe(assets.x + assets.width);
    }
  });

  it("resets the timeline's height beside a full-height canvas too", () => {
    const panels = rectsOf(withTimelineHeight(autoDock(FRAME, false), 300));
    expect(panels.timeline.height).toBe(300);
    expect(panels.canvas.height).toBe(900);
  });
});

describe("presetLayout", () => {
  it.each([...LAYOUT_PRESET_IDS])("%s holds every panel and tiles any window", (id) => {
    for (const frame of [FRAME, { width: 2500, height: 1380 }, { width: 960, height: 600 }]) {
      const { dock } = presetLayout(id, frame);
      expect(readDock(dock)).toBe(dock);
      expectTiled(placeDock(dock, frame).panels, frame);
    }
  });

  it("gives the timeline most of the height in timeline focus, on any screen", () => {
    for (const frame of [FRAME, { width: 2500, height: 1380 }]) {
      const panels = rectsOf(presetLayout("timeline", frame).dock, frame);
      expect(panels.timeline.height).toBeGreaterThan(panels.inspector.height);
    }
  });

  it("leaves the canvas more room in canvas focus than the default", () => {
    const panels = rectsOf(presetLayout("canvas", FRAME).dock);
    expect(panels.canvas.width).toBeGreaterThan(rectsOf(autoDock(FRAME, false)).canvas.width);
    expect(panels.canvas.height).toBeGreaterThan(rectsOf(autoDock(FRAME, true)).canvas.height);
  });

  it("runs both sidebars the full height in tall sidebars, and still collapses the timeline", () => {
    const { dock } = presetLayout("sidebars", FRAME);
    const panels = rectsOf(dock);
    expect(panels.assets.height).toBe(900);
    expect(panels.inspector.height + panels.mixer.height).toBe(900);
    expect(panels.mixer.height).toBe(234);
    expect(panels.inspector.height).toBe(900 - 234);
    expect(placeDock(dock, FRAME, { foldedHeight: 40 }).panels.timeline!.height).toBe(40);
  });
});

describe("saved layouts", () => {
  const snapshot: LayoutSnapshot = { dock: DEFAULT_DOCK, toolbarSlot: "top", hidden: ["mixer"] };
  const other: LayoutSnapshot = { dock: presetLayout("sidebars", FRAME).dock, toolbarSlot: "bottom", hidden: [] };

  it("adds a new name and tidies its spaces", () => {
    const { layouts, id } = withSavedLayout([], "  Reels  ", snapshot, "a");
    expect(id).toBe("a");
    expect(layouts).toEqual([{ ...snapshot, id: "a", name: "Reels" }]);
  });

  it("updates a layout saved under the same name, whatever its case, in its place", () => {
    const first = withSavedLayout([], "Reels", snapshot, "a").layouts;
    const two = withSavedLayout(first, "Long videos", snapshot, "b").layouts;
    const { layouts, id } = withSavedLayout(two, "reels", other, "c");
    expect(id).toBe("a");
    expect(layouts.map((layout) => layout.name)).toEqual(["reels", "Long videos"]);
    expect(layouts[0]!.dock).toBe(other.dock);
  });

  it("puts a deleted layout back where it was, keeping what was saved since", () => {
    const a = { ...snapshot, id: "a", name: "A" };
    const b = { ...snapshot, id: "b", name: "B" };
    const c = { ...snapshot, id: "c", name: "C" };
    expect(withRestoredLayout([a, c], b, 1)).toEqual([a, b, c]);
    expect(withRestoredLayout([], b, 3)).toEqual([b]);
  });

  it("does not bring a deleted layout back over one that took its name or id", () => {
    const old = { ...snapshot, id: "a", name: "Reels" };
    const taken = [{ ...other, id: "b", name: "reels" }];
    expect(withRestoredLayout(taken, old, 0)).toBe(taken);
    const same = [old];
    expect(withRestoredLayout(same, old, 0)).toBe(same);
  });

  it("keeps the good layouts when one saved entry is broken", () => {
    const good = { ...snapshot, id: "a", name: "Reels" };
    const saved = [
      good,
      null,
      { ...snapshot, id: "b" },
      { ...snapshot, id: "c", name: "   " },
      { ...snapshot, name: "No id" },
      { ...good, name: "Same id" },
      { ...snapshot, id: "d", name: "Broken", dock: { dir: "row", size: 0, children: [] } },
    ];
    expect(readSavedLayouts(saved)).toEqual([good]);
    expect(readSavedLayouts("nope")).toEqual([]);
  });

  it("fills in what an older saved layout lacks", () => {
    const [layout] = readSavedLayouts([{ id: "a", name: "Reels", dock: DEFAULT_DOCK }]);
    expect(layout).toMatchObject({ toolbarSlot: "bottom", hidden: [] });
  });
});

describe("hidden sections", () => {
  it("gives a hidden section's room to the canvas and keeps the others in place", () => {
    const { panels, handles } = placeDock(DEFAULT_DOCK, FRAME, { hidden: ["inspector"] });
    expect(panels.inspector).toBeUndefined();
    expect(panels.assets!.width).toBe(264);
    expect(panels.canvas!.width).toBe(1600 - 264);
    expect(handles.filter((handle) => handle.dir === "row" && handle.rect.y === 0)).toHaveLength(1);
    expectTiled(panels, FRAME, 4);
  });

  it("lets the mixer take the whole row when the timeline beside it is hidden", () => {
    const { panels } = placeDock(DEFAULT_DOCK, FRAME, { hidden: ["timeline"] });
    expect(panels.mixer).toMatchObject({ x: 0, width: 1600, height: 234 });
    expectTiled(panels, FRAME, 4);
  });

  it("drops a row with everything in it hidden, and its handle", () => {
    const { panels, handles } = placeDock(DEFAULT_DOCK, FRAME, { hidden: ["timeline", "mixer"] });
    expect(panels.canvas!.height).toBe(900);
    expect(handles.filter((handle) => handle.dir === "col")).toHaveLength(0);
    expectTiled(panels, FRAME, 3);
  });

  it("leaves only the canvas when everything else is hidden", () => {
    const { panels, handles } = placeDock(DEFAULT_DOCK, FRAME, { hidden: ["assets", "inspector", "timeline", "mixer"] });
    expect(panels.canvas).toEqual({ x: 0, y: 0, ...FRAME });
    expect(handles).toHaveLength(0);
  });

  it("does not collapse a hidden timeline's row onto the mixer", () => {
    const { panels } = placeDock(DEFAULT_DOCK, FRAME, { hidden: ["timeline"], foldedHeight: 40 });
    expect(panels.mixer!.height).toBe(234);
  });

  it("brings a section back at the size and place it had", () => {
    const hiddenThenShown = rectsOf(placeDock(DEFAULT_DOCK, FRAME, { hidden: ["assets"] }).baked);
    expect(hiddenThenShown).toEqual(rectsOf(DEFAULT_DOCK));
  });

  it("keeps sections hidden while others move, and tiles the frame", () => {
    const dock = movePanel(DEFAULT_DOCK, "assets", { panel: "canvas", side: "right" }, FRAME);
    expectTiled(placeDock(dock, FRAME, { hidden: ["mixer"] }).panels, FRAME, 4);
  });

  it("reads saved hidden sections, never the canvas or anything unknown", () => {
    expect(readHidden(["mixer", "canvas", "chat", "mixer", 4])).toEqual(["mixer"]);
    expect(readHidden("mixer")).toEqual([]);
  });
});

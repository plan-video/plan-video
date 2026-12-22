/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Dragging a layer of a Photoshop template at the screen's own pace. drawPsd composites every layer each time; here
// what's under the dragged layer, what's over it and the layer itself are drawn once, and each frame only stacks
// them again where the layer was and went.

import { lookUpOnCard } from "@/lib/lookup-gl";
import { STILL, around, isShown, keepsMask, layersOf, lookupOf, overlapOf, painterOf, picturesOf, shifted, shiftsOf, within, type Box, type PsdDesign, type PsdLayer, type PsdPart, type PsdTools, type Shift } from "@/lib/psd-template";

/** Draws one frame: the thumbnail with the dragged layer sent `by` from where the design has it. */
export type DragFrame = (target: CanvasRenderingContext2D, by: Shift) => void;
/** Draws one group's layers, or the whole thumbnail's, within `cut`, in pixels. */
type Level = (target: CanvasRenderingContext2D, by: Shift, cut: Box) => void;

/** How long, in milliseconds, a resized layer may take to be drawn afresh on every frame; a slower one is stretched. */
const FRESH = 10;
/** The furthest one is stretched before it's drawn afresh all the same, as a power of e. */
const STRETCH = 0.2;

const outward = (box: Box): Box => {
  const [x, y] = [Math.floor(box.x) - 1, Math.floor(box.y) - 1];
  return { x, y, w: Math.ceil(box.x + box.w) + 1 - x, h: Math.ceil(box.y + box.h) + 1 - y };
};

/** The groups around the layer at `path`, outermost first, and the layer. */
export function chainOf(layers: readonly PsdLayer[], path: string): PsdLayer[] | null {
  for (const layer of layers) {
    if (layer.path === path) return [layer];
    const inner = layer.children && chainOf(layer.children, path);
    if (inner) return [layer, ...inner];
  }
  return null;
}

/** Ready to drag the layer at `path`, or null when it isn't drawn on its own. */
export async function dragPsd(design: PsdDesign, path: string, tools: PsdTools, scale = 1): Promise<DragFrame | null> {
  const layers = layersOf(design);
  const chain = chainOf(layers, path);
  if (!chain || chain.some((layer) => (layer.clip && !layer.inside) || !isShown(design, layer))) return null;
  const pictures = await picturesOf(design, tools);
  const whole: Box = { x: 0, y: 0, w: Math.round(design.template.width * scale), h: Math.round(design.template.height * scale) };
  const shifts = shiftsOf(design);
  const still = painterOf(design, pictures, tools, scale, whole, shifts);
  const live = painterOf(design, pictures, tools, scale, whole, shifts, false);
  const ink = still.inkOf(chain.at(-1)!);
  if (!ink) return null;
  const sent = (by: Shift, region: Box) => painterOf(design, pictures, tools, scale, region, new Map([...shifts].map(([path, shift]) => [path, within(by, shift)])));
  /** Where the dragged layer leaves ink, in pixels. Its shadows keep their size when it's resized, unless it's stretched. */
  const inkAt = (by: Shift): Box => {
    const box = around([shifted(by, ink), by.s === 1 ? null : sent(by, whole).inkOf(chain.at(-1)!)].filter((one) => one !== null))!;
    return outward({ x: box.x * scale, y: box.y * scale, w: box.w * scale, h: box.h * scale });
  };

  /** `canvas` as one the graphics card keeps, so drawing it again costs nothing. */
  const kept = (canvas: HTMLCanvasElement) => {
    const copy = document.createElement("canvas");
    [copy.width, copy.height] = [canvas.width, canvas.height];
    copy.getContext("2d")!.drawImage(canvas, 0, 0);
    return copy;
  };
  const put = (target: CanvasRenderingContext2D, parts: readonly PsdPart[]) => {
    for (const part of parts) {
      target.globalAlpha = part.alpha;
      target.globalCompositeOperation = part.blend;
      target.drawImage(part.canvas, part.x, part.y);
    }
    target.globalAlpha = 1;
    target.globalCompositeOperation = "source-over";
  };
  const flat = (list: readonly PsdLayer[]) => {
    const { canvas, context } = still.surface();
    still.stack(context, list);
    return kept(canvas);
  };
  const clippedTo = (list: readonly PsdLayer[], at: number) => {
    let end = at + 1;
    while (list[end]?.clip) end++;
    return { end, clipped: list.slice(at + 1, end).filter((layer) => isShown(design, layer)) };
  };

  const look = (layer: PsdLayer): Level | null => {
    const table = lookupOf(layer);
    if (!table) return null;
    return (target, _, cut) => {
      const seen = layer.mask ? null : lookUpOnCard(target.canvas, table, layer.opacity);
      if (seen) {
        target.clearRect(cut.x, cut.y, cut.w, cut.h);
        target.drawImage(seen, 0, 0);
        return;
      }
      still.adjust(target, layer, cut);
    };
  };

  /** Everything in `list`, drawn once: what only lies on top is one picture, blends and looks go on in turn. */
  const over = (list: readonly PsdLayer[]): Level[] => {
    const steps: Level[] = [];
    let run: PsdLayer[] = [];
    const settle = () => {
      if (!run.length) return;
      const canvas = flat(run);
      steps.push((target) => target.drawImage(canvas, 0, 0));
      run = [];
    };
    for (let at = 0; at < list.length; ) {
      const layer = list[at];
      const { end, clipped } = clippedTo(list, at);
      const item = list.slice(at, end);
      at = end;
      if (!isShown(design, layer)) continue;
      if (layer.kind !== "lookup" && layer.blend === "source-over" && (layer.shadows ?? []).every((one) => one.blend === "source-over")) {
        run.push(...item);
        continue;
      }
      settle();
      if (layer.kind === "lookup") {
        const step = look(layer);
        if (step) steps.push(step);
        continue;
      }
      const parts = still.partsOf(layer, clipped).map((part) => ({ ...part, canvas: kept(part.canvas) }));
      steps.push((target) => put(target, parts));
    }
    settle();
    return steps;
  };

  /** The dragged layer: drawn once and sent along, and drawn again at each new size while that's quick. */
  const dragged = (layer: PsdLayer, clipped: readonly PsdLayer[]): Level => {
    // A drag can bring in at most a thumbnail's worth of what hangs over each edge.
    const reach = { x: -whole.w, y: -whole.h, w: whole.w * 3, h: whole.h * 3 };
    const draw = (by: Shift) => {
      const region = overlapOf(inkAt(by), reach);
      const started = performance.now();
      const parts = region ? sent(by, region).partsOf(layer, clipped) : [];
      const made = parts.map((part) => ({ ...part, canvas: kept(part.canvas), x: part.x + region!.x, y: part.y + region!.y }));
      return { by, parts: made, took: performance.now() - started };
    };
    let drawn = draw(STILL);
    return (target, by) => {
      if (drawn.by.s !== by.s && (drawn.took < FRESH || Math.abs(Math.log(by.s / drawn.by.s)) > STRETCH)) drawn = draw(by);
      const s = by.s / drawn.by.s;
      target.save();
      target.transform(s, 0, 0, s, (by.x - s * drawn.by.x) * scale, (by.y - s * drawn.by.y) * scale);
      put(target, drawn.parts);
      target.restore();
    };
  };

  /** The box the dragged picture is kept inside, with everything in it. */
  const boxed = (base: PsdLayer, clipped: readonly PsdLayer[]): Level => {
    const path = chain.at(-1)!.path;
    const box = still.inkOf(base);
    const region = box && overlapOf(outward({ x: box.x * scale, y: box.y * scale, w: box.w * scale, h: box.h * scale }), whole);
    if (!region || !isShown(design, base)) return () => {};
    return (target, by) => {
      const painter = painterOf(design, pictures, tools, scale, region, new Map([...shifts, [path, within(by, shifts.get(path)!)]]), false);
      put(target, painter.partsOf(base, clipped).map((part) => ({ ...part, x: part.x + region.x, y: part.y + region.y })));
    };
  };

  /** Whether a group goes on as it is, so a change in one part of it shows in that part only. */
  let spreads = false;
  const group = (layer: PsdLayer, clipped: readonly PsdLayer[], inner: Level): Level => {
    if (layer.fill || layer.gradients || layer.shadows || layer.rim || clipped.length || keepsMask(design, layer)) {
      spreads = true;
      return (target, by) => put(target, live.partsOf(layer, clipped, (own) => inner(own, by, whole)));
    }
    const { canvas, context } = live.surface();
    const parts = [{ canvas, x: 0, y: 0, alpha: layer.opacity, blend: layer.blend }];
    return (target, by, cut) => {
      inner(context, by, cut);
      put(target, parts);
    };
  };

  const level = (list: readonly PsdLayer[], depth: number): Level => {
    const layer = chain[depth];
    let at = list.indexOf(layer);
    while (at > 0 && list[at].clip) at--;
    const { end, clipped } = clippedTo(list, at);
    const under = flat(list.slice(0, at));
    const steps = [layer.clip ? boxed(list[at], clipped) : depth === chain.length - 1 ? dragged(layer, clipped) : group(layer, clipped, level(layer.children!, depth + 1)), ...over(list.slice(end))];
    return (target, by, cut) => {
      target.save();
      target.setTransform(1, 0, 0, 1, 0, 0);
      target.beginPath();
      target.rect(cut.x, cut.y, cut.w, cut.h);
      target.clip();
      target.clearRect(cut.x, cut.y, cut.w, cut.h);
      target.drawImage(under, 0, 0);
      for (const step of steps) step(target, by, cut);
      target.restore();
    };
  };

  const draw = level(layers, 0);
  let was: Box | null = null;
  return (target, by) => {
    const now = inkAt(by);
    const cut = was && !spreads ? overlapOf(around([was, now])!, whole) : whole;
    was = now;
    if (cut) draw(target, by, cut);
  };
}

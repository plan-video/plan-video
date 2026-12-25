/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Web Animations, so nothing remounts; skipped for reduced motion.

const ENTER_MS = 120;
const EASE_OUT = "cubic-bezier(0.2, 0, 0, 1)";

export function prefersLessMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Crossfades the window to what `change` does. Colour fades wait it out: they'd start from the old colours, over the new ones. */
export function smoothly(change: () => void | Promise<void>, rootClass?: string) {
  const root = document.documentElement;
  const classes = rootClass ? ["no-fades", rootClass] : ["no-fades"];
  // Before the transition starts: it photographs the old page straight away.
  root.classList.add(...classes);
  const release = () => root.classList.remove(...classes);
  if (prefersLessMotion() || !document.startViewTransition) {
    const settle = () => requestAnimationFrame(() => requestAnimationFrame(release));
    void Promise.resolve(change()).then(settle, settle);
    return;
  }
  void document.startViewTransition(change).finished.then(release, release);
}

const entering = new WeakMap<Element, Animation>();

/** Cancelled once it ends or another starts, so an entrance can never leave content invisible at its first frame. */
export function playEnter(element: Element | undefined, distance = 3, { sideways = false, ms = ENTER_MS } = {}) {
  if (!element || typeof element.animate !== "function" || prefersLessMotion()) return;
  entering.get(element)?.cancel();
  const animation = element.animate(
    [
      { opacity: 0, transform: distance ? `translate${sideways ? "X" : "Y"}(${distance}px)` : "none" },
      { opacity: 1, transform: "none" },
    ],
    { duration: ms, easing: EASE_OUT, fill: "none" },
  );
  entering.set(element, animation);
  const release = () => {
    animation.cancel();
    if (entering.get(element) === animation) entering.delete(element);
  };
  animation.onfinish = release;
  // A backstop for a timeline that never ends, like a tab hidden mid-fade.
  window.setTimeout(release, ms + 400);
}

/** The editor's panels sliding to new places. */
export const PANELS_MOVE_MS = 300;
export const PANELS_EASE = "cubic-bezier(0.4, 0, 0.2, 1)";

const PANEL_MS = 180;
const PANEL_SHIFT = 10;

/** What a panel's tab opens comes in from that tab's side: `side` above 0 is the right. */
export function playTabEnter(element: Element | undefined, side: number) {
  playEnter(element, Math.sign(side) * PANEL_SHIFT, { sideways: true, ms: PANEL_MS });
}

const FOLD_MS = 180;

/** Slides an element open, or shut and then calls `done`. */
export function playFold(element: HTMLElement | undefined, opening: boolean, done?: () => void) {
  if (!element || typeof element.animate !== "function" || prefersLessMotion()) return done?.();
  // Pressed again on the way, it turns around where it is.
  const now = getComputedStyle(element);
  const under = entering.get(element);
  const from = { height: under ? now.height : "0px", opacity: under ? now.opacity : 0, paddingBottom: under ? now.paddingBottom : "0px" };
  under?.cancel();
  const open = { height: `${element.offsetHeight}px`, opacity: 1, paddingBottom: getComputedStyle(element).paddingBottom };
  const frames = opening ? [from, open] : [under ? from : open, { height: "0px", opacity: 0, paddingBottom: "0px" }];
  const animation = element.animate(frames.map((frame) => ({ ...frame, overflow: "clip" })), { duration: FOLD_MS, easing: EASE_OUT });
  entering.set(element, animation);
  animation.onfinish = () => {
    if (entering.get(element) === animation) entering.delete(element);
    done?.();
  };
}

const ARRIVE_MS = 180;

/** Already-decoded images and later `src` swaps appear at once. Fades to the image's own opacity, so `opacity-60` holds. */
export function fadeInImages(root: Document = document) {
  if (typeof root.defaultView?.Element.prototype.animate !== "function") return;
  const shown = new WeakSet<HTMLImageElement>();

  const markReady = (image: HTMLImageElement) => {
    if (image.complete && image.naturalWidth > 0) shown.add(image);
  };
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof HTMLImageElement) markReady(node);
        else if (node instanceof Element) for (const image of node.getElementsByTagName("img")) markReady(image);
      }
    }
  }).observe(root, { childList: true, subtree: true });

  // `load` doesn't bubble, so listen on the way down.
  root.addEventListener(
    "load",
    (event) => {
      const image = event.target;
      if (!(image instanceof HTMLImageElement) || shown.has(image)) return;
      shown.add(image);
      if (prefersLessMotion()) return;
      // A lone keyframe at offset 0 eases to the image's own computed opacity.
      image.animate([{ opacity: 0, offset: 0 }], { duration: ARRIVE_MS, easing: EASE_OUT });
    },
    true,
  );
}

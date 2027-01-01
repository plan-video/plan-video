/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Index, Show, batch, createEffect, createMemo, createSignal, on, onCleanup, onMount, untrack } from "solid-js";
import { Portal } from "solid-js/web";
import { useWorld } from "@plan.video/koota-solid";
import {
  Geometry,
  Hidden,
  Selected,
  findGeometryAsset,
  getActiveEntity,
  getEntityTree,
  getParentNode,
  isMask,
  isScene,
} from "@plan.video/runtime";

import { setSidebarTab, sidebarTab } from "@/agent-chat";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { modeOf } from "@/components/editor/editor-view";
import { useLayout } from "@/context/layout";
import { videoInView } from "@/engine/camera";
import { getDocumentEditor } from "@/engine/editor";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { prefersLessMotion } from "@/lib/motion";
import { createStoredSignal } from "@/lib/store";
import { placeTourSample, warmTourSample } from "./tour-sample";
import { TourWelcome } from "./tour-welcome";
import { store } from "@/init";

import type { Entity, World } from "koota";
import type { OwnVideo } from "@/lib/site";
import type { SidebarTab } from "@/agent-chat/store";
import type { TourSample } from "./tour-sample";

type Placement = "right" | "left" | "top" | "bottom";

type TourStep = {
  /** `data-tour` names. Part of a panel lights the whole panel; buttons are lit together, as one box. */
  targets: string[];
  placement: Placement;
  title: string;
  body: string;
  tab?: SidebarTab;
  /** Only for a project with nothing in it: everyone else has their clip already. */
  whenEmpty?: boolean;
};

const STEPS: TourStep[] = [
  {
    targets: ["library", "sidebar"],
    placement: "right",
    tab: "assets",
    whenEmpty: true,
    title: msg("Start with a clip"),
    body: msg("Import a video from your computer, or add one from your stream clips or Twitch."),
  },
  {
    targets: ["canvas"],
    placement: "left",
    title: msg("This is your video"),
    body: msg("What you see here is what gets posted. Click anything to move it, resize it or change it in Properties."),
  },
  {
    targets: ["library"],
    placement: "right",
    tab: "templates",
    title: msg("Pick a layout"),
    body: msg("Layouts put your gameplay and facecam together in a vertical video."),
  },
  {
    targets: ["sidebar"],
    placement: "left",
    tab: "captions",
    title: msg("Get your captions right"),
    body: msg("Everything said in your video becomes captions. Double-click a word to correct it, and change the look in Caption styles."),
  },
  {
    targets: ["sidebar"],
    placement: "left",
    tab: "hook",
    title: msg("Add a hook"),
    body: msg("A few words over the first seconds, so people stop scrolling. Type yours and pick a style."),
  },
  {
    targets: ["timeline"],
    placement: "top",
    title: msg("Cut it on the timeline"),
    body: msg("Pull a clip's edges to make it shorter. To take out a part, split before and after it, then delete it."),
  },
  {
    targets: ["modes", "sidebar"],
    placement: "left",
    tab: "effects",
    title: msg("Add effects and sound"),
    body: msg("Effects has looks, transitions and color. Audio has music, sound effects and voiceover."),
  },
  {
    targets: ["assistant"],
    placement: "top",
    title: msg("Or just ask"),
    body: msg("Tell the Assistant what you want changed, and it edits the video for you."),
  },
  {
    targets: ["export-button", "schedule-post"],
    placement: "bottom",
    title: msg("Post it"),
    body: msg("Schedule post sends your video to your accounts at the time you pick. Export saves it to your computer."),
  },
];

function findFrame(world: World): Entity | null {
  let scene = getActiveEntity(world);
  while (scene) {
    const parent = getParentNode(scene);
    if (!parent) break;
    scene = parent;
  }
  return scene && isScene(scene) ? scene : null;
}

function findClip(world: World, frame: Entity): Entity | null {
  let fallback: Entity | null = null;
  for (const entity of getEntityTree(world, frame)) {
    if (entity === frame || !entity.has(Geometry) || entity.has(Hidden) || isScene(entity) || isMask(entity)) continue;
    if (findGeometryAsset(world, entity)?.type === "VIDEO") return entity;
    fallback ??= entity;
  }
  return fallback;
}

/** `"welcome"` is the opening screen; a number is the step on screen. */
type TourState = "welcome" | number | null;

const [tour, setTour] = createSignal<TourState>(null);

export const tourShown = () => tour() !== null;

export function startEditorTour(): void {
  setTour("welcome");
}

type Rect = { x: number; y: number; width: number; height: number };

/** How long the card says the tour is done. */
const DONE_STAYS = 2000;
const CARD_GAP = 12;
const VIEWPORT_MARGIN = 16;
const PANEL_RADIUS = 8;
/** Around buttons, so their corners aren't cut. */
const BUTTON_ROOM = 4;

function sameRects(a: Rect[], b: Rect[]): boolean {
  return a.length === b.length && a.every((rect, index) => {
    const other = b[index]!;
    return rect.x === other.x && rect.y === other.y && rect.width === other.width && rect.height === other.height;
  });
}

function around(rects: Rect[], room = 0): Rect {
  const x = Math.min(...rects.map((rect) => rect.x)) - room;
  const y = Math.min(...rects.map((rect) => rect.y)) - room;
  return {
    x,
    y,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) + room - x,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) + room - y,
  };
}

function measure(targets: string[]): Rect[] {
  const panels = new Set<Element>();
  const buttons: Rect[] = [];
  for (const element of document.querySelectorAll(targets.map((name) => `[data-tour="${name}"]`).join())) {
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const panel = element.matches("button") ? null : element.closest("[data-panel]");
    if (panel) panels.add(panel);
    else buttons.push(rect);
  }
  const lit = [...panels].map((panel) => around([panel.getBoundingClientRect()]));
  return buttons.length ? [...lit, around(buttons, BUTTON_ROOM)] : lit;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function EditorTour() {
  const world = useWorld();
  const layout = useLayout();
  const [seen, setSeen] = createStoredSignal(store.define("editor.tour-seen-2", false));

  const [holes, setHoles] = createSignal<Rect[]>([], { equals: sameRects });
  const [viewport, setViewport] = createSignal({ width: window.innerWidth, height: window.innerHeight });
  const [cardSize, setCardSize] = createSignal({ width: 300, height: 140 });
  // An empty project gets a sample clip for the steps about clips, so they show the real canvas, panel and timeline.
  const [sample, setSample] = createSignal<TourSample | null>(null);
  const [welcome, setWelcome] = createSignal(false);
  /** The last step is done: the dark lifts off the editor, and a small card says so and goes. */
  const [finished, setFinished] = createSignal(false);
  /** The card glides between steps, but first appears in its place. */
  const [settled, setSettled] = createSignal(false);
  let card: HTMLDivElement | undefined;
  let welcomeScreen: HTMLDivElement | undefined;
  let before: { tab: SidebarTab; selection: Entity[] } | null = null;
  let primaryButton: HTMLButtonElement | undefined;
  /** The welcome was left to take the tour, not skipped, and the project has a clip of its own to fly home. */
  let flies = false;

  /** Where that clip lands: measured as it flies, as the preview can still be taking its size. */
  const videoOnScreen = (): Rect | null => {
    const canvas = document.querySelector<HTMLElement>('[data-tour="canvas"]');
    const video = flies && canvas?.offsetWidth ? videoInView(world) : null;
    if (!canvas || !video) return null;
    const { x, y, width } = canvas.getBoundingClientRect();
    const scale = width / canvas.offsetWidth;
    return { x: x + video.x * scale, y: y + video.y * scale, width: video.width * scale, height: video.height * scale };
  };

  const projectClip = () => {
    const frame = findFrame(world);
    return frame && findClip(world, frame);
  };

  /** The project's own video, for the welcome to fly home: nothing else should land on top of it. */
  const takeVideo = (): OwnVideo | null => {
    const preview = document.querySelector<HTMLElement>('[data-tour="canvas"]')?.firstElementChild;
    const at = videoOnScreen();
    if (!preview || !at) return null;
    const ratio = window.devicePixelRatio || 1;
    const picture = Object.assign(document.createElement("canvas"), { width: Math.round(at.width * ratio), height: Math.round(at.height * ratio) });
    const pen = picture.getContext("2d")!;
    pen.scale(picture.width / at.width, picture.height / at.height);
    // The preview can be more than one canvas, on top of each other.
    for (const layer of preview.querySelectorAll("canvas")) {
      const { x, y, width, height } = layer.getBoundingClientRect();
      if (width && height && layer.width && layer.height) pen.drawImage(layer, x - at.x, y - at.y, width, height);
    }
    const emptied = preview.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1, fill: "forwards" });
    return { picture, putBack: () => emptied.cancel() };
  };

  // Settled as the steps begin: the sample would make an empty project look like it has a clip.
  const empty = createMemo<boolean | null>((known) => (typeof tour() !== "number" ? null : known ?? !untrack(projectClip)), null);
  const steps = createMemo(() => STEPS.filter((entry) => !entry.whenEmpty || empty()));
  const step = createMemo(() => {
    const state = tour();
    return typeof state === "number" ? steps()[state] ?? null : null;
  });

  /** The step the light is on: going back to the welcome, it stays until that covers it. */
  const litStep = createMemo<TourStep | null>((last) => step() ?? (tour() === "welcome" || finished() ? last : null), null);
  /** The welcome is making way for the first step. */
  const arriving = () => welcome() && tour() !== "welcome";

  onMount(() => {
    if (seen()) return;
    const timer = setTimeout(() => {
      if (tour() === null && !seen()) setTour("welcome");
    }, 600);
    onCleanup(() => clearTimeout(timer));
  });

  const removeSample = () => {
    untrack(sample)?.remove();
    setSample(null);
  };

  onCleanup(() => {
    removeSample();
    layout.setSectionsRevealed(false);
    setTour(null);
  });

  const close = () => {
    setTour(null);
    setSeen(true);
  };

  const finish = () => {
    const change = () =>
      batch(() => {
        setFinished(true);
        close();
      });
    // The example and the tour's tabs go in a fade, not a jump.
    if (prefersLessMotion() || !document.startViewTransition) change();
    else {
      const root = document.documentElement;
      // The change comes a moment later, and a held Enter presses Finish again before it.
      if (root.classList.contains("tour-ends")) return;
      const release = () => root.classList.remove("tour-ends");
      root.classList.add("tour-ends");
      const fade = document.startViewTransition(change);
      // Skipped in a hidden tab, for one: the change is made all the same.
      fade.ready.catch(() => {});
      void fade.finished.then(release, release);
    }
  };

  const next = () => {
    const state = tour();
    if (state === "welcome") {
      flies = !!projectClip();
      setSeen(true);
      setTour(0);
    }
    else if (typeof state === "number") {
      if (state + 1 < steps().length) setTour(state + 1);
      else finish();
    }
  };

  const back = () => {
    const state = tour();
    if (typeof state !== "number") return;
    setTour(state === 0 ? "welcome" : state - 1);
  };

  // The steps switch tabs, with nothing selected; closing puts back what the user had.
  createEffect(on(tour, (state, previous) => {
    if (state !== null && (previous === null || previous === undefined)) {
      setFinished(false);
      before = {
        tab: untrack(sidebarTab),
        selection: [...world.query(Selected)],
      };
      getDocumentEditor(world).select([]);
      layout.setSectionsRevealed(true);
      layout.setCustomizing(false);
      if (!projectClip()) warmTourSample(world, findFrame(world));
    }
    if (state === null) removeSample();
    if (state === null && before) {
      setSidebarTab(modeOf(before.tab) === "media" ? "assets" : before.tab);
      // After the dock's own effect, which shows the assets panel on every tab change.
      queueMicrotask(() => layout.setSectionsRevealed(false));
      getDocumentEditor(world).select(before.selection.filter((entity) => entity.isAlive()));
      before = null;
    }
  }));

  createEffect(() => {
    const current = step();
    if (!current) return;
    untrack(() => {
      if (!layout.uiVisible()) layout.toggleUI();
      if (current.targets.includes("timeline") && layout.timelineMinimized()) layout.toggleTimeline();
      if (current.tab) setSidebarTab(current.tab);
      if (current.whenEmpty) return removeSample();
      if (empty() && !sample()) setSample(placeTourSample(world, findFrame(world)));
      if (current.targets.includes("canvas")) sample()?.play();
      else sample()?.pause();
    });
  });

  // Areas resize while the tour is open, so the light follows every frame.
  createEffect(() => {
    if (tour() === null) return;
    let frame = 0;
    const tick = () => {
      const current = litStep();
      setHoles(current ? measure(current.targets) : []);
      frame = requestAnimationFrame(tick);
    };
    tick();
    onCleanup(() => cancelAnimationFrame(frame));
  });

  createEffect(() => {
    if (!finished()) return;
    const goes = card?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: prefersLessMotion() ? 1 : 250, delay: DONE_STAYS, easing: "ease-in", fill: "forwards" });
    if (goes) goes.onfinish = () => setFinished(false);
    onCleanup(() => goes?.cancel());
  });

  createEffect(() => {
    if (tour() === null) return;
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const inCard = !!card?.contains(target) || !!welcomeScreen?.contains(target);
      if (!inCard && !sample() && (target.isContentEditable || target.matches("input, textarea"))) return;
      if (event.key === "Escape") close();
      // Not past a step that isn't on screen yet: a held Enter would press its button.
      else if (arriving()) return void (event.preventDefault(), event.stopPropagation());
      else if (event.key === "ArrowRight") next();
      else if (event.key === "ArrowLeft") back();
      else {
        // Shortcuts would edit around the sample: a split would land in the file. The editor also cancels every key, and with it Enter on a button.
        if (sample() || inCard) event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    onResize();
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKeyDown, true);
    onCleanup(() => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown, true);
    });
  });

  createEffect(() => {
    if (tour() !== "welcome") return;
    flies = false;
    setWelcome(true);
  });

  const cardShown = () => finished() || (typeof tour() === "number" && !welcome());
  createEffect(on([tour, cardShown], ([state, shown]) => {
    if (shown && state !== null) queueMicrotask(() => primaryButton?.focus({ preventScroll: true }));
  }));

  const cardPosition = createMemo<{ left: number; top: number }>((last) => {
    if (last && finished()) return last;
    const { width: vw, height: vh } = viewport();
    const { width: cw, height: ch } = cardSize();
    const current = step();

    if (!holes().length || !current) return { left: (vw - cw) / 2, top: (vh - ch) / 2 };

    const rect = around(holes());
    let left = rect.x + rect.width / 2 - cw / 2;
    let top = rect.y + rect.height / 2 - ch / 2;

    if (current.placement === "right") left = rect.x + rect.width + CARD_GAP;
    if (current.placement === "left") left = rect.x - CARD_GAP - cw;
    if (current.placement === "top") top = rect.y - CARD_GAP - ch;
    if (current.placement === "bottom") top = rect.y + rect.height + CARD_GAP;

    return {
      left: clamp(left, VIEWPORT_MARGIN, vw - cw - VIEWPORT_MARGIN),
      top: clamp(top, VIEWPORT_MARGIN, vh - ch - VIEWPORT_MARGIN),
    };
  });

  /** Always two, so the light glides from one step to the next: a step that lights one thing has both on it. */
  const lights = createMemo(() => {
    const [first, second = first] = holes();
    return first && second ? [first, second] : [];
  });

  // Clicks land only inside the lit area: the blocker is the screen with it cut out. While the sample is out it covers everything, so nothing is done to it.
  const blockerClip = createMemo(() => {
    const { width, height } = viewport();
    const outer = `M 0 0 H ${width} V ${height} H 0 Z`;
    if (finished()) return "inset(100%)";
    if (sample()) return `path(evenodd, "${outer}")`;
    const inner = holes().map((rect) => `M ${rect.x} ${rect.y} H ${rect.x + rect.width} V ${rect.y + rect.height} H ${rect.x} Z`);
    return `path(evenodd, "${[outer, ...inner].join(" ")}")`;
  });

  const observeCard = (element: HTMLDivElement) => {
    card = element;
    setSettled(false);
    const observer = new ResizeObserver(() => {
      setCardSize({ width: element.offsetWidth, height: element.offsetHeight });
      requestAnimationFrame(() => setSettled(true));
    });
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  };

  const drawTick = (path: SVGPathElement) => {
    if (prefersLessMotion()) return;
    // Its effects run once it's in the page.
    onMount(() => path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 380, delay: 350, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "backwards" }));
  };

  return (
    <>
      {/* The welcome waits for the project, but the editor isn't seen before it. */}
      <Show when={!seen() && tour() === null}>
        <Portal>
          <div class="fixed inset-0 z-[101] bg-canvas" aria-hidden="true" />
        </Portal>
      </Show>
      <Show when={litStep()}>
        <Portal>
          <div class="fixed inset-0 z-[100] pointer-events-none">
            <div class="fixed inset-0 pointer-events-auto" style={{ "clip-path": blockerClip() }} aria-hidden="true" />

            {/* The whole editor is seen first, and then the light narrows to where the tour begins. */}
            <Show when={!arriving()}>
              <svg class={cx("fixed inset-0 size-full pointer-events-none transition-opacity animate-in fade-in-0 duration-400 ease-out motion-reduce:transition-none motion-reduce:animate-none", finished() && "opacity-0")} aria-hidden="true">
                <defs>
                  <mask id="editor-tour-spotlight">
                    <rect x="0" y="0" width="100%" height="100%" fill="white" />
                    <Index each={lights()}>
                      {(rect) => (
                        <rect
                          class="transition-[x,y,width,height] duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none"
                          x={rect().x}
                          y={rect().y}
                          width={rect().width}
                          height={rect().height}
                          rx={PANEL_RADIUS}
                          fill="black"
                        />
                      )}
                    </Index>
                  </mask>
                </defs>
                <rect x="0" y="0" width="100%" height="100%" fill="rgba(0,0,0,0.6)" mask="url(#editor-tour-spotlight)" />
              </svg>
            </Show>

            <Show when={cardShown()}>
              <div
                ref={observeCard}
                role="dialog"
                aria-modal="true"
                aria-labelledby="editor-tour-title"
                class="fixed flex max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-xl border border-border-strong bg-popover text-popover-foreground shadow-[var(--depth-overlay,0_1px_3px_rgb(0_0_0/0.12),0_12px_32px_-8px_rgb(0_0_0/0.4))] pointer-events-auto animate-in fade-in-0 slide-in-from-bottom-2 duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none motion-reduce:animate-none"
                classList={{ "transition-[left,top]": settled() && !finished(), "w-[300px]": !finished() }}
                style={{ ...(finished() ? { right: `${viewport().width - cardPosition().left - 300}px` } : { left: `${cardPosition().left}px` }), top: `${cardPosition().top}px` }}
              >
                <Show when={finished()}>
                  <div role="status" class="flex items-center gap-2 py-2.5 pr-4 pl-3">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="size-[18px] text-primary" aria-hidden="true">
                      <path ref={drawTick} d="M5 12.5l4.6 4.6L19 7.5" pathLength="1" stroke-dasharray="1" />
                    </svg>
                    <p id="editor-tour-title" class="text-[13px] leading-[18px] font-550 text-foreground">{t("You're all set")}</p>
                  </div>
                </Show>
                <Show when={step()} keyed>
                  {(current) => (
                    <div class="p-3.5 animate-in fade-in-0 duration-200 motion-reduce:animate-none">
                      <div class="flex items-start gap-2">
                        <h2 id="editor-tour-title" class="flex-1 text-[13px] leading-[18px] font-550 text-foreground">{t(current.title)}</h2>
                        <button
                          type="button"
                          aria-label={t("Close tour")}
                          class="-mt-[3px] -mr-1 grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-ring"
                          onClick={close}
                        >
                          <Icon name="close-remove" />
                        </button>
                      </div>
                      <p class="mt-1 text-[12px] leading-[18px] text-muted-foreground">{t(current.body)}</p>
                      <div class="mt-3.5 flex items-center gap-1.5">
                        <span class="flex-1 text-xs text-muted-foreground tabular-nums">{(tour() as number) + 1} / {steps().length}</span>
                        <Button variant="ghost" class="px-2.5" onClick={back}>{t("Back")}</Button>
                        <Button ref={primaryButton} class="px-3" onClick={next}>
                          {tour() === steps().length - 1 ? t("Finish") : t("Next")}
                        </Button>
                      </div>
                    </div>
                  )}
                </Show>
              </div>
            </Show>
          </div>
        </Portal>
      </Show>
      <Show when={welcome()}>
        <Portal>
          <TourWelcome ref={(element) => (welcomeScreen = element)} leaving={arriving()} landing={videoOnScreen} own={takeVideo} onLeft={() => setWelcome(false)} onStart={next} onSkip={close} />
        </Portal>
      </Show>
    </>
  );
}

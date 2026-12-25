/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useWorld } from "@plan.video/koota-solid";
import { Size, getActiveEntity, getSceneAncestor, isScene } from "@plan.video/runtime";
import PlusIcon from "lucide-solid/icons/plus";
import XIcon from "lucide-solid/icons/x";
import { For, Index, Show, Suspense, createEffect, createMemo, createRenderEffect, createSignal, lazy, on, onCleanup, onMount, type JSX } from "solid-js";
import { sidebarTab } from "@/agent-chat";
import { Canvas } from "@/components/canvas";
import { CropEditor } from "@/components/canvas/layout-crop-overlay";
import { Soundboard } from "@/components/sidebar-right";
import { ToolsPanel } from "@/components/sidebar-left/tools-panel";
import { Layers, Timeline, TimelineBar } from "@/components/timeline";
import { SceneTabs, useScenes } from "@/components/timeline/scene-tabs";
import { Button } from "@/components/ui/button";
import { useLayout } from "@/context/layout";
import { zoomToFitWhenSettled } from "@/engine/camera";
import { useDerived, useSelection } from "@/engine/hooks";
import { RULER_HEIGHT, SCENE_TABS_HEIGHT, TIMELINE_BAR_HEIGHT, TIMELINE_GUTTER_WIDTH } from "@/engine/timeline";
import { cropsBeside, keepStreamLayout, layoutTarget, setCropsBeside } from "@/engine/stream-layout";
import { store } from "@/init";
import { editorChatOpen } from "@/lib/editor-chat";
import { msg, t } from "@/lib/i18n";
import { PANELS_EASE, PANELS_MOVE_MS, prefersLessMotion } from "@/lib/motion";
import { createStoredSignal } from "@/lib/store";
import { clamp } from "@/utils";
import { DetailsPanel } from "./details-panel";
import { detailsAsked, followTools } from "./editor-view";
import { SaveLayoutDialog } from "./layout-menu";
import { TemplateNameDialog } from "./project-templates";
import { useEditorChat } from "./chat-button";
import { PlaybackBar } from "./preview-panel";
import { EditorSearch } from "./search/editor-search";
import { TOP_BAR_HEIGHT, TopBar } from "./top-bar";
import {
  dropTargetAt,
  movePanel,
  placeDock,
  resizeDock,
  spareHeight,
  type DockHandle,
  type DropTarget,
  type HideablePanel,
  type PanelId,
  type Rect,
} from "./dock-layout";

import type { SidebarTab } from "@/agent-chat/store";

const ChatPanel = lazy(() => import("./chat-panel"));

/** Around every panel, so two of them are twice this apart. */
const PANEL_INSET = 4;
/** A slide starts a frame or two after it's asked for, and has to reach its end. */
const PANELS_SETTLED_MS = PANELS_MOVE_MS + 80;
const CHAT_PRELOAD_MS = 1500;
const LAYOUT_INSPECTOR_WIDTH = 360;
const CROPS_MIN_WIDTH = 560;
const MAX_BELOW_PLAYBACK = 16;
const CHAT_WIDTH = { min: 280, usual: 340, max: 560 };
/** What the other panels need beside each other at their smallest. */
const PANELS_MIN_WIDTH = 820;

const DOCKED_PANELS = ["assets", "inspector", "timeline", "mixer"] as const;

const PANEL_LABELS: Record<PanelId, string> = {
  assets: msg("Tools"),
  canvas: msg("Preview"),
  inspector: msg("Properties and library"),
  timeline: msg("Timeline"),
  mixer: msg("Audio"),
};

function rectStyle(rect: Rect | undefined): JSX.CSSProperties {
  if (!rect) return { display: "none" };
  return { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` };
}

/** The room the two side panels share, when it's wider in shape than the preview and nothing else is in it. */
function wideRoom(panels: Partial<Record<PanelId, Rect>>): Rect | null {
  const { canvas, assets, inspector, ...others } = panels;
  const sides = [assets, inspector].filter((rect) => rect !== undefined);
  if (!canvas || !sides.length) return null;
  const x = Math.min(...sides.map((rect) => rect.x));
  const y = Math.min(...sides.map((rect) => rect.y));
  const width = Math.max(...sides.map((rect) => rect.x + rect.width)) - x;
  const height = Math.max(...sides.map((rect) => rect.y + rect.height)) - y;
  const inside = (rect: Rect) => rect.x < x + width - 1 && x < rect.x + rect.width - 1 && rect.y < y + height - 1 && y < rect.y + rect.height - 1;
  if (width < CROPS_MIN_WIDTH || width / height <= canvas.width / canvas.height) return null;
  return [canvas, ...Object.values(others)].some((rect) => rect && inside(rect)) ? null : { x, y, width, height };
}

export function EditorDock() {
  useEditorChat();
  const layout = useLayout();
  const world = useWorld();
  let rowRef!: HTMLDivElement;
  let frameRef!: HTMLDivElement;
  const [rowWidth, setRowWidth] = createSignal(window.innerWidth);
  const [savedChatWidth, setChatWidth] = createStoredSignal(store.define<number>("layout.chatWidth", CHAT_WIDTH.usual));
  const fitChat = (width: number) => clamp(width, CHAT_WIDTH.min, clamp(rowWidth() - PANELS_MIN_WIDTH - PANEL_INSET, CHAT_WIDTH.min, CHAT_WIDTH.max));
  const chatWidth = () => fitChat(savedChatWidth());
  const chatShown = () => editorChatOpen() && layout.uiVisible();
  const [frame, setFrame] = createSignal({
    width: window.innerWidth - PANEL_INSET * 2,
    height: window.innerHeight - TOP_BAR_HEIGHT - PANEL_INSET,
  });
  const [dragging, setDragging] = createSignal<PanelId | null>(null);
  const [drop, setDrop] = createSignal<DropTarget | null>(null);
  const [settling, setSettling] = createSignal(false);

  onMount(() => {
    const measure = () => {
      setRowWidth(rowRef.clientWidth);
      setFrame({ width: frameRef.clientWidth, height: frameRef.clientHeight });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frameRef);
    // Loaded before it's first opened, so it slides in with its contents.
    const preload = setTimeout(() => void ChatPanel.preload(), CHAT_PRELOAD_MS);
    onCleanup(() => {
      observer.disconnect();
      clearTimeout(preload);
    });
  });

  // An upright video gets the full height of the window, a wide one the room over the timeline.
  const scenes = useScenes();
  const ratio = useDerived(() => {
    const active = getActiveEntity(world);
    const scene = active && (isScene(active) ? active : getSceneAncestor(active));
    const size = scene?.get(Size);
    return size && size.height > 0 ? size.width / size.height : 0;
  });
  createRenderEffect(() => layout.setShape(frame(), ratio() > 1));

  const foldedHeight = () => (layout.timelineMinimized() ? (scenes().length > 1 ? SCENE_TABS_HEIGHT : 0) + TIMELINE_BAR_HEIGHT + RULER_HEIGHT + PANEL_INSET * 2 : undefined);
  /** A stream is wide and its result upright, so its boxes take the panels beside the preview when those have the wider room. */
  const cropRect = createMemo(() => (layout.uiVisible() ? wideRoom(placeDock(layout.dock(), frame(), { foldedHeight: foldedHeight(), hidden: layout.hiddenSections() }).panels) : null));
  createRenderEffect(() => setCropsBeside(!!cropRect()));
  onCleanup(() => setCropsBeside(false));

  // Without that room the stream layout's result shows in the inspector, so opening it brings the inspector back for as long as it's open.
  const inInspector = () => !!layoutTarget() && !cropsBeside();
  const hidden = () => layout.hiddenSections().filter((panel) => panel !== "inspector" || !inInspector());
  const options = () => ({
    foldedHeight: foldedHeight(),
    minWidths: inInspector() ? { inspector: LAYOUT_INSPECTOR_WIDTH } : undefined,
    hidden: hidden(),
  });
  const placement = createMemo(() => placeDock(layout.dock(), frame(), options()));
  const rectOf = (panel: PanelId) => placement().panels[panel];
  /** A little height left over is shared by the gaps above the video, above the playback row and below it. */
  const belowPlayback = createMemo(() => {
    const canvas = rectOf("canvas");
    return canvas && ratio() ? clamp(Math.round(spareHeight(canvas, ratio()) / 3), 0, MAX_BELOW_PLAYBACK) : 0;
  });

  const preview = createMemo(() => {
    const panel = dragging();
    const target = drop();
    if (!panel || !target) return undefined;
    return placeDock(movePanel(layout.dock(), panel, target, frame()), frame(), options()).panels[panel];
  });

  /** An edge or a panel is being dragged. */
  let tracking = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    if (prefersLessMotion()) return;
    setSettling(true);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => setSettling(false), PANELS_SETTLED_MS);
  };
  onCleanup(() => clearTimeout(settleTimer));
  createRenderEffect(on(inInspector, settle, { defer: true }));

  /** The Assistant stays on the page until it has slid out. */
  const [chatHere, setChatHere] = createSignal(chatShown());
  createRenderEffect(on(chatShown, (shown) => {
    settle();
    if (shown) return void setChatHere(true);
    if (!settling()) return void setChatHere(false);
    const timer = setTimeout(() => setChatHere(false), PANELS_SETTLED_MS);
    onCleanup(() => clearTimeout(timer));
  }, { defer: true }));

  // Panels slide when one of them is folded, hidden, shown or put back, but not along with a resized window or a dragged edge.
  let room = "";
  createRenderEffect(on([layout.dock, () => layout.hiddenSections().join(), layout.timelineMinimized], ([dock, off, folded], before) => {
    const roomBefore = room;
    room = `${frame().width}x${frame().height}x${ratio()}`;
    if (!before || tracking) return;
    if (off !== before[1] || folded !== before[2] || (dock !== before[0] && room === roomBefore)) settle();
  }));

  // Anything that opens a left-panel view needs the panel it shows in.
  createEffect(on(sidebarTab, () => void layout.showSection("assets"), { defer: true }));
  const { nodes: selectedLayers } = useSelection();
  let lastTool: SidebarTab | undefined;
  createEffect(on(sidebarTab, (tab) => {
    followTools(tab, lastTool, selectedLayers().length > 0);
    lastTool = tab;
  }));
  createEffect(on(sidebarTab, () => keepStreamLayout(world), { defer: true }));
  createEffect(on(detailsAsked, () => layout.showSection("inspector"), { defer: true }));

  // Settled, or a drag of the panel's edge, the video fills its panel again.
  createEffect(on(() => `${rectOf("canvas")?.width}x${rectOf("canvas")?.height}x${belowPlayback()}`, () => {
    if (layout.uiVisible() && !layout.customizing()) zoomToFitWhenSettled(world);
  }, { defer: true }));

  let canvasBefore: Rect | undefined;
  createEffect(on(layout.customizing, (customizing, was) => {
    if (customizing) {
      canvasBefore = rectOf("canvas");
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || tracking) return;
        event.stopPropagation();
        layout.setCustomizing(false);
      };
      window.addEventListener("keydown", onKey, true);
      onCleanup(() => window.removeEventListener("keydown", onKey, true));
    } else if (was) {
      const canvas = rectOf("canvas");
      if (canvas?.width !== canvasBefore?.width || canvas?.height !== canvasBefore?.height) zoomToFitWhenSettled(world);
    }
  }));
  onCleanup(() => layout.setCustomizing(false));

  const trackPointer = (
    event: PointerEvent,
    onMove: (event: PointerEvent) => void,
    onEnd: (committed: boolean) => void,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const element = event.currentTarget as HTMLElement;
    element.setPointerCapture(event.pointerId);
    tracking = true;

    const finish = (committed: boolean) => {
      tracking = false;
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerup", handleUp);
      element.removeEventListener("pointercancel", handleCancel);
      window.removeEventListener("keydown", handleKey, true);
      onEnd(committed);
    };
    const handleUp = () => finish(true);
    const handleCancel = () => finish(false);
    const handleKey = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      key.stopPropagation();
      finish(false);
    };

    element.addEventListener("pointermove", onMove);
    element.addEventListener("pointerup", handleUp);
    element.addEventListener("pointercancel", handleCancel);
    window.addEventListener("keydown", handleKey, true);
  };

  const startMove = (panel: PanelId, event: PointerEvent) => {
    if (event.button !== 0) return;
    setDragging(panel);
    trackPointer(
      event,
      (move) => {
        const bounds = frameRef.getBoundingClientRect();
        const point = { x: move.clientX - bounds.left - frameRef.clientLeft, y: move.clientY - bounds.top - frameRef.clientTop };
        setDrop(dropTargetAt(placement().panels, frame(), point, panel));
      },
      (committed) => {
        const target = drop();
        setDragging(null);
        setDrop(null);
        if (!committed || !target) return;
        settle();
        layout.setDock(movePanel(layout.dock(), panel, target, frame()));
      },
    );
  };

  const startResize = (handle: DockHandle, event: PointerEvent) => {
    if (event.button !== 0) return;
    const start = handle.dir === "row" ? event.clientX : event.clientY;
    const before = layout.dock();
    let folded = handle.folded;
    trackPointer(
      event,
      (move) => {
        const delta = (handle.dir === "row" ? move.clientX : move.clientY) - start;
        if (folded) {
          if (folded === "b" ? delta >= 0 : delta <= 0) return;
          layout.setTimelineMinimized(false);
          folded = undefined;
        }
        layout.setDock(resizeDock(before, handle, delta));
      },
      (committed) => {
        if (committed) return;
        layout.setDock(before);
        if (handle.folded) layout.setTimelineMinimized(true);
      },
    );
  };

  const startChatResize = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const before = savedChatWidth();
    const width = chatWidth();
    trackPointer(
      event,
      (move) => setChatWidth(fitChat(width + event.clientX - move.clientX)),
      (committed) => committed || setChatWidth(before),
    );
  };

  const panelBody = (id: (typeof DOCKED_PANELS)[number]) => {
    if (id === "assets") return <ToolsPanel />;
    if (id === "inspector") return <DetailsPanel />;
    if (id === "mixer") return <Soundboard />;
    return (
      <div class="flex size-full flex-col">
        <Show when={scenes().length > 1}>
          <SceneTabs />
        </Show>
        <TimelineBar />
        <div class="grid min-h-0 flex-1" style={{ "grid-template-columns": `${TIMELINE_GUTTER_WIDTH}px minmax(0, 1fr)` }}>
          <Layers />
          <Timeline />
        </div>
      </div>
    );
  };

  /** Never a transform: those run on the graphics thread, ahead of the panels' sizes, and gaps open between them. */
  const sliding = (...sides: string[]): JSX.CSSProperties => (settling() ? { transition: sides.map((side) => `${side} ${PANELS_MOVE_MS}ms ${PANELS_EASE}`).join() } : {});

  const panelStyle = (panel: PanelId): JSX.CSSProperties => ({
    ...rectStyle(rectOf(panel)),
    padding: `${PANEL_INSET}px`,
    ...sliding("left", "top", "width", "height"),
  });

  return (
    <div class="flex size-full flex-col">
      <Show when={layout.uiVisible()}>
        <TopBar />
      </Show>
      {/* The panels never change parent: moving one only changes its rectangle, so it never remounts, the canvas above all. */}
      <div ref={rowRef} class="relative flex min-h-0 flex-1 overflow-clip">
        <div
          ref={frameRef}
          class="relative min-h-0 min-w-0 flex-1"
          style={layout.uiVisible() ? { margin: `0 ${chatShown() ? 0 : PANEL_INSET}px ${PANEL_INSET}px ${PANEL_INSET}px` } : undefined}
        >
          <div
            class="isolate min-h-0 min-w-0"
            classList={{ absolute: layout.uiVisible(), "size-full": !layout.uiVisible() }}
            style={layout.uiVisible() ? panelStyle("canvas") : undefined}
          >
            <div data-panel class="flex size-full flex-col overflow-hidden" classList={{ "rounded-lg bg-background": layout.uiVisible() }}>
              <div class="relative min-h-0 flex-1">
                <Canvas />
              </div>
              <Show when={layout.uiVisible()}>
                <div style={{ "padding-bottom": `${belowPlayback()}px`, ...sliding("padding-bottom") }}>
                  <PlaybackBar />
                </div>
              </Show>
            </div>
            <Show when={layout.uiVisible() && layout.customizing()}>
              <SectionOverlay panel="canvas" onStart={startMove} />
            </Show>
          </div>
          <Show when={layout.uiVisible()}>
            <For each={DOCKED_PANELS}>
              {(panel) => (
                <div class="frame-in absolute isolate" style={panelStyle(panel)}>
                  <div data-panel class="size-full min-h-0 min-w-0 overflow-hidden rounded-lg bg-background">
                    <Show when={rectOf(panel)}>{panelBody(panel)}</Show>
                  </div>
                  <Show when={layout.customizing()}>
                    <SectionOverlay panel={panel} onStart={startMove} onHide={layout.hideSection} />
                  </Show>
                </div>
              )}
            </For>
            <Show when={layoutTarget() && cropRect()}>
              <div class="frame-in absolute isolate z-20" style={{ ...rectStyle(cropRect()!), padding: `${PANEL_INSET}px` }}>
                <div class="relative size-full overflow-hidden rounded-lg bg-background">
                  <CropEditor />
                </div>
              </div>
            </Show>
            <Index each={placement().handles}>
              {(handle) => (
                <div
                  role="separator"
                  aria-orientation={handle().dir === "row" ? "vertical" : "horizontal"}
                  class="group absolute z-10 touch-none"
                  classList={{ "cursor-ew-resize": handle().dir === "row", "cursor-ns-resize": handle().dir === "col" }}
                  style={rectStyle(handle().rect)}
                  onPointerDown={(event) => startResize(handle(), event)}
                >
                  <div
                    class="absolute transition-colors group-hover:bg-primary group-active:bg-primary"
                    classList={{
                      "inset-y-0 left-1/2 w-px -translate-x-1/2": handle().dir === "row",
                      "inset-x-0 top-1/2 h-px -translate-y-1/2": handle().dir === "col",
                    }}
                  />
                </div>
              )}
            </Index>
            <Show when={layout.customizing()}>
              <CustomizeBar onDone={() => layout.setCustomizing(false)} />
            </Show>
            <Show when={preview()}>
              {(rect) => (
                <div
                  class="pointer-events-none absolute z-30 grid place-items-center rounded-lg border-2 border-primary bg-primary/20"
                  style={rectStyle(rect())}
                >
                  <span class="rounded-md bg-primary px-2 py-1 text-[13px] font-medium text-primary-foreground">
                    {t(PANEL_LABELS[dragging()!])}
                  </span>
                </div>
              )}
            </Show>
          </Show>
        </div>
        <Show when={chatHere()}>
          <div
            class="shrink-0 starting:-right-(--away)"
            classList={{ "relative right-0": chatShown(), "absolute inset-y-0 -right-(--away)": !chatShown() }}
            inert={!chatShown()}
            style={{ "--away": `${chatWidth() - PANEL_INSET}px`, ...sliding("right"), width: `${chatWidth()}px`, padding: `${PANEL_INSET}px ${PANEL_INSET * 2}px ${PANEL_INSET * 2}px ${PANEL_INSET}px` }}
          >
            <div class="size-full overflow-hidden rounded-lg bg-background">
              <Suspense>
                <ChatPanel />
              </Suspense>
            </div>
            <div
              role="separator"
              aria-orientation="vertical"
              class="group absolute inset-y-0 left-0 z-10 w-1.5 -translate-x-1/2 cursor-ew-resize touch-none"
              onPointerDown={startChatResize}
            >
              <div class="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-colors group-hover:bg-primary group-active:bg-primary" />
            </div>
          </div>
        </Show>
      </div>
      <SaveLayoutDialog />
      <TemplateNameDialog />
      <EditorSearch />
    </div>
  );
}

function CustomizeBar(props: { onDone: () => void }) {
  const layout = useLayout();

  return (
    <div class="absolute bottom-4 left-1/2 z-60 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-lg border border-border-strong bg-background p-1.5 pl-3 shadow-lg">
      <span class="min-w-0 truncate text-xs text-muted-foreground">{t("Drag a section to move it, or a line to resize it")}</span>
      <For each={layout.hiddenSections()}>
        {(panel) => (
          <Button
            variant="secondary"
            class="shrink-0 gap-1 pl-1.5 pr-2.5"
            aria-label={t("Show {section}", { section: t(PANEL_LABELS[panel]) })}
            onClick={() => layout.showSection(panel)}
          >
            <PlusIcon class="size-3.5" stroke-width={2} />
            {t(PANEL_LABELS[panel])}
          </Button>
        )}
      </For>
      <Button class="shrink-0" onClick={props.onDone}>{t("Done")}</Button>
    </div>
  );
}

function SectionOverlay(props: {
  panel: PanelId;
  onStart: (panel: PanelId, event: PointerEvent) => void;
  onHide?: (panel: HideablePanel) => void;
}) {
  const label = () => t(PANEL_LABELS[props.panel]);

  return (
    <div
      data-dock-section={props.panel}
      class="absolute inset-1 z-50 grid cursor-grab touch-none select-none place-items-center rounded-lg border border-transparent bg-background/70 transition-colors hover:border-primary active:cursor-grabbing"
      onPointerDown={(event) => props.onStart(props.panel, event)}
    >
      <div class="flex items-center gap-1 rounded-md border border-border-strong bg-background py-1 pl-2.5 pr-1 text-[13px] font-medium text-foreground" classList={{ "pr-2.5": !props.onHide }}>
        {label()}
        <Show when={props.onHide}>
          {(hide) => (
            <button
              type="button"
              aria-label={t("Hide {section}", { section: label() })}
              class="grid size-5 place-items-center rounded text-muted-foreground outline-none hover:bg-secondary hover:text-foreground focus-ring"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => hide()(props.panel as HideablePanel)}
            >
              <XIcon class="size-3" stroke-width={2} />
            </button>
          )}
        </Show>
      </div>
    </div>
  );
}

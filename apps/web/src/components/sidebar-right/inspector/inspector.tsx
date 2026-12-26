/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { ControlScrollArea } from "@/components/ui/control-scrollarea";
import { PanelSearchContext, foldSearch } from "@/components/ui/panel-section";
import { MediaNotice } from "@/components/sidebar-left/media-tile";
import MousePointerIcon from "lucide-solid/icons/mouse-pointer-2";
import { Show, createEffect, createMemo, createSignal, on } from "solid-js";
import {
  Background,
  Caption,
  DEFAULT_BACKGROUND,
  Root,
  isAdjustmentLayer,
  isAudio,
  isCaption,
  isGroup,
  isMask,
  isScene,
  isSequence,
  isShape,
  isText,
  subtleStyleOf,
  TextPreset,
} from "@plan.video/runtime";
import { clearWantedSetting, wantedSetting } from "@/components/editor/editor-view";
import { useAssetSelection, useDerived, useSelection } from "@/engine/hooks";
import { captionWordSelection } from "@/engine/timeline/caption-word-selection";
import { InspectorHeader } from "./inspector-header";
import { BackgroundSettings } from "./background";
import { VariablesSettings } from "./variables";
import { AssetInfoPanel } from "./asset-info";
import { TimeSettings } from "./time";
import { AppearanceSettings } from "./appearance";
import { Alignment } from "./alignment";
import { LayoutPanel } from "./layout";
import { TransformSettings } from "./transform";
import { CaptionSettings } from "./caption-settings";
import { CaptionCuts } from "./caption-cuts";
import { CaptionVoices } from "./caption-voices";
import { CaptionAudioTrack } from "./caption-audio-track";
import { CaptionWords } from "./caption-words";
import { CaptionTools } from "./caption-tools";
import { PictureWords } from "./caption-word-fields";
import { CaptionWordStyle } from "./caption-word-style";
import { TextPanel } from "./text";
import { FillsSettings } from "./fills";
import { SourceSettings } from "./source";
import { FramingSettings } from "./source-actions";
import { StrokesSettings } from "./strokes";
import { ShadowsSettings } from "./shadows";
import { EffectsSettings } from "./effects";
import { GradeSettings } from "./grade";
import { AnimationsSettings } from "./animations";
import { TransitionSettings } from "./transition";
import { AdjustmentIntro } from "./adjustment-intro";
import { EffectSettings } from "./effect-settings";
import { MasksSettings } from "./masks";
import { AudioSettings } from "./audio";
import { InterpolationSettings } from "./interpolation";
import { LayoutPreviewPanel } from "./layout-preview";
import { cropsBeside, layoutTarget } from "@/engine/stream-layout";
import { hasSeveralScenes } from "@/engine/scene-list";
import { getClipFallbackName } from "@/engine/timeline/style";
import { t } from "@/lib/i18n";
import { useInspectEntries } from "@/engine/inspect";
import { useWorld } from "@plan.video/koota-solid";

import type { Entity } from "koota";

export type SelectionTarget =
  | "keyframe"
  | "asset"
  | "scene"
  | "mask"
  | "sequence"
  | "caption"
  | "words"
  | "audio"
  | "adjustment"
  | "text"
  | "shape"
  | "group"
  | "several"
  | "stage";

export function classifyNode(entity: Entity): SelectionTarget {
  if (isScene(entity)) return "scene";
  if (isMask(entity)) return "mask";
  if (isSequence(entity)) return "sequence";
  if (isCaption(entity)) return "caption";
  if (isAudio(entity)) return "audio";
  if (isAdjustmentLayer(entity)) return "adjustment";
  if (isText(entity)) return "text";
  if (isShape(entity)) return "shape";
  if (isGroup(entity)) return "group";
  return "stage";
}

// Every panel opens with its own top hairline. Pulled up a pixel, it lands on the title row's instead of doubling it.
const SCROLL_AREA = "-mt-px min-h-0 flex-1";

export function Inspector() {
  const world = useWorld();
  const { nodes, keyframes, first } = useSelection();
  const { asset, partial } = useAssetSelection();
  const wordPick = captionWordSelection;

  // A picked caption word is not the captions layer: the panels style the picked words alone (see CaptionWordStyle).
  const selection = createMemo(() => {
    const current = nodes();
    if (current.length > 0) return current;
    const picked = wordPick();
    return picked?.entity.isAlive() ? [picked.entity] : current;
  });
  const primary = createMemo(() => selection()[0] ?? first());

  const pickedWords = createMemo(() => {
    const picked = wordPick();
    if (!picked || nodes().length > 0 || keyframes().length > 0 || asset() || partial()) return null;
    return picked.entity.isAlive() && isCaption(picked.entity) ? picked : null;
  });

  const selectionTarget = createMemo<SelectionTarget>(() => {
    if (keyframes().length > 0) return "keyframe";
    if (asset() || partial()) return "asset";
    if (pickedWords()) return "words";
    // Not the canvas: its background is not a setting of the layers picked together.
    if (selection().length > 1) return "several";
    const entity = primary();
    if (selection().length === 1 && entity) return classifyNode(entity);
    return "stage";
  });

  // A caption style that draws itself brings its own face, colours and outline, on captions and on a text.
  const drawsOwnText = useDerived(() => {
    const entity = primary();
    if (selectionTarget() === "text") return !!entity?.has(TextPreset);
    return selectionTarget() === "caption" && !!entity && subtleStyleOf(entity.get(Caption)?.type) !== null;
  });

  const selectionHash = createMemo(() => {
    return [...selection(), ...keyframes(), asset()?.id ?? partial()?.id ?? ""].join(",") + selectionTarget();
  });

  // The same word the timeline gives a clip with no name.
  const title = createMemo(() => {
    if (layoutTarget()) return t("Stream layout");
    const target = selectionTarget();
    if (target === "keyframe") return keyframes().length > 1 ? t("Keyframes") : t("Keyframe");
    if (target === "asset") return t("Asset");
    if (target === "words") return t("Caption words");
    if (selection().length > 1) return t("{count, plural, one {# layer} other {# layers}}", { count: selection().length });
    const entity = primary();
    if (target === "stage" || !entity || (isScene(entity) && !hasSeveralScenes(world))) return t("Canvas");
    return getClipFallbackName(world, entity);
  });

  const includesTarget = (...targets: SelectionTarget[]) => {
    return targets.includes(selectionTarget());
  };

  const variables = useInspectEntries(world);
  // It only colours the preview around the video, so it's here just for a project that has it changed.
  const tinted = useDerived(() => (world.get(Root)?.get(Background)?.value ?? DEFAULT_BACKGROUND) !== DEFAULT_BACKGROUND);
  const nothingToShow = () => !layoutTarget() && includesTarget("stage") && !tinted() && variables().length === 0;

  const [query, setQuery] = createSignal("");
  const [matches, setMatches] = createSignal(0);
  const search = {
    query: createMemo(() => foldSearch(query())),
    count: (change: number) => setMatches((total) => total + change),
    wanted: wantedSetting,
    found: clearWantedSetting,
  };
  // These panels are one block each, not sections.
  const searchable = () => !layoutTarget() && !includesTarget("several", "asset");
  // A search belongs to what was selected: the next selection opens whole again.
  createEffect(on([selectionHash, layoutTarget], () => setQuery(""), { defer: true }));

  return (
    <div class="h-full min-h-0 flex flex-col" data-right-sidebar data-tour="inspector">
      <Show when={!nothingToShow()} fallback={
          // The padding lines its icon up with the empty Music tab's beside it.
          <div class="min-h-0 flex-1 overflow-y-auto pb-3">
            <MediaNotice icon={MousePointerIcon} title={t("Nothing selected")} text={t("Select something in the video or on the timeline to change it here.")} />
          </div>
        }
      >
        <InspectorHeader title={title()} query={query()} onQuery={searchable() ? setQuery : undefined} />
      </Show>
      <Show when={layoutTarget() && !cropsBeside()}>
        <ControlScrollArea class={SCROLL_AREA} scrollKey="stream-layout">
          <LayoutPreviewPanel />
        </ControlScrollArea>
      </Show>
      <PanelSearchContext.Provider value={search}>
        <Show when={!layoutTarget() && !nothingToShow() && selectionHash()} keyed>
          <ControlScrollArea class={SCROLL_AREA} scrollKey={selectionHash()}>
            <Show when={includesTarget("several")}>
              <Alignment />
            </Show>

            <Show when={pickedWords()} keyed>
              {(picked) => <CaptionWordStyle entity={picked.entity} indices={picked.indices} />}
            </Show>

            <Show when={includesTarget("stage") && tinted()}>
              <BackgroundSettings />
            </Show>

            <Show when={includesTarget("stage")}>
              <VariablesSettings />
              <Show when={!search.query()}>
                <p class="border-t border-border px-6 py-8 text-center text-xs text-balance text-muted-foreground">
                  {t("Select something in the video or on the timeline to change it here.")}
                </p>
              </Show>
            </Show>

            <Show when={includesTarget("adjustment")}>
              <AdjustmentIntro selection={selection()} />
            </Show>

            <Show when={includesTarget("shape")}>
              <PictureWords selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "group", "adjustment")}>
              <EffectSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "text", "audio", "scene", "caption", "group", "mask", "adjustment")}>
              <TimeSettings selection={selection()} />
            </Show>

            {/* Not for sound: it has no place, size or look on the canvas. */}
            <Show when={includesTarget("shape", "text", "scene", "caption", "group", "mask", "adjustment")}>
              <TransformSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "text", "scene", "mask")}>
              <LayoutPanel selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "scene", "group", "sequence")}>
              <FramingSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "text", "scene", "caption", "group", "mask")}>
              <AppearanceSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("caption")}>
              <CaptionSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("caption")}>
              <CaptionCuts selection={selection()} />
            </Show>

            <Show when={includesTarget("caption")}>
              <CaptionTools selection={selection()} />
            </Show>

            <Show when={includesTarget("caption")}>
              <CaptionAudioTrack selection={selection()} />
            </Show>

            <Show when={includesTarget("caption")}>
              <CaptionVoices selection={selection()} />
            </Show>

            <Show when={includesTarget("caption")}>
              <CaptionWords selection={selection()} />
            </Show>

            <Show when={includesTarget("text") || (includesTarget("caption") && !drawsOwnText())}>
              <TextPanel selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "text", "scene") && !drawsOwnText()}>
              <FillsSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "caption")}>
              <SourceSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "text", "scene", "caption") && !drawsOwnText()}>
              <StrokesSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "text", "scene") && !drawsOwnText()}>
              <ShadowsSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "scene", "group", "adjustment")}>
              <GradeSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "text", "scene", "caption", "adjustment")}>
              <EffectsSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "text", "caption", "group", "mask")}>
              <AnimationsSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "text", "caption", "group", "sequence")}>
              <TransitionSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "text", "caption", "group")}>
              <MasksSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("shape", "audio", "group")}>
              <AudioSettings selection={selection()} />
            </Show>

            <Show when={includesTarget("asset")}>
              <AssetInfoPanel />
            </Show>

            <Show when={includesTarget("keyframe")}>
              <InterpolationSettings selection={keyframes()} />
            </Show>

            <Show when={search.query() && matches() === 0}>
              <p class="border-t border-border px-4 py-8 text-center text-xs text-muted-foreground">{t("Nothing matches.")}</p>
            </Show>
          </ControlScrollArea>
        </Show>
      </PanelSearchContext.Provider>
    </div>
  );
}

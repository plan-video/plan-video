/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createMemo, Index, Show, type JSX } from 'solid-js';
import { toast } from 'somoto';
import { useWorld } from '@plan.video/koota-solid';
import BlendIcon from 'lucide-solid/icons/blend';
import LayersIcon from 'lucide-solid/icons/layers';
import PaintBucketIcon from 'lucide-solid/icons/paint-bucket';
import PlusIcon from 'lucide-solid/icons/plus';
import ScissorsIcon from 'lucide-solid/icons/scissors';
import SquareIcon from 'lucide-solid/icons/square';
import TrashIcon from 'lucide-solid/icons/trash';
import TypeIcon from 'lucide-solid/icons/type';
import SlidersHorizontalIcon from 'lucide-solid/icons/sliders-horizontal';
import ZoomInIcon from 'lucide-solid/icons/zoom-in';
import ZoomOutIcon from 'lucide-solid/icons/zoom-out';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Icon } from '@/components/ui/icon';
import { Separator } from '@/components/ui/separator';
import { SliderRow } from '@/components/ui/slider-row';
import { HistoryButtons } from '@/components/canvas/toolbar';
import { PlayMenu } from '@/components/clips/stream-player';
import { Tooltip, TooltipContent, TooltipPortal, TooltipTrigger } from '@/components/ui/tooltip';
import { getPreviewQualityOption, mountTextInput, PREVIEW_QUALITIES, setPreviewQuality, usePreviewQuality } from '@/engine';
import { addAdjustmentLayer } from '@/engine/effects';
import { deleteSelection } from '@/engine/input/shortcuts';
import { addShape, addSolid } from '@/engine/solid';
import { addLayer } from '@/engine/add-layer';
import { closesGaps, getClipHeight, setClosesGaps, setSimpleClips, setSnapping, simpleClips, snapping, TIMELINE_BAR_HEIGHT } from '@/engine/timeline';
import { addTextBox } from '@/engine/text-presets';
import { useDerived, useEditor, useSelection, useTimelineIndex } from '@/engine/hooks';
import { useTimeline } from '@/context/timeline';
import { useLayout } from '@/context/layout';
import { msg, t } from '@/lib/i18n';
import { shortcutLabel } from '@/lib/keymap';
import { cutClip } from './cut-clip';
import { MakeShortButton } from './make-short';
import { RecordVoiceButton } from './record-voice';
import { setTimeFormat, TIME_FORMAT_OPTIONS, timeFormat, type TimeFormat } from './time-format';

import type { TimelineNode } from '@plan.video/runtime';
import type { Entity } from 'koota';

export const HEIGHT_PRESETS = [
  { label: msg('Tight'), height: 28 },
  { label: msg('Snug'), height: 32 },
  { label: msg('Normal'), height: 40 },
  { label: msg('Relaxed'), height: 64 },
  { label: msg('Loose'), height: 116 },
];

const QUALITIES = PREVIEW_QUALITIES.map((option) => option.value);

const ZOOM_BUTTON_STEP = 0.08;

export function TimelineBar() {
  const world = useWorld();
  const editor = useEditor();
  const timeline = useTimeline();
  const index = useTimelineIndex();
  const { timelineMinimized, toggleTimeline, hiddenSections, hideSection, showSection } = useLayout();

  const layers = createMemo(() => index().layers);
  const quality = usePreviewQuality();
  const zoom = useDerived(() => timeline.getZoom());

  const commonHeight = useDerived(() => {
    let common: number | null = null;

    for (const entity of geometryEntities(layers())) {
      const height = getClipHeight(entity);
      if (common === null) common = height;
      else if (common !== height) return null;
    }

    return common;
  });

  const setCommonHeight = (height: number) => {
    for (const entity of geometryEntities(layers())) {
      editor.editProperty(entity, 'clipHeight', height);
    }
  };

  const { all: selected } = useSelection();

  const addAdjustment = () => {
    if (!addAdjustmentLayer(world).ok) toast(t("Open a project first."));
  };

  const text = async () => {
    try {
      const added = await addTextBox(world);
      if (added) mountTextInput(world, added);
      else toast(t("Open a project first."));
    } catch (error) {
      toast.error(t("Couldn't add text"), { description: (error as Error).message });
    }
  };

  const shape = () => {
    if (!addShape(world)) toast(t("Open a project first."));
  };

  const solid = () => {
    if (!addSolid(world)) toast(t("Open a project first."));
  };


  const mixerHidden = () => hiddenSections().includes('mixer');

  const handleDoubleClick = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, [role="slider"], input')) return;
    toggleTimeline();
  };

  return (
    <div class="@container shrink-0" style={{ height: `${TIMELINE_BAR_HEIGHT}px` }} data-tour="timeline" data-timeline-bar>
      <div class="flex h-full items-center gap-2 px-2 text-muted-foreground select-none" on:dblclick={handleDoubleClick}>
        <div class="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
          <div class="shrink-0 [&_svg]:size-4!">
            <HistoryButtons />
          </div>
          <Separator orientation="vertical" class="mx-1.5 min-h-4" />
          <BarButton label={t({ message: "Split", context: "cut a clip in two" })} hint={t("Split at playhead")} shortcut={shortcutLabel("split")} onClick={() => cutClip(world, 'split')}>
            <ScissorsIcon class="size-3.5" stroke-width={2} />
          </BarButton>
          <BarButton label={t("Delete")} shortcut="⌫" disabled={selected().length === 0} onClick={() => deleteSelection(world)}>
            <TrashIcon class="size-3.5" stroke-width={2} />
          </BarButton>
          <Separator orientation="vertical" class="mx-1.5 min-h-4" />
          <DropdownMenu>
            <DropdownMenuTrigger<typeof Button>
              as={(buttonProps) => (
                <Button {...buttonProps} variant="ghost" aria-label={t("Add")} class={BAR_BUTTON}>
                  <PlusIcon class="size-3.5" stroke-width={2} />
                  <span class={BAR_LABEL}>{t("Add")}</span>
                </Button>
              )}
            />
            <DropdownMenuPortal>
              <DropdownMenuContent class="w-[190px]">
                <AddItem label={t("Text")} onSelect={() => void text()}><TypeIcon /></AddItem>
                <AddItem label={t("Shape")} onSelect={shape}><SquareIcon /></AddItem>
                <AddItem label={t("Solid color")} onSelect={solid}><PaintBucketIcon /></AddItem>
                <AddItem label={t("Adjustment layer")} onSelect={addAdjustment}><BlendIcon /></AddItem>
                <AddItem label={t("Empty layer")} onSelect={() => addLayer(world)}><LayersIcon /></AddItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenu>
          <RecordVoiceButton />
          <Separator orientation="vertical" class="mx-1.5 min-h-4" />
          <MakeShortButton />
        </div>

        <div class="flex shrink-0 items-center gap-0.5">
          <PlayMenu
            label={t("Preview quality")}
            options={QUALITIES}
            value={quality()}
            name={(value) => getPreviewQualityOption(value).label}
            onChange={(value) => setPreviewQuality(world, value)}
            class="text-xs text-foreground @max-xl:hidden"
          />
          <DropdownMenu>
            <Tooltip placement="top">
              <TooltipTrigger<typeof DropdownMenuTrigger>
                as={(triggerProps: object) => (
                  <DropdownMenuTrigger<typeof Button>
                    {...triggerProps}
                    as={(buttonProps) => (
                      <Button {...buttonProps} variant="ghost" size="icon-square" aria-label={t("Timeline options")} class="text-foreground hover:text-foreground">
                        <SlidersHorizontalIcon class="size-3.5" stroke-width={2} />
                      </Button>
                    )}
                  />
                )}
              />
              <TooltipPortal>
                <TooltipContent>{t("More options")}</TooltipContent>
              </TooltipPortal>
            </Tooltip>
            <DropdownMenuPortal>
              <DropdownMenuContent class="w-[240px]">
                <ToggleItem label={t("Snap")} on={snapping()} onToggle={() => setSnapping(!snapping())} />
                <ToggleItem label={t("Close gaps")} on={closesGaps()} onToggle={() => setClosesGaps(!closesGaps())} />
                <ToggleItem label={t("Hide pictures and waveforms")} on={simpleClips()} onToggle={() => setSimpleClips(!simpleClips())} />
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>{t("Layer height")}</DropdownMenuSubTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuSubContent class="w-[140px]">
                      <Index each={HEIGHT_PRESETS}>
                        {(preset) => (
                          <DropdownMenuCheckboxItem
                            onSelect={() => setCommonHeight(preset().height)}
                            checked={commonHeight() === preset().height}
                          >
                            {t(preset().label)}
                            <span class="text-xxs text-muted-foreground ml-auto">{preset().height}</span>
                          </DropdownMenuCheckboxItem>
                        )}
                      </Index>
                    </DropdownMenuSubContent>
                  </DropdownMenuPortal>
                </DropdownMenuSub>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>{t("Time format")}</DropdownMenuSubTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuSubContent class="w-[200px]">
                      <DropdownMenuRadioGroup
                        value={timeFormat()}
                        onChange={(value) => setTimeFormat(value as TimeFormat)}
                      >
                        <Index each={TIME_FORMAT_OPTIONS}>
                          {(option) => (
                            <DropdownMenuRadioItem value={option().value}>
                              {t(option().label)}
                              <span class="text-xxs text-muted-foreground ml-auto">{t(option().example)}</span>
                            </DropdownMenuRadioItem>
                          )}
                        </Index>
                      </DropdownMenuRadioGroup>
                    </DropdownMenuSubContent>
                  </DropdownMenuPortal>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => (mixerHidden() ? showSection('mixer') : hideSection('mixer'))}>
                  {t(mixerHidden() ? 'Show {section}' : 'Hide {section}', { section: t('Audio') })}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={toggleTimeline}>
                  {timelineMinimized() ? t('Show timeline') : t('Collapse timeline')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenu>
          <Separator orientation="vertical" class="mx-1.5 min-h-4 @max-xl:hidden" />
          <Tooltip placement="top">
            <TooltipTrigger
              as={Button}
              variant="ghost"
              size="icon"
              aria-label={t("Zoom out")}
              class="hover:text-foreground @max-xl:hidden"
              onClick={() => timeline.zoomBy(-ZOOM_BUTTON_STEP)}
            >
              <ZoomOutIcon class="size-3.5" stroke-width={2} />
            </TooltipTrigger>
            <TooltipPortal>
              <TooltipContent>{t("Zoom out")}</TooltipContent>
            </TooltipPortal>
          </Tooltip>
          <div class="w-28 @max-4xl:hidden">
            <SliderRow label={t("Zoom")} hideLabel value={zoom()} min={0} max={1} step={0.01} onChange={timeline.setZoom} />
          </div>
          <Tooltip placement="top">
            <TooltipTrigger
              as={Button}
              variant="ghost"
              size="icon"
              aria-label={t("Zoom in")}
              class="hover:text-foreground @max-xl:hidden"
              onClick={() => timeline.zoomBy(ZOOM_BUTTON_STEP)}
            >
              <ZoomInIcon class="size-3.5" stroke-width={2} />
            </TooltipTrigger>
            <TooltipPortal>
              <TooltipContent>{t("Zoom in")}</TooltipContent>
            </TooltipPortal>
          </Tooltip>
          <Tooltip placement="top">
            <TooltipTrigger as={Button} variant="ghost" class="shrink-0 text-foreground hover:text-foreground" onClick={timeline.fit}>
              {t({ message: "Fit", context: "zoom so the whole video shows" })}
            </TooltipTrigger>
            <TooltipPortal>
              <TooltipContent>{t("Show the whole video")}</TooltipContent>
            </TooltipPortal>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}

const BAR_BUTTON = 'shrink-0 gap-1.5 px-2 text-foreground hover:text-foreground';
/** Icons alone where the timeline is narrow. */
const BAR_LABEL = '@max-2xl:hidden';

function BarButton(props: { label: string; hint?: string; shortcut?: string; disabled?: boolean; onClick(): void; children: JSX.Element }) {
  return (
    <Tooltip placement="top">
      <TooltipTrigger as={Button} variant="ghost" aria-label={props.hint ?? props.label} disabled={props.disabled} class={BAR_BUTTON} onClick={props.onClick}>
        {props.children}
        <span class={BAR_LABEL}>{props.label}</span>
      </TooltipTrigger>
      <TooltipPortal>
        <TooltipContent shortcut={props.shortcut}>{props.hint ?? props.label}</TooltipContent>
      </TooltipPortal>
    </Tooltip>
  );
}

function AddItem(props: { label: string; onSelect(): void; children: JSX.Element }) {
  return (
    <DropdownMenuItem class="gap-2 [&_svg]:size-3.5!" onSelect={props.onSelect}>
      {props.children}
      {props.label}
    </DropdownMenuItem>
  );
}

function ToggleItem(props: { label: string; on: boolean; onToggle(): void }) {
  return (
    <DropdownMenuItem role="menuitemcheckbox" aria-checked={props.on} closeOnSelect={false} onSelect={props.onToggle}>
      {props.label}
      <Show when={props.on}>
        <Icon name="confirm-check" class="ml-auto -mr-1 text-foreground" />
      </Show>
    </DropdownMenuItem>
  );
}

export function* geometryEntities(nodes: TimelineNode[]): Generator<Entity> {
  for (const node of nodes) {
    if (node.kind === 'geometry') yield node.entity;
    yield* geometryEntities(node.children);
  }
}

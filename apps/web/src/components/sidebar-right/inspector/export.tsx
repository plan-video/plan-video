/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createMemo, createResource } from "solid-js";
import ChevronDownIcon from "lucide-solid/icons/chevron-down";
import RotateCcwIcon from "lucide-solid/icons/rotate-ccw";
import { canEncodeVideo } from "mediabunny";
import { computeOutputSize } from "@plan.video/encoder";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ControlRow } from "@/components/ui/control-group";
import {
  FloatingInspector,
  FloatingInspectorContent,
  FloatingInspectorHeader,
  FloatingInspectorTitle,
} from "@/components/ui/floating-inspector";
import { Icon } from "@/components/ui/icon";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectPortal,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch, SwitchControl, SwitchInput, SwitchThumb } from "@/components/ui/switch";
import { SliderInput } from "@/components/ui/slider-input";
import { formatBytes } from "@/utils/formatters";
import { settled } from "@/utils/signal";
import { useTrait, useWorld } from "@plan.video/koota-solid";
import { Computed, FrameRate, Source } from "@plan.video/runtime";
import { useDerived } from "@/engine/hooks";
import { useProjectConfig } from "@/engine/project-config";
import { useExport } from "@/context/export";
import { useProject } from "@/context/project";
import { exportMore, setExportMore } from "@/components/editor/editor-view";
import { useSchedulePost } from "@/components/editor/schedule-post-button";
import { NOT_POSTABLE, postableExport } from "@/lib/social-media";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { TIMELINE_EXPORT } from "@/lib/timeline-xml";
import { offerCleanExports, offerSharperExports } from "@/lib/watermark";
import { allowedExport, canExportAt, downloadsMarked } from "@/lib/paid-tools";
import {
  DEFAULT_EXPORT_TEMPLATE_ID,
  TEMPLATE_BY_ID,
  clipExportSettings,
  codecsFor,
  fitCodecs,
  RESOLUTION_OPTIONS,
  VIDEO_FORMAT_OPTIONS,
  FRAME_RATE_OPTIONS,
  SAMPLE_RATE_OPTIONS,
} from "./export-templates";

import type { Entity } from "koota";
import type { JSX } from "solid-js";
import type { VideoCodec, AudioCodec } from "mediabunny";
import type { ContainerFormat, ExportConfig as ProjectExportConfig } from "@/engine/project-config";
import type { ExportConfig } from "./export-templates";

type ResolutionOption = {
  resolution: number;
  width: number;
  height: number;
  native: boolean;
  locked: boolean;
};

const quality = (resolution: number) => (resolution >= 2160 ? "4K" : `${resolution}p`);

function resolutionTag(option: ResolutionOption): string {
  if (option.locked) return t("Paid plans");
  return option.native ? t("Original") : quality(option.resolution);
}

function resolutionLabel(option: ResolutionOption | null | undefined): string {
  if (!option) return "";
  return `${option.width}×${option.height} · ${resolutionTag(option)}`;
}

/** Every field, so it replaces what was there. */
function templateSettings(id: string): ProjectExportConfig | null {
  const template = TEMPLATE_BY_ID.get(id);
  if (!template) return null;
  return {
    template: id,
    format: template.format,
    video: template.video && { ...template.video },
    audio: template.audio && { ...template.audio },
  };
}

export function defaultExportSettings(): ProjectExportConfig {
  return templateSettings(DEFAULT_EXPORT_TEMPLATE_ID)!;
}

// Read and written through the project config (package.json `planvideo.export.<scene id>`), so every
// place that shows the settings reads the same accessor and never disagrees.
function useSceneExport(entity: () => Entity) {
  const world = useWorld();
  const config = useProjectConfig();
  const { exportScene, exportTimeline, exporting } = useExport();

  const source = useTrait(() => entity(), Source);
  const settings = createMemo(() => {
    source();
    return config()?.exportOf(entity()) ?? undefined;
  });
  const project = useProject();
  const usual = () => {
    const standard = defaultExportSettings();
    const clip = clipExportSettings(project.clip()?.project?.fps);
    return clip ? { ...standard, video: clip.video } : standard;
  };
  const effective = createMemo(() => fitCodecs(allowedExport(settings() ?? usual()) ?? usual()));
  const frameRate = useTrait(world, FrameRate);
  const duration = useDerived(() => entity().get(Computed)?.duration ?? 0);
  const durationInSeconds = createMemo(() => duration() / (frameRate()?.value ?? 30));
  const sceneWidth = useDerived(() => entity().get(Computed)?.width || 1920);
  const sceneHeight = useDerived(() => entity().get(Computed)?.height || 1080);

  const resolutionOptions = createMemo<ResolutionOption[]>(() => {
    const w = sceneWidth();
    const h = sceneHeight();
    // A resolution names the output's shorter side (for a vertical scene, its width), so a portrait scene still offers 720p–4K.
    const shortSide = Math.min(w, h);
    return [...new Set([...RESOLUTION_OPTIONS, shortSide])].sort((a, b) => a - b).map((resolution) => ({
      resolution,
      ...computeOutputSize(w, h, resolution),
      native: resolution === shortSide,
      locked: !canExportAt(resolution),
    }));
  });

  const selectedResolution = createMemo(() => {
    const resolution = effective().video?.resolution ?? 1080;
    const match = resolutionOptions().find((option) => option.resolution === resolution);
    if (match) return match;
    const w = sceneWidth();
    const h = sceneHeight();
    return { resolution, ...computeOutputSize(w, h, resolution), native: resolution === Math.min(w, h), locked: false };
  });

  const [encodable] = createResource(
    () => {
      const current = effective();
      const size = selectedResolution();
      if (!current || !size) return undefined;
      if (current.format === "ogg" || current.video?.enabled === false) return undefined;
      return {
        codec: current.video?.codec ?? ("avc" as const),
        bitrate: current.video?.bitrate ?? 10e6,
        width: size.width,
        height: size.height,
      };
    },
    ({ codec, bitrate, width, height }) => canEncodeVideo(codec, { width, height, bitrate }),
  );

  // Audio-only exports always encode
  const exportSupported = createMemo(() => {
    const current = effective();
    if (!current || current.format === "ogg" || current.video?.enabled === false) return true;
    return settled(encodable) !== false;
  });

  const write = (value: ProjectExportConfig | null) => {
    void config()?.setExport(entity(), value);
  };

  const applyTemplate = (id: string) => {
    const next = templateSettings(id);
    // The frame rate is picked beside it, and no preset has one of its own.
    if (next) write({ ...next, video: { ...next.video, fps: effective().video?.fps } });
  };

  const patchSettings = (patch: ExportConfig) => {
    const current = effective();
    // Back from a WebM, a file for everyone takes the codecs everyone can play.
    const codecs = patch.format && codecsFor(patch.format) !== codecsFor(current.format) ? { codec: undefined } : {};
    write(fitCodecs({
      ...current,
      ...patch,
      video: { ...current.video, ...codecs, ...patch.video },
      audio: { ...current.audio, ...codecs, ...patch.audio },
    }));
  };

  // `template` is the panel's own label, no part of how the file is made.
  const fileSettings = () => {
    const { format, video, audio } = effective();
    return { format, video, audio };
  };

  const runExport = () => void exportScene(entity(), fileSettings());
  const runTimelineExport = () => void exportTimeline(entity());

  const postable = createMemo(() => postableExport(effective()));
  const schedulePost = useSchedulePost();
  const schedule = () => schedulePost({ settings: fileSettings() });

  const estimatedFileSize = createMemo(() => {
    const size = selectedResolution();
    return estimateFileSize(effective(), durationInSeconds(), size ? size.width * size.height : undefined);
  });

  return {
    settings,
    effective,
    resolutionOptions,
    selectedResolution,
    exportSupported,
    exporting,
    estimatedFileSize,
    applyTemplate,
    patchSettings,
    reset: () => write(null),
    runExport,
    runTimelineExport,
    postable,
    schedule,
  };
}

type SceneExport = ReturnType<typeof useSceneExport>;

function ExportActions(props: { scene: SceneExport; onClick?: () => void }) {
  const unsupported = () =>
    t("This browser cannot encode {codec} at {width}×{height}. Choose a lower resolution, a lower bitrate, or another codec.", {
      codec: (props.scene.effective().video?.codec ?? "avc").toUpperCase(),
      width: props.scene.selectedResolution()?.width,
      height: props.scene.selectedResolution()?.height,
    });
  const run = (action: () => void) => () => {
    props.onClick?.();
    action();
  };
  const scheduleBlocked = () => (!props.scene.exportSupported() ? unsupported() : !props.scene.postable() ? t(NOT_POSTABLE) : null);

  const marked = () => downloadsMarked() && props.scene.effective().video?.enabled !== false;

  return (
    <div class="flex flex-col gap-2">
      <Tooltip disabled={!scheduleBlocked()}>
        <TooltipTrigger as="div" class="w-full">
          <Button class={ACTION} onClick={run(props.scene.schedule)} disabled={props.scene.exporting() || !!scheduleBlocked()}>
            {t("Schedule post")}
            <Show when={marked()}>
              <span class={ACTION_NOTE}>{t("No watermark")}</span>
            </Show>
          </Button>
        </TooltipTrigger>
        <TooltipContent class="max-w-64">{scheduleBlocked()}</TooltipContent>
      </Tooltip>
      <Tooltip disabled={props.scene.exportSupported()}>
        <TooltipTrigger as="div" class="w-full">
          <Button variant="secondary" class={ACTION} onClick={run(props.scene.runExport)} disabled={props.scene.exporting() || !props.scene.exportSupported()}>
            {t("Download")}
            <span class={ACTION_NOTE}>{formatBytes(props.scene.estimatedFileSize())}</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent class="max-w-64">{unsupported()}</TooltipContent>
      </Tooltip>
      <Show when={TIMELINE_EXPORT}>
        <Tooltip>
          <TooltipTrigger as={Button} variant="secondary" class={ACTION} onClick={run(props.scene.runTimelineExport)} disabled={props.scene.exporting()}>
            {t("Open in Premiere Pro or Resolve")}
          </TooltipTrigger>
          <TooltipContent class="max-w-64">{t("Saves a timeline file with the clips' media, to keep editing in another app.")}</TooltipContent>
        </Tooltip>
      </Show>
      <Show when={marked()}>
        <p class="pt-1 text-center text-xxs leading-4 text-balance text-muted-foreground">
          {t("Downloads have a watermark.")}{" "}
          <button type="button" class="rounded-[2px] text-foreground underline-offset-2 outline-none hover:underline focus-ring" onClick={run(offerCleanExports)}>
            {t("Remove it")}
          </button>
        </p>
      </Show>
    </div>
  );
}

const ACTION = "h-9 w-full justify-between gap-3 px-3";
const ACTION_NOTE = "shrink-0 font-normal opacity-75 tabular-nums";
const LABEL = "w-24 leading-[14px] whitespace-normal";

/** Export's settings, then what to do with the video. */
export function ExportSettingsDialog(props: { scene: Entity; anchorRef: HTMLElement | undefined; onClose: () => void }) {
  const scene = useSceneExport(() => props.scene);
  const config = scene.effective;
  const write = scene.patchSettings;
  const noVideo = () => config().video?.enabled === false;
  const noAudio = () => config().audio?.enabled === false;
  /** The preset while the file is still its kind and size. */
  const preset = () => {
    const template = TEMPLATE_BY_ID.get(config().template ?? "");
    const same = template?.format === config().format && template?.video?.resolution === config().video?.resolution;
    return same ? template : undefined;
  };
  const offer = () => {
    props.onClose();
    offerSharperExports();
  };

  return (
    <FloatingInspector open below anchorRef={props.anchorRef} width={288}>
      <FloatingInspectorHeader class="h-12 justify-between pr-2 pl-4">
        <FloatingInspectorTitle class="font-medium">{t("Export")}</FloatingInspectorTitle>
        <div class="flex items-center">
          <Show when={scene.settings()}>
            <Tooltip>
              <TooltipTrigger as={Button} size="icon" variant="ghost" class="text-muted-foreground" aria-label={t("Reset to default")} onClick={() => scene.reset()}>
                <RotateCcwIcon class="size-3.5" stroke-width={2} />
              </TooltipTrigger>
              <TooltipContent>{t("Reset to default")}</TooltipContent>
            </Tooltip>
          </Show>
          <Button size="icon" variant="ghost" class="text-muted-foreground" aria-label={t("Close")} onClick={() => props.onClose()}>
            <Icon name="close-remove" />
          </Button>
        </div>
      </FloatingInspectorHeader>
      <FloatingInspectorContent class="flex flex-col gap-2 px-4 pt-0 pb-4">
        <ControlRow labelClass={LABEL} label={t("Quality")}>
          <Select
            value={preset()?.id ?? ""}
            placeholder={t("Custom")}
            options={TEMPLATE_IDS}
            optionTextValue={(id) => TEMPLATE_BY_ID.get(id)?.name ?? ""}
            onChange={(id) => id && (templateLocked(id) ? offer() : scene.applyTemplate(id))}
            itemComponent={(itemProps) => {
              const id = itemProps.item.rawValue;
              const template = TEMPLATE_BY_ID.get(id);
              return (
                <SelectItem item={itemProps.item}>
                  <Tagged tag={templateLocked(id) ? t("Paid plans") : quality(template?.video?.resolution ?? 0)}>{template?.name}</Tagged>
                </SelectItem>
              );
            }}
          >
            <SelectTrigger aria-label={t("Quality")}>
              <SelectValue>{preset()?.name}</SelectValue>
            </SelectTrigger>
            <SelectPortal>
              <SelectContent />
            </SelectPortal>
          </Select>
        </ControlRow>
        <ControlRow labelClass={LABEL} label={t("Frame rate")} class={noVideo() ? OFF : undefined}>
          <Pick label={t("Frame rate")} value={config().video?.fps ?? 30} options={FRAME_RATE_OPTIONS} name={(fps) => `${fps} FPS`} onPick={(fps) => write({ video: { fps } })} />
        </ControlRow>

        <button
          type="button"
          aria-expanded={exportMore()}
          class="mt-1 -ml-1 flex h-6 items-center gap-1 self-start rounded-md pr-1 text-xs text-muted-foreground transition-colors hover:text-foreground focus-ring"
          onClick={() => setExportMore(!exportMore())}
        >
          <ChevronDownIcon class="size-3.5 transition-transform" classList={{ "-rotate-90": !exportMore() }} stroke-width={2} />
          {t("More options")}
        </button>
        {/* Its own gap is inside what folds, so none is left behind. */}
        <div
          class="-mt-2 grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none"
          classList={{ "grid-rows-[1fr]": exportMore(), "grid-rows-[0fr] opacity-0": !exportMore() }}
          inert={!exportMore()}
        >
          <div class="-mx-1 min-h-0 overflow-hidden px-1">
            <div class="flex flex-col gap-2 pt-2">
              <ControlRow labelClass={LABEL} label={t("Resolution")} class={noVideo() ? OFF : undefined}>
                <Select<ResolutionOption>
                  value={scene.selectedResolution()}
                  options={scene.resolutionOptions()}
                  optionValue="resolution"
                  optionTextValue={resolutionLabel}
                  onChange={(value) => value && (value.locked ? offer() : write({ video: { resolution: value.resolution } }))}
                  itemComponent={(itemProps) => {
                    const option = itemProps.item.rawValue;
                    return (
                      <SelectItem item={itemProps.item}>
                        <Tagged tag={resolutionTag(option)}>{`${option.width}×${option.height}`}</Tagged>
                      </SelectItem>
                    );
                  }}
                >
                  <SelectTrigger aria-label={t("Resolution")}>
                    <SelectValue<ResolutionOption>>{`${scene.selectedResolution().width}×${scene.selectedResolution().height}`}</SelectValue>
                  </SelectTrigger>
                  <SelectPortal>
                    <SelectContent />
                  </SelectPortal>
                </Select>
              </ControlRow>
              <ControlRow labelClass={LABEL} label={t("Bitrate")} class={noVideo() ? OFF : undefined}>
                <SliderInput
                  value={(config().video?.bitrate ?? 10e6) / 1e6}
                  onChange={(value) => write({ video: { bitrate: value * 1e6 } })}
                  format={(value) => `${Math.round(value)} Mbps`}
                  min={0.1}
                  max={120}
                  step={1}
                />
              </ControlRow>
              <ControlRow labelClass={LABEL} label={t("Format")}>
                <Pick label={t("Format")} value={config().format ?? "mp4"} options={VIDEO_FORMAT_OPTIONS} name={capitals} onPick={(format) => write({ format })} />
              </ControlRow>
              <ControlRow labelClass={LABEL} label={t("Video")} contentClass="flex items-center gap-3">
                <div class={cx("min-w-0 flex-1", noVideo() && OFF)}>
                  <Pick label={t("Codec")} value={config().video?.codec ?? "avc"} options={codecsFor(config().format).video} name={capitals} onPick={(codec) => write({ video: { codec } })} />
                </div>
                <Toggle label={t("Video")} on={!noVideo()} onChange={(enabled) => write({ video: { enabled } })} />
              </ControlRow>
              <ControlRow labelClass={LABEL} label={t("Audio")} contentClass="flex items-center gap-3">
                <div class={cx("min-w-0 flex-1", noAudio() && OFF)}>
                  <Pick label={t("Codec")} value={config().audio?.codec ?? "aac"} options={codecsFor(config().format).audio} name={capitals} onPick={(codec) => write({ audio: { codec } })} />
                </div>
                <Toggle label={t("Audio")} on={!noAudio()} onChange={(enabled) => write({ audio: { enabled } })} />
              </ControlRow>
              <ControlRow labelClass={LABEL} label={t("Sample rate")} class={noAudio() ? OFF : undefined}>
                <Pick label={t("Sample rate")} value={config().audio?.sampleRate ?? 48000} options={SAMPLE_RATE_OPTIONS} name={(rate) => `${rate / 1000} kHz`} onPick={(sampleRate) => write({ audio: { sampleRate } })} />
              </ControlRow>
            </div>
          </div>
        </div>

        <div class="mt-2">
          <ExportActions scene={scene} onClick={props.onClose} />
        </div>
      </FloatingInspectorContent>
    </FloatingInspector>
  );
}

const TEMPLATE_IDS = Array.from(TEMPLATE_BY_ID.keys());
const OFF = "pointer-events-none opacity-50";
const templateLocked = (id: string) => !canExportAt(TEMPLATE_BY_ID.get(id)?.video?.resolution ?? 0);
const capitals = (value: string) => value.toUpperCase();

function Tagged(props: { tag: string; children: JSX.Element }) {
  return (
    <div class="flex min-w-0 flex-1 items-center">
      <span>{props.children}</span>
      <span class="ml-auto pl-3 text-xxs text-muted-foreground group-[[data-highlighted]]:text-[inherit]">{props.tag}</span>
    </div>
  );
}

/** `options` as one array that stays: a copy made on every read has the list updating itself without end. */
function Pick<T extends string | number>(props: { label: string; value: T; options: T[]; name(value: NoInfer<T>): string; onPick(value: T): void }) {
  return (
    <Select<T>
      value={props.value}
      options={props.options}
      optionTextValue={(value) => props.name(value)}
      onChange={(value) => value && props.onPick(value)}
      itemComponent={(itemProps) => <SelectItem item={itemProps.item}>{props.name(itemProps.item.rawValue)}</SelectItem>}
    >
      <SelectTrigger aria-label={props.label}>
        <SelectValue>{props.name(props.value)}</SelectValue>
      </SelectTrigger>
      <SelectPortal>
        <SelectContent />
      </SelectPortal>
    </Select>
  );
}

function Toggle(props: { label: string; on: boolean; onChange(on: boolean): void }) {
  return (
    <Switch checked={props.on} onChange={props.onChange} aria-label={props.label}>
      <SwitchInput />
      <SwitchControl variant="compact">
        <SwitchThumb variant="compact" />
      </SwitchControl>
    </Switch>
  );
}

const DEFAULT_ESTIMATE_VIDEO_BITRATE = 10e6;
const DEFAULT_ESTIMATE_AUDIO_BITRATE = 128e3;
const DEFAULT_ESTIMATE_RESOLUTION = 1080;
const DEFAULT_ESTIMATE_PIXELS = 1920 * 1080;
const DEFAULT_ESTIMATE_FRAME_RATE = 30;

const VIDEO_CODEC_SIZE_FACTORS: Partial<Record<VideoCodec, number>> = {
  avc: 1,
  hevc: 0.72,
  vp9: 0.82,
  av1: 0.65,
  vp8: 1.15,
};

const AUDIO_CODEC_SIZE_FACTORS: Partial<Record<AudioCodec, number>> = {
  aac: 1,
  opus: 0.78,
};

const CONTAINER_SIZE_FACTORS: Record<ContainerFormat, number> = {
  mp4: 1,
  webm: 0.96,
  ogg: 0.93,
  mov: 1.03,
};

function estimateFileSize(config?: ExportConfig, duration?: number, outputPixels?: number) {
  if (!duration || duration <= 0) return 0;

  const format = config?.format ?? "mp4";
  const videoEnabled = format === "ogg" ? false : config?.video?.enabled !== false;
  const audioEnabled = format === "ogg" ? true : config?.audio?.enabled !== false;

  const videoBitrate = config?.video?.bitrate ?? DEFAULT_ESTIMATE_VIDEO_BITRATE;
  const audioBitrate = config?.audio?.bitrate ?? DEFAULT_ESTIMATE_AUDIO_BITRATE;

  const resolution = Math.max(config?.video?.resolution ?? DEFAULT_ESTIMATE_RESOLUTION, 1);
  const fps = Math.max(config?.video?.fps ?? DEFAULT_ESTIMATE_FRAME_RATE, 1);

  const videoCodec = config?.video?.codec ?? "avc";
  const audioCodec = config?.audio?.codec ?? (format === "webm" || format === "ogg" ? "opus" : "aac");

  const videoCodecFactor = VIDEO_CODEC_SIZE_FACTORS[videoCodec] ?? 1;
  const audioCodecFactor = AUDIO_CODEC_SIZE_FACTORS[audioCodec] ?? 1;
  const containerFactor = CONTAINER_SIZE_FACTORS[format];

  // Scaled by pixel count when the output size is known (for 16:9 the two agree); the height-only
  // fallback stays for callers with nothing but the config.
  const resolutionFactor = outputPixels
    ? Math.pow(outputPixels / DEFAULT_ESTIMATE_PIXELS, 0.54)
    : Math.pow(resolution / DEFAULT_ESTIMATE_RESOLUTION, 1.08);
  const frameRateFactor = fps / DEFAULT_ESTIMATE_FRAME_RATE;

  const effectiveVideoBitrate =
    videoBitrate * resolutionFactor * frameRateFactor * videoCodecFactor * containerFactor;
  const effectiveAudioBitrate = audioBitrate * audioCodecFactor * containerFactor;

  const totalBitrate =
    (videoEnabled ? effectiveVideoBitrate : 0) + (audioEnabled ? effectiveAudioBitrate : 0);

  return (duration * totalBitrate) / 8;
}

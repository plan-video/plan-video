/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createMemo, createSignal } from "solid-js";
import { toast } from "somoto";

import { MARK_BOX, MARK_PATH } from "@/components/brand/logo";
import { CutoutMeta, CutoutStage, CutoutTabs, pngSize, type CutoutMode } from "@/components/cutout/cutout-stage";
import { FieldGroup } from "@/components/publish/controls";
import { DropZone, FailureCard, IconButton, type Failure } from "@/components/sidebar-left/cutout-panel";
import { Icon } from "@/components/ui/icon";
import { droppedFiles, pickFiles } from "@/engine/asset-actions";
import {
  CUTOUT_ACCEPT,
  canRetryCutout,
  cutoutError,
  cutoutModelReady,
  cutoutName,
  isCancelled,
  isCutoutImage,
  modelDownloadSize,
  removeImageBackground,
  type Cutout,
  type CutoutProgress,
} from "@/lib/background-removal";
import { addFreePicture, readImage, type ClipEdit, type ClipImage } from "@/lib/clip-studio";
import { msg, t } from "@/lib/i18n";

import { Thumb } from "./clip-images";
import { showInspectorTab } from "./clip-inspector";
import { setEditingPicture } from "./picture-style";

export const CUTOUT_EXTENSION = "remove-background";

type Props = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The playhead, in broadcast seconds. */
  at?: number;
};

/** `image`: the picture on the clip it came from, which the cutout then replaces. */
type Source = { file: File; url: string; image?: string };
type Result = { blob: Blob; url: string; cutout: Cutout };

const STARTING: CutoutProgress = { stage: "preparing", progress: 0.02, message: msg("Starting local model…") };

// Kept across tab switches, so a run carries on while another tab is open.
const [source, setSource] = createSignal<Source | null>(null);
const [progress, setProgress] = createSignal<CutoutProgress | null>(null);
const [result, setResult] = createSignal<Result | null>(null);
const [failure, setFailure] = createSignal<Failure | null>(null);
const [mode, setMode] = createSignal<CutoutMode>("compare");
const [ready, setReady] = createSignal(cutoutModelReady());
let controller: AbortController | undefined;

function clearResult() {
  controller?.abort();
  controller = undefined;
  const done = result();
  if (done) URL.revokeObjectURL(done.url);
  setResult(null);
  setProgress(null);
  setFailure(null);
}

function clear() {
  clearResult();
  const current = source();
  if (current) URL.revokeObjectURL(current.url);
  setSource(null);
  setMode("compare");
}

function run(file: File) {
  clearResult();
  const job = new AbortController();
  controller = job;
  setProgress(STARTING);
  removeImageBackground(file, { signal: job.signal, onProgress: setProgress }).then(
    (cutout) => {
      if (job.signal.aborted) return;
      setProgress(null);
      setReady(true);
      setResult({ blob: cutout.blob, url: URL.createObjectURL(cutout.blob), cutout });
    },
    (error) => {
      if (job.signal.aborted || isCancelled(error)) return;
      console.error("[cutout]", error);
      setProgress(null);
      setFailure({ message: cutoutError(error), retry: canRetryCutout(error) });
    },
  );
}

function open(file: File, image?: string) {
  if (!isCutoutImage(file)) return void toast.error(t("Choose a PNG, JPG or WebP picture"), { description: file.name });
  clear();
  setSource({ file, url: URL.createObjectURL(file), image });
  run(file);
}

const asFile = (image: ClipImage) => new File([image.blob], "picture", { type: image.blob.type });

/** Stills only: a GIF or video would lose its motion. */
const cuttable = (image: ClipImage) => !image.moving && isCutoutImage(asFile(image));

export function CutoutTab(props: Props) {
  const [dragging, setDragging] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  let depth = 0;

  const onClip = createMemo(() => (props.clip.images ?? []).filter(cuttable));
  const replacing = () => {
    const id = source()?.image;
    return id ? props.clip.images?.find((image) => image.id === id) : undefined;
  };

  const choose = async () => {
    const [file] = await pickFiles({ multiple: false, accept: CUTOUT_ACCEPT });
    if (file) open(file);
  };

  const place = async () => {
    const current = source();
    const done = result();
    if (!current || !done || busy()) return;
    setBusy(true);
    try {
      const size = await readImage(done.blob);
      if (!size) return void toast.error(t("That file can't be used as a picture"));
      const picked = { blob: done.blob, ...size };
      const swap = replacing();
      if (swap) {
        props.update((clip) => {
          const image = clip.images?.find((entry) => entry.id === swap.id);
          if (image) Object.assign(image, picked);
        });
        toast.success(t("Background removed"));
      } else {
        const at = Math.min(props.clip.end - 0.05, Math.max(props.clip.start, props.at ?? props.clip.start));
        let id = "";
        props.update((clip) => {
          id = addFreePicture(clip, picked, at).id;
        });
        // In this order: changing tabs lets go of the picture being edited.
        showInspectorTab("media");
        setEditingPicture(id);
      }
      clear();
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    const current = source();
    const done = result();
    if (!current || !done) return;
    const link = document.createElement("a");
    link.href = done.url;
    link.download = cutoutName(current.file.name);
    link.click();
  };

  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
  const onDragEnter = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth++;
    setDragging(true);
  };
  const onDragOver = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  };
  const onDragLeave = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) setDragging(false);
  };
  const onDrop = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth = 0;
    setDragging(false);
    const files = droppedFiles(event);
    const file = files.find(isCutoutImage);
    if (file) open(file);
    else if (files.length) toast.error(t("Choose a PNG, JPG or WebP picture"), { description: files[0]!.name });
  };

  return (
    <div
      class="relative flex min-w-0 flex-col gap-5"
      on:dragenter={onDragEnter}
      on:dragover={onDragOver}
      on:dragleave={onDragLeave}
      on:drop={onDrop}
    >
      <Show when={source()} fallback={<DropZone onChoose={() => void choose()} />}>
        {(current) => (
          <div class="flex flex-col gap-2">
            <CutoutStage
              compact
              keys={false}
              class="h-[clamp(11rem,32vh,16rem)]"
              original={current().url}
              result={result()?.url}
              progress={progress()}
              mode={mode()}
            >
              <Show when={failure()}>
                {(failed) => <FailureCard failure={failed()} onRetry={() => run(current().file)} onChoose={() => void choose()} />}
              </Show>
            </CutoutStage>
            <CutoutTabs class="grid grid-cols-3" mode={mode()} disabled={!result()} onChange={setMode} />
            <div class="flex h-9 items-center gap-1">
              <div class="flex min-w-0 flex-1 flex-col">
                <Show
                  when={result()}
                  fallback={
                    <span class="truncate text-[11px] text-muted-foreground" classList={{ "text-destructive": !!failure() }}>
                      {failure() ? t("Couldn't remove the background") : t("Removing the background…")}
                    </span>
                  }
                >
                  {(done) => <CutoutMeta cutout={done().cutout} />}
                </Show>
              </div>
              <IconButton label={t("Download PNG {size}", { size: pngSize(result()?.blob) })} icon="download" disabled={!result()} onClick={download} />
              <IconButton label={t("Close picture")} icon="close-remove" onClick={clear} />
            </div>
            <button
              type="button"
              class="flex h-8 items-center justify-center gap-1 rounded-md bg-primary text-[12px] font-450 text-primary-foreground transition-colors hover:bg-primary-hover focus-ring disabled:opacity-50"
              disabled={!result() || busy()}
              onClick={() => void place()}
            >
              <Show when={busy()} fallback={<Icon name={replacing() ? "confirm-check" : "plus-add-small"} class="-ml-1 size-5" />}>
                <Icon name="spinner-loader" class="-ml-1 size-5 animate-spin" />
              </Show>
              {replacing() ? t("Use on the clip") : t("Add to clip")}
            </button>
          </div>
        )}
      </Show>

      <Show when={onClip().length}>
        <FieldGroup label={t("On this clip")} class="gap-2">
          <div class="grid grid-cols-4 gap-1.5">
            <For each={onClip()}>
              {(image) => (
                <button
                  type="button"
                  title={t("Remove its background")}
                  aria-label={t("Remove its background")}
                  aria-pressed={source()?.image === image.id}
                  class="relative grid aspect-square place-items-center overflow-hidden rounded-md bg-muted focus-ring after:pointer-events-none after:absolute after:inset-0 after:rounded-md after:ring-inset after:transition-shadow hover:after:ring-1 hover:after:ring-foreground/25 aria-pressed:after:ring-2 aria-pressed:after:ring-ring"
                  onClick={() => source()?.image !== image.id && open(asFile(image), image.id)}
                >
                  <Thumb image={image} class="size-full rounded-none bg-transparent" />
                </button>
              )}
            </For>
          </div>
        </FieldGroup>
      </Show>

      <p class="flex gap-1 text-[11px] leading-4 text-muted-foreground">
        <Icon name="lock-closed-small" class="-ml-1 size-4 shrink-0" />
        {ready()
          ? t("Runs on this device, so nothing is uploaded and it works offline.")
          : t("Runs on this device, so nothing is uploaded. The first picture downloads the model ({size}) once.", { size: modelDownloadSize() })}
      </p>

      <Show when={dragging()}>
        <div class="pointer-events-none absolute inset-0 z-50 grid place-items-center rounded-lg border border-dashed border-ring bg-background/90 text-xxs font-450 text-foreground animate-in fade-in-0">
          {t("Drop to remove its background")}
        </div>
      </Show>
    </div>
  );
}

/** The squirrel on our sky, the sky gone on the right half: what the tool does, in the site's colours. */
export function CutoutCover() {
  return (
    <div class="relative w-full overflow-hidden">
      <div class="onboarding-sky absolute inset-y-0 left-0 w-1/2" />
      <div class="absolute inset-y-0 right-0 w-1/2" style={{ "background-color": "#1c1d1f", "background-image": "conic-gradient(#2a2b2e 25%, transparent 0 50%, #2a2b2e 0 75%, transparent 0)", "background-size": "10px 10px" }} />
      <svg viewBox="0 0 260 80" preserveAspectRatio="xMidYMid slice" class="absolute inset-0 size-full" aria-hidden="true">
        <defs>
          <clipPath id="clip-cutout-cover-sky">
            <rect width="130" height="80" />
          </clipPath>
          <linearGradient id="clip-cutout-cover-cloud" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0.35" stop-color="#FFFFFF" />
            <stop offset="1" stop-color="#BAD4F2" />
          </linearGradient>
          <filter id="clip-cutout-cover-soft" x="-20%" y="-40%" width="140%" height="180%">
            <feGaussianBlur stdDeviation="0.8" />
          </filter>
        </defs>
        <g clip-path="url(#clip-cutout-cover-sky)" filter="url(#clip-cutout-cover-soft)" fill="url(#clip-cutout-cover-cloud)" opacity="0.85">
          <path d="M-6 84V70c4-6 11-7 15-4 2-8 11-12 18-9 4-7 15-8 20-1 5-3 12-2 14 4 6-1 11 3 11 9v15Z" />
          <path d="M84 30c0-3 3-5 6-4 1-4 6-6 10-4 2-2 7-2 8 1 3 0 5 2 5 4v3H84Z" opacity="0.7" />
        </g>
      </svg>
      <svg viewBox={MARK_BOX} class="absolute left-1/2 top-1/2 h-[68%] -translate-x-1/2 -translate-y-1/2 drop-shadow-[0_2px_6px_rgba(0,0,0,0.3)]" aria-hidden="true">
        <path fill="#fff" d={MARK_PATH} />
      </svg>
      <div class="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white/90" />
    </div>
  );
}

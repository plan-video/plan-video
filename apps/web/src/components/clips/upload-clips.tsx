/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createSignal } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { PILL_KNOB } from "@/components/vods/vod-title";
import { cx } from "@/lib/cva";
import { MOST_UPLOAD_SECONDS, clipOfUpload, keepFile, readUpload, uploadTitle } from "@/lib/clip-uploads";
import { UPLOAD_ACCEPT } from "@/lib/handed-uploads";
import { t } from "@/lib/i18n";

import { LIST_TOOL } from "./clip-list";

import type { ClipEdit } from "@/lib/clip-studio";

/** Each file as a clip, kept on this device; ones that can't be used are said and left out. */
export async function clipsOfFiles(files: File[]): Promise<ClipEdit[]> {
  const clips: ClipEdit[] = [];
  for (const file of files) {
    const info = file.type.startsWith("image/") || file.type.startsWith("audio/") ? null : await readUpload(file);
    if (!info) {
      toast.error(t("{name} couldn't be opened", { name: file.name }), { description: t("Upload an MP4, MOV or WebM video.") });
      continue;
    }
    if (info.seconds > MOST_UPLOAD_SECONDS + 0.5) {
      toast.error(t("{name} is too long", { name: file.name }), { description: t("Clips can be up to 10 minutes long.") });
      continue;
    }
    const id = crypto.randomUUID();
    try {
      await keepFile(id, file);
    } catch (error) {
      console.error("[clips] couldn't keep the upload", error);
      toast.error(t("{name} couldn't be saved on this device", { name: file.name }), { description: t("Free up some space and try again.") });
      continue;
    }
    clips.push(clipOfUpload(id, info, uploadTitle(file) || t("Untitled clip")));
  }
  return clips;
}

/** Opens the file picker; `box` sits in the link box, mirroring its send button; `words` says what it does. */
/** `knob`: the round button at the start of the homepage-style link box. */
export function UploadClipsButton(props: { look: "box" | "knob" | "list" | "words" | "main"; busy: boolean; onFiles(files: File[]): void }) {
  let input!: HTMLInputElement;
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={UPLOAD_ACCEPT}
        multiple
        class="hidden"
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = "";
          if (files.length) props.onFiles(files);
        }}
      />
      <Show when={props.look === "words"}>
        <Button variant="secondary" disabled={props.busy} class="h-8 gap-1.5 px-2.5 text-[11px]!" onClick={() => input.click()}>
          <Icon name={props.busy ? "spinner-loader" : "upload"} class={props.busy ? "size-3.5 animate-spin" : "size-3.5"} />
          <span class="max-sm:sr-only">{t("Upload a video")}</span>
        </Button>
      </Show>
      <Show when={props.look === "main"}>
        <Button disabled={props.busy} class="h-8 gap-1.5 px-3" onClick={() => input.click()}>
          <Show when={props.busy}>
            <Icon name="spinner-loader" class="size-4 animate-spin" />
          </Show>
          {t("Upload a video")}
        </Button>
      </Show>
      <Show when={props.look === "box"}>
        <Button
          variant="ghost"
          disabled={props.busy}
          class="size-8 shrink-0 rounded-full p-0 text-muted-foreground"
          aria-label={t("Add your own videos")}
          title={t("Add your own videos")}
          onClick={() => input.click()}
        >
          <Icon name={props.busy ? "spinner-loader" : "plus-add"} class={props.busy ? "size-5 animate-spin" : "size-5"} />
        </Button>
      </Show>
      <Show when={props.look === "knob"}>
        <button
          type="button"
          disabled={props.busy}
          class={cx(PILL_KNOB, "outline-none transition-[filter] hover:brightness-125 focus-ring disabled:opacity-60 in-data-[dashboard-theme=light]:hover:brightness-95")}
          aria-label={t("Add your own videos")}
          title={t("Add your own videos")}
          onClick={() => input.click()}
        >
          <Icon name={props.busy ? "spinner-loader" : "plus-add"} class={props.busy ? "size-5 animate-spin" : "size-5"} />
        </button>
      </Show>
      <Show when={props.look === "list"}>
        <button type="button" disabled={props.busy} class={LIST_TOOL} aria-label={t("Add your own videos")} title={t("Add your own videos")} onClick={() => input.click()}>
          <Icon name={props.busy ? "spinner-loader" : "upload"} class={props.busy ? "size-4 animate-spin" : "size-4"} />
        </button>
      </Show>
    </>
  );
}

const carriesFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes("Files");

/** Videos dropped anywhere on the page become uploads; `over` is true while some are held above it. */
export function createFileDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = createSignal(false);
  let depth = 0;
  return {
    over,
    handlers: {
      onDragEnter: (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        depth++;
        setOver(true);
      },
      onDragOver: (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      },
      onDragLeave: (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        depth = Math.max(0, depth - 1);
        if (!depth) setOver(false);
      },
      onDrop: (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        depth = 0;
        setOver(false);
        const files = [...(event.dataTransfer?.files ?? [])];
        if (files.length) onFiles(files);
      },
    },
  };
}

export function DropHint() {
  return (
    <div class="pointer-events-none absolute inset-2 z-30 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-background/85">
      <span class="flex flex-col items-center gap-2 text-sm text-foreground">
        <Icon name="upload" class="size-6 text-primary" />
        {t("Drop videos to add them to your projects")}
      </span>
    </div>
  );
}

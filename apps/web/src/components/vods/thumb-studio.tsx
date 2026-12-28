/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, type JSX } from "solid-js";
import { toast } from "somoto";

import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { isPsd, type PsdTemplate } from "@/lib/psd-template";
import { uploadPicture } from "@/lib/vod-studio";
import { designIdOf, designName, type ThumbDesign, type ThumbInput, type ThumbPicture, type VodThumb } from "@/lib/vod-thumbnail";

import { PsdEditor } from "./psd-editor";
import { LABEL, SECTION } from "./thumb-workspace";
import { CELL, PICKED, ThumbnailEditor, ThumbnailPreview } from "./thumbnail-editor";

/** Photoshop's own limit for a .psd is 2 GB; a .psb can be bigger than a browser can hold. */
const MOST_PSD_BYTES = 2 * 1024 ** 3;

type EditorProps = {
  design: VodThumb;
  input: ThumbInput;
  suggest?: string;
  /** The streamer's face is being looked for in the stream. */
  looking?: boolean;
  pictures: ThumbPicture[];
  onChange(design: VodThumb): void;
  onPictures(pictures: ThumbPicture[]): void;
  top?: JSX.Element;
  footer: JSX.Element;
};

/** The editor for whichever kind of design `design` is. */
export function ThumbEditor(props: EditorProps): JSX.Element {
  const psd = () => (isPsd(props.design) ? props.design : null);
  return (
    <Show
      when={psd()}
      fallback={
        <ThumbnailEditor
          design={props.design as ThumbDesign}
          input={props.input}
          suggest={props.suggest}
          looking={props.looking}
          pictures={props.pictures}
          onChange={props.onChange}
          onPictures={props.onPictures}
          top={props.top}
          footer={props.footer}
        />
      }
    >
      {(design) => <PsdEditor design={design()} input={props.input} top={props.top} footer={props.footer} onChange={props.onChange} />}
    </Show>
  );
}

type DesignEntry = { id: string; design: VodThumb };

/** A channel's designs, each drawn for the video, to pick one from. */
export function DesignGrid(props: { designs: DesignEntry[]; current: string | null; input: ThumbInput; onPick(entry: DesignEntry): void; class?: string; children?: JSX.Element }): JSX.Element {
  return (
    <div class={cx("grid gap-x-2 gap-y-2.5", props.class)}>
      <For each={props.designs}>
        {(entry) => (
          <div class="flex min-w-0 flex-col gap-1.5">
            <button
              type="button"
              aria-label={designName(entry.design)}
              aria-pressed={props.current === entry.id}
              class={cx(CELL, "aspect-video w-full", props.current === entry.id && PICKED)}
              onClick={() => props.onPick(entry)}
            >
              <ThumbnailPreview design={entry.design} input={props.input} class="pointer-events-none block size-full rounded-none" />
            </button>
            <span class="truncate text-center text-[10px] leading-4 text-muted-foreground">{designName(entry.design)}</span>
          </div>
        )}
      </For>
      {props.children}
    </div>
  );
}

/** A thumbnail editor with the channel's designs (see designsOf) to switch between at the top of its left panel: `onSwitch` opens another one, or without it this thumbnail takes it on. */
export function ThumbStudio(props: Omit<EditorProps, "top"> & { designs: DesignEntry[]; onSwitch?(id: string): void }): JSX.Element {
  const current = () => designIdOf(props.design);
  return (
    <ThumbEditor
      {...props}
      top={
        <Show when={props.designs.length > 1}>
          <div class={SECTION}>
            <span class={LABEL}>{t("Template")}</span>
            <DesignGrid
              class="grid-cols-[repeat(auto-fill,minmax(68px,1fr))]"
              designs={props.designs}
              current={current()}
              input={props.input}
              onPick={(entry) => current() !== entry.id && (props.onSwitch ? props.onSwitch(entry.id) : props.onChange(entry.design))}
            />
          </div>
        </Show>
      }
    />
  );
}

/** A template read from a Photoshop file the person picked, its layers uploaded; null when it couldn't be, after saying why. */
export async function importTemplate(file: File): Promise<PsdTemplate | null> {
  if (!/\.(psd|psb)$/i.test(file.name)) {
    toast.error(t("That isn't a Photoshop file"), { description: t("Pick a .psd file.") });
    return null;
  }
  if (file.size > MOST_PSD_BYTES) {
    toast.error(t("That PSD is too big"), { description: t("Files up to 2 GB can be read.") });
    return null;
  }
  try {
    const { importPsd } = await import("@/lib/psd-import");
    return await importPsd(file, uploadPicture);
  } catch (error) {
    toast.error(t("That PSD couldn't be added"), { description: error instanceof Error ? error.message : undefined });
    return null;
  }
}

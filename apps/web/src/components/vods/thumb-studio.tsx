/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Plus from "lucide-solid/icons/plus";
import X from "lucide-solid/icons/x";
import { For, Show, createSignal, type JSX } from "solid-js";
import { toast } from "somoto";

import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { freshPsd, isPsd, type PsdDesign, type PsdTemplate } from "@/lib/psd-template";
import { uploadPicture } from "@/lib/vod-studio";
import type { ThumbDesign, ThumbInput, ThumbPicture, VodThumb } from "@/lib/vod-thumbnail";

import { PsdEditor } from "./psd-editor";
import { ADD, CELL, FileInput, LABEL, PICKED, SECTION, ThumbnailEditor, ThumbnailPreview } from "./thumbnail-editor";

/** Photoshop's own limit for a .psd is 2 GB; a .psb can be bigger than a browser can hold. */
const MOST_PSD_BYTES = 2 * 1024 ** 3;

type StudioProps = {
  design: VodThumb;
  input: ThumbInput;
  suggest?: string;
  pictures: ThumbPicture[];
  /** The channel's templates from Photoshop files. */
  templates: PsdTemplate[];
  /** The built-in design to go back to from a template. */
  builtin: ThumbDesign;
  onChange(design: VodThumb): void;
  onPictures(pictures: ThumbPicture[]): void;
  /** False when the templates couldn't be kept, such as when there's no room for another. */
  onTemplates(templates: PsdTemplate[]): boolean;
  footer: JSX.Element;
};

/** The thumbnail editor for whichever design `design` is, with the templates to switch between at the top of its pane. */
export function ThumbStudio(props: StudioProps): JSX.Element {
  const top = () => (
    <div class={SECTION}>
      <span class={LABEL}>{t("Template")}</span>
      <TemplatePicker {...props} />
    </div>
  );
  const psd = () => (isPsd(props.design) ? props.design : null);
  return (
    <Show
      when={psd()}
      fallback={
        <ThumbnailEditor
          design={props.design as ThumbDesign}
          input={props.input}
          suggest={props.suggest}
          pictures={props.pictures}
          onChange={props.onChange}
          onPictures={props.onPictures}
          top={top()}
          footer={props.footer}
        />
      }
    >
      {(design) => <PsdEditor design={design()} input={props.input} top={top()} footer={props.footer} onChange={props.onChange} />}
    </Show>
  );
}

function TemplatePicker(props: StudioProps): JSX.Element {
  const [reading, setReading] = createSignal(false);
  const current = () => (isPsd(props.design) ? props.design.template.id : null);
  const pick = (template: PsdTemplate) => current() !== template.id && props.onChange(freshPsd(template, isPsd(props.design) ? props.design : null));

  const add = async (file: File) => {
    if (!/\.(psd|psb)$/i.test(file.name)) return toast.error(t("That isn't a Photoshop file"), { description: t("Pick a .psd file.") });
    if (file.size > MOST_PSD_BYTES) return toast.error(t("That PSD is too big"), { description: t("Files up to 2 GB can be read.") });
    setReading(true);
    try {
      const { importPsd } = await import("@/lib/psd-import");
      const template = await importPsd(file, uploadPicture);
      if (!props.onTemplates([...props.templates, template])) return;
      props.onChange(freshPsd(template, isPsd(props.design) ? props.design : null));
    } catch (error) {
      toast.error(t("That PSD couldn't be added"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      setReading(false);
    }
  };
  const remove = (template: PsdTemplate) => {
    if (!confirm(t("Remove the template “{name}”? Videos already sent keep their thumbnails.", { name: template.name }))) return;
    props.onTemplates(props.templates.filter((one) => one.id !== template.id));
    if (current() === template.id) props.onChange(props.builtin);
  };

  const label = "truncate text-center text-[11px] leading-4 text-muted-foreground";
  return (
    <div class="grid grid-cols-3 gap-x-2 gap-y-2.5">
      <div class="flex min-w-0 flex-col gap-1">
        <button type="button" aria-pressed={!current()} class={cx(CELL, "aspect-video w-full", !current() && PICKED)} onClick={() => current() && props.onChange(props.builtin)}>
          <ThumbnailPreview design={props.builtin} input={props.input} class="pointer-events-none block size-full rounded-none" />
        </button>
        <span class={label}>{t("Built-in")}</span>
      </div>
      <For each={props.templates}>
        {(template) => (
          <div class="group relative flex min-w-0 flex-col gap-1">
            <button type="button" aria-pressed={current() === template.id} title={template.name} class={cx(CELL, "aspect-video w-full", current() === template.id && PICKED)} onClick={() => pick(template)}>
              <ThumbnailPreview design={freshPsd(template) satisfies PsdDesign} input={props.input} class="pointer-events-none block size-full rounded-none" />
            </button>
            <button
              type="button"
              class="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-black/70 text-white opacity-0 outline-none transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 focus-ring"
              aria-label={t("Remove the template “{name}”", { name: template.name })}
              title={t("Remove")}
              onClick={() => remove(template)}
            >
              <X class="size-3" />
            </button>
            <span class={label}>{template.name}</span>
          </div>
        )}
      </For>
      <div class="flex min-w-0 flex-col gap-1">
        <label class={cx(CELL, ADD, "aspect-video w-full gap-1 text-[11px]", reading() && "pointer-events-none")} title={t("Make a template from a Photoshop file. Its words and placed pictures change per video.")}>
          <Show when={!reading()} fallback={<span>{t("Reading…")}</span>}>
            <Plus class="size-4" />
            <span>{t("Import a PSD")}</span>
          </Show>
          <FileInput accept=".psd,.psb" disabled={reading()} onFile={(file) => void add(file)} />
        </label>
        <span class={label}>&nbsp;</span>
      </div>
    </div>
  );
}

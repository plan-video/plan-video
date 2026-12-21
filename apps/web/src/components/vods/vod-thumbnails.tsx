/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import Plus from "lucide-solid/icons/plus";
import X from "lucide-solid/icons/x";
import { For, Show, createMemo, createSignal, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { CARD_GRID } from "@/components/clips/channels";
import { DashboardCardButton, DashboardCardPreview, DashboardTitledSection } from "@/components/dashboard/shared";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { fitsSettings, type VodSettings } from "@/lib/vod-studio";
import { BUILTIN, designIdOf, designName, designsOf, dropTemplate, keepDesign, type VodThumb } from "@/lib/vod-thumbnail";

import { ThumbEditor, importTemplate } from "./thumb-studio";
import { FileInput, ThumbnailPreview } from "./thumbnail-editor";
import { sampleOf, settingsOf, useVods } from "./vod-shared";

/** VOD Studio's Thumbnails tab: the channel's designs, which a video picks from as it's published, or one design's editor. */
export function VodThumbnails(): JSX.Element {
  const vods = useVods();
  const [params] = useSearchParams<{ design?: string }>();
  const open = () => designsOf(settingsOf(vods.channel())).find((one) => one.id === params.design)?.id;
  return (
    <Show when={open()} fallback={<Designs />}>
      {(id) => <DesignEditor id={id()} />}
    </Show>
  );
}

function useSave() {
  const vods = useVods();
  return (patch: Partial<VodSettings>) => vods.saveSettings(patch).catch((error) => toast.error(error instanceof Error ? error.message : String(error)));
}

function Designs(): JSX.Element {
  const vods = useVods();
  const save = useSave();
  const settings = () => settingsOf(vods.channel());
  const sample = createMemo(() => sampleOf(vods.channel(), vods.parts()));

  const [reading, setReading] = createSignal(false);
  const add = async (file: File) => {
    const channel = vods.channel()?.id;
    setReading(true);
    try {
      const template = await importTemplate(file);
      if (!template || vods.channel()?.id !== channel) return;
      const templates = [...(settings().templates ?? []), template];
      if (!fitsSettings({ ...settings(), templates })) {
        toast.error(t("This channel has no room for another template"), { description: t("Remove a template you don't use, then add this one.") });
        return;
      }
      await save({ templates });
      vods.go({ tab: "thumbnails", design: template.id });
    } finally {
      setReading(false);
    }
  };
  // Kept once the dialog closes, so it still shows the template as it fades out.
  const [removing, setRemoving] = createSignal<{ id: string; design: VodThumb } | null>(null);
  const [asked, setAsked] = createSignal<{ id: string; design: VodThumb } | null>(null);
  const remove = (id: string, design: VodThumb) => {
    setAsked({ id, design });
    setRemoving({ id, design });
  };
  const confirmRemove = () => {
    const one = removing();
    setRemoving(null);
    if (one) void save(dropTemplate(settings(), one.id));
  };

  return (
    <div class="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-16 max-md:px-3">
      <div class="flex flex-col gap-8">
        <DashboardTitledSection title={t("Templates")}>
          <div class={CARD_GRID}>
            <For each={designsOf(settings())}>
              {(entry) => (
                <DashboardCardButton
                  onClick={() => vods.go({ tab: "thumbnails", design: entry.id })}
                  onDelete={entry.id === BUILTIN ? undefined : () => remove(entry.id, entry.design)}
                >
                  <DashboardCardPreview>
                    <ThumbnailPreview design={entry.design} input={sample().input} class="absolute inset-0 size-full rounded-none" />
                    <Show when={entry.id !== BUILTIN}>
                      <button
                        type="button"
                        class="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-black/70 text-white opacity-0 outline-none transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 focus-ring"
                        aria-label={t("Remove the template “{name}”", { name: designName(entry.design) })}
                        title={t("Remove")}
                        onClick={(event) => {
                          event.stopPropagation();
                          remove(entry.id, entry.design);
                        }}
                      >
                        <X class="size-3.5" />
                      </button>
                    </Show>
                  </DashboardCardPreview>
                  <div class="flex min-w-0 flex-col gap-0.5 px-2">
                    <p class="truncate text-sm font-medium text-foreground">{designName(entry.design)}</p>
                    <p class="truncate text-xs text-muted-foreground">{entry.id === BUILTIN ? t("Made here") : t("From Photoshop")}</p>
                  </div>
                </DashboardCardButton>
              )}
            </For>
            <label class={cx("group flex min-w-0 cursor-pointer flex-col gap-3 rounded-xl px-2 pt-2 pb-3 outline-none has-focus-visible:ring-2 has-focus-visible:ring-ring", reading() && "pointer-events-none")}>
              <span class="grid aspect-video w-full place-items-center rounded-md border border-dashed border-(--border-input) text-muted-foreground transition-colors group-hover:text-foreground">
                <span class="flex flex-col items-center gap-1.5 text-sm">
                  <Show when={!reading()} fallback={t("Reading…")}>
                    <Plus class="size-5" />
                    {t("Import a PSD")}
                  </Show>
                </span>
              </span>
              <span class="px-2 text-xs text-muted-foreground">{t("Make a template from a Photoshop file. Its words and placed pictures change per video.")}</span>
              <FileInput accept=".psd,.psb" disabled={reading()} onFile={(file) => void add(file)} />
            </label>
          </div>
        </DashboardTitledSection>
      </div>

      <AlertDialog open={!!removing()} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent class="sm:max-w-md">
          <Show when={asked()}>
            {(one) => (
              <>
                <div class="relative aspect-video w-full overflow-hidden rounded-lg bg-(--plane-layer-3)">
                  <ThumbnailPreview design={one().design} input={sample().input} class="absolute inset-0 size-full rounded-none" />
                </div>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("Remove this template?")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("“{name}” goes from this channel. Videos already sent keep their thumbnails.", { name: designName(one().design) })}</AlertDialogDescription>
                </AlertDialogHeader>
              </>
            )}
          </Show>
          <AlertDialogFooter>
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              {t("Cancel")}
            </Button>
            <Button variant="destructive" onClick={confirmRemove}>
              {t("Remove")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** One of the channel's designs, open to change; saved as it rests. */
function DesignEditor(props: { id: string }): JSX.Element {
  const vods = useVods();
  const save = useSave();
  const settings = () => settingsOf(vods.channel());
  const sample = createMemo(() => sampleOf(vods.channel(), vods.parts()));

  // Changes come on every drag step; they're saved once the hand rests.
  let pending: ReturnType<typeof setTimeout> | undefined;
  const [unsaved, setUnsaved] = createSignal<{ channel: string; design: VodThumb } | null>(null);
  const design = () => {
    const held = unsaved();
    if (held && held.channel === vods.channel()?.id && designIdOf(held.design) === props.id) return held.design;
    return designsOf(settings()).find((one) => one.id === props.id)?.design;
  };
  const flush = () => {
    clearTimeout(pending);
    pending = undefined;
    const held = unsaved();
    if (held && held.channel === vods.channel()?.id) void save(keepDesign(settings(), held.design));
  };
  const change = (next: VodThumb) => {
    const channel = vods.channel()?.id;
    if (!channel) return;
    setUnsaved({ channel, design: next });
    clearTimeout(pending);
    pending = setTimeout(flush, 600);
  };
  onCleanup(() => pending !== undefined && flush());

  return (
    <Show when={design()}>
      {(current) => (
        <ThumbEditor
          design={current()}
          input={sample().input}
          suggest={sample().suggest}
          pictures={settings().pictures ?? []}
          onChange={change}
          onPictures={(pictures) => void save({ pictures })}
          footer={
            <Button class="h-9 px-3.5 text-[14px]" onClick={() => (flush(), vods.go({ tab: "thumbnails" }))}>
              {t("Done")}
            </Button>
          }
        />
      )}
    </Show>
  );
}

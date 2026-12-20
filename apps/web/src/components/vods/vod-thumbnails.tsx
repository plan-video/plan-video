/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate, useSearchParams } from "@solidjs/router";
import Plus from "lucide-solid/icons/plus";
import X from "lucide-solid/icons/x";
import { For, Show, createMemo, createSignal, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { CARD_GRID } from "@/components/clips/channels";
import { DashboardCardButton, DashboardCardPreview, DashboardTitledSection } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { fillTemplate, fitsSettings, lengthOf, type VodPart, type VodSettings } from "@/lib/vod-studio";
import { BUILTIN, channelThumb, designIdOf, designName, designsOf, dropTemplate, inUseOf, keepDesign, photosOf, turnOf, type VodThumb } from "@/lib/vod-thumbnail";

import { ThumbEditor, importTemplate } from "./thumb-studio";
import { FileInput, ThumbnailPreview } from "./thumbnail-editor";
import { factsOf, publishRoute, sampleOf, settingsOf, sourcesOf, useVods } from "./vod-shared";

/** The most waiting videos shown, so a long queue doesn't draw dozens of thumbnails at once. */
const MOST_WAITING = 12;

/** VOD Studio's Thumbnails tab: the channel's designs and the videos waiting with theirs, or one design's editor. */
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
  const navigate = useNavigate();
  const save = useSave();
  const settings = () => settingsOf(vods.channel());
  const inUse = () => inUseOf(settings());
  const sample = createMemo(() => sampleOf(vods.channel(), vods.parts()));
  const waiting = createMemo(() =>
    vods
      .parts()
      .filter((part) => part.channel_id === vods.channel()?.id && part.state === "suggested")
      .sort((a, b) => Date.parse(b.stream.createdAt ?? b.created_at) - Date.parse(a.stream.createdAt ?? a.created_at) || a.start_s - b.start_s)
      .slice(0, MOST_WAITING),
  );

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
  const remove = (id: string, name: string) => {
    if (confirm(t("Remove the template “{name}”? Videos already sent keep their thumbnails.", { name }))) void save(dropTemplate(settings(), id));
  };

  return (
    <div class="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-16 max-md:px-3">
      <div class="flex flex-col gap-8">
        <DashboardTitledSection title={t("Templates")} description={inUse() === null ? t("Videos use the thumbnail YouTube picks. Press Use for every video on a template to give them yours.") : undefined}>
          <div class={CARD_GRID}>
            <For each={designsOf(settings())}>
              {(entry) => (
                <DashboardCardButton
                  onClick={() => vods.go({ tab: "thumbnails", design: entry.id })}
                  onDelete={entry.id === BUILTIN ? undefined : () => remove(entry.id, designName(entry.design))}
                >
                  <DashboardCardPreview>
                    <ThumbnailPreview design={entry.design} input={sample().input} class="absolute inset-0 size-full rounded-none" />
                    <Show when={inUse() === entry.id}>
                      <span class="absolute top-2 left-2 rounded-md bg-primary px-1.5 py-0.5 text-[11px] font-medium text-primary-foreground">{t("Every video")}</span>
                    </Show>
                    <Show when={entry.id !== BUILTIN}>
                      <button
                        type="button"
                        class="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-black/70 text-white opacity-0 outline-none transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 focus-ring"
                        aria-label={t("Remove the template “{name}”", { name: designName(entry.design) })}
                        title={t("Remove")}
                        onClick={(event) => {
                          event.stopPropagation();
                          remove(entry.id, designName(entry.design));
                        }}
                      >
                        <X class="size-3.5" />
                      </button>
                    </Show>
                  </DashboardCardPreview>
                  <div class="flex min-h-7 min-w-0 items-center gap-2 px-2">
                    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                      <p class="truncate text-sm font-medium text-foreground">{designName(entry.design)}</p>
                      <p class="truncate text-xs text-muted-foreground">{entry.id === BUILTIN ? t("Made here") : t("From Photoshop")}</p>
                    </div>
                    <Show when={inUse() !== entry.id}>
                      <Button
                        variant="secondary"
                        class="shrink-0"
                        onClick={(event: MouseEvent) => {
                          event.stopPropagation();
                          void save(keepDesign(settings(), entry.design, true));
                        }}
                      >
                        {t("Use for every video")}
                      </Button>
                    </Show>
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

        <Show when={channelThumb(settings()) && waiting().length}>
          <DashboardTitledSection title={t("Waiting to publish")}>
            <div class={CARD_GRID}>
              <For each={waiting()}>{(part) => <WaitingVideo part={part} onOpen={() => navigate(`${publishRoute(part)}&thumbnail=edit`)} />}</For>
            </div>
          </DashboardTitledSection>
        </Show>
      </div>
    </div>
  );
}

/** A video waiting in To publish, with the thumbnail it starts with. */
function WaitingVideo(props: { part: VodPart; onOpen(): void }): JSX.Element {
  const vods = useVods();
  const settings = () => settingsOf(vods.channel());
  const facts = () => factsOf(props.part, vods.channel(), vods.parts());
  const input = () => ({
    facts: facts(),
    sources: sourcesOf(props.part.vod, props.part.start_s, props.part.end_s),
    photos: photosOf(settings().pictures).map((one) => one.id),
    turn: turnOf(props.part, vods.parts()),
  });
  return (
    <DashboardCardButton onClick={() => props.onOpen()}>
      <DashboardCardPreview>
        <Show when={channelThumb(settings())}>{(design) => <ThumbnailPreview design={design()} input={input()} class="absolute inset-0 size-full rounded-none" />}</Show>
        <span class="absolute right-2 bottom-2 rounded bg-black/70 px-1 text-[11px] font-medium text-white tabular-nums">{lengthOf(props.part.end_s - props.part.start_s)}</span>
      </DashboardCardPreview>
      <div class="flex min-w-0 flex-col gap-0.5 px-2">
        <p class="truncate text-sm font-medium text-foreground">{fillTemplate(settings().title, facts())}</p>
        <p class="truncate text-xs text-muted-foreground">{[facts().date, props.part.label].filter(Boolean).join(" · ")}</p>
      </div>
    </DashboardCardButton>
  );
}

/** One of the channel's designs, open to change; saved as it rests, and kept for every video when it's that one. */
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
            <>
              <Show when={inUseOf(settings()) !== props.id}>
                <Button
                  variant="secondary"
                  class="h-9 px-3.5 text-[14px]"
                  onClick={() => {
                    clearTimeout(pending);
                    pending = undefined;
                    void save(keepDesign(settings(), current(), true));
                  }}
                >
                  {t("Use for every video")}
                </Button>
              </Show>
              <Button class="h-9 px-3.5 text-[14px]" onClick={() => (flush(), vods.go({ tab: "thumbnails" }))}>
                {t("Done")}
              </Button>
            </>
          }
        />
      )}
    </Show>
  );
}

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import Ellipsis from "lucide-solid/icons/ellipsis";
import Plus from "lucide-solid/icons/plus";
import { For, Show, createMemo, createSignal, onCleanup, untrack, type JSX } from "solid-js";
import { toast } from "somoto";

import { CardAction } from "@/components/clips/channels";
import { THUMB_GRID } from "@/components/dashboard/page-skeleton";
import { DashboardCardButton, DashboardCardPreview } from "@/components/dashboard/shared";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TextField, TextFieldInput } from "@/components/ui/text-field";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { isPsd } from "@/lib/psd-template";
import { fitsSettings, type VodSettings } from "@/lib/vod-studio";
import { BUILTIN, copyDesign, defaultDesign, designIdOf, designName, designsOf, dropTemplate, keepDesign, renameDesign, type ThumbInput, type VodThumb } from "@/lib/vod-thumbnail";
import type { StreamRow } from "@/lib/vod-workspace";

import { ThumbStudio, importTemplate } from "./thumb-studio";
import { DONE } from "./thumb-workspace";
import { FileInput, ThumbnailPreview } from "./thumbnail-editor";
import { latestOf, sampleOf, settingsOf, useVods } from "./vod-shared";
import type { Listing } from "./vod-streams";

/** VOD Studio's Thumbnails tab: the channel's designs, which a video picks from as it's published, or one design's editor. */
export function VodThumbnails(props: { rows: StreamRow[]; listing: Listing }): JSX.Element {
  const vods = useVods();
  const [params] = useSearchParams<{ design?: string }>();
  const open = () => designsOf(settingsOf(vods.channel())).find((one) => one.id === params.design)?.id;
  return (
    <Show when={open()} keyed fallback={<Designs rows={props.rows} listing={props.listing} />}>
      {(id) => <DesignEditor id={id} rows={props.rows} />}
    </Show>
  );
}

function useSave() {
  const vods = useVods();
  return (patch: Partial<VodSettings>) => vods.saveSettings(patch).catch((error) => toast.error(error instanceof Error ? error.message : String(error)));
}

const TILE = "flex aspect-video w-full flex-col items-center justify-center rounded-lg bg-foreground/6 px-6 text-center transition-colors group-hover:bg-foreground/9";
const TILE_MARK = "mb-3 grid size-10 place-items-center rounded-lg";

/** What a tile that adds a design says, under its mark. */
function TileWords(props: { title: string; text: string }): JSX.Element {
  return (
    <>
      <span class="text-sm font-medium text-foreground">{props.title}</span>
      <span class="mt-1 text-xs text-muted-foreground">{props.text}</span>
    </>
  );
}

function Designs(props: { rows: StreamRow[]; listing: Listing }): JSX.Element {
  const vods = useVods();
  const save = useSave();
  const settings = () => settingsOf(vods.channel());
  const sample = createMemo(() => sampleOf(vods.channel(), vods.parts(), props.rows));
  /** The stream they're drawn on is known, or can't be: drawn before that, they'd change under the person. */
  const known = () => !!latestOf(vods.channel(), vods.parts()) || !props.listing.loading;

  const designs = createMemo(() => designsOf(settings()));
  // By id, so a change to one design doesn't draw every card again.
  const ids = createMemo(() => designs().map((one) => one.id), undefined, { equals: (a, b) => a.length === b.length && a.every((id, i) => id === b[i]) });

  /** Saves what adds a design, unless the channel is full; whether it did. */
  const keep = async (patch: Partial<VodSettings>) => {
    if (!fitsSettings({ ...settings(), ...patch })) {
      toast.error(t("This channel has no room for another template"), { description: t("Remove a template you don't use, then add this one.") });
      return false;
    }
    await save(patch);
    return true;
  };
  const create = async () => {
    const names = new Set(designs().map((one) => designName(one.design)));
    let n = designs().length + 1;
    while (names.has(t("Template {n}", { n }))) n++;
    const { id, patch } = copyDesign(settings(), defaultDesign(), t("Template {n}", { n }));
    if (await keep(patch)) vods.go({ tab: "thumbnails", design: id });
  };

  const [reading, setReading] = createSignal(false);
  const add = async (file: File) => {
    const channel = vods.channel()?.id;
    setReading(true);
    try {
      const template = await importTemplate(file);
      if (!template || vods.channel()?.id !== channel) return;
      if (await keep({ templates: [...(settings().templates ?? []), template] })) vods.go({ tab: "thumbnails", design: template.id });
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
    <div class="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-16 max-md:px-2">
      <div class={THUMB_GRID}>
        <For each={ids()}>
          {(id) => {
            const design = createMemo((last?: VodThumb) => designs().find((one) => one.id === id)?.design ?? last!);
            return (
              <DesignCard
                design={design()}
                input={known() ? sample().input : null}
                onOpen={() => vods.go({ tab: "thumbnails", design: id })}
                onRename={(name) => void save(renameDesign(settings(), design(), name))}
                onDuplicate={() => void keep(copyDesign(settings(), design(), t("{name} copy", { name: designName(design()) })).patch)}
                onRemove={id === BUILTIN ? undefined : () => remove(id, design())}
              />
            );
          }}
        </For>
        <button type="button" class="group block min-w-0 cursor-pointer rounded-xl p-2 text-left outline-none" onClick={() => void create()}>
          <span class={cx(TILE, "group-focus-visible:ring-2 group-focus-visible:ring-ring")}>
            <span class={cx(TILE_MARK, "bg-foreground/10 text-foreground")} aria-hidden="true">
              <Plus class="size-5" />
            </span>
            <TileWords title={t("New template")} text={t("Make another look for your videos")} />
          </span>
        </button>
        <label class={cx("group block min-w-0 cursor-pointer rounded-xl p-2", reading() && "pointer-events-none")}>
          <span class={cx(TILE, "group-has-focus-visible:ring-2 group-has-focus-visible:ring-ring")}>
            <span class={cx(TILE_MARK, "bg-[#001e36] text-lg font-bold tracking-tight text-[#31a8ff]")} aria-hidden="true">
              Ps
            </span>
            <TileWords title={reading() ? t("Reading…") : t("Import a Photoshop file")} text={t("Change its words and pictures for each video")} />
          </span>
          <FileInput accept=".psd,.psb" disabled={reading()} onFile={(file) => void add(file)} />
        </label>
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

/** One design among the channel's; `input` is null until it's known what to draw it on, and the built-in one can't be removed. */
function DesignCard(props: { design: VodThumb; input: ThumbInput | null; onOpen(): void; onRename(name: string): void; onDuplicate(): void; onRemove?: () => void }): JSX.Element {
  const name = () => designName(props.design);
  const [draft, setDraft] = createSignal<string | null>(null);
  const renaming = () => draft() !== null;
  // Started once the menu has closed, so focus doesn't go back to its button.
  let renameOnClose = false;
  const rename = () => {
    const next = draft()?.trim();
    setDraft(null);
    if (next && next !== name()) props.onRename(next);
  };
  return (
    <DashboardCardButton onClick={() => !renaming() && props.onOpen()} onDelete={props.onRemove}>
      <DashboardCardPreview class="rounded-lg border-0 bg-foreground/6">
        <Show when={props.input}>{(input) => <ThumbnailPreview design={props.design} input={input()} class="absolute inset-0 size-full rounded-none bg-transparent" />}</Show>
        <Show when={!renaming()}>
          <CardAction label={t("Edit")} />
        </Show>
        {/* The menu's own presses reach the card too, even from its portal. */}
        <span class="absolute top-2 right-2" onClick={(event) => event.stopPropagation()}>
          <DropdownMenu placement="bottom-end">
            <DropdownMenuTrigger
              as="button"
              type="button"
              class="grid size-7 cursor-pointer place-items-center rounded-md bg-black/70 text-white opacity-0 outline-none transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-black/85 data-expanded:opacity-100 pointer-coarse:size-9 pointer-coarse:opacity-100 focus-ring"
              aria-label={t("Options for {name}", { name: name() })}
            >
              <Ellipsis class="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent
                class="w-40"
                onCloseAutoFocus={(event: Event) => {
                  if (!renameOnClose) return;
                  renameOnClose = false;
                  event.preventDefault();
                  setDraft(name());
                }}
              >
                <DropdownMenuItem onSelect={() => (renameOnClose = true)}>{t("Rename")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => props.onDuplicate()}>{t("Duplicate")}</DropdownMenuItem>
                <Show when={props.onRemove}>
                  {(remove) => (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => remove()()}>
                        {t("Remove")}
                      </DropdownMenuItem>
                    </>
                  )}
                </Show>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenu>
        </span>
      </DashboardCardPreview>
      <div class="flex h-5 min-w-0 items-center gap-3 px-0.5">
        <Show when={renaming()} fallback={<p class="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{name()}</p>}>
          <TextField class="contents">
            <TextFieldInput
              uiSize="compact"
              type="text"
              maxLength={80}
              ref={(el: HTMLInputElement) => queueMicrotask(() => (el.focus(), el.select()))}
              value={untrack(draft) ?? ""}
              onInput={(event) => setDraft(event.currentTarget.value)}
              onClick={(event: MouseEvent) => event.stopPropagation()}
              onBlur={rename}
              onKeyDown={(event: KeyboardEvent) => {
                event.stopPropagation();
                if (event.key === "Enter") rename();
                if (event.key === "Escape") setDraft(null);
              }}
              aria-label={t("Name")}
              class="h-6 min-w-0 flex-1 border border-ring bg-input px-1 py-0 ring-1 ring-inset ring-ring"
            />
          </TextField>
        </Show>
        <Show when={isPsd(props.design)}>
          <span class="shrink-0 text-xs text-muted-foreground">{t("From Photoshop")}</span>
        </Show>
      </div>
    </DashboardCardButton>
  );
}

/** One of the channel's designs, open to change; saved as it rests. */
function DesignEditor(props: { id: string; rows: StreamRow[] }): JSX.Element {
  const vods = useVods();
  const save = useSave();
  const settings = () => settingsOf(vods.channel());
  const sample = createMemo(() => sampleOf(vods.channel(), vods.parts(), props.rows));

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
        <ThumbStudio
          designs={designsOf(settings())}
          onSwitch={(id) => vods.go({ tab: "thumbnails", design: id })}
          design={current()}
          input={sample().input}
          suggest={sample().suggest}
          pictures={settings().pictures ?? []}
          onChange={change}
          onPictures={(pictures) => void save({ pictures })}
          footer={
            <Button class={DONE} onClick={() => (flush(), vods.go({ tab: "thumbnails" }))}>
              {t("Done")}
            </Button>
          }
        />
      )}
    </Show>
  );
}
